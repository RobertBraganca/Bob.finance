import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm'
import { db, type DbExecutor } from '../db/client.ts'
import {
  cashFlowForecasts,
  clients,
  dealStageHistory,
  deals,
  people,
  projectQuotes,
  serviceProposalItems,
  serviceProposals,
  touches,
  transactions,
} from '../db/schema.ts'
import { todayIso } from '../core/dates.ts'
import { normalizeDescription } from '../core/normalize.ts'
import { formatProposalNumber, proposalTotals } from '../core/proposals.ts'
import {
  ORIGIN_LABEL,
  STAGE_LABEL,
  TOUCH_LABEL,
  addDaysIso,
  companyLifecycle,
  contractBilling,
  daysBetweenIso,
  dealAlerts,
  isOpenStage,
  mergeTrail,
  stageTimeline,
  timestampToDateSP,
  type AlertKey,
  type BillingEntry,
  type DealKindV2,
  type DealOrigin,
  type DealStageV2,
  type Lifecycle,
  type LifecycleManual,
  type TouchKind,
} from '../core/comercial.ts'
import { linkedRevenue, type LinkedRevenue } from './clients.ts'
import { approveQuote, getQuote, type ApproveInput } from './pricing.ts'
import { approveProposal, createProposal, type ApproveProposalInput } from './proposals.ts'
import { createForecast } from './cashFlow.ts'
import { moveDealStage } from './dealLinks.ts'

/**
 * Área Comercial (docs/specs/comercial/spec.md): negócios desde o primeiro
 * contato, toques, pessoas, a Base e as fichas. As regras puras moram em
 * `shared/comercial.ts`; aqui só a leitura e a escrita.
 *
 * A receita de um negócio vem dos documentos dele (source_proposal_id,
 * source_quote_id), das previsões recorrentes dele (forecast_id) e de
 * source_deal_id; assim a conciliação do extrato, que já carrega o documento,
 * continua valendo sem mudar.
 *
 * Edge: leituras em sequência, nunca `Promise.all`.
 */

export class ComercialError extends Error {
  constructor(
    message: string,
    readonly status: 404 | 409 | 422 = 422,
  ) {
    super(message)
  }
}

type DealRecord = typeof deals.$inferSelect
type PersonRecord = typeof people.$inferSelect
type TouchRecord = typeof touches.$inferSelect

const trimOrNull = (v: string | null | undefined) => (v == null || !v.trim() ? null : v.trim())

/* ------------------------------------------------------------------ *
 * Negócios: lista e resumo
 * ------------------------------------------------------------------ */

export type DealListItem = DealRecord & {
  clientName: string | null
  alerts: AlertKey[]
  daysInStage: number
  lastMovedAt: string
  documentCount: number
}

export type DealFilter = {
  kind?: DealKindV2
  alert?: AlertKey
  clientId?: number
  /** 'open' (padrão) mostra abertos; 'closed' mostra ganhos e perdidos no período */
  view?: 'open' | 'closed' | 'all'
  from?: string
  to?: string
  q?: string
}

async function lastMovesByDeal(executor: DbExecutor): Promise<Map<number, string>> {
  const rows = await executor
    .select({ dealId: dealStageHistory.dealId, at: sql<string>`max(${dealStageHistory.changedAt})` })
    .from(dealStageHistory)
    .groupBy(dealStageHistory.dealId)
  return new Map(rows.map((r) => [Number(r.dealId), String(r.at)]))
}

async function lastTouchByDeal(executor: DbExecutor): Promise<Map<number, string>> {
  const rows = await executor
    .select({ dealId: touches.dealId, on: sql<string>`max(${touches.happenedOn})` })
    .from(touches)
    .where(sql`${touches.dealId} is not null`)
    .groupBy(touches.dealId)
  return new Map(rows.map((r) => [Number(r.dealId), String(r.on)]))
}

async function documentCounts(executor: DbExecutor): Promise<Map<number, number>> {
  const map = new Map<number, number>()
  const p = await executor
    .select({ dealId: serviceProposals.dealId, n: sql<number>`count(*)::int` })
    .from(serviceProposals)
    .where(sql`${serviceProposals.dealId} is not null`)
    .groupBy(serviceProposals.dealId)
  const q = await executor
    .select({ dealId: projectQuotes.dealId, n: sql<number>`count(*)::int` })
    .from(projectQuotes)
    .where(sql`${projectQuotes.dealId} is not null`)
    .groupBy(projectQuotes.dealId)
  for (const r of [...p, ...q]) map.set(Number(r.dealId), (map.get(Number(r.dealId)) ?? 0) + Number(r.n))
  return map
}

function decorate(
  deal: DealRecord,
  ctx: { names: Map<number, string>; moves: Map<number, string>; touchesOn: Map<number, string>; docs: Map<number, number>; today: string },
): DealListItem {
  const lastMovedAt = ctx.moves.get(deal.id) ?? deal.createdAt
  return {
    ...deal,
    clientName: deal.clientId ? (ctx.names.get(deal.clientId) ?? null) : null,
    alerts: dealAlerts({ ...deal, lastMovedAt, lastTouchOn: ctx.touchesOn.get(deal.id) ?? null }, ctx.today),
    daysInStage: Math.max(0, daysBetweenIso(timestampToDateSP(lastMovedAt), ctx.today)),
    lastMovedAt,
    documentCount: ctx.docs.get(deal.id) ?? 0,
  }
}

