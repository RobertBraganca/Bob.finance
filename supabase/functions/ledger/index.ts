import '@supabase/functions-js/edge-runtime.d.ts'
import { runInRequestScope } from '../_shared/core/requestCache.ts'
import { Buffer } from 'node:buffer'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { z, ZodError } from 'zod'
import { eq, sql } from 'drizzle-orm'
import { requireAdmin } from '../_shared/auth.ts'
import { db, schema } from '../_shared/db/client.ts'
import { profileConfigSchema, validateProfileShape } from '../_shared/csv/profile.ts'
import * as categoriesService from '../_shared/services/categories.ts'
import * as categorization from '../_shared/services/categorization.ts'
import * as importsService from '../_shared/services/imports.ts'
import * as bankConnections from '../_shared/services/bankConnections.ts'
import { writeMonthlySnapshot } from '../_shared/services/financialHealth.ts'
import * as cardSync from '../_shared/services/cardSync.ts'
import * as txnService from '../_shared/services/transactions.ts'
import * as budgetService from '../_shared/services/budget.ts'
import * as grocery from '../_shared/services/grocery.ts'
import { GROCERY_SECTION_KEYS, type GrocerySection } from '../_shared/core/grocery.ts'
import * as wishlist from '../_shared/services/wishlist.ts'
import { WISHLIST_PRIORITY_KEYS, WISHLIST_SCOPE_KEYS, type WishlistPriority, type WishlistScope } from '../_shared/core/wishlist.ts'
import { friendlyErrorMessage } from '../_shared/core/errors.ts'

/**
 * Porta de server/src/routes/ledger.ts (Fastify) para Hono/Deno.Serve —
 * mesma lógica de negócio, casca HTTP trocada. Ver decisions/0026.
 * Mesmo prefixo novo (`/ledger`) que insights.ts ganhou (`/insights`): as
 * rotas aqui não tinham prefixo próprio no Fastify.
 */

const { accounts, parserProfiles, transactions } = schema
const idParam = z.object({ id: z.coerce.number().int().positive() })

const app = new Hono().basePath('/ledger')
app.use('*', cors({ origin: '*' }))
// Um escopo de cache por requisição (core/requestCache): as telas leem as mesmas
// funções caras várias vezes, e aqui cada uma roda uma vez por requisição.
app.use('*', (_c, next) => runInRequestScope(next))
/**
 * A rotina diária de Open Finance (pg_cron, decisions/0039) não tem sessão de
 * usuário: entra só nesta rota e só com o segredo `BANK_SYNC_CRON_SECRET`.
 * Qualquer outra rota, ou esta sem o segredo certo, continua exigindo o
 * usuário admin.
 */
const CRON_PATH = '/ledger/cron/bank-sync'
function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
app.use('*', async (c, next) => {
  const secret = Deno.env.get('BANK_SYNC_CRON_SECRET')
  const given = c.req.header('x-cron-secret')
  if (c.req.path === CRON_PATH && secret && given && sameSecret(given, secret)) return next()
  return requireAdmin(c, next)
})

app.onError((error, c) => {
  if (error instanceof ZodError) return c.json({ error: 'dados inválidos', issues: error.issues }, 400)
  if (error instanceof grocery.GroceryError) return c.json({ error: error.message }, error.status)
  if (error instanceof wishlist.WishlistError) return c.json({ error: error.message }, error.status)
  console.error(error)
  return c.json({ error: friendlyErrorMessage(error) }, 500)
})

/* ---------------------------------------------------------------- *
 * Accounts
 * ---------------------------------------------------------------- */
app.get('/accounts', async (c) =>
  c.json({ accounts: await db.select().from(accounts).where(eq(accounts.archived, false)) }),
)

app.post('/accounts', async (c) => {
  const body = z
    .object({
      name: z.string().min(1),
      institution: z.string().min(1),
      kind: z.string().default('checking'),
      openingBalanceCents: z.number().int().default(0),
    })
    .parse(await c.req.json())
  const [row] = await db
    .insert(accounts)
    .values({ ...body, kind: body.kind as (typeof accounts.$inferInsert)['kind'] })
    .returning()
  return c.json(row)
})

