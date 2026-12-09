import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { sql } from 'drizzle-orm'

/**
 * Serviço da área Comercial (server/src/services/comercial.ts) no banco, numa
 * transação que sempre desfaz. "Ganhar" usa a aprovação de hoje, que grava
 * pelo `db` global, então fica para a verificação no navegador. Sem
 * credenciais, a suíte é pulada.
 */

try {
  process.loadEnvFile(process.env.BOB_ENV_FILE)
} catch {
  // sem .env: a suíte é pulada
}
const hasDb = Boolean(process.env.SUPABASE_DB_HOST && process.env.SUPABASE_DB_PASSWORD)
const skip = hasDb ? false : 'sem credenciais do banco (.env ou BOB_ENV_FILE)'
const loaded = hasDb
  ? {
      client: await import('../../server/src/db/client'),
      svc: await import('../../server/src/services/comercial'),
      links: await import('../../server/src/services/dealLinks'),
    }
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

const rejectsWith = (run: () => Promise<unknown>, status: number, pattern?: RegExp) =>
  assert.rejects(run, (error: unknown) => {
    const { ComercialError } = loaded!.svc
    return error instanceof ComercialError && error.status === status && (!pattern || pattern.test(error.message))
  })

const one = async (tx: Tx, q: ReturnType<typeof sql>) => [...(await tx.execute(q))][0] as Record<string, unknown>

describe('comercial: negócios', { skip }, () => {
  test('criar grava o histórico e nasce em Contato feito, com alertas de passo e valor', async () => {
    await inRollback(async (tx) => {
      const { svc } = loaded!
      const deal = await svc.createDeal({ title: '[teste] Site novo', origin: 'referral' }, tx)
      assert.equal(deal.stage, 'contact')
      const history = await one(tx, sql`select count(*)::int as n, max(to_stage) as to_stage from deal_stage_history where deal_id = ${deal.id}`)
      assert.equal(history.n, 1)
      assert.equal(history.to_stage, 'contact')
      const { deals } = await svc.listDeals({}, tx)
      const listed = deals.find((d) => d.id === deal.id)!
      assert.deepEqual(listed.alerts, ['no_next_step', 'no_value'])
      assert.equal(listed.daysInStage, 0)
    })
  })

  test('título vazio é recusado', async () => {
    await inRollback(async (tx) => {
      await rejectsWith(() => loaded!.svc.createDeal({ title: '   ' }, tx), 422, /título/)
    })
  })

  test('mover entre abertos, perder exige motivo, e fechado não muda de estágio', async () => {
    await inRollback(async (tx) => {
      const { svc } = loaded!
      const deal = await svc.createDeal({ title: '[teste] Identidade', valueCents: 500000, nextStep: 'Ligar' }, tx)
      const moved = await svc.setDealStage(deal.id, 'proposal_sent', null, tx)
      assert.equal(moved.stage, 'proposal_sent')
      await rejectsWith(() => svc.setDealStage(deal.id, 'lost', '  ', tx), 422, /motivo/)
      await rejectsWith(() => svc.setDealStage(deal.id, 'won', null, tx), 422, /Ganhar/)
      const lost = await svc.setDealStage(deal.id, 'lost', 'preço', tx)
      assert.equal(lost.stage, 'lost')
      assert.equal(lost.lostReason, 'preço')
      assert.ok(lost.closedOn)
      await rejectsWith(() => svc.setDealStage(deal.id, 'meeting', null, tx), 409)
      const rows = await one(tx, sql`select count(*)::int as n from deal_stage_history where deal_id = ${deal.id}`)
      assert.equal(rows.n, 3)
    })
  })

  test('pausar tira os alertas e grava no histórico sem abrir trecho novo', async () => {
    await inRollback(async (tx) => {
      const { svc } = loaded!
      const deal = await svc.createDeal({ title: '[teste] Pausado' }, tx)
      await svc.setDealPaused(deal.id, true, tx)
      const listed = (await svc.listDeals({}, tx)).deals.find((d) => d.id === deal.id)!
      assert.equal(listed.paused, true)
      assert.deepEqual(listed.alerts, [])
      const detail = await svc.dealDetail(deal.id, tx)
      assert.equal(detail.timeline.length, 1)
      assert.ok(detail.trail.some((t) => t.title === 'Negócio pausado'))
    })
  })

  test('reabrir volta para Negociação, limpa o fechamento e conta as receitas mantidas', async () => {
    await inRollback(async (tx) => {
      const { svc } = loaded!
      const deal = await svc.createDeal({ title: '[teste] Reabrir' }, tx)
      await svc.setDealStage(deal.id, 'lost', 'sumiu', tx)
      const { deal: reopened, keptTransactions } = await svc.reopenDeal(deal.id, tx)
      assert.equal(reopened.stage, 'negotiation')
      assert.equal(reopened.closedOn, null)
      assert.equal(reopened.lostReason, null)
      assert.equal(keptTransactions, 0)
      await rejectsWith(() => svc.reopenDeal(deal.id, tx), 409)
    })
  })

  test('excluir o negócio solta os documentos', async () => {
    await inRollback(async (tx) => {
      const { svc } = loaded!
      const deal = await svc.createDeal({ title: '[teste] Excluir' }, tx)
      const p = await one(
        tx,
        sql`insert into service_proposals (title, client_label, deal_id) values ('[teste] doc', '[teste]', ${deal.id}) returning id`,
      )
      await svc.deleteDeal(deal.id, tx)
      const after = await one(tx, sql`select deal_id from service_proposals where id = ${p.id}`)
      assert.equal(after.deal_id, null)
    })
  })

  test('documento novo sem negócio ganha um; status do documento só avança o negócio', async () => {
    await inRollback(async (tx) => {
      const { links } = loaded!
      const p = await one(tx, sql`insert into service_proposals (title, client_label) values ('[teste] Avulso', '[teste]') returning id`)
      const dealId = await links.ensureDealForDocument({ kind: 'proposal', id: Number(p.id) }, tx)
      assert.ok(dealId)
      assert.equal(await links.ensureDealForDocument({ kind: 'proposal', id: Number(p.id) }, tx), dealId)
      await tx.execute(sql`update service_proposals set status = 'sent' where id = ${p.id}`)
      await links.syncDealFromDocument({ kind: 'proposal', id: Number(p.id) }, tx)
      let deal = await one(tx, sql`select stage from deals where id = ${dealId}`)
      assert.equal(deal.stage, 'proposal_sent')
      // voltar o documento para rascunho não volta o negócio
      await tx.execute(sql`update service_proposals set status = 'draft' where id = ${p.id}`)
      await links.syncDealFromDocument({ kind: 'proposal', id: Number(p.id) }, tx)
      deal = await one(tx, sql`select stage from deals where id = ${dealId}`)
      assert.equal(deal.stage, 'proposal_sent')
      // recusado não perde o negócio sozinho
      await tx.execute(sql`update service_proposals set status = 'rejected' where id = ${p.id}`)
      await links.syncDealFromDocument({ kind: 'proposal', id: Number(p.id) }, tx)
      deal = await one(tx, sql`select stage from deals where id = ${dealId}`)
      assert.equal(deal.stage, 'proposal_sent')
    })
  })
})

