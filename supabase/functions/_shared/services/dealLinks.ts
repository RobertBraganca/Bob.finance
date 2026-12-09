import { eq, sql } from 'drizzle-orm'
import { db, type DbExecutor } from '../db/client.ts'
import { dealStageHistory, deals, projectQuotes, serviceProposals } from '../db/schema.ts'
import { todayIso } from '../core/dates.ts'
import {
  STAGE_RANK,
  isOpenStage,
  stageFromProposalStatus,
  stageFromQuoteStatus,
  type DealStageV2,
  type ProposalStatusV1,
  type QuoteStatusV1,
} from '../core/comercial.ts'

/**
 * A ponte entre os documentos (cotação e orçamento) e o negócio
 * (docs/specs/comercial). Fica fora de `comercial.ts` para `pricing.ts` e
 * `proposals.ts` poderem chamar sem import circular.
 *
 * - Documento criado sem negócio ganha um, no estágio do seu status, para
 *   nenhum documento ficar solto.
 * - Mudar o status do documento só AVANÇA o negócio (nunca volta, nunca perde
 *   sozinho, porque o negócio pode ter outros documentos). Aprovar o documento
 *   ganha o negócio.
 */

export type DocRef = { kind: 'quote' | 'proposal'; id: number }

async function docState(ref: DocRef, executor: DbExecutor) {
  if (ref.kind === 'quote') {
    const q = (await executor.select().from(projectQuotes).where(eq(projectQuotes.id, ref.id)))[0]
    if (!q) return null
    return {
      dealId: q.dealId,
      clientId: q.clientId,
      title: `Cotação · ${q.clientLabel}`,
      valueCents: q.actualPriceCents ?? q.recommendedPriceCents,
      ...stageFromQuoteStatus(q.status as QuoteStatusV1),
    }
  }
  const p = (await executor.select().from(serviceProposals).where(eq(serviceProposals.id, ref.id)))[0]
  if (!p) return null
  return {
    dealId: p.dealId,
    clientId: p.clientId,
    title: p.title,
    valueCents: p.approvedAmountCents,
    ...stageFromProposalStatus(p.status as ProposalStatusV1),
  }
}

/** Grava a mudança de estágio e a linha do histórico. */
export async function moveDealStage(
  dealId: number,
  to: DealStageV2,
  opts: { lostReason?: string | null; paused?: boolean } = {},
  executor: DbExecutor = db,
) {
  const current = (await executor.select().from(deals).where(eq(deals.id, dealId)))[0]
  if (!current) return null
  const closed = to === 'won' || to === 'lost'
  const paused = closed ? false : (opts.paused ?? current.paused)
  const row = (
    await executor
      .update(deals)
      .set({
        stage: to,
        paused,
        closedOn: closed ? todayIso() : null,
        lostReason: to === 'lost' ? (opts.lostReason ?? null) : null,
        updatedAt: sql`now_iso()`,
      })
      .where(eq(deals.id, dealId))
      .returning()
  )[0]!
  await executor.insert(dealStageHistory).values({ dealId, fromStage: current.stage, toStage: to, paused })
  return row
}

/** Liga o documento a um negócio, criando um se ele ainda não tiver. */
export async function ensureDealForDocument(ref: DocRef, executor: DbExecutor = db): Promise<number | null> {
  const doc = await docState(ref, executor)
  if (!doc) return null
  if (doc.dealId) return doc.dealId
  const closed = doc.stage === 'won' || doc.stage === 'lost'
  const deal = (
    await executor
      .insert(deals)
      .values({
        title: doc.title,
        clientId: doc.clientId,
        stage: doc.stage,
        paused: doc.paused,
        valueCents: doc.valueCents && doc.valueCents > 0 ? doc.valueCents : null,
        lostReason: doc.stage === 'lost' ? 'recusado no documento' : null,
        openedOn: todayIso(),
        closedOn: closed ? todayIso() : null,
      })
      .returning()
  )[0]!
  await executor.insert(dealStageHistory).values({ dealId: deal.id, fromStage: null, toStage: doc.stage, paused: doc.paused })
  if (ref.kind === 'quote') await executor.update(projectQuotes).set({ dealId: deal.id }).where(eq(projectQuotes.id, ref.id))
  else await executor.update(serviceProposals).set({ dealId: deal.id }).where(eq(serviceProposals.id, ref.id))
  return deal.id
}

/** Depois de mudar o status de um documento: avança o negócio se o documento passou à frente. */
export async function syncDealFromDocument(ref: DocRef, executor: DbExecutor = db): Promise<void> {
  const doc = await docState(ref, executor)
  if (!doc?.dealId) return
  const deal = (await executor.select().from(deals).where(eq(deals.id, doc.dealId)))[0]
  if (!deal || !isOpenStage(deal.stage)) return
  if (doc.stage === 'lost' || doc.paused) return
  if (STAGE_RANK[doc.stage] <= STAGE_RANK[deal.stage]) return
  await moveDealStage(deal.id, doc.stage, {}, executor)
  if (doc.stage === 'won' && doc.valueCents && !deal.valueCents) {
    await executor.update(deals).set({ valueCents: doc.valueCents }).where(eq(deals.id, deal.id))
  }
}