app.patch('/accounts/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())
  const body = z
    .object({
      name: z.string().min(1).optional(),
      institution: z.string().min(1).optional(),
      kind: z.string().optional(),
      openingBalanceCents: z.number().int().optional(),
      archived: z.boolean().optional(),
    })
    .parse(await c.req.json())
  const [row] = await db
    .update(accounts)
    .set({ ...body, kind: body.kind as (typeof accounts.$inferInsert)['kind'] | undefined })
    .where(eq(accounts.id, id))
    .returning()
  return c.json(row ?? null)
})

app.delete('/accounts/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())

  const used =
    (await db.select({ n: sql<number>`count(*)` }).from(transactions).where(eq(transactions.accountId, id)))[0]?.n ??
    0
  const referencedByProfile =
    (
      await db
        .select({ n: sql<number>`count(*)` })
        .from(parserProfiles)
        .where(eq(parserProfiles.defaultAccountId, id))
    )[0]?.n ?? 0

  if (used > 0 || referencedByProfile > 0) {
    await db.update(accounts).set({ archived: true }).where(eq(accounts.id, id))
    return c.json({ archived: true, deleted: false, affected: used })
  }

  const account = (await db.select().from(accounts).where(eq(accounts.id, id)))[0]
  if (!account) return c.json({ error: 'conta não encontrada' }, 404)

  await db.delete(accounts).where(eq(accounts.id, id))
  return c.json({ archived: false, deleted: true, affected: 0 })
})

/* ---------------------------------------------------------------- *
 * Parser profiles
 * ---------------------------------------------------------------- */
app.get('/profiles', async (c) => c.json({ profiles: await importsService.listProfiles() }))

app.post('/profiles', async (c) => {
  const config = profileConfigSchema.parse(await c.req.json())
  const problems = validateProfileShape(config)
  if (problems.length > 0) return c.json({ error: 'perfil inválido', problems }, 400)
  const [row] = await db
    .insert(parserProfiles)
    .values(config as typeof parserProfiles.$inferInsert)
    .returning()
  return c.json(row)
})

app.patch('/profiles/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())
  const current = await importsService.getProfile(id)
  if (!current) return c.json({ error: 'perfil não encontrado' }, 404)
  const merged = profileConfigSchema.parse({ ...current, ...(await c.req.json()) })
  const problems = validateProfileShape(merged)
  if (problems.length > 0) return c.json({ error: 'perfil inválido', problems }, 400)
  const [row] = await db
    .update(parserProfiles)
    .set(merged as typeof parserProfiles.$inferInsert)
    .where(eq(parserProfiles.id, id))
    .returning()
  return c.json(row)
})

app.delete('/profiles/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())
  return c.json({ removed: (await db.delete(parserProfiles).where(eq(parserProfiles.id, id))).count })
})

/* ---------------------------------------------------------------- *
 * Import: detect -> stage -> review -> commit
 * ---------------------------------------------------------------- */
app.post('/imports/detect', async (c) => {
  const body = z.object({ filename: z.string(), contentBase64: z.string() }).parse(await c.req.json())
  const buffer = Buffer.from(body.contentBase64, 'base64')
  if (buffer.length === 0) return c.json({ error: 'arquivo vazio' }, 400)
  return c.json({ filename: body.filename, ...(await importsService.detect(buffer)) })
})

app.post('/imports/stage', async (c) => {
  const body = z
    .object({
      filename: z.string(),
      contentBase64: z.string(),
      profileId: z.number().int().positive(),
      accountId: z.number().int().positive(),
    })
    .parse(await c.req.json())
  const buffer = Buffer.from(body.contentBase64, 'base64')
  if (buffer.length === 0) return c.json({ error: 'arquivo vazio' }, 400)
  try {
    return c.json(
      await importsService.stageImport({
        buffer,
        filename: body.filename,
        profileId: body.profileId,
        accountId: body.accountId,
      }),
    )
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400)
  }
})

