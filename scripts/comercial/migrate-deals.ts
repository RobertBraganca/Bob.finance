/**
 * Leva os dados atuais para a área Comercial (docs/specs/comercial/spec.md,
 * "Casos de borda"): cada cotação ou orçamento vira um negócio, a cotação que
 * deu origem a itens de um orçamento entra no mesmo negócio, e os contatos
 * viram pessoas. Idempotente: documento com deal_id é pulado, e pessoa só é
 * criada se ainda não existe igual.
 *
 *   npx tsx scripts/comercial/migrate-deals.ts          ensaio (desfaz tudo)
 *   npx tsx scripts/comercial/migrate-deals.ts --apply  grava
 */
import { pathToFileURL } from 'node:url'
import { sql } from 'drizzle-orm'
import type { DbExecutor } from '../../server/src/db/client'
import {
  STAGE_RANK,
  stageFromProposalStatus,
  stageFromQuoteStatus,
  timestampToDateSP,
  type DealKindV2,
  type DealStageV2,
  type ProposalStatusV1,
  type QuoteStatusV1,
  type StageAndPause,
} from '../../shared/comercial'
import { proposalTotals } from '../../shared/proposals'

type Row = Record<string, unknown>
const rows = async (tx: DbExecutor, q: ReturnType<typeof sql>) => [...(await tx.execute(q))] as Row[]
const num = (v: unknown) => (v == null ? null : Number(v))
const str = (v: unknown) => (v == null ? null : String(v))

type Doc = {
  kind: 'quote' | 'proposal'
  id: number
  title: string
  clientId: number | null
  valueCents: number | null
  createdAt: string
  updatedAt: string
  agreedNote: string | null
} & StageAndPause

export type MigrationReport = {
  dealsCreated: number
  docsLinked: number
  forecastsLinked: number
  transactionsLinked: number
  peopleCreated: number
}

