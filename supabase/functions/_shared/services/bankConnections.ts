import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '../db/client.ts'
import { accounts, bankConnections, cardConnections, categories, creditCards, importBatches, stagedTransactions, transactions } from '../db/schema.ts'
import { dedupeHash, directionOf, merchantSignature, normalizeDescription } from '../core/normalize.ts'
import { cardAmountCents, classifyCardTxns, importsCardTxn, vanishedCardRows, type CardLedgerKind } from '../core/cardLedger.ts'
import { addDays, saoPauloDate, todayIso } from '../core/dates.ts'
import * as pluggy from './pluggy.ts'
import { autoCommitClearRows, stageRows, type StageRow } from './imports.ts'

import { syncAllCards } from './cardSync.ts'
/**
 * Open Finance via Meu Pluggy (docs/specs/open-finance-sync, decisions/0038).
 * Contas correntes e, desde decisions/0048, as compras dos cartões (uma
 * conexão bancária na conta "Cartão <nome>"). Cada sincronização vira um
 * lote de importação; o que não tem dúvida entra direto (decisions/0039).
 */

/** "Nu Pagamentos S.A. - Instituição de Pagamento (Conta Pré-paga)" vira "Nubank". */
function bankName(raw: string): string {
  const cleaned = raw
    .replace(/\(.*?\)/g, '')
    .replace(/\s*-?\s*institui[cç][aã]o de pagamento.*$/i, '')
    .replace(/\bS\.?\s?A\.?(?=\s|$)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (/^nu pagamentos/i.test(cleaned)) return 'Nubank'
  if (/^banco inter/i.test(cleaned)) return 'Inter'
  if (/^picpay/i.test(cleaned)) return 'PicPay'
  return cleaned
}

function labelOf(account: pluggy.PluggyAccount): string {
  const ending = (account.number ?? '').replace(/\D/g, '').slice(-4)
  if (account.type === 'CREDIT') return `Cartão ${account.name}${ending ? ` · final ${ending}` : ''}`
  // CNPJ tem 14 dígitos, CPF 11: o mesmo banco aparece duas vezes quando há conta PF e PJ.
  const digits = (account.taxNumber ?? '').replace(/\D/g, '').length
  const holder = digits === 14 ? ' PJ' : digits === 11 ? ' PF' : ''
  return `${bankName(account.name)}${holder} · conta corrente${ending ? ` · final ${ending}` : ''}`
}

export async function listConnections() {
  return db
    .select({
      id: bankConnections.id,
      accountId: bankConnections.accountId,
      accountName: accounts.name,
      provider: bankConnections.provider,
      providerItemId: bankConnections.providerItemId,
      providerAccountId: bankConnections.providerAccountId,
      providerAccountLabel: bankConnections.providerAccountLabel,
      syncFrom: bankConnections.syncFrom,
      lastSyncedAt: bankConnections.lastSyncedAt,
      lastSyncCount: bankConnections.lastSyncCount,
      lastError: bankConnections.lastError,
    })
    .from(bankConnections)
    .innerJoin(accounts, eq(accounts.id, bankConnections.accountId))
    .orderBy(accounts.name)
}

/** As contas que uma conexão da Pluggy enxerga, marcando as já ligadas a uma conta do app. */
export async function discover(itemId: string) {
  const found = await pluggy.listAccounts(itemId)
  const linked = await db
    .select({ providerAccountId: bankConnections.providerAccountId, accountId: bankConnections.accountId })
    .from(bankConnections)
  const linkedBy = new Map(linked.map((l) => [l.providerAccountId, l.accountId]))
  const cardLinks = await db
    .select({ providerAccountId: cardConnections.providerAccountId, creditCardId: cardConnections.creditCardId })
    .from(cardConnections)
  const cardBy = new Map(cardLinks.map((l) => [l.providerAccountId, l.creditCardId]))
  return found.map((account) => ({
    providerAccountId: account.id,
    label: labelOf(account),
    kind: account.type === 'CREDIT' ? ('credit_card' as const) : ('checking' as const),
    linkedAccountId: linkedBy.get(account.id) ?? null,
    /** cartão do app ligado a esta conta de cartão (specs/card-summary-sync) */
    linkedCreditCardId: cardBy.get(account.id) ?? null,
  }))
}

/**
 * Liga uma conta da Pluggy a uma conta do app. O corte (`syncFrom`) é o dia
 * do último extrato CSV da conta: o histórico que veio por CSV fica como
 * está, e o próprio dia de corte passa pela checagem de duplicado por data
 * e valor. Sem CSV nenhum, começa 12 meses atrás (o que a Pluggy guarda).
 */
export async function createConnection(input: { accountId: number; providerItemId: string; providerAccountId: string }) {
  const account = (await db.select().from(accounts).where(eq(accounts.id, input.accountId)))[0]
  if (!account) throw new Error('conta do app não encontrada')

  const providerAccount = (await pluggy.listAccounts(input.providerItemId)).find((a) => a.id === input.providerAccountId)
  if (!providerAccount) throw new Error('essa conta não pertence à conexão informada na Pluggy')
  if (providerAccount.type === 'CREDIT') {
    throw new Error('conta de cartão: ligue a um cartão do app (resumo do cartão), não a uma conta corrente')
  }

  const lastCsv = (
    await db
      .select({ last: sql<string | null>`max(${transactions.postedOn})` })
      .from(transactions)
      .where(and(eq(transactions.accountId, input.accountId), eq(transactions.source, 'csv'), eq(transactions.pending, false)))
  )[0]?.last
  const syncFrom = lastCsv ?? addDays(todayIso(), -365)

  const row = (
    await db
      .insert(bankConnections)
      .values({
        accountId: input.accountId,
        provider: 'pluggy',
        providerItemId: input.providerItemId,
        providerAccountId: input.providerAccountId,
        providerAccountLabel: labelOf(providerAccount),
        syncFrom,
      })
      .returning()
  )[0]!
  return row
}

export async function deleteConnection(id: number) {
  await db.delete(bankConnections).where(eq(bankConnections.id, id))
  return { deleted: true }
}

/** TAGs das caixinhas (aplicação e resgate automáticos): achadas pelo nome, nunca por id fixo. */
async function investmentCategories() {
  const rows = await db
    .select({ id: categories.id, name: categories.name, parentId: categories.parentId })
    .from(categories)
    .where(and(eq(categories.kind, 'investment'), eq(categories.archived, false)))
  const parent = rows.find((r) => r.parentId === null && r.name === 'Investimentos')
  const child = (name: string) => rows.find((r) => r.parentId === parent?.id && r.name === name)?.id ?? null
  return { aporte: child('Aportes'), resgate: child('Resgates') }
}

/**
 * TAGs prontas das linhas do cartão que não são compra (decisions/0048),
 * achadas pelo nome como as das caixinhas. Faltando a TAG, a linha entra
 * sem categoria e o usuário escolhe.
 */
async function cardKindCategories(): Promise<Record<CardLedgerKind, number | null>> {
  const rows = await db
    .select({ id: categories.id, name: categories.name, parentId: categories.parentId, kind: categories.kind })
    .from(categories)
    .where(eq(categories.archived, false))
  const find = (parent: string, name: string) => {
    const p = rows.find((r) => r.parentId === null && r.name === parent)
    return rows.find((r) => r.parentId === p?.id && r.name === name)?.id ?? null
  }
  return {
    payment: find('Transferências', 'Pagamento de cartão'),
    adjustment: find('Transferências', 'Ajuste de fatura'),
    charge: find('Financeiro', 'Juros e multas'),
    fee: find('Financeiro', 'Tarifas bancárias'),
    cashback: rows.find((r) => r.kind === 'income' && r.name === 'Cashback')?.id ?? null,
  }
}

const CARD_KIND_DETAIL: Record<CardLedgerKind, string> = {
  payment: 'Open Finance: pagamento da fatura do cartão',
  adjustment: 'Open Finance: movimento interno da fatura (saldo levado, renegociação)',
  charge: 'Open Finance: juros, IOF ou multa do cartão',
  fee: 'Open Finance: tarifa do cartão',
  cashback: 'Open Finance: cashback do cartão',
}

/**
 * Conta de cartão (decisions/0048): a compra ainda em aberto na fatura muda
 * de valor ou some (pré-autorização, compra cancelada). Antes de procurar o
 * que é novo, alinha o que já entrou: valor e data que mudaram são
 * atualizados (se o usuário não editou a linha), e a linha que sumiu da
 * Pluggy nos últimos 60 dias sai do app.
 */
async function reconcileCardRows(accountId: number, fetched: pluggy.PluggyTransaction[], today: string) {
  const byId = new Map(fetched.map((t) => [t.id, t]))
  const ledger = await db
    .select({
      id: transactions.id,
      externalId: transactions.externalId,
      postedOn: transactions.postedOn,
      amountCents: transactions.amountCents,
      descriptionNorm: transactions.descriptionNorm,
      manuallyEdited: transactions.manuallyEdited,
    })
    .from(transactions)
    .where(and(eq(transactions.accountId, accountId), eq(transactions.source, 'open_finance')))

  let updated = 0
  for (const row of ledger) {
    const t = row.externalId ? byId.get(row.externalId) : undefined
    if (!t || row.manuallyEdited) continue
    const postedOn = saoPauloDate(t.date)
    const amountCents = cardAmountCents(t.amount)
    if (postedOn === row.postedOn && amountCents === row.amountCents) continue
    if (!importsCardTxn({ postedOn, status: t.status }, today)) continue
    await db
      .update(transactions)
      .set({
        postedOn,
        amountCents,
        direction: directionOf(amountCents),
        dedupeHash: dedupeHash({ accountId, postedOn, amountCents, descriptionNorm: row.descriptionNorm }),
        updatedAt: sql`now_iso()`,
      })
      .where(eq(transactions.id, row.id))
    updated++
  }

  const gone = vanishedCardRows(ledger, new Set(byId.keys()), today)
  if (gone.length > 0) {
    await db.delete(transactions).where(inArray(transactions.id, gone.map((r) => r.id)))
    // Sem a linha do lote, o id volta a ser "novo" se a Pluggy o devolver de novo.
    await db.delete(stagedTransactions).where(inArray(stagedTransactions.externalId, gone.map((r) => r.externalId!)))
  }
  return { updated, removed: gone.length }
}

function isAutomaticInvestment(t: pluggy.PluggyTransaction): boolean {
  return (t.category ?? '').startsWith('Investment') || /\b(rdb|caixinha)\b/i.test(t.description)
}

/**
 * Busca as transações confirmadas desde o corte e manda as que ainda não
 * existem para um lote de revisão. "Ainda não existe" = o id da Pluggy não
 * está no ledger nem num lote em revisão ou já gravado; um lote descartado
 * libera as linhas dele para a próxima sincronização.
 */
export async function syncConnection(id: number) {
  const conn = (await db.select().from(bankConnections).where(eq(bankConnections.id, id)))[0]
  if (!conn) throw new Error('conexão não encontrada')
  const isCard = (await db.select({ kind: accounts.kind }).from(accounts).where(eq(accounts.id, conn.accountId)))[0]?.kind === 'credit_card'

  try {
    const today = todayIso()
    const fetched = await pluggy.listTransactions(conn.providerAccountId, conn.syncFrom, today)
    // Conta corrente: só o confirmado. Cartão (decisions/0048): também o que
    // está em aberto na fatura, sem data futura; a TAG das linhas que não são
    // compra é decidida olhando a lista inteira (`classifyCardTxns`).
    const candidates = fetched
      .map((t) => ({ t, postedOn: saoPauloDate(t.date) }))
      .filter(({ postedOn }) => postedOn >= conn.syncFrom)
    const posted = isCard
      ? candidates.filter(({ t, postedOn }) => importsCardTxn({ postedOn, status: t.status }, today))
      : candidates.filter(({ t }) => t.status === 'POSTED')
    const cardKinds = new Map<string, CardLedgerKind | null>()
    if (isCard) {
      const kinds = classifyCardTxns(
        posted.map(({ t, postedOn }) => ({
          postedOn,
          amount: t.amount,
          description: t.description,
          category: t.category,
          purchaseDate: t.creditCardMetadata?.purchaseDate ?? null,
          totalInstallments: t.creditCardMetadata?.totalInstallments ?? null,
        })),
      )
      posted.forEach(({ t }, i) => cardKinds.set(t.id, kinds[i] ?? null))
    }
    const reconciled = isCard ? await reconcileCardRows(conn.accountId, fetched, today) : { updated: 0, removed: 0 }

    const ids = posted.map(({ t }) => t.id)
    const known = new Set<string>()
    if (ids.length > 0) {
      for (const r of await db
        .select({ externalId: transactions.externalId })
        .from(transactions)
        .where(inArray(transactions.externalId, ids))) {
        if (r.externalId) known.add(r.externalId)
      }
      for (const r of await db
        .select({ externalId: stagedTransactions.externalId })
        .from(stagedTransactions)
        .innerJoin(importBatches, eq(importBatches.id, stagedTransactions.batchId))
        .where(and(inArray(stagedTransactions.externalId, ids), inArray(importBatches.status, ['staged', 'committed'])))) {
        if (r.externalId) known.add(r.externalId)
      }
    }

    const fresh = posted.filter(({ t }) => !known.has(t.id)).sort((a, b) => a.postedOn.localeCompare(b.postedOn))

    let batchId: number | null = null
    let autoImported = 0
    let linked = 0
    let inReview = 0
    if (fresh.length > 0) {
      const invest = await investmentCategories()
      const cardCategories = isCard ? await cardKindCategories() : null
      const rows: StageRow[] = fresh.map(({ t, postedOn }, index) => {
        const amountCents = isCard ? cardAmountCents(t.amount) : Math.round(t.amount * 100) * (t.type === 'DEBIT' && t.amount > 0 ? -1 : 1)
        const descriptionNorm = normalizeDescription(t.description)
        const cardKind = cardKinds.get(t.id) ?? null
        const cardCategory = cardKind && cardCategories ? cardCategories[cardKind] : null
        const investmentCategory = !isCard && isAutomaticInvestment(t) ? (amountCents < 0 ? invest.aporte : invest.resgate) : null
        return {
          rowIndex: index,
          postedOn,
          description: t.description.trim(),
          descriptionNorm,
          signature: merchantSignature(t.description),
          amountCents,
          rawCategory: t.category,
          dedupeHash: dedupeHash({ accountId: conn.accountId, postedOn, amountCents, descriptionNorm }),
          parseError: null,
          rawLine: JSON.stringify({ id: t.id, date: t.date, status: t.status, category: t.category, operationType: t.operationType }),
          externalId: t.id,
          presetCategory:
            investmentCategory !== null
              ? { categoryId: investmentCategory, detail: 'Open Finance: aplicação ou resgate automático (caixinha)' }
              : cardKind && cardCategory !== null
                ? { categoryId: cardCategory, detail: CARD_KIND_DETAIL[cardKind] }
                : null,
        }
      })
      const fmt = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
      const staged = await stageRows({
        accountId: conn.accountId,
        profileId: null,
        filename: `Open Finance · ${conn.providerAccountLabel} · ${fmt(rows[0]!.postedOn!)} a ${fmt(rows[rows.length - 1]!.postedOn!)}`,
        rowCount: rows.length,
        parsedCount: rows.length,
        errorCount: 0,
        rows,
        // Cartão: não há CSV nem lançamento manual do mesmo evento para casar por data e valor.
        matchByDateAndAmount: !isCard,
      })
      // Entrada direta (decisions/0039): o que não tem dúvida entra já, o
      // resto continua no lote para revisão.
      const split = await autoCommitClearRows(staged.batchId)
      batchId = split.reviewBatchId
      autoImported = split.committed
      linked = split.linked
      inReview = split.inReview
      if (isCard) await tagCardPurchases(conn.accountId, conn.providerAccountId)
    }

    await db
      .update(bankConnections)
      .set({ lastSyncedAt: new Date().toISOString(), lastSyncCount: fresh.length, lastError: null })
      .where(eq(bankConnections.id, id))

    return {
      batchId,
      staged: inReview,
      autoImported,
      linked,
      alreadyKnown: posted.length - fresh.length,
      pendingSkipped: fetched.length - posted.length,
      cardUpdated: reconciled.updated,
      cardRemoved: reconciled.removed,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await db.update(bankConnections).set({ lastError: message }).where(eq(bankConnections.id, id))
    throw error
  }
}

/** Marca as linhas da conta de cartão com o cartão do app (`transactions.creditCardId`), o mesmo campo da ligação manual. */
async function tagCardPurchases(accountId: number, providerAccountId: string) {
  const card = (
    await db
      .select({ creditCardId: cardConnections.creditCardId })
      .from(cardConnections)
      .where(eq(cardConnections.providerAccountId, providerAccountId))
  )[0]
  if (!card) return
  await db
    .update(transactions)
    .set({ creditCardId: card.creditCardId })
    .where(and(eq(transactions.accountId, accountId), sql`${transactions.creditCardId} is null`))
}

/**
 * Passa a importar as compras de um cartão ligado (decisions/0048): cria a
 * conta "Cartão <nome>" (tipo cartão, fora dos saldos) e a liga, por uma
 * conexão bancária, à mesma conta de cartão da Pluggy do resumo. O corte é
 * `syncFrom`, ou 12 meses atrás (o que a Pluggy guarda). Chamar de novo
 * devolve o que já existe.
 */
export async function enableCardPurchases(input: { cardConnectionId: number; syncFrom?: string }) {
  const link = (
    await db
      .select({
        creditCardId: cardConnections.creditCardId,
        providerItemId: cardConnections.providerItemId,
        providerAccountId: cardConnections.providerAccountId,
        providerAccountLabel: cardConnections.providerAccountLabel,
        name: creditCards.name,
        institution: creditCards.institution,
      })
      .from(cardConnections)
      .innerJoin(creditCards, eq(creditCards.id, cardConnections.creditCardId))
      .where(eq(cardConnections.id, input.cardConnectionId))
  )[0]
  if (!link) throw new Error('cartão ligado não encontrado')

  const existing = (await db.select().from(bankConnections).where(eq(bankConnections.providerAccountId, link.providerAccountId)))[0]
  if (existing) return existing

  return db.transaction(async (tx) => {
    const account = (
      await tx
        .insert(accounts)
        .values({ name: `Cartão ${link.name}`, institution: link.institution ?? link.name, kind: 'credit_card' })
        .returning()
    )[0]!
    return (
      await tx
        .insert(bankConnections)
        .values({
          accountId: account.id,
          provider: 'pluggy',
          providerItemId: link.providerItemId,
          providerAccountId: link.providerAccountId,
          providerAccountLabel: link.providerAccountLabel,
          syncFrom: input.syncFrom ?? addDays(todayIso(), -365),
        })
        .returning()
    )[0]!
  })
}

/** Lotes de Open Finance ainda esperando revisão, para a tela de Contas e bancos apontar para eles. */
export async function pendingBatches() {
  return db
    .select({ id: importBatches.id, accountId: importBatches.accountId, filename: importBatches.filename, rowCount: importBatches.rowCount })
    .from(importBatches)
    .where(and(eq(importBatches.status, 'staged'), sql`${importBatches.filename} like 'Open Finance%'`))
    .orderBy(desc(importBatches.id))
}

/**
 * Sincroniza todas as contas ligadas, uma de cada vez. É o que a rotina
 * diária chama (e o botão "Sincronizar todas"). Uma conta com erro não
 * impede as outras: o erro fica gravado nela (`lastError`) e a lista
 * devolve o resultado de cada uma.
 */
export async function syncAll() {
  const results: Array<{ connectionId: number; ok: boolean; autoImported?: number; inReview?: number; linked?: number; error?: string }> = []
  for (const conn of await db.select({ id: bankConnections.id }).from(bankConnections).orderBy(bankConnections.id)) {
    try {
      const result = await syncConnection(conn.id)
      results.push({ connectionId: conn.id, ok: true, autoImported: result.autoImported, inReview: result.staged, linked: result.linked })
    } catch (error) {
      results.push({ connectionId: conn.id, ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }
  // Cartões ligados: o resumo (decisions/0044), depois das contas correntes.
  // As compras dos cartões com importação ligada já vieram no laço acima
  // (decisions/0048): são uma conexão bancária da conta do cartão.
  const cards = await syncAllCards()
  return { results, cards: cards.results }
}