async function decoratedDeals(executor: DbExecutor): Promise<DealListItem[]> {
  const rows = await executor.select().from(deals).orderBy(desc(deals.updatedAt))
  const clientRows = await executor.select({ id: clients.id, name: clients.name }).from(clients)
  const ctx = {
    names: new Map(clientRows.map((c) => [c.id, c.name])),
    moves: await lastMovesByDeal(executor),
    touchesOn: await lastTouchByDeal(executor),
    docs: await documentCounts(executor),
    today: todayIso(),
  }
  return rows.map((d) => decorate(d, ctx))
}

export async function listDeals(filter: DealFilter = {}, executor: DbExecutor = db) {
  const all = await decoratedDeals(executor)
  const view = filter.view ?? 'open'
  const q = filter.q ? normalizeDescription(filter.q) : ''

  const open = all.filter((d) => isOpenStage(d.stage))
  const summary = {
    openCount: open.length,
    openValueCents: open.reduce((s, d) => s + (d.valueCents ?? 0), 0),
    noValueCount: open.filter((d) => !d.valueCents).length,
    byStage: Object.fromEntries(
      (['contact', 'meeting', 'proposal_sent', 'negotiation'] as const).map((s) => {
        const own = open.filter((d) => d.stage === s)
        return [s, { count: own.length, valueCents: own.reduce((sum, d) => sum + (d.valueCents ?? 0), 0) }]
      }),
    ) as Record<'contact' | 'meeting' | 'proposal_sent' | 'negotiation', { count: number; valueCents: number }>,
    alerts: Object.fromEntries(
      (['no_next_step', 'overdue_step', 'stale', 'no_value', 'contract_ending'] as const).map((a) => [
        a,
        all.filter((d) => d.alerts.includes(a)).length,
      ]),
    ) as Record<AlertKey, number>,
  }

  const list = all.filter((d) => {
    if (filter.kind && d.kind !== filter.kind) return false
    if (filter.clientId && d.clientId !== filter.clientId) return false
    if (filter.alert) return d.alerts.includes(filter.alert)
    if (view === 'open' && !isOpenStage(d.stage)) return false
    if (view === 'closed') {
      if (isOpenStage(d.stage)) return false
      if (filter.from && (d.closedOn ?? '') < filter.from) return false
      if (filter.to && (d.closedOn ?? '') > filter.to) return false
    }
    if (q && !normalizeDescription(`${d.title} ${d.clientName ?? ''}`).includes(q)) return false
    return true
  })
  return { deals: list, summary }
}

/* ------------------------------------------------------------------ *
 * Negócios: escrita
 * ------------------------------------------------------------------ */

export type DealInput = {
  title: string
  clientId?: number | null
  kind?: DealKindV2
  valueCents?: number | null
  origin?: DealOrigin | null
  originNote?: string | null
  agreedNote?: string | null
  nextStep?: string | null
  nextStepOn?: string | null
  contractStart?: string | null
  contractMonths?: number | null
  autoRenew?: boolean
  adjustmentNote?: string | null
}

function dealFields(input: Partial<DealInput>) {
  const out: Partial<typeof deals.$inferInsert> = {}
  if (input.title !== undefined) {
    if (!input.title.trim()) throw new ComercialError('informe o título do negócio')
    out.title = input.title.trim()
  }
  if (input.clientId !== undefined) out.clientId = input.clientId
  if (input.kind !== undefined) out.kind = input.kind
  if (input.valueCents !== undefined) {
    if (input.valueCents != null && input.valueCents < 0) throw new ComercialError('o valor não pode ser negativo')
    out.valueCents = input.valueCents
  }
  if (input.origin !== undefined) out.origin = input.origin
  if (input.originNote !== undefined) out.originNote = trimOrNull(input.originNote)
  if (input.agreedNote !== undefined) out.agreedNote = trimOrNull(input.agreedNote)
  if (input.nextStep !== undefined) out.nextStep = trimOrNull(input.nextStep)
  if (input.nextStepOn !== undefined) out.nextStepOn = input.nextStepOn
  if (input.contractStart !== undefined) out.contractStart = input.contractStart
  if (input.contractMonths !== undefined) {
    if (input.contractMonths != null && input.contractMonths <= 0) throw new ComercialError('o prazo do contrato precisa ser de pelo menos 1 mês')
    out.contractMonths = input.contractMonths
  }
  if (input.autoRenew !== undefined) out.autoRenew = input.autoRenew
  if (input.adjustmentNote !== undefined) out.adjustmentNote = trimOrNull(input.adjustmentNote)
  return out
}

async function requireDeal(id: number, executor: DbExecutor): Promise<DealRecord> {
  const row = (await executor.select().from(deals).where(eq(deals.id, id)))[0]
  if (!row) throw new ComercialError('negócio não encontrado', 404)
  return row
}

export async function createDeal(input: DealInput, executor: DbExecutor = db): Promise<DealRecord> {
  const fields = dealFields(input)
  const row = (
    await executor
      .insert(deals)
      .values({ ...fields, title: fields.title!, stage: 'contact', openedOn: todayIso() })
      .returning()
  )[0]!
  await executor.insert(dealStageHistory).values({ dealId: row.id, fromStage: null, toStage: 'contact', paused: false })
  return row
}