/* ---------------------------------------------------------------- *
 * Open Finance (Meu Pluggy) — decisions/0038. Mesmas rotas de
 * server/src/routes/ledger.ts: só produzem lotes revisáveis.
 * ---------------------------------------------------------------- */
const asBadRequest = (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) })

app.get('/bank-connections', async (c) =>
  c.json({
    connections: await bankConnections.listConnections(),
    pendingBatches: await bankConnections.pendingBatches(),
  }),
)

app.get('/bank-connections/discover', async (c) => {
  const { itemId } = z.object({ itemId: z.string().uuid() }).parse(c.req.query())
  try {
    return c.json({ accounts: await bankConnections.discover(itemId) })
  } catch (error) {
    return c.json(asBadRequest(error), 400)
  }
})

app.post('/bank-connections', async (c) => {
  const body = z
    .object({
      accountId: z.number().int().positive(),
      providerItemId: z.string().uuid(),
      providerAccountId: z.string().uuid(),
    })
    .parse(await c.req.json())
  try {
    return c.json(await bankConnections.createConnection(body))
  } catch (error) {
    return c.json(asBadRequest(error), 400)
  }
})

app.delete('/bank-connections/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())
  return c.json(await bankConnections.deleteConnection(id))
})

app.post('/bank-connections/:id/sync', async (c) => {
  const { id } = idParam.parse(c.req.param())
  try {
    return c.json(await bankConnections.syncConnection(id))
  } catch (error) {
    return c.json(asBadRequest(error), 400)
  }
})

app.post('/bank-connections/sync-all', async (c) => c.json(await bankConnections.syncAll()))

/* Resumo dos cartões pelo Meu Pluggy (specs/card-summary-sync). */
app.get('/card-connections', async (c) => c.json({ connections: await cardSync.listCardConnections() }))

app.post('/card-connections', async (c) => {
  const body = z
    .object({
      creditCardId: z.number().int().positive(),
      providerItemId: z.string().uuid(),
      providerAccountId: z.string().uuid(),
    })
    .parse(await c.req.json())
  try {
    return c.json(await cardSync.createCardConnection(body))
  } catch (error) {
    return c.json(asBadRequest(error), 400)
  }
})

app.delete('/card-connections/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())
  return c.json(await cardSync.deleteCardConnection(id))
})

app.post('/card-connections/:id/sync', async (c) => {
  const { id } = idParam.parse(c.req.param())
  try {
    return c.json(await cardSync.syncCard(id))
  } catch (error) {
    return c.json(asBadRequest(error), 400)
  }
})

// Passa a importar as compras do cartão (decisions/0048) e já traz o que a Pluggy tem.
app.post('/card-connections/:id/purchases', async (c) => {
  const { id } = idParam.parse(c.req.param())
  try {
    const conn = await bankConnections.enableCardPurchases({ cardConnectionId: id })
    return c.json({ connection: conn, sync: await bankConnections.syncConnection(conn.id) })
  } catch (error) {
    return c.json(asBadRequest(error), 400)
  }
})

app.post('/cron/bank-sync', async (c) => {
  const sync = await bankConnections.syncAll()
  // Depois da sincronização, a foto do mês (decisions/0045); falhar aqui não desfaz a sincronização.
  const snapshot = await writeMonthlySnapshot().catch((error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }))
  return c.json({ ...sync, snapshot })
})

app.get('/imports', async (c) => c.json({ batches: await importsService.listBatches() }))

app.get('/imports/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())
  const batch = await importsService.getBatch(id)
  if (!batch) return c.json({ error: 'lote não encontrado' }, 404)
  return c.json(batch)
})

app.patch('/imports/:id/rows', async (c) => {
  const { id } = idParam.parse(c.req.param())
  const body = z
    .object({
      patches: z.array(
        z.object({
          id: z.number().int().positive(),
          categoryId: z.number().int().positive().nullable().optional(),
          include: z.boolean().optional(),
          replaceManualMatch: z.boolean().optional(),
          settlePayoff: z.boolean().optional(),
        }),
      ),
    })
    .parse(await c.req.json())
  const result = await importsService.patchStagedRows(id, body.patches)
  if (!result) return c.json({ error: 'lote não encontrado' }, 404)
  return c.json(result)
})

