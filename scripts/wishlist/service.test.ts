import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { sql } from 'drizzle-orm'

/**
 * Lista de desejos (docs/specs/lista-de-desejos) no banco. Cada teste roda numa
 * transação que aplica a migração e sempre desfaz: nada fica gravado. Sem
 * credenciais do banco, a suíte é pulada.
 */

try {
  process.loadEnvFile(process.env.BOB_ENV_FILE)
} catch {
  // sem .env: a parte de banco é pulada
}
const hasDb = Boolean(process.env.SUPABASE_DB_HOST && process.env.SUPABASE_DB_PASSWORD)
const skip = hasDb ? false : 'sem credenciais do banco (.env ou BOB_ENV_FILE)'
const loaded = hasDb
  ? {
      client: await import('../../server/src/db/client'),
      wishlist: await import('../../server/src/services/wishlist'),
    }
  : null

const MIGRATION = ['20261208150000_wishlist.sql', '20261208160000_wishlist_scopes.sql']
  .map((name) => readFileSync(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8'))
  .join(';\n')
class Rollback extends Error {}
type Tx = import('../../server/src/db/client').DbExecutor

async function inRollback(fn: (tx: Tx) => Promise<void>): Promise<void> {
  const { db } = loaded!.client
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`set local client_min_messages = warning`)
      await tx.execute(sql.raw(MIGRATION))
      await tx.execute(sql`delete from wishlist_items`)
      await fn(tx)
      throw new Rollback()
    })
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
  }
}

const rejectsWith = (run: () => Promise<unknown>, status: number) =>
  assert.rejects(run, (error: unknown) => error instanceof loaded!.wishlist.WishlistError && error.status === status)

/** Um lançamento de saída qualquer, dentro da transação. */
async function expense(tx: Tx, postedOn: string, amountCents: number): Promise<number> {
  const [account] = await tx.execute<{ id: number }>(sql`select id from accounts order by id limit 1`)
  const [row] = await tx.execute<{ id: number }>(sql`
    insert into transactions (account_id, posted_on, description, amount_cents, direction, source, dedupe_hash)
    values (${account!.id}, ${postedOn}, '[teste] desejo', ${amountCents}, 'out', 'manual', 'teste-desejo-' || gen_random_uuid())
    returning id`)
  return Number(row!.id)
}

describe('lista de desejos no banco', { skip }, () => {
  test('cria, limpa espaços e ordena em aberto por mês e prioridade', () =>
    inRollback(async (tx) => {
      const w = loaded!.wishlist
      await w.createWish({ name: '  Sofá   novo ', scope: 'casa', estimatedCents: 300_000, targetMonth: '2027-03' }, tx)
      await w.createWish({ name: 'Fone', scope: 'pessoal', priority: 'alta', targetMonth: '2027-01', url: '' as unknown as null }, tx)
      await w.createWish({ name: 'Air fryer', scope: 'casa', priority: 'baixa', targetMonth: '2027-01' }, tx)
      await w.createWish({ name: 'Livro', scope: 'pessoal' }, tx)
      const pet = await w.createWish({ name: 'Arranhador', scope: 'pets', targetMonth: '2027-04' }, tx)
      assert.equal(pet.scope, 'pets')
      await w.deleteWish(pet.id, tx)
      const list = await w.listWishes(tx)
      assert.deepEqual(list.map((i) => i.name), ['Fone', 'Air fryer', 'Sofá novo', 'Livro'])
      assert.equal(list[0]!.url, null)
      await rejectsWith(() => w.createWish({ name: '   ', scope: 'casa' }, tx), 422)
    }))

  test('comprar usa a estimativa por padrão, reabrir apaga pago, data e vínculo', () =>
    inRollback(async (tx) => {
      const w = loaded!.wishlist
      const wish = await w.createWish({ name: 'Cadeira', scope: 'casa', estimatedCents: 80_000 }, tx)
      await rejectsWith(() => w.updateWish(wish.id, { paidCents: 1 }, tx), 409)
      const bought = await w.buyWish(wish.id, { boughtOn: '2026-12-05' }, tx)
      assert.equal(bought.status, 'bought')
      assert.equal(bought.paidCents, 80_000)
      await rejectsWith(() => w.buyWish(wish.id, {}, tx), 409)
      const txn = await expense(tx, '2026-12-06', -79_990)
      const linked = await w.linkWish(wish.id, txn, tx)
      assert.equal(linked.transactionId, txn)
      assert.equal(linked.transaction?.amountCents, -79_990)
      const reopened = await w.reopenWish(wish.id, tx)
      assert.equal(reopened.status, 'wanted')
      assert.equal(reopened.paidCents, null)
      assert.equal(reopened.boughtOn, null)
      assert.equal(reopened.transactionId, null)
    }))

  test('sem estimativa, comprar pede o valor pago', () =>
    inRollback(async (tx) => {
      const w = loaded!.wishlist
      const wish = await w.createWish({ name: 'Tapete', scope: 'casa' }, tx)
      await rejectsWith(() => w.buyWish(wish.id, {}, tx), 422)
    }))

  test('candidatos: só saídas na janela, sem outro vínculo, valor mais perto primeiro', () =>
    inRollback(async (tx) => {
      const w = loaded!.wishlist
      const a = await w.createWish({ name: 'Monitor', scope: 'pessoal', estimatedCents: 120_000 }, tx)
      const b = await w.createWish({ name: 'Teclado', scope: 'pessoal', estimatedCents: 30_000 }, tx)
      await w.buyWish(a.id, { boughtOn: '2031-02-10' }, tx)
      await w.buyWish(b.id, { boughtOn: '2031-02-10' }, tx)
      const near = await expense(tx, '2031-02-11', -119_900)
      const far = await expense(tx, '2031-02-09', -50_000)
      const taken = await expense(tx, '2031-02-10', -120_000)
      await expense(tx, '2031-03-01', -120_000) // fora da janela
      await w.linkWish(b.id, taken, tx)
      await rejectsWith(() => w.linkWish(a.id, taken, tx), 409)
      const candidates = await w.wishLinkCandidates(a.id, tx)
      assert.deepEqual(candidates.map((c) => c.id), [near, far])
      assert.equal(candidates[0]!.differenceCents, -100)
    }))

  test('apagar o lançamento solta o vínculo', () =>
    inRollback(async (tx) => {
      const w = loaded!.wishlist
      const wish = await w.createWish({ name: 'Mesa', scope: 'casa', estimatedCents: 50_000 }, tx)
      await w.buyWish(wish.id, { boughtOn: '2031-04-01' }, tx)
      const txn = await expense(tx, '2031-04-01', -50_000)
      await w.linkWish(wish.id, txn, tx)
      await tx.execute(sql`delete from transactions where id = ${txn}`)
      const after = await w.getWish(wish.id, tx)
      assert.equal(after.transactionId, null)
      assert.equal(after.status, 'bought')
    }))
})