export async function updateDeal(id: number, patch: Partial<DealInput>, executor: DbExecutor = db): Promise<DealRecord> {
  await requireDeal(id, executor)
  const fields = dealFields(patch)
  if (Object.keys(fields).length === 0) return requireDeal(id, executor)
  return (await executor.update(deals).set({ ...fields, updatedAt: sql`now_iso()` }).where(eq(deals.id, id)).returning())[0]!
}

/** Move entre estágios abertos, ou perde (com motivo). Ganhar é por `winDeal`; voltar de um desfecho, por `reopenDeal`. */
export async function setDealStage(id: number, stage: DealStageV2, lostReason: string | null | undefined, executor: DbExecutor = db) {
  const deal = await requireDeal(id, executor)
  if (stage === 'won') throw new ComercialError('para ganhar, use "Ganhar": ele gera as receitas e pede a conta e a data')
  if (!isOpenStage(deal.stage)) throw new ComercialError('este negócio já está fechado; reabra antes de mudar o estágio', 409)
  if (stage === 'lost' && !lostReason?.trim()) throw new ComercialError('informe o motivo da perda')
  if (stage === deal.stage) return deal
  return (await moveDealStage(id, stage, { lostReason: lostReason?.trim() ?? null }, executor))!
}

export async function setDealPaused(id: number, paused: boolean, executor: DbExecutor = db) {
  const deal = await requireDeal(id, executor)
  if (!isOpenStage(deal.stage)) throw new ComercialError('só negócios abertos podem ser pausados', 409)
  if (deal.paused === paused) return deal
  const row = (await executor.update(deals).set({ paused, updatedAt: sql`now_iso()` }).where(eq(deals.id, id)).returning())[0]!
  await executor.insert(dealStageHistory).values({ dealId: id, fromStage: deal.stage, toStage: deal.stage, paused })
  return row
}

/** Volta um ganho ou perdido para Negociação. As receitas já lançadas ficam. */
export async function reopenDeal(id: number, executor: DbExecutor = db) {
  const deal = await requireDeal(id, executor)
  if (isOpenStage(deal.stage)) throw new ComercialError('este negócio já está aberto', 409)
  const keptTransactions = (await dealRevenue(id, executor)).length
  const row = (await moveDealStage(id, 'negotiation', { paused: false }, executor))!
  return { deal: row, keptTransactions }
}

export async function deleteDeal(id: number, executor: DbExecutor = db) {
  await requireDeal(id, executor)
  await executor.delete(deals).where(eq(deals.id, id))
  return { ok: true as const }
}

export type WinInput =
  | { via: 'quote'; quoteId: number; approve: ApproveInput }
  | { via: 'proposal'; proposalId: number; approve: ApproveProposalInput }
  /** sem documento, pontual: vira um orçamento de um item, aprovado na hora */
  | { via: 'direct'; valueCents: number; approve: ApproveProposalInput }
  /** sem documento, recorrente: vira uma previsão recorrente ligada ao negócio */
  | { via: 'recurring'; monthlyCents: number; accountId: number; dueDay: number; startPeriod: string }

/**
 * Ganhar reaproveita a aprovação de hoje (que grava no extrato); por isso usa
 * o `db` global, como `approveQuote` e `approveProposal`.
 */
export async function winDeal(id: number, input: WinInput) {
  const deal = await requireDeal(id, db)
  if (!isOpenStage(deal.stage)) throw new ComercialError('este negócio já está fechado', 409)
  let valueCents = deal.valueCents
  let contractStart = deal.contractStart

  if (input.via === 'quote') {
    const quote = await getQuote(input.quoteId)
    if (!quote || (quote as { dealId?: number | null }).dealId !== id) throw new ComercialError('a cotação não é deste negócio')
    const approved = await approveQuote(input.quoteId, input.approve)
    valueCents = approved.actualPriceCents ?? valueCents
    if (input.approve.recurring) contractStart = contractStart ?? `${input.approve.recurring.startPeriod}-01`
  } else if (input.via === 'proposal') {
    const p = (await db.select().from(serviceProposals).where(eq(serviceProposals.id, input.proposalId)))[0]
    if (!p || p.dealId !== id) throw new ComercialError('o orçamento não é deste negócio')
    const approved = await approveProposal(input.proposalId, input.approve)
    valueCents = approved?.approvedAmountCents ?? valueCents
  } else if (input.via === 'direct') {
    if (input.valueCents <= 0) throw new ComercialError('informe o valor fechado')
    const client = deal.clientId ? (await db.select().from(clients).where(eq(clients.id, deal.clientId)))[0] : null
    const created = await createProposal({
      title: deal.title,
      clientLabel: client?.name ?? deal.title,
      clientId: deal.clientId,
      installments: input.approve.installments ?? 1,
      paymentTerms: deal.agreedNote,
      items: [{ title: deal.title, unitPriceCents: input.valueCents, quantity: 1 }],
      dealId: id,
    })
    await approveProposal(created!.id, input.approve)
    valueCents = input.valueCents
  } else {
    if (input.monthlyCents <= 0) throw new ComercialError('informe o valor mensal')
    await createForecast({
      description: `Contrato: ${deal.title}`,
      kind: 'recurring',
      amountCents: input.monthlyCents,
      accountId: input.accountId,
      startPeriod: input.startPeriod,
      dueDay: input.dueDay,
      sourceDealId: id,
    })
    valueCents = input.monthlyCents
    contractStart = contractStart ?? `${input.startPeriod}-01`
  }

  // aprovar o documento já pode ter ganho o negócio (syncDealFromDocument)
  const now = await requireDeal(id, db)
  if (now.stage !== 'won') await moveDealStage(id, 'won', {}, db)
  return (
    await db
      .update(deals)
      .set({
        valueCents,
        contractStart,
        kind: input.via === 'recurring' || (input.via === 'quote' && input.approve.recurring) ? 'recurring' : deal.kind,
        updatedAt: sql`now_iso()`,
      })
      .where(eq(deals.id, id))
      .returning()
  )[0]!
}