app.post('/imports/:id/commit', async (c) => {
  const { id } = idParam.parse(c.req.param())
  try {
    return c.json(await importsService.commitImport(id))
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400)
  }
})

app.post('/imports/:id/discard', async (c) => {
  const { id } = idParam.parse(c.req.param())
  return c.json(await importsService.discardImport(id))
})

app.post('/imports/:id/revert', async (c) => {
  const { id } = idParam.parse(c.req.param())
  return c.json(await importsService.revertBatch(id))
})

/* ---------------------------------------------------------------- *
 * Categories, rules, learned memory
 * ---------------------------------------------------------------- */
app.get('/categories', async (c) => {
  const [tree, options] = await Promise.all([categoriesService.categoryTree(), categoriesService.categoryOptions()])
  return c.json({ tree, options })
})

app.post('/categories', async (c) => {
  const body = z
    .object({
      name: z.string().min(1),
      parentId: z.number().int().positive().nullable().optional(),
      kind: z.enum(['income', 'expense', 'transfer', 'investment']).optional(),
      color: z.string().optional(),
      icon: z.string().optional(),
      dreGroup: z.enum(['deduction', 'cost', 'financial', 'tax']).nullable().optional(),
      irpfGroup: z.enum(['health', 'education', 'pension', 'alimony', 'none']).nullable().optional(),
    })
    .parse(await c.req.json())
  try {
    return c.json(await categoriesService.createCategory(body))
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400)
  }
})

app.patch('/categories/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())
  const body = z
    .object({
      name: z.string().min(1).optional(),
      color: z.string().optional(),
      icon: z.string().optional(),
      kind: z.enum(['income', 'expense', 'transfer', 'investment']).optional(),
      dreGroup: z.enum(['deduction', 'cost', 'financial', 'tax']).nullable().optional(),
      irpfGroup: z.enum(['health', 'education', 'pension', 'alimony', 'none']).nullable().optional(),
      sortOrder: z.number().int().optional(),
    })
    .parse(await c.req.json())
  try {
    return c.json(await categoriesService.updateCategory(id, body))
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400)
  }
})

app.delete('/categories/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())
  const query = z.object({ reassignTo: z.coerce.number().int().positive().nullable().optional() }).parse(c.req.query())
  return c.json(
    await categoriesService.removeCategory(id, query.reassignTo === undefined ? {} : { reassignTo: query.reassignTo }),
  )
})

app.get('/rules', async (c) => {
  const [rules, memory] = await Promise.all([categoriesService.listRules(), categoriesService.listMemory()])
  return c.json({ rules, memory })
})

app.post('/rules', async (c) => {
  const body = z
    .object({
      categoryId: z.number().int().positive(),
      pattern: z.string().min(1),
      field: z.enum(['description', 'raw_category']).optional(),
      matchType: z.enum(['contains', 'starts_with', 'equals', 'regex']).optional(),
      direction: z.enum(['any', 'in', 'out']).optional(),
      priority: z.number().int().min(1).max(999).optional(),
      amountMinCents: z.number().int().nullable().optional(),
      amountMaxCents: z.number().int().nullable().optional(),
      accountId: z.number().int().positive().nullable().optional(),
    })
    .parse(await c.req.json())
  return c.json(await categoriesService.createRule(body))
})

app.patch('/rules/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())
  const body = z
    .object({
      categoryId: z.number().int().positive().optional(),
      pattern: z.string().min(1).optional(),
      matchType: z.enum(['contains', 'starts_with', 'equals', 'regex']).optional(),
      direction: z.enum(['any', 'in', 'out']).optional(),
      priority: z.number().int().min(1).max(999).optional(),
      active: z.boolean().optional(),
    })
    .parse(await c.req.json())
  return c.json(await categoriesService.updateRule(id, body))
})

app.delete('/rules/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())
  return c.json(await categoriesService.deleteRule(id))
})

app.delete('/rules/memory/:signature', async (c) => {
  const { signature } = z.object({ signature: z.string().min(1) }).parse(c.req.param())
  return c.json(await categoriesService.forgetMemory(decodeURIComponent(signature)))
})