describe('comercial: toques, pessoas e base', { skip }, () => {
  test('toque sem alvo é recusado; toque no negócio herda a empresa e zera o parado', async () => {
    await inRollback(async (tx) => {
      const { svc } = loaded!
      await rejectsWith(() => svc.createTouch({ kind: 'note', happenedOn: '2026-12-08' }, tx), 422)
      const client = await one(tx, sql`insert into clients (name) values ('[teste] Empresa T') returning id`)
      const deal = await svc.createDeal({ title: '[teste] T', clientId: Number(client.id), valueCents: 1000, nextStep: 'x' }, tx)
      await tx.execute(sql`update deal_stage_history set changed_at = '2026-09-01T12:00:00Z' where deal_id = ${deal.id}`)
      let listed = (await svc.listDeals({}, tx)).deals.find((d) => d.id === deal.id)!
      assert.ok(listed.alerts.includes('stale'))
      const touch = await svc.createTouch({ kind: 'call', happenedOn: listed.updatedAt.slice(0, 10), dealId: deal.id, text: 'Falei com a Ana' }, tx)
      assert.equal(touch.clientId, Number(client.id))
      listed = (await svc.listDeals({}, tx)).deals.find((d) => d.id === deal.id)!
      assert.ok(!listed.alerts.includes('stale'))
      const extras = await svc.companyExtras(Number(client.id), tx)
      assert.ok(extras!.trail.some((t) => t.type === 'touch' && t.text === 'Falei com a Ana'))
    })
  })

  test('pessoa principal é uma por empresa', async () => {
    await inRollback(async (tx) => {
      const { svc } = loaded!
      const client = await one(tx, sql`insert into clients (name) values ('[teste] Empresa P') returning id`)
      const a = await svc.createPerson({ name: 'Ana', clientId: Number(client.id), isPrimary: true }, tx)
      await svc.createPerson({ name: 'Bia', clientId: Number(client.id), isPrimary: true }, tx)
      const ana = await one(tx, sql`select is_primary from people where id = ${a.id}`)
      assert.equal(ana.is_primary, false)
    })
  })

  test('Base: lead manual, cliente por negócio ganho, e o recorte sem empresa', async () => {
    await inRollback(async (tx) => {
      const { svc } = loaded!
      const lead = await one(tx, sql`insert into clients (name, lifecycle_manual) values ('[teste] Lead Q', 'qualified') returning id`)
      const won = await one(tx, sql`insert into clients (name) values ('[teste] Ganhou') returning id`)
      const today = new Date().toISOString().slice(0, 10)
      await tx.execute(
        sql`insert into deals (title, client_id, stage, opened_on, closed_on) values ('[teste] g', ${won.id}, 'won', ${today}, ${today})`,
      )
      await svc.createDeal({ title: '[teste] Sem empresa' }, tx)
      const base = await svc.listCompanies({}, tx)
      assert.equal(base.companies.find((c) => c.id === Number(lead.id))!.lifecycle, 'qualified')
      assert.equal(base.companies.find((c) => c.id === Number(won.id))!.lifecycle, 'client')
      assert.ok(base.counts.no_company >= 1)
      const orphans = await svc.listCompanies({ segment: 'no_company' }, tx)
      assert.ok(orphans.orphanDeals.some((d) => d.title === '[teste] Sem empresa'))
      assert.equal(orphans.companies.length, 0)
      const extras = await svc.companyExtras(Number(won.id), tx)
      assert.equal(extras!.lifecycleEditable, false)
    })
  })
})