/* ------------------------------------------------------------------ *
 * Receita e documentos de um negócio
 * ------------------------------------------------------------------ */

export type DealRevenueRow = { id: number; postedOn: string; description: string; amountCents: number; pending: boolean; forecastId: number | null }

async function dealDocIds(id: number, executor: DbExecutor) {
  const proposalIds = (await executor.select({ id: serviceProposals.id }).from(serviceProposals).where(eq(serviceProposals.dealId, id))).map((r) => r.id)
  const quoteIds = (await executor.select({ id: projectQuotes.id }).from(projectQuotes).where(eq(projectQuotes.dealId, id))).map((r) => r.id)
  const forecastIds = (
    await executor
      .select({ id: cashFlowForecasts.id })
      .from(cashFlowForecasts)
      .where(
        quoteIds.length
          ? or(eq(cashFlowForecasts.sourceDealId, id), inArray(cashFlowForecasts.sourceQuoteId, quoteIds))
          : eq(cashFlowForecasts.sourceDealId, id),
      )
  ).map((r) => r.id)
  return { proposalIds, quoteIds, forecastIds }
}

export async function dealRevenue(id: number, executor: DbExecutor = db): Promise<DealRevenueRow[]> {
  const { proposalIds, quoteIds, forecastIds } = await dealDocIds(id, executor)
  const conds = [eq(transactions.sourceDealId, id)]
  if (proposalIds.length) conds.push(inArray(transactions.sourceProposalId, proposalIds))
  if (quoteIds.length) conds.push(inArray(transactions.sourceQuoteId, quoteIds))
  if (forecastIds.length) conds.push(inArray(transactions.forecastId, forecastIds))
  const rows = await executor
    .select({
      id: transactions.id,
      postedOn: transactions.postedOn,
      description: transactions.description,
      amountCents: transactions.amountCents,
      pending: transactions.pending,
      forecastId: transactions.forecastId,
    })
    .from(transactions)
    .where(and(sql`${transactions.amountCents} > 0`, eq(transactions.ignored, false), or(...conds)))
    .orderBy(desc(transactions.postedOn))
  return rows.map((r) => ({ ...r, amountCents: Number(r.amountCents) }))
}

export type DealDocument = {
  kind: 'quote' | 'proposal'
  id: number
  label: string
  status: string
  valueCents: number
  createdAt: string
  sentAt: string | null
}

async function dealDocuments(id: number, executor: DbExecutor): Promise<DealDocument[]> {
  const out: DealDocument[] = []
  const props = await executor.select().from(serviceProposals).where(eq(serviceProposals.dealId, id)).orderBy(asc(serviceProposals.id))
  const items = props.length
    ? await executor.select().from(serviceProposalItems).where(inArray(serviceProposalItems.proposalId, props.map((p) => p.id)))
    : []
  for (const p of props) {
    const own = items.filter((i) => i.proposalId === p.id)
    out.push({
      kind: 'proposal',
      id: p.id,
      label: `Orçamento ${formatProposalNumber(p.number)}: ${p.title}`,
      status: p.status,
      valueCents: p.approvedAmountCents ?? proposalTotals(own, p.discountBps).totalCents,
      createdAt: p.createdAt,
      sentAt: p.sentAt,
    })
  }
  const quotes = await executor.select().from(projectQuotes).where(eq(projectQuotes.dealId, id)).orderBy(asc(projectQuotes.id))
  for (const q of quotes) {
    out.push({
      kind: 'quote',
      id: q.id,
      label: `Cotação: ${q.clientLabel}`,
      status: q.status,
      valueCents: q.actualPriceCents ?? q.recommendedPriceCents,
      createdAt: q.createdAt,
      sentAt: null,
    })
  }
  return out
}

/* ------------------------------------------------------------------ *
 * Trilha
 * ------------------------------------------------------------------ */

export type TrailItem = {
  key: string
  date: string
  at: string | null
  type: 'touch' | 'stage' | 'document' | 'revenue'
  title: string
  text: string | null
  touchId?: number
  touchKind?: TouchKind
  dealId?: number | null
  dealTitle?: string | null
  personName?: string | null
  amountCents?: number
}

function touchItems(rows: TouchRecord[], dealTitles: Map<number, string>, personNames: Map<number, string>): TrailItem[] {
  return rows.map((t) => ({
    key: `touch:${t.id}`,
    date: t.happenedOn,
    at: t.createdAt,
    type: 'touch',
    title: TOUCH_LABEL[t.kind],
    text: t.text,
    touchId: t.id,
    touchKind: t.kind,
    dealId: t.dealId,
    dealTitle: t.dealId ? (dealTitles.get(t.dealId) ?? null) : null,
    personName: t.personId ? (personNames.get(t.personId) ?? null) : null,
  }))
}