app.post('/rules/recategorize', async (c) => {
  let raw: unknown = {}
  try {
    raw = await c.req.json()
  } catch {
    // corpo vazio é válido — ambos os campos são opcionais
  }
  const body = z
    .object({
      onlyUncategorized: z.boolean().default(true),
      ids: z.array(z.number().int().positive()).optional(),
    })
    .parse(raw)
  return c.json(await categorization.recategorize(body))
})

/* ---------------------------------------------------------------- *
 * Transactions
 * ---------------------------------------------------------------- */
app.get('/transactions', async (c) => {
  const query = z
    .object({
      from: z.string().optional(),
      to: z.string().optional(),
      accountId: z.coerce.number().int().positive().optional(),
      categoryId: z.coerce.number().int().positive().optional(),
      parentCategoryId: z.coerce.number().int().positive().optional(),
      direction: z.enum(['in', 'out']).optional(),
      categoryKind: z.enum(['income', 'expense', 'transfer', 'investment']).optional(),
      uncategorized: z.coerce.boolean().optional(),
      needsReview: z.coerce.boolean().optional(),
      search: z.string().optional(),
      source: z.string().optional(),
      includeHidden: z.coerce.boolean().optional(),
      sort: z.enum(['date_desc', 'date_asc', 'amount_desc', 'amount_asc']).optional(),
      limit: z.coerce.number().int().min(1).max(2000).optional(),
      offset: z.coerce.number().int().min(0).optional(),
      /** id de um grupo do orçamento, ou `none` para "Sem grupo" */
      budgetGroup: z.union([z.literal('none'), z.coerce.number().int().positive()]).optional(),
    })
    .parse(c.req.query())
  const { budgetGroup, ...filter } = query
  const scope = budgetGroup === undefined ? null : await budgetService.groupTransactionScope(budgetGroup)
  return c.json(await txnService.listTransactions(scope ? { ...filter, categoryIdIn: scope.categoryIds, accountIdIn: scope.accountIds } : filter))
})

// "Entradas automáticas": marca como conferidas as dadas, ou todas.
app.post('/transactions/mark-reviewed', async (c) => {
  const body = z.object({ ids: z.array(z.number().int().positive()).optional() }).parse(await c.req.json().catch(() => ({})))
  return c.json(await txnService.markReviewed(body.ids))
})

app.post('/transactions', async (c) => {
  const body = z
    .object({
      accountId: z.number().int().positive(),
      postedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      description: z.string().min(1),
      amountCents: z.number().int(),
      categoryId: z.number().int().positive().nullable().optional(),
      notes: z.string().nullable().optional(),
      source: z.enum(['manual', 'daily', 'adjustment']).optional(),
    })
    .parse(await c.req.json())
  return c.json(await txnService.createTransaction(body))
})

app.patch('/transactions/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())
  const body = z
    .object({
      postedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      description: z.string().min(1).optional(),
      amountCents: z.number().int().optional(),
      accountId: z.number().int().positive().optional(),
      notes: z.string().nullable().optional(),
      ignored: z.boolean().optional(),
      scope: z.enum(['only', 'this_and_future', 'all']).optional(),
    })
    .parse(await c.req.json())
  const { scope, ...patch } = body
  return c.json(await txnService.updateTransaction(id, patch, scope))
})

app.post('/transactions/categorize', async (c) => {
  const body = z
    .object({
      ids: z.array(z.number().int().positive()).min(1),
      categoryId: z.number().int().positive().nullable(),
      learn: z.boolean().default(true),
      saveAsRule: z.boolean().default(false),
    })
    .parse(await c.req.json())
  return c.json(await txnService.setCategory(body.ids, body.categoryId, { learn: body.learn, saveAsRule: body.saveAsRule }))
})

app.post('/transactions/hide', async (c) => {
  const body = z
    .object({
      ids: z.array(z.number().int().positive()).min(1),
      hidden: z.boolean(),
    })
    .parse(await c.req.json())
  return c.json(await txnService.setHidden(body.ids, body.hidden))
})

