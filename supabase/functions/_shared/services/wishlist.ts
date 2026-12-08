import { and, desc, eq, sql } from 'drizzle-orm'
import { db, type DbExecutor } from '../db/client.ts'
import { accounts, transactions, wishlistItems } from '../db/schema.ts'
import { todayIso } from '../core/dates.ts'
import { rankLinkCandidates } from '../core/grocery.ts'
import { compareWishes, wishLinkWindow, type WishlistPriority, type WishlistScope, type WishlistStatus } from '../core/wishlist.ts'

/**
 * Lista de desejos em Compras (docs/specs/lista-de-desejos): compras
 * planejadas, pessoais ou para a casa, com preço estimado e mês-alvo.
 *
 * Como a compra de mercado, o desejo nunca cria lançamento: ao marcar como
 * comprado grava o valor pago e a data, e pode apontar para o lançamento real
 * (`transaction_id`). O resumo do Painel é conta pura no navegador
 * (shared/wishlist.ts#wishlistSummary) sobre esta lista.
 *
 * Edge: leituras em sequência, nunca `Promise.all`.
 */

export class WishlistError extends Error {
  constructor(
    readonly status: 404 | 409 | 422,
    message: string,
  ) {
    super(message)
  }
}

export type WishItem = {
  id: number
  name: string
  scope: WishlistScope
  priority: WishlistPriority
  estimatedCents: number | null
  targetMonth: string | null
  url: string | null
  notes: string | null
  status: WishlistStatus
  boughtOn: string | null
  paidCents: number | null
  transactionId: number | null
  /** o lançamento vinculado, para a tela mostrar o que foi cobrado */
  transaction: { postedOn: string; description: string; amountCents: number; accountName: string | null } | null
  createdAt: string
}

const clean = (value: string | null | undefined) => {
  if (value === undefined) return undefined
  const trimmed = value?.trim().replace(/\s+/g, ' ') ?? ''
  return trimmed === '' ? null : trimmed
}

async function loadWishes(where: ReturnType<typeof eq> | undefined, executor: DbExecutor): Promise<WishItem[]> {
  const rows = await executor
    .select({
      item: wishlistItems,
      postedOn: transactions.postedOn,
      description: transactions.description,
      amountCents: transactions.amountCents,
      accountName: accounts.name,
    })
    .from(wishlistItems)
    .leftJoin(transactions, eq(transactions.id, wishlistItems.transactionId))
    .leftJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(where)
    .orderBy(desc(wishlistItems.createdAt), desc(wishlistItems.id))
  return rows.map(({ item, postedOn, description, amountCents, accountName }) => ({
    id: item.id,
    name: item.name,
    scope: item.scope,
    priority: item.priority,
    estimatedCents: item.estimatedCents,
    targetMonth: item.targetMonth,
    url: item.url,
    notes: item.notes,
    status: item.status,
    boughtOn: item.boughtOn,
    paidCents: item.paidCents,
    transactionId: item.transactionId,
    transaction:
      item.transactionId !== null && postedOn !== null && amountCents !== null
        ? { postedOn, description: description ?? '', amountCents, accountName }
        : null,
    createdAt: item.createdAt,
  }))
}

/**
 * Todos os desejos: em aberto na ordem de compra (mês mais perto, prioridade,
 * nome), depois os comprados do mais recente ao mais antigo.
 */
export async function listWishes(executor: DbExecutor = db): Promise<WishItem[]> {
  const all = await loadWishes(undefined, executor)
  const open = all.filter((w) => w.status === 'wanted').sort(compareWishes)
  const bought = all
    .filter((w) => w.status === 'bought')
    .sort((a, b) => (b.boughtOn ?? '').localeCompare(a.boughtOn ?? '') || b.id - a.id)
  return [...open, ...bought]
}

export async function getWish(id: number, executor: DbExecutor = db): Promise<WishItem> {
  const [wish] = await loadWishes(eq(wishlistItems.id, id), executor)
  if (!wish) throw new WishlistError(404, 'Desejo não encontrado.')
  return wish
}

export type WishInput = {
  name: string
  scope: WishlistScope
  priority?: WishlistPriority
  estimatedCents?: number | null
  targetMonth?: string | null
  url?: string | null
  notes?: string | null
}

export async function createWish(input: WishInput, executor: DbExecutor = db): Promise<WishItem> {
  const name = clean(input.name)
  if (!name) throw new WishlistError(422, 'Dê um nome ao desejo.')
  const [row] = await executor
    .insert(wishlistItems)
    .values({
      name,
      scope: input.scope,
      priority: input.priority ?? 'media',
      estimatedCents: input.estimatedCents ?? null,
      targetMonth: input.targetMonth ?? null,
      url: clean(input.url) ?? null,
      notes: clean(input.notes) ?? null,
    })
    .returning({ id: wishlistItems.id })
  if (!row) throw new Error('insert de wishlist_items não devolveu linha')
  return getWish(row.id, executor)
}

export type WishPatch = Partial<WishInput> & { paidCents?: number; boughtOn?: string }