async function dealEventItems(dealRows: DealRecord[], executor: DbExecutor): Promise<TrailItem[]> {
  const out: TrailItem[] = []
  if (!dealRows.length) return out
  const ids = dealRows.map((d) => d.id)
  const titles = new Map(dealRows.map((d) => [d.id, d.title]))
  const history = await executor.select().from(dealStageHistory).where(inArray(dealStageHistory.dealId, ids))
  for (const h of history) {
    const title =
      h.fromStage == null
        ? 'Negócio aberto'
        : h.fromStage === h.toStage
          ? h.paused
            ? 'Negócio pausado'
            : 'Negócio retomado'
          : `${STAGE_LABEL[h.fromStage]} → ${STAGE_LABEL[h.toStage]}`
    out.push({ key: `stage:${h.id}`, date: timestampToDateSP(h.changedAt), at: h.changedAt, type: 'stage', title, text: null, dealId: h.dealId, dealTitle: titles.get(h.dealId) ?? null })
  }
  for (const id of ids) {
    for (const doc of await dealDocuments(id, executor)) {
      out.push({ key: `doc:${doc.kind}:${doc.id}`, date: timestampToDateSP(doc.createdAt), at: doc.createdAt, type: 'document', title: `${doc.label} criado`, text: null, dealId: id, dealTitle: titles.get(id) ?? null })
      if (doc.sentAt) out.push({ key: `docsent:${doc.kind}:${doc.id}`, date: timestampToDateSP(doc.sentAt), at: doc.sentAt, type: 'document', title: `${doc.label} enviado`, text: null, dealId: id, dealTitle: titles.get(id) ?? null })
    }
  }
  return out
}

function revenueItems(rows: Array<{ id: number; postedOn: string; description: string; amountCents: number; pending: boolean }>): TrailItem[] {
  return rows
    .filter((r) => !r.pending)
    .map((r) => ({ key: `rev:${r.id}`, date: r.postedOn, at: null, type: 'revenue' as const, title: 'Receita recebida', text: r.description, amountCents: r.amountCents }))
}

/* ------------------------------------------------------------------ *
 * Ficha do negócio
 * ------------------------------------------------------------------ */

export async function dealDetail(id: number, executor: DbExecutor = db) {
  const deal = await requireDeal(id, executor)
  const today = todayIso()
  const client = deal.clientId ? ((await executor.select().from(clients).where(eq(clients.id, deal.clientId)))[0] ?? null) : null
  const companyPeople = deal.clientId
    ? await executor.select().from(people).where(eq(people.clientId, deal.clientId)).orderBy(desc(people.isPrimary), asc(people.name))
    : []
  const history = await executor.select().from(dealStageHistory).where(eq(dealStageHistory.dealId, id)).orderBy(asc(dealStageHistory.changedAt))
  const touchRows = await executor.select().from(touches).where(eq(touches.dealId, id)).orderBy(desc(touches.happenedOn))
  const documents = await dealDocuments(id, executor)
  const revenue = await dealRevenue(id, executor)

  const personNames = new Map(companyPeople.map((p) => [p.id, p.name]))
  const trail = mergeTrail([
    ...touchItems(touchRows, new Map([[id, deal.title]]), personNames),
    ...(await dealEventItems([deal], executor)),
    ...revenueItems(revenue),
  ])

  const lastMovedAt = history[history.length - 1]?.changedAt ?? deal.createdAt
  const lastTouchOn = touchRows[0]?.happenedOn ?? null
  const alerts = dealAlerts({ ...deal, lastMovedAt, lastTouchOn }, today)
  const timeline = stageTimeline(history, today)
  const cycleDays = daysBetweenIso(deal.openedOn, deal.closedOn ?? today)

  let billing = null
  if (deal.kind === 'recurring' && deal.contractStart && deal.valueCents) {
    const { forecastIds } = await dealDocIds(id, executor)
    const entries: BillingEntry[] = revenue.map((r) => ({
      period: r.postedOn.slice(0, 7),
      status: r.pending ? (r.forecastId && forecastIds.includes(r.forecastId) ? 'forecast' : 'pending') : 'paid',
      amountCents: r.amountCents,
    }))
    billing = contractBilling({ start: deal.contractStart, months: deal.contractMonths, monthlyCents: deal.valueCents, today, entries })
  }

  return {
    deal,
    client: client ? { id: client.id, name: client.name } : null,
    people: companyPeople,
    alerts,
    timeline,
    cycleDays,
    documents,
    revenue,
    revenueReceivedCents: revenue.filter((r) => !r.pending).reduce((s, r) => s + r.amountCents, 0),
    billing,
    trail,
  }
}

export type DealDetail = Awaited<ReturnType<typeof dealDetail>>

/* ------------------------------------------------------------------ *
 * Toques
 * ------------------------------------------------------------------ */

export type TouchInput = {
  kind: TouchKind
  happenedOn: string
  text?: string | null
  clientId?: number | null
  personId?: number | null
  dealId?: number | null
}