app.post('/transactions/credit-card', async (c) => {
  const body = z
    .object({
      ids: z.array(z.number().int().positive()).min(1),
      creditCardId: z.number().int().positive().nullable(),
    })
    .parse(await c.req.json())
  return c.json(await txnService.setCreditCard(body.ids, body.creditCardId))
})

app.post('/transactions/delete', async (c) => {
  const body = z
    .object({
      ids: z.array(z.number().int().positive()).min(1),
      scope: z.enum(['only', 'this_and_future', 'all']).default('only'),
    })
    .parse(await c.req.json())
  return c.json(await txnService.deleteTransactions(body.ids, body.scope))
})

/* ---------------------------------------------------------------- *
 * Lista de compras / Mercado (docs/specs/lista-de-compras). Mesmas
 * rotas de server/src/routes/grocery.ts; orçamento e análise ficam na
 * `insights` (/grocery-insights), que passa pelo cache de resposta.
 * ---------------------------------------------------------------- */
const groceryUnit = z.enum(['un', 'kg', 'L'])
const grocerySection = z.enum(GROCERY_SECTION_KEYS as [GrocerySection, ...GrocerySection[]])
const groceryQty = z.number().positive().max(100_000)
const groceryIsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const groceryItemParams = z.object({ id: z.coerce.number().int().positive(), productId: z.coerce.number().int().positive() })

app.get('/grocery/products', async (c) => {
  const { archived } = z.object({ archived: z.enum(['true', 'false']).optional() }).parse(c.req.query())
  return c.json({ products: await grocery.listProducts(archived === undefined ? {} : { archived: archived === 'true' }) })
})
app.post('/grocery/products', async (c) => {
  const body = z.object({ name: z.string().trim().min(1).max(120), unit: groceryUnit, section: grocerySection.optional(), defaultQty: groceryQty.optional() }).parse(await c.req.json())
  return c.json(await grocery.createProduct(body))
})
app.patch('/grocery/products/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())
  const body = z
    .object({
      name: z.string().trim().min(1).max(120).optional(),
      unit: groceryUnit.optional(),
      section: grocerySection.optional(),
      defaultQty: groceryQty.optional(),
      archived: z.boolean().optional(),
    })
    .parse(await c.req.json())
  return c.json(await grocery.updateProduct(id, body))
})

app.get('/grocery/trips/active', async (c) => c.json({ trip: await grocery.getActiveTrip() }))
app.get('/grocery/trips', async (c) => {
  const { year } = z.object({ year: z.string().regex(/^\d{4}$/).optional() }).parse(c.req.query())
  return c.json({ trips: await grocery.listTrips(year ? { year } : {}) })
})
app.post('/grocery/trips', async (c) => {
  const raw = await c.req.json().catch(() => ({}))
  const body = z.object({ from: z.enum(['empty', 'last']).default('empty') }).parse(raw ?? {})
  return c.json(await grocery.createTrip(body))
})
app.get('/grocery/trips/:id', async (c) => c.json(await grocery.getTrip(idParam.parse(c.req.param()).id)))
app.patch('/grocery/trips/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())
  return c.json(await grocery.updateTrip(id, z.object({ purchasedOn: groceryIsoDate }).parse(await c.req.json())))
})
app.delete('/grocery/trips/:id', async (c) => c.json(await grocery.deleteTrip(idParam.parse(c.req.param()).id)))
app.put('/grocery/trips/:id/items/:productId', async (c) => {
  const { id, productId } = groceryItemParams.parse(c.req.param())
  const body = z
    .object({
      plannedQty: groceryQty,
      qty: groceryQty.nullable(),
      unitPriceCents: z.number().int().min(0).max(100_000_000).nullable(),
      checked: z.boolean(),
      clientRev: z.number().int().min(0),
    })
    .parse(await c.req.json())
  return c.json(await grocery.putItem(id, productId, body))
})
app.delete('/grocery/trips/:id/items/:productId', async (c) => {
  const { id, productId } = groceryItemParams.parse(c.req.param())
  return c.json(await grocery.deleteItem(id, productId))
})
app.post('/grocery/trips/:id/status', async (c) => {
  const { id } = idParam.parse(c.req.param())
  const body = z.object({ status: z.enum(['shopping', 'done']), purchasedOn: groceryIsoDate.optional() }).parse(await c.req.json())
  return c.json(await grocery.setTripStatus(id, body))
})
app.get('/grocery/trips/:id/link-candidates', async (c) =>
  c.json({ candidates: await grocery.linkCandidates(idParam.parse(c.req.param()).id) }),
)
app.post('/grocery/trips/:id/link', async (c) => {
  const { id } = idParam.parse(c.req.param())
  const { transactionId } = z.object({ transactionId: z.number().int().positive() }).parse(await c.req.json())
  return c.json(await grocery.linkTrip(id, transactionId))
})
app.delete('/grocery/trips/:id/link', async (c) => c.json(await grocery.unlinkTrip(idParam.parse(c.req.param()).id)))

