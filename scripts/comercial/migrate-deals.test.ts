import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { sql } from 'drizzle-orm'

/**
 * Migração dos dados para negócios (scripts/comercial/migrate-deals.ts), contra
 * os dados reais numa transação que sempre desfaz. Sem credenciais, pula.
 */

try {
  process.loadEnvFile(process.env.BOB_ENV_FILE)
} catch {
  // sem .env: a suíte é pulada
}
const hasDb = Boolean(process.env.SUPABASE_DB_HOST && process.env.SUPABASE_DB_PASSWORD)
const skip = hasDb ? false : 'sem credenciais do banco (.env ou BOB_ENV_FILE)'
const loaded = hasDb
  ? { client: await import('../../server/src/db/client'), migration: await import('./migrate-deals') }
  : null

class Rollback extends Error {}
type Tx = import('../../server/src/db/client').DbExecutor

async function inRollback(fn: (tx: Tx) => Promise<void>): Promise<void> {
  try {
    await loaded!.client.db.transaction(async (tx) => {
      await tx.execute(sql`set local client_min_messages = warning`)
      await fn(tx)
      throw new Rollback()
    })
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
  }
}

const one = async (tx: Tx, q: ReturnType<typeof sql>) => [...(await tx.execute(q))][0] as Record<string, unknown>

describe('migrate-deals', { skip }, () => {
  test('todo documento ganha negócio, nenhum negócio fica sem documento, e rodar de novo não muda nada', async () => {
    await inRollback(async (tx) => {
      const before = await one(tx, sql`select count(*)::int as n from deals`)
      const first = await loaded!.migration.migrateDeals(tx)
      const check = await one(
        tx,
        sql`select (select count(*) from service_proposals where deal_id is null)::int as p,
                   (select count(*) from project_quotes where deal_id is null)::int as q,
                   (select count(*) from deals d where not exists (select 1 from service_proposals x where x.deal_id = d.id)
                      and not exists (select 1 from project_quotes y where y.deal_id = d.id))::int as orphan,
                   (select count(*) from deals)::int as deals,
                   (select count(*) from deals d where not exists (select 1 from deal_stage_history h where h.deal_id = d.id))::int as no_history,
                   (select count(*) from cash_flow_forecasts where source_quote_id is not null and source_deal_id is null)::int as forecasts_loose`,
      )
      assert.equal(check.p, 0)
      assert.equal(check.q, 0)
      // negócio criado à mão pode não ter documento; o que a migração cria sempre tem
      if (Number(before.n) === 0) assert.equal(check.orphan, 0)
      assert.equal(check.no_history, 0)
      assert.equal(check.forecasts_loose, 0)
      assert.equal(Number(check.deals), Number(before.n) + first.dealsCreated)

      const second = await loaded!.migration.migrateDeals(tx)
      assert.deepEqual(second, { dealsCreated: 0, docsLinked: 0, forecastsLinked: 0, transactionsLinked: 0, peopleCreated: 0 })
    })
  })

  test('cotação que deu origem a itens entra no mesmo negócio do orçamento, que decide o estágio', async () => {
    await inRollback(async (tx) => {
      await loaded!.migration.migrateDeals(tx) // limpa o que já existe
      const quote = await one(
        tx,
        sql`insert into project_quotes (client_label, estimated_hours, hourly_base_cents, minimum_price_cents,
                                        recommended_price_cents, premium_price_cents, status)
            values ('[teste] Cliente', 10, 10000, 100000, 120000, 156000, 'in_review') returning id`,
      )
      const proposal = await one(
        tx,
        sql`insert into service_proposals (title, client_label, status) values ('[teste] Site', '[teste] Cliente', 'sent') returning id`,
      )
      await tx.execute(
        sql`insert into service_proposal_items (proposal_id, title, unit_price_cents, quantity, source_quote_id)
            values (${proposal.id}, 'Projeto', 90000, 1, ${quote.id})`,
      )
      const report = await loaded!.migration.migrateDeals(tx)
      assert.equal(report.dealsCreated, 1)
      assert.equal(report.docsLinked, 2)
      const deal = await one(
        tx,
        sql`select d.title, d.stage, d.value_cents::int as value, d.client_id
            from deals d join service_proposals p on p.deal_id = d.id where p.id = ${proposal.id}`,
      )
      // cotação "em análise" (negociação) é mais avançada que orçamento "enviado"
      assert.equal(deal.stage, 'negotiation')
      assert.equal(deal.title, 'Cotação · [teste] Cliente')
      const q = await one(tx, sql`select deal_id from project_quotes where id = ${quote.id}`)
      const p = await one(tx, sql`select deal_id from service_proposals where id = ${proposal.id}`)
      assert.equal(String(q.deal_id), String(p.deal_id))
    })
  })

  test('reprovado vira perdido com motivo; pausado vira negociação pausada', async () => {
    await inRollback(async (tx) => {
      await loaded!.migration.migrateDeals(tx)
      await tx.execute(
        sql`insert into project_quotes (client_label, estimated_hours, hourly_base_cents, minimum_price_cents,
                                        recommended_price_cents, premium_price_cents, status)
            values ('[teste] A', 1, 1, 1, 1, 1, 'rejected'), ('[teste] B', 1, 1, 1, 1, 1, 'paused')`,
      )
      await loaded!.migration.migrateDeals(tx)
      const a = await one(tx, sql`select stage, lost_reason, closed_on, paused from deals where title = 'Cotação · [teste] A'`)
      const b = await one(tx, sql`select stage, closed_on, paused from deals where title = 'Cotação · [teste] B'`)
      assert.equal(a.stage, 'lost')
      assert.equal(a.lost_reason, 'migrado: reprovado')
      assert.ok(a.closed_on)
      assert.equal(b.stage, 'negotiation')
      assert.equal(b.paused, true)
      assert.equal(b.closed_on, null)
    })
  })

  test('contatos repetidos na mesma empresa viram uma pessoa', async () => {
    await inRollback(async (tx) => {
      await loaded!.migration.migrateDeals(tx)
      const client = await one(tx, sql`insert into clients (name) values ('[teste] Empresa X') returning id`)
      await tx.execute(
        sql`insert into client_contacts (client_id, name, email, is_primary) values
              (${client.id}, 'Ana', 'ana@x.com', false),
              (${client.id}, ' ana ', 'ANA@x.com', true),
              (${client.id}, 'Bruno', null, false)`,
      )
      const report = await loaded!.migration.migrateDeals(tx)
      assert.equal(report.peopleCreated, 2)
      const ana = await one(tx, sql`select is_primary from people where client_id = ${client.id} and name = 'ana'`)
      assert.equal(ana.is_primary, true)
    })
  })
})