export async function createTouch(input: TouchInput, executor: DbExecutor = db): Promise<TouchRecord> {
  let clientId = input.clientId ?? null
  const personId = input.personId ?? null
  const dealId = input.dealId ?? null
  if (!clientId && !personId && !dealId) throw new ComercialError('o toque precisa ser de uma empresa, pessoa ou negócio')
  // completa a empresa a partir do negócio ou da pessoa, para a trilha da empresa enxergar
  if (!clientId && dealId) clientId = (await requireDeal(dealId, executor)).clientId
  if (!clientId && personId) clientId = (await executor.select().from(people).where(eq(people.id, personId)))[0]?.clientId ?? null
  return (
    await executor
      .insert(touches)
      .values({ kind: input.kind, happenedOn: input.happenedOn, text: trimOrNull(input.text), clientId, personId, dealId })
      .returning()
  )[0]!
}

export async function updateTouch(id: number, patch: Partial<Pick<TouchInput, 'kind' | 'happenedOn' | 'text' | 'personId'>>, executor: DbExecutor = db) {
  const set: Partial<typeof touches.$inferInsert> = {}
  if (patch.kind !== undefined) set.kind = patch.kind
  if (patch.happenedOn !== undefined) set.happenedOn = patch.happenedOn
  if (patch.text !== undefined) set.text = trimOrNull(patch.text)
  if (patch.personId !== undefined) set.personId = patch.personId
  const row = (await executor.update(touches).set({ ...set, updatedAt: sql`now_iso()` }).where(eq(touches.id, id)).returning())[0]
  if (!row) throw new ComercialError('toque não encontrado', 404)
  return row
}

export async function deleteTouch(id: number, executor: DbExecutor = db) {
  const removed = await executor.delete(touches).where(eq(touches.id, id)).returning({ id: touches.id })
  if (!removed.length) throw new ComercialError('toque não encontrado', 404)
  return { ok: true as const }
}

/* ------------------------------------------------------------------ *
 * Pessoas
 * ------------------------------------------------------------------ */

export type PersonInput = {
  name: string
  clientId?: number | null
  role?: string | null
  email?: string | null
  phone?: string | null
  isPrimary?: boolean
  roleInDeals?: string | null
  notes?: string | null
}

function personFields(input: Partial<PersonInput>) {
  const out: Partial<typeof people.$inferInsert> = {}
  if (input.name !== undefined) {
    if (!input.name.trim()) throw new ComercialError('informe o nome da pessoa')
    out.name = input.name.trim()
  }
  if (input.clientId !== undefined) out.clientId = input.clientId
  if (input.role !== undefined) out.role = trimOrNull(input.role)
  if (input.email !== undefined) out.email = trimOrNull(input.email)
  if (input.phone !== undefined) out.phone = trimOrNull(input.phone)
  if (input.isPrimary !== undefined) out.isPrimary = input.isPrimary
  if (input.roleInDeals !== undefined) out.roleInDeals = trimOrNull(input.roleInDeals)
  if (input.notes !== undefined) out.notes = trimOrNull(input.notes)
  return out
}

/** Uma pessoa principal por empresa: marcar uma desmarca as outras. */
async function keepSinglePrimary(person: PersonRecord, executor: DbExecutor) {
  if (!person.isPrimary || !person.clientId) return
  await executor
    .update(people)
    .set({ isPrimary: false })
    .where(and(eq(people.clientId, person.clientId), sql`${people.id} <> ${person.id}`))
}

export async function createPerson(input: PersonInput, executor: DbExecutor = db): Promise<PersonRecord> {
  const fields = personFields(input)
  const row = (await executor.insert(people).values({ ...fields, name: fields.name! }).returning())[0]!
  await keepSinglePrimary(row, executor)
  return row
}

export async function updatePerson(id: number, patch: Partial<PersonInput>, executor: DbExecutor = db): Promise<PersonRecord> {
  const row = (await executor.update(people).set({ ...personFields(patch), updatedAt: sql`now_iso()` }).where(eq(people.id, id)).returning())[0]
  if (!row) throw new ComercialError('pessoa não encontrada', 404)
  await keepSinglePrimary(row, executor)
  return row
}

export async function deletePerson(id: number, executor: DbExecutor = db) {
  const removed = await executor.delete(people).where(eq(people.id, id)).returning({ id: people.id })
  if (!removed.length) throw new ComercialError('pessoa não encontrada', 404)
  return { ok: true as const }
}

export async function listPeople(filter: { q?: string; clientId?: number } = {}, executor: DbExecutor = db) {
  const rows = await executor.select().from(people).orderBy(asc(people.name))
  const clientRows = await executor.select({ id: clients.id, name: clients.name }).from(clients)
  const names = new Map(clientRows.map((c) => [c.id, c.name]))
  const lastTouch = await executor
    .select({ personId: touches.personId, on: sql<string>`max(${touches.happenedOn})` })
    .from(touches)
    .where(sql`${touches.personId} is not null`)
    .groupBy(touches.personId)
  const lastBy = new Map(lastTouch.map((r) => [Number(r.personId), String(r.on)]))
  const q = filter.q ? normalizeDescription(filter.q) : ''
  return rows
    .filter((p) => (!filter.clientId || p.clientId === filter.clientId) && (!q || normalizeDescription(`${p.name} ${p.email ?? ''} ${p.role ?? ''}`).includes(q)))
    .map((p) => ({ ...p, clientName: p.clientId ? (names.get(p.clientId) ?? null) : null, lastTouchOn: lastBy.get(p.id) ?? null }))
}