export async function migrateDeals(tx: DbExecutor): Promise<MigrationReport> {
  const report: MigrationReport = { dealsCreated: 0, docsLinked: 0, forecastsLinked: 0, transactionsLinked: 0, peopleCreated: 0 }

  // ---- documentos ainda sem negócio
  const proposals = await rows(
    tx,
    sql`select id, title, client_label, client_id, status, discount_bps, approved_amount_cents, payment_terms, created_at, updated_at
        from service_proposals where deal_id is null order by id`,
  )
  const items = await rows(
    tx,
    sql`select proposal_id, unit_price_cents, quantity, source_quote_id from service_proposal_items order by proposal_id, sort_order, id`,
  )
  const quotes = await rows(
    tx,
    sql`select id, client_label, client_id, status, actual_price_cents, recommended_price_cents, payment_terms, created_at, updated_at
        from project_quotes where deal_id is null order by id`,
  )

  const docs = new Map<string, Doc>()
  for (const p of proposals) {
    const lines = items
      .filter((i) => Number(i.proposal_id) === Number(p.id))
      .map((i) => ({ unitPriceCents: Number(i.unit_price_cents), quantity: Number(i.quantity) }))
    const total = num(p.approved_amount_cents) ?? proposalTotals(lines, Number(p.discount_bps)).totalCents
    docs.set(`proposal:${p.id}`, {
      kind: 'proposal',
      id: Number(p.id),
      title: String(p.title),
      clientId: num(p.client_id),
      valueCents: total > 0 ? total : null,
      createdAt: String(p.created_at),
      updatedAt: String(p.updated_at),
      agreedNote: str(p.payment_terms),
      ...stageFromProposalStatus(p.status as ProposalStatusV1),
    })
  }
  for (const q of quotes) {
    const value = num(q.actual_price_cents) ?? num(q.recommended_price_cents)
    docs.set(`quote:${q.id}`, {
      kind: 'quote',
      id: Number(q.id),
      title: `Cotação · ${String(q.client_label)}`,
      clientId: num(q.client_id),
      valueCents: value && value > 0 ? value : null,
      createdAt: String(q.created_at),
      updatedAt: String(q.updated_at),
      agreedNote: str(q.payment_terms),
      ...stageFromQuoteStatus(q.status as QuoteStatusV1),
    })
  }

  // ---- grupos: orçamento + cotações de onde vieram os itens (união simples)
  const parent = new Map<string, string>()
  const find = (k: string): string => {
    const p = parent.get(k) ?? k
    if (p === k) return k
    const root = find(p)
    parent.set(k, root)
    return root
  }
  for (const i of items) {
    if (i.source_quote_id == null) continue
    const a = `proposal:${i.proposal_id}`
    const b = `quote:${i.source_quote_id}`
    if (!docs.has(a) || !docs.has(b)) continue
    parent.set(find(b), find(a))
  }
  const groups = new Map<string, Doc[]>()
  for (const key of docs.keys()) {
    const root = find(key)
    groups.set(root, [...(groups.get(root) ?? []), docs.get(key)!])
  }

  // ---- previsões recorrentes vindas de cotações
  const forecasts = await rows(
    tx,
    sql`select id, source_quote_id, amount_cents, start_period, end_period from cash_flow_forecasts
        where source_quote_id is not null and source_deal_id is null`,
  )

  for (const group of groups.values()) {
    // o documento mais avançado decide estágio, pausa e data de fechamento;
    // no empate, o orçamento (o que foi ao cliente) vence a cotação
    const lead = [...group].sort(
      (a, b) => STAGE_RANK[b.stage] - STAGE_RANK[a.stage] || (a.kind === 'proposal' ? -1 : 1) - (b.kind === 'proposal' ? -1 : 1),
    )[0]!
    const opened = group.map((d) => d.createdAt).sort()[0]!
    const stage: DealStageV2 = lead.stage
    const closed = stage === 'won' || stage === 'lost'
    const clientId = group.find((d) => d.kind === 'proposal' && d.clientId)?.clientId ?? group.find((d) => d.clientId)?.clientId ?? null

    const quoteIds = group.filter((d) => d.kind === 'quote').map((d) => d.id)
    const forecast = forecasts.find((f) => quoteIds.includes(Number(f.source_quote_id)))
    const kind: DealKindV2 = forecast ? 'recurring' : 'one_off'
    let contractStart: string | null = null
    let contractMonths: number | null = null
    let valueCents = lead.valueCents
    if (forecast) {
      contractStart = `${String(forecast.start_period)}-01`
      const end = str(forecast.end_period)
      if (end) {
        const toIndex = (p: string) => Number(p.slice(0, 4)) * 12 + Number(p.slice(5, 7))
        contractMonths = toIndex(end) - toIndex(String(forecast.start_period)) + 1
      }
      valueCents = Number(forecast.amount_cents)
    }

    const [deal] = await rows(
      tx,
      sql`insert into deals (title, client_id, stage, paused, kind, value_cents, lost_reason, agreed_note,
                             contract_start, contract_months, opened_on, closed_on, created_at)
          values (${lead.title}, ${clientId}, ${stage}, ${lead.paused}, ${kind}, ${valueCents},
                  ${stage === 'lost' ? 'migrado: reprovado' : null}, ${lead.agreedNote},
                  ${contractStart}, ${contractMonths}, ${timestampToDateSP(opened)},
                  ${closed ? timestampToDateSP(lead.updatedAt) : null}, ${opened})
          returning id`,
    )
    const dealId = Number(deal!.id)
    report.dealsCreated++

    await tx.execute(
      sql`insert into deal_stage_history (deal_id, from_stage, to_stage, paused, changed_at) values (${dealId}, null, 'contact', false, ${opened})`,
    )
    if (stage !== 'contact' || lead.paused) {
      await tx.execute(
        sql`insert into deal_stage_history (deal_id, from_stage, to_stage, paused, changed_at)
            values (${dealId}, 'contact', ${stage}, ${lead.paused}, ${lead.updatedAt})`,
      )
    }

    for (const d of group) {
      if (d.kind === 'proposal') await tx.execute(sql`update service_proposals set deal_id = ${dealId} where id = ${d.id}`)
      else await tx.execute(sql`update project_quotes set deal_id = ${dealId} where id = ${d.id}`)
      report.docsLinked++
    }

    const proposalIds = group.filter((d) => d.kind === 'proposal').map((d) => d.id)
    const linked = await rows(
      tx,
      sql`update transactions set source_deal_id = ${dealId}
          where source_deal_id is null
            and (source_quote_id = any(${sql.raw(`array[${quoteIds.join(',') || 'null'}]::bigint[]`)})
              or source_proposal_id = any(${sql.raw(`array[${proposalIds.join(',') || 'null'}]::bigint[]`)}))
          returning id`,
    )
    report.transactionsLinked += linked.length
    if (quoteIds.length) {
      const f = await rows(
        tx,
        sql`update cash_flow_forecasts set source_deal_id = ${dealId}
            where source_deal_id is null and source_quote_id = any(${sql.raw(`array[${quoteIds.join(',')}]::bigint[]`)})
            returning id`,
      )
      report.forecastsLinked += f.length
    }
  }

  // ---- contatos → pessoas (mesma empresa, nome e e-mail = uma pessoa)
  const created = await rows(
    tx,
    sql`insert into people (client_id, name, role, email, phone, is_primary, created_at)
        select distinct on (c.client_id, lower(btrim(c.name)), coalesce(lower(btrim(c.email)), ''))
               c.client_id, btrim(c.name), c.role, c.email, c.phone, c.is_primary, c.created_at
        from client_contacts c
        where not exists (
          select 1 from people p
          where p.client_id = c.client_id
            and lower(btrim(p.name)) = lower(btrim(c.name))
            and coalesce(lower(btrim(p.email)), '') = coalesce(lower(btrim(c.email)), ''))
        order by c.client_id, lower(btrim(c.name)), coalesce(lower(btrim(c.email)), ''), c.is_primary desc, c.id
        returning id`,
  )
  report.peopleCreated = created.length

  return report
}

/* ------------------------------------------------------------------ */

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  try {
    process.loadEnvFile()
  } catch {
    // sem .env
  }
  const { db } = await import('../../server/src/db/client')
  const apply = process.argv.includes('--apply')
  class Rollback extends Error {}
  let report: MigrationReport | null = null
  try {
    await db.transaction(async (tx) => {
      report = await migrateDeals(tx)
      const [check] = await rows(
        tx,
        sql`select (select count(*) from service_proposals where deal_id is null)::int as proposals_sem_negocio,
                   (select count(*) from project_quotes where deal_id is null)::int as cotacoes_sem_negocio,
                   (select count(*) from deals d where not exists (select 1 from service_proposals p where p.deal_id = d.id)
                      and not exists (select 1 from project_quotes q where q.deal_id = d.id))::int as negocios_sem_documento,
                   (select count(*) from deals)::int as negocios,
                   (select count(*) from people)::int as pessoas`,
      )
      console.log('resultado:', report)
      console.log('conferência:', check)
      if (!apply) throw new Rollback()
    })
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
  }
  console.log(apply ? 'Gravado.' : 'Ensaio ok, nada gravado (use --apply para gravar).')
  process.exit(0)
}