app.get('/grocery/settings', async (c) => c.json(await grocery.getSettings()))
app.put('/grocery/settings', async (c) => {
  const body = z.object({ categoryId: z.number().int().positive().nullable() }).parse(await c.req.json())
  return c.json(await grocery.setSettings(body))
})

/*
 * Lista de desejos em Compras (docs/specs/lista-de-desejos). Mesmas rotas de
 * server/src/routes/wishlist.ts. O resumo do Painel é conta pura no navegador
 * sobre GET /wishlist, sem rota própria.
 */
const wishScope = z.enum(WISHLIST_SCOPE_KEYS as [WishlistScope, ...WishlistScope[]])
const wishPriority = z.enum(WISHLIST_PRIORITY_KEYS as [WishlistPriority, ...WishlistPriority[]])
const wishMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const wishCents = z.number().int().min(0).max(100_000_000_000)
const wishUrl = z.string().trim().max(2000).url().refine((u) => /^https?:\/\//i.test(u), 'use um link http ou https')
const wishFields = {
  name: z.string().trim().min(1).max(160),
  scope: wishScope,
  priority: wishPriority.optional(),
  estimatedCents: wishCents.nullable().optional(),
  targetMonth: wishMonth.nullable().optional(),
  url: wishUrl.nullable().optional().or(z.literal('').transform(() => null)),
  notes: z.string().max(2000).nullable().optional(),
}

app.get('/wishlist', async (c) => c.json({ items: await wishlist.listWishes() }))
app.post('/wishlist', async (c) => c.json(await wishlist.createWish(z.object(wishFields).parse(await c.req.json()))))
app.patch('/wishlist/:id', async (c) => {
  const { id } = idParam.parse(c.req.param())
  const body = z
    .object({
      ...wishFields,
      name: wishFields.name.optional(),
      scope: wishScope.optional(),
      paidCents: wishCents.optional(),
      boughtOn: groceryIsoDate.optional(),
    })
    .parse(await c.req.json())
  return c.json(await wishlist.updateWish(id, body))
})
app.delete('/wishlist/:id', async (c) => c.json(await wishlist.deleteWish(idParam.parse(c.req.param()).id)))
app.post('/wishlist/:id/buy', async (c) => {
  const { id } = idParam.parse(c.req.param())
  const body = z.object({ paidCents: wishCents.optional(), boughtOn: groceryIsoDate.optional() }).parse(await c.req.json())
  return c.json(await wishlist.buyWish(id, body))
})
app.post('/wishlist/:id/reopen', async (c) => c.json(await wishlist.reopenWish(idParam.parse(c.req.param()).id)))
app.get('/wishlist/:id/link-candidates', async (c) =>
  c.json({ candidates: await wishlist.wishLinkCandidates(idParam.parse(c.req.param()).id) }),
)
app.post('/wishlist/:id/link', async (c) => {
  const { id } = idParam.parse(c.req.param())
  const { transactionId } = z.object({ transactionId: z.number().int().positive() }).parse(await c.req.json())
  return c.json(await wishlist.linkWish(id, transactionId))
})
app.delete('/wishlist/:id/link', async (c) => c.json(await wishlist.unlinkWish(idParam.parse(c.req.param()).id)))

Deno.serve(app.fetch)