export async function personDetail(id: number, executor: DbExecutor = db) {
  const person = (await executor.select().from(people).where(eq(people.id, id)))[0]
  if (!person) throw new ComercialError('pessoa não encontrada', 404)
  const client = person.clientId ? ((await executor.select({ id: clients.id, name: clients.name }).from(clients).where(eq(clients.id, person.clientId)))[0] ?? null) : null
  const touchRows = await executor.select().from(touches).where(eq(touches.personId, id)).orderBy(desc(touches.happenedOn))
  const dealIds = [...new Set(touchRows.map((t) => t.dealId).filter((d): d is number => d != null))]
  const companyDeals = person.clientId ? await executor.select().from(deals).where(eq(deals.clientId, person.clientId)) : []
  const touchedDeals = dealIds.length ? await executor.select().from(deals).where(inArray(deals.id, dealIds)) : []
  const dealMap = new Map([...companyDeals, ...touchedDeals].map((d) => [d.id, d]))
  const trail = mergeTrail(touchItems(touchRows, new Map([...dealMap.values()].map((d) => [d.id, d.title])), new Map([[person.id, person.name]])))
  return { person, client, deals: [...dealMap.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), trail }
}

/* ------------------------------------------------------------------ *
 * Base (empresas) e ficha da empresa
 * ------------------------------------------------------------------ */

export const BASE_SEGMENTS = ['all', 'lead', 'qualified', 'client', 'recurring', 'no_touch_30', 'no_company'] as const
export type BaseSegment = (typeof BASE_SEGMENTS)[number]

function lifecycleFor(
  client: { id: number; lifecycleManual: LifecycleManual },
  wonBy: Map<number, DealRecord[]>,
  revenueBy: Map<number, LinkedRevenue[]>,
  today: string,
): Lifecycle {
  return companyLifecycle({
    manual: client.lifecycleManual,
    wonDeals: (wonBy.get(client.id) ?? []).map((d) => ({ ...d, closedOn: d.closedOn ?? d.updatedAt.slice(0, 10) })),
    revenueDates: (revenueBy.get(client.id) ?? []).filter((r) => !r.pending).map((r) => r.postedOn),
    today,
  })
}

function groupBy<T>(rows: T[], key: (r: T) => number | null): Map<number, T[]> {
  const map = new Map<number, T[]>()
  for (const r of rows) {
    const k = key(r)
    if (k == null) continue
    const list = map.get(k)
    if (list) list.push(r)
    else map.set(k, [r])
  }
  return map
}

export async function listCompanies(filter: { segment?: BaseSegment; q?: string } = {}, executor: DbExecutor = db) {
  const today = todayIso()
  const year = today.slice(0, 4)
  const rows = await executor.select().from(clients).orderBy(asc(clients.name))
  const dealRows = await executor.select().from(deals)
  const revenue = await linkedRevenue(executor)
  const lastTouch = await executor
    .select({ clientId: touches.clientId, on: sql<string>`max(${touches.happenedOn})` })
    .from(touches)
    .where(sql`${touches.clientId} is not null`)
    .groupBy(touches.clientId)
  const lastBy = new Map(lastTouch.map((r) => [Number(r.clientId), String(r.on)]))
  const dealsBy = groupBy(dealRows, (d) => d.clientId)
  const wonBy = groupBy(
    dealRows.filter((d) => d.stage === 'won'),
    (d) => d.clientId,
  )
  const revenueBy = groupBy(revenue, (r) => r.clientId)

  const all = rows
    .filter((c) => c.status !== 'archived')
    .map((c) => {
      const own = dealsBy.get(c.id) ?? []
      const origin = [...own].sort((a, b) => a.openedOn.localeCompare(b.openedOn)).find((d) => d.origin)?.origin ?? null
      return {
        id: c.id,
        name: c.name,
        segment: c.segment,
        lifecycle: lifecycleFor(c, wonBy, revenueBy, today),
        lifecycleManual: c.lifecycleManual,
        lastTouchOn: lastBy.get(c.id) ?? null,
        openDeals: own.filter((d) => isOpenStage(d.stage)).length,
        revenueYearCents: (revenueBy.get(c.id) ?? []).filter((r) => !r.pending && r.postedOn.startsWith(year)).reduce((s, r) => s + r.amountCents, 0),
        origin,
        originLabel: origin ? ORIGIN_LABEL[origin] : (c.source ?? null),
      }
    })

  const cutoff = addDaysIso(today, -30)
  const segment = filter.segment ?? 'all'
  const q = filter.q ? normalizeDescription(filter.q) : ''
  const companies = all.filter((c) => {
    if (q && !normalizeDescription(`${c.name} ${c.segment ?? ''}`).includes(q)) return false
    switch (segment) {
      case 'lead':
      case 'qualified':
        return c.lifecycle === segment
      case 'client':
        return c.lifecycle === 'client' || c.lifecycle === 'recurring_client'
      case 'recurring':
        return c.lifecycle === 'recurring_client'
      case 'no_touch_30':
        return !c.lastTouchOn || c.lastTouchOn < cutoff
      case 'no_company':
        return false
      default:
        return true
    }
  })
  const orphanDeals = dealRows
    .filter((d) => d.clientId == null)
    .map((d) => ({ id: d.id, title: d.title, stage: d.stage, valueCents: d.valueCents, openedOn: d.openedOn }))

  const counts = Object.fromEntries(BASE_SEGMENTS.map((s) => [s, 0])) as Record<BaseSegment, number>
  for (const c of all) {
    counts.all++
    if (c.lifecycle === 'lead') counts.lead++
    if (c.lifecycle === 'qualified') counts.qualified++
    if (c.lifecycle === 'client' || c.lifecycle === 'recurring_client') counts.client++
    if (c.lifecycle === 'recurring_client') counts.recurring++
    if (!c.lastTouchOn || c.lastTouchOn < cutoff) counts.no_touch_30++
  }
  counts.no_company = orphanDeals.length

  return { companies, orphanDeals: segment === 'no_company' ? orphanDeals : [], counts }
}