/** Edita os dados do desejo. Valor pago e data só mudam num desejo já comprado. */
export async function updateWish(id: number, patch: WishPatch, executor: DbExecutor = db): Promise<WishItem> {
  const current = await getWish(id, executor)
  const set: Partial<typeof wishlistItems.$inferInsert> = {}
  if (patch.name !== undefined) {
    const name = clean(patch.name)
    if (!name) throw new WishlistError(422, 'Dê um nome ao desejo.')
    set.name = name
  }
  if (patch.scope !== undefined) set.scope = patch.scope
  if (patch.priority !== undefined) set.priority = patch.priority
  if (patch.estimatedCents !== undefined) set.estimatedCents = patch.estimatedCents
  if (patch.targetMonth !== undefined) set.targetMonth = patch.targetMonth
  if (patch.url !== undefined) set.url = clean(patch.url) ?? null
  if (patch.notes !== undefined) set.notes = clean(patch.notes) ?? null
  if (patch.paidCents !== undefined || patch.boughtOn !== undefined) {
    if (current.status !== 'bought') throw new WishlistError(409, 'Valor pago e data só existem depois de marcar como comprado.')
    if (patch.paidCents !== undefined) set.paidCents = patch.paidCents
    if (patch.boughtOn !== undefined) set.boughtOn = patch.boughtOn
  }
  if (Object.keys(set).length > 0) await executor.update(wishlistItems).set(set).where(eq(wishlistItems.id, id))
  return getWish(id, executor)
}

export async function deleteWish(id: number, executor: DbExecutor = db) {
  await getWish(id, executor)
  await executor.delete(wishlistItems).where(eq(wishlistItems.id, id))
  return { deleted: true }
}

/** Marca como comprado: valor pago (padrão: a estimativa) e data (padrão: hoje). */
export async function buyWish(id: number, input: { paidCents?: number; boughtOn?: string }, executor: DbExecutor = db): Promise<WishItem> {
  const current = await getWish(id, executor)
  if (current.status === 'bought') throw new WishlistError(409, 'Este desejo já está marcado como comprado.')
  const paidCents = input.paidCents ?? current.estimatedCents
  if (paidCents === null || paidCents === undefined) throw new WishlistError(422, 'Digite quanto pagou.')
  await executor
    .update(wishlistItems)
    .set({ status: 'bought', paidCents, boughtOn: input.boughtOn ?? todayIso() })
    .where(eq(wishlistItems.id, id))
  return getWish(id, executor)
}

/** Volta para a lista: apaga valor pago, data e vínculo. */
export async function reopenWish(id: number, executor: DbExecutor = db): Promise<WishItem> {
  const current = await getWish(id, executor)
  if (current.status !== 'bought') return current
  await executor
    .update(wishlistItems)
    .set({ status: 'wanted', paidCents: null, boughtOn: null, transactionId: null })
    .where(eq(wishlistItems.id, id))
  return getWish(id, executor)
}

export type WishLinkCandidate = {
  id: number
  postedOn: string
  description: string
  amountCents: number
  accountName: string | null
  differenceCents: number
}

/**
 * Saídas de 3 dias antes a 7 depois da compra, ainda sem desejo vinculado, do
 * valor mais perto do pago ao mais longe. Sem filtro de categoria: um desejo
 * pode ser de qualquer coisa. No máximo 20.
 */
export async function wishLinkCandidates(id: number, executor: DbExecutor = db): Promise<WishLinkCandidate[]> {
  const wish = await getWish(id, executor)
  if (wish.status !== 'bought' || !wish.boughtOn || wish.paidCents === null) {
    throw new WishlistError(409, 'Marque como comprado antes de vincular.')
  }
  const { from, to } = wishLinkWindow(wish.boughtOn)
  const rows = await executor
    .select({
      id: transactions.id,
      postedOn: transactions.postedOn,
      description: transactions.description,
      amountCents: transactions.amountCents,
      accountName: accounts.name,
    })
    .from(transactions)
    .leftJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(
      and(
        sql`${transactions.postedOn} between ${from} and ${to}`,
        sql`${transactions.amountCents} < 0`,
        eq(transactions.ignored, false),
        sql`not exists (select 1 from wishlist_items w where w.transaction_id = ${transactions.id} and w.id <> ${id})`,
      ),
    )
  return rankLinkCandidates(rows, { realCents: wish.paidCents, purchasedOn: wish.boughtOn }).slice(0, 20)
}

export async function linkWish(id: number, transactionId: number, executor: DbExecutor = db): Promise<WishItem> {
  const wish = await getWish(id, executor)
  if (wish.status !== 'bought') throw new WishlistError(409, 'Marque como comprado antes de vincular.')
  const [txn] = await executor.select({ id: transactions.id }).from(transactions).where(eq(transactions.id, transactionId))
  if (!txn) throw new WishlistError(404, 'Lançamento não encontrado.')
  const [other] = await executor
    .select({ id: wishlistItems.id })
    .from(wishlistItems)
    .where(and(eq(wishlistItems.transactionId, transactionId), sql`${wishlistItems.id} <> ${id}`))
  if (other) throw new WishlistError(409, 'Esse lançamento já está vinculado a outro desejo.')
  await executor.update(wishlistItems).set({ transactionId }).where(eq(wishlistItems.id, id))
  return getWish(id, executor)
}

export async function unlinkWish(id: number, executor: DbExecutor = db): Promise<WishItem> {
  await getWish(id, executor)
  await executor.update(wishlistItems).set({ transactionId: null }).where(eq(wishlistItems.id, id))
  return getWish(id, executor)
}