/** O que a ficha da empresa acrescenta à ficha de cliente que já existe (`getClient`). */
export async function companyExtras(clientId: number, executor: DbExecutor = db) {
  const today = todayIso()
  const client = (await executor.select().from(clients).where(eq(clients.id, clientId)))[0]
  if (!client) return null
  const companyPeople = await executor.select().from(people).where(eq(people.clientId, clientId)).orderBy(desc(people.isPrimary), asc(people.name))
  const dealRows = await executor.select().from(deals).where(eq(deals.clientId, clientId)).orderBy(desc(deals.updatedAt))
  const revenue = await linkedRevenue(executor, clientId)
  const touchRows = await executor
    .select()
    .from(touches)
    .where(
      or(
        eq(touches.clientId, clientId),
        companyPeople.length ? inArray(touches.personId, companyPeople.map((p) => p.id)) : sql`false`,
        dealRows.length ? inArray(touches.dealId, dealRows.map((d) => d.id)) : sql`false`,
      ),
    )
  const lifecycle = lifecycleFor(
    client,
    groupBy(
      dealRows.filter((d) => d.stage === 'won'),
      (d) => d.clientId,
    ),
    groupBy(revenue, (r) => r.clientId),
    today,
  )
  const trail = mergeTrail([
    ...touchItems(touchRows, new Map(dealRows.map((d) => [d.id, d.title])), new Map(companyPeople.map((p) => [p.id, p.name]))),
    ...(await dealEventItems(dealRows, executor)),
    ...revenueItems(revenue),
  ])
  return {
    lifecycle,
    lifecycleManual: client.lifecycleManual,
    /** o seletor Lead/Qualificado só vale sem histórico */
    lifecycleEditable: lifecycle === 'lead' || lifecycle === 'qualified',
    people: companyPeople,
    deals: dealRows,
    trail,
  }
}

export async function setLifecycleManual(clientId: number, value: LifecycleManual, executor: DbExecutor = db) {
  const row = (await executor.update(clients).set({ lifecycleManual: value, updatedAt: sql`now_iso()` }).where(eq(clients.id, clientId)).returning())[0]
  if (!row) throw new ComercialError('empresa não encontrada', 404)
  return row
}

/* ------------------------------------------------------------------ *
 * Painel: as leituras do antigo painel de negócios, agora sobre `deals`
 * ------------------------------------------------------------------ */

export async function comercialAnalytics(executor: DbExecutor = db) {
  const all = await executor.select().from(deals)
  const year = todayIso().slice(0, 4)
  const won = all.filter((d) => d.stage === 'won')
  const lost = all.filter((d) => d.stage === 'lost')
  const decided = won.length + lost.length
  const wonYear = won.filter((d) => (d.closedOn ?? '').startsWith(year))
  const cycles = won.map((d) => daysBetweenIso(d.openedOn, d.closedOn ?? d.openedOn))
  const reasons = new Map<string, number>()
  for (const d of lost) {
    const r = (d.lostReason ?? 'sem motivo').trim()
    reasons.set(r, (reasons.get(r) ?? 0) + 1)
  }
  const origins = new Map<string, { opened: number; won: number }>()
  for (const d of all) {
    const k = d.origin ?? 'none'
    const o = origins.get(k) ?? { opened: 0, won: 0 }
    o.opened++
    if (d.stage === 'won') o.won++
    origins.set(k, o)
  }
  return {
    winRateBps: decided > 0 ? Math.round((won.length / decided) * 10_000) : null,
    decidedCount: decided,
    wonYearCents: wonYear.reduce((s, d) => s + (d.valueCents ?? 0), 0),
    wonYearCount: wonYear.length,
    averageCycleDays: cycles.length ? Math.round(cycles.reduce((a, b) => a + b, 0) / cycles.length) : null,
    lostReasons: [...reasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    byOrigin: [...origins.entries()].map(([origin, v]) => ({
      origin,
      label: origin === 'none' ? 'Sem origem' : ORIGIN_LABEL[origin as DealOrigin],
      ...v,
    })),
    assumptions: {
      taxa: 'ganhos ÷ (ganhos + perdidos), por negócio',
      ganhoNoAno: 'valor dos negócios ganhos com fechamento no ano corrente',
      ciclo: 'média de dias entre abrir e ganhar',
    },
  }
}
