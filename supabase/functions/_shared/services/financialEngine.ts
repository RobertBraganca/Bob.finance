import { eq, sql } from 'drizzle-orm'
import { db } from '../db/client.ts'
import { financialEngineSettings } from '../db/schema.ts'
import { addMonths, periodBounds, periodRange, todayIso } from '../core/dates.ts'
import { accountBalances, monthlyTotals, totals } from './analytics.ts'
import { listPending } from './cashFlow.ts'
import { companyOverview, logCompanyFailure } from './company.ts'
import { listCards } from './creditCards.ts'
import { debtSchedule } from './debt.ts'
import { targetState, type GoalState } from './goals.ts'
import { listGoals, reserveStatus } from './investments.ts'
import { accountFlows } from './transfers.ts'
import type { Assumptions } from './financialHealth.ts'

/**
 * The financial engine: how much of the balance is still uncommitted, and
 * what revenue would cover everything already configured.
 *
 * Both features only cross numbers that other areas already own (Metas,
 * Dívida, Investimentos, DRE, Cartões). Nothing is stored and no aggregation
 * is duplicated: every term traces back to the service that owns it, and
 * says so in its `assumptions`.
 *
 * Two rules shape the API itself, not just the copy:
 *
 *   1. Every composed number ships the terms it was composed from, so the
 *      UI can show the memory of calculation instead of a bare total.
 *   2. Destinations come back in PRIORITY order, with the reason for each
 *      position, and the first one still missing money is the
 *      recommendation ("Comece por ...", `decisions/0047`, which replaced
 *      the old alphabetical, deliberately neutral order of `decisions/0010`).
 *      The criterion lives in `prioritizeDestinations` and travels in the
 *      `assumptions`.
 */

/* ------------------------------------------------------------------ *
 * Parameters
 *
 * Three layers, in this order: the exported defaults, whatever the user
 * saved in `financial_engine_settings`, then any per-request override.
 * Nothing is hardcoded inside a calculation, and the response reports
 * which layer each parameter actually came from, so a number on screen
 * can always be traced back to who chose its inputs.
 * ------------------------------------------------------------------ */
export type BreakEvenParams = {
  /** which account holds the PJ books; null reads the whole ledger */
  pjAccountId: number | null
  /** which account receives the pró-labore; null skips the paired-flow derivation */
  pfAccountId: number | null
  /** overrides the pró-labore derived from the paired PJ to PF transfer */
  proLaboreCents: number | null
  /** tax as a share of revenue, in basis points; 0 means not configured */
  taxRateBps: number
  /** what the user plans to put into the reserve this month */
  reservePlannedCents: number
  /** the margin the user wants on top of everything else */
  marginCents: number
  /**
   * Overrides the "Investimento" destination's target in
   * `availableForAllocation` (default: soma do aporte mensal das metas
   * ativas). `null` continua derivando das metas — a soma nem sempre
   * reflete quanto dá pra investir de verdade no mês (achado de 09/09/2026).
   */
  investmentPlannedCents: number | null
}

export const DEFAULT_BREAK_EVEN_PARAMS: BreakEvenParams = {
  pjAccountId: null,
  pfAccountId: null,
  proLaboreCents: null,
  taxRateBps: 0,
  reservePlannedCents: 0,
  marginCents: 0,
  investmentPlannedCents: null,
}

/** Where a parameter's value came from, reported alongside the result. */
export type ParamOrigin = 'default' | 'configurado' | 'requisição'

export async function getSettings(): Promise<BreakEvenParams> {
  const row = (await db.select().from(financialEngineSettings).where(eq(financialEngineSettings.id, 1)))[0]
  if (!row) return { ...DEFAULT_BREAK_EVEN_PARAMS }
  return {
    pjAccountId: row.pjAccountId,
    pfAccountId: row.pfAccountId,
    proLaboreCents: row.proLaboreCents,
    taxRateBps: row.taxRateBps,
    reservePlannedCents: row.reservePlannedCents,
    marginCents: row.marginCents,
    investmentPlannedCents: row.investmentPlannedCents,
  }
}

export async function setSettings(patch: Partial<BreakEvenParams>): Promise<BreakEvenParams> {
  const existing = (await db.select().from(financialEngineSettings).where(eq(financialEngineSettings.id, 1)))[0]
  if (existing) {
    await db.update(financialEngineSettings).set(patch).where(eq(financialEngineSettings.id, 1))
  } else {
    await db.insert(financialEngineSettings).values({ id: 1, ...DEFAULT_BREAK_EVEN_PARAMS, ...patch })
  }
  return getSettings()
}

/**
 * Resolves the three layers and records which one won for each key. A
 * parameter saved as the same value the default already had is reported as
 * `default`: what matters downstream is that nobody had to make a choice for
 * it, not which row it was read from.
 */
async function resolveParams(overrides: Partial<BreakEvenParams>): Promise<{
  params: BreakEvenParams
  origins: Record<keyof BreakEvenParams, ParamOrigin>
}> {
  const stored = await getSettings()
  const keys = Object.keys(DEFAULT_BREAK_EVEN_PARAMS) as Array<keyof BreakEvenParams>

  /**
   * A null override means "the query did not say", NOT "clear the saved
   * value": the route fills every absent query param with null, so a plain
   * spread would let an omitted param erase the user's own configuration.
   * Clearing a saved value is done through PUT /financial-engine/settings,
   * which is the only place that writes.
   */
  const explicit = Object.fromEntries(
    keys
      .filter((key) => overrides[key] !== undefined && overrides[key] !== null)
      .map((key) => [key, overrides[key]]),
  ) as Partial<BreakEvenParams>

  const params = { ...DEFAULT_BREAK_EVEN_PARAMS, ...stored, ...explicit }
  const origins = {} as Record<keyof BreakEvenParams, ParamOrigin>
  for (const key of keys) {
    origins[key] =
      explicit[key] !== undefined
        ? 'requisição'
        : params[key] === DEFAULT_BREAK_EVEN_PARAMS[key]
          ? 'default'
          : 'configurado'
  }
  return { params, origins }
}

/* ------------------------------------------------------------------ *
 * What was already put toward each destination inside the period
 * ------------------------------------------------------------------ */

/** Reserve contributions: buy trades on whichever assets the user flagged as reserve. */
async function reserveContributedCents(from: string, to: string): Promise<number> {
  const rows = await db.execute<{ total: number }>(sql`
    select coalesce(sum(round(t.quantity * t.unit_price_cents)), 0) as total
    from asset_trades t
    join assets a on a.id = t.asset_id
    where t.kind = 'buy'
      and a.counts_toward_reserve = true
      and t.traded_on between ${from} and ${to}
  `)
  return rows[0]?.total ?? 0
}

/** Investment contributions: buy trades on everything that is NOT the reserve. */
async function investmentContributedCents(from: string, to: string): Promise<number> {
  const rows = await db.execute<{ total: number }>(sql`
    select coalesce(sum(round(t.quantity * t.unit_price_cents) + t.fees_cents), 0) as total
    from asset_trades t
    join assets a on a.id = t.asset_id
    where t.kind = 'buy'
      and a.counts_toward_reserve = false
      and t.traded_on between ${from} and ${to}
  `)
  return rows[0]?.total ?? 0
}

/** Debt paid inside the period, from the same payment ledger `specs/debt` counts parcelas with. */
async function debtPaidCents(from: string, to: string): Promise<number> {
  const rows = await db.execute<{ total: number }>(sql`
    select coalesce(sum(amount_cents), 0) as total
    from debt_payments
    where kind = 'payment' and paid_on between ${from} and ${to}
  `)
  return rows[0]?.total ?? 0
}

/* ------------------------------------------------------------------ *
 * Disponível para alocação
 * ------------------------------------------------------------------ */
export type DestinationKey = 'debt' | 'investment' | 'free' | 'reserve'

export type Destination = {
  key: DestinationKey
  label: string
  /** null when the destination has no configured target, which is the case for "Livre" */
  targetCents: number | null
  realizedCents: number
  differenceCents: number | null
  /**
   * Same green/yellow/red judgement `specs/monthly-goals` already computes
   * for income (`targetState`) — reused, not a second formula, so "Modo
   * mês" (specs/dashboard) can color every line the same way.
   */
  state: GoalState
  /** posição na ordem de prioridade, a partir de 1 (ver `prioritizeDestinations`) */
  priority: number
  /** por que o destino está nessa posição, em uma frase curta */
  priorityReason: string
  assumptions: Assumptions
}

/**
 * Por onde começar no período (decisions/0047): o primeiro destino da ordem
 * de prioridade que ainda tem valor faltando. Sem nenhum faltando, `key` é
 * `free` e `allClear` é verdadeiro. Nulo em período já encerrado: não há
 * mais o que começar.
 */
export type AllocationRecommendation = {
  key: DestinationKey
  label: string
  /** quanto falta nesse destino; nulo quando `allClear` */
  missingCents: number | null
  /** quanto do disponível cobre esse destino: mínimo entre o disponível e o que falta (nunca negativo) */
  coverableCents: number
  allClear: boolean
}

export type AvailableForAllocation = {
  period: string
  availableCents: number
  terms: {
    consolidatedBalanceCents: number
    futureCommitmentsCents: number
    provisionedCardBillCents: number
    alreadyAllocatedCents: number
  }
  destinations: Destination[]
  recommendation: AllocationRecommendation | null
  assumptions: Assumptions
}

/**
 * Ordem de urgência entre destinos que ainda têm valor faltando: parcela de
 * dívida do mês (atraso vira multa e juros), reserva de emergência (protege o
 * resto do plano antes de investir), investimento. "Livre" fecha a lista.
 */
const URGENCY: Record<DestinationKey, number> = { debt: 0, reserve: 1, investment: 2, free: 3 }

const PENDING_REASON: Record<Exclude<DestinationKey, 'free'>, string> = {
  debt: 'parcela do mês em aberto: atraso gera multa e juros',
  reserve: 'reserva incompleta: protege o resto do plano antes de investir',
  investment: 'aporte planejado do mês ainda não feito',
}

export const PRIORITY_CRITERION =
  'primeiro os destinos com valor faltando, na ordem de urgência: parcela de dívida do mês (atraso gera multa e juros), reserva de emergência (protege antes de investir), investimento; depois os que já estão em dia; Livre por último'

const isPending = (d: Pick<Destination, 'key' | 'differenceCents'>) =>
  d.key !== 'free' && d.differenceCents !== null && d.differenceCents > 0

/** Ordena por prioridade e escreve a razão de cada posição (decisions/0047). */
export function prioritizeDestinations(unordered: Array<Omit<Destination, 'priority' | 'priorityReason'>>): Destination[] {
  return [...unordered]
    .sort((a, b) => Number(isPending(b)) - Number(isPending(a)) || URGENCY[a.key] - URGENCY[b.key])
    .map((d, i) => ({
      ...d,
      priority: i + 1,
      priorityReason:
        d.key === 'free'
          ? 'o que sobra depois dos outros destinos'
          : isPending(d)
            ? PENDING_REASON[d.key]
            : d.targetCents === null || d.targetCents === 0
              ? 'sem valor a cumprir neste período'
              : 'em dia neste período',
    }))
}

/** Ajuste hipotético do simulador. Ausente em toda chamada de produção. */
export type AvailableOverrides = { consolidatedBalanceDeltaCents?: number }

/**
 * O que não muda de um mês para o outro: saldos, cartões, reserva, metas,
 * configurações e a parcela programada. O histórico de 24 meses carrega isto
 * uma vez (antes eram ~38 consultas por mês, 914 no total).
 */
export type AvailabilityShared = {
  balances: Awaited<ReturnType<typeof accountBalances>>
  cards: Awaited<ReturnType<typeof listCards>>
  reserve: Awaited<ReturnType<typeof reserveStatus>>
  investmentGoals: Awaited<ReturnType<typeof listGoals>>
  debt: Awaited<ReturnType<typeof debtSchedule>>
  settings: Awaited<ReturnType<typeof getSettings>>
  /** só no histórico: pendências e realizado dos meses já lidos de uma vez */
  history?: {
    pendingAll: Array<{ postedOn: string; amountCents: number }>
    realized: Map<string, { reserve: number; investment: number; debt: number }>
  }
}

/**
 * Realizado de vários meses em três consultas agrupadas por mês (o histórico
 * de 24 meses fazia 3 por mês) e as pendências até o último mês numa leitura.
 */
async function historyInputs(first: string, last: string, opts: { withPending?: boolean } = {}): Promise<NonNullable<AvailabilityShared['history']>> {
  const from = periodBounds(first).start
  const to = periodBounds(last).end
  const realized = new Map<string, { reserve: number; investment: number; debt: number }>()
  const slot = (period: string) => {
    let r = realized.get(period)
    if (!r) realized.set(period, (r = { reserve: 0, investment: 0, debt: 0 }))
    return r
  }
  const trades = await db.execute<{ period: string; reserve: number; investment: number }>(sql`
    select substr(t.traded_on, 1, 7) as period,
      coalesce(sum(case when a.counts_toward_reserve then round(t.quantity * t.unit_price_cents) else 0 end), 0) as reserve,
      coalesce(sum(case when not a.counts_toward_reserve then round(t.quantity * t.unit_price_cents) + t.fees_cents else 0 end), 0) as investment
    from asset_trades t
    join assets a on a.id = t.asset_id
    where t.kind = 'buy' and t.traded_on between ${from} and ${to}
    group by 1`)
  for (const r of trades) {
    slot(r.period).reserve = Number(r.reserve)
    slot(r.period).investment = Number(r.investment)
  }
  const payments = await db.execute<{ period: string; total: number }>(sql`
    select substr(paid_on, 1, 7) as period, coalesce(sum(amount_cents), 0) as total
    from debt_payments
    where kind = 'payment' and paid_on between ${from} and ${to}
    group by 1`)
  for (const r of payments) slot(r.period).debt = Number(r.total)
  const pendingAll = opts.withPending !== false ? (await listPending('expense', { from, to })).map((p) => ({ postedOn: p.postedOn, amountCents: p.amountCents })) : []
  return { pendingAll, realized }
}

// Em sequência, não Promise.all: o pooler de transação das Edge Functions trava com
// fan-out concorrente demais numa conexão (mesmo achado de goals.ts#goalHistory).
export async function availabilityShared(): Promise<AvailabilityShared> {
  const balances = await accountBalances()
  const cards = await listCards()
  const reserve = await reserveStatus()
  // `listGoals` já devolve só as ativas.
  const investmentGoals = await listGoals()
  const debt = await debtSchedule()
  const settings = await getSettings()
  return { balances, cards, reserve, investmentGoals, debt, settings }
}

export async function availableForAllocation(
  period: string,
  overrides: AvailableOverrides = {},
  shared?: AvailabilityShared,
): Promise<AvailableForAllocation> {
  const { start, end } = periodBounds(period)

  const balanceDeltaCents = overrides.consolidatedBalanceDeltaCents ?? 0
  const { balances, cards, reserve, investmentGoals, debt, settings } = shared ?? (await availabilityShared())
  // Pending expenses, bounded by the period's end. `listPending` deliberately
  // keeps overdue rows in the list (see specs/cash-flow-reconciliation), and
  // that is the right behaviour here too: something still owed from last
  // month is still money that is not free.
  const pre = shared?.history
  const pending = pre ? pre.pendingAll.filter((p) => p.postedOn <= end) : await listPending('expense', { from: start, to: end })
  const done = pre?.realized.get(period)
  const reserveRealizedCents = pre ? (done?.reserve ?? 0) : await reserveContributedCents(start, end)
  const investmentRealizedCents = pre ? (done?.investment ?? 0) : await investmentContributedCents(start, end)
  const debtRealizedCents = pre ? (done?.debt ?? 0) : await debtPaidCents(start, end)

  // O delta entra ANTES das subtrações, porque o que a hipótese muda é
  // quanto existe em conta, não quanto está comprometido.
  const consolidatedBalanceCents = balances.reduce((sum, a) => sum + a.balanceCents, 0) + balanceDeltaCents

  const futureCommitmentsCents = pending.reduce((sum, p) => sum + Math.abs(p.amountCents), 0)
  // Fatura aberta de cada cartão (Open Finance), não o limite usado inteiro: as
  // parcelas dos meses seguintes não saem deste mês (revisão de 10/10/2026).
  // Cartão medido à mão não tem fatura: vale o limite usado, por prudência.
  const provisionedCardBillCents = cards.reduce((sum, c) => sum + (c.openBillCents ?? c.usedCents), 0)
  const alreadyAllocatedCents = reserveRealizedCents + investmentRealizedCents + debtRealizedCents

  const availableCents =
    consolidatedBalanceCents - futureCommitmentsCents - provisionedCardBillCents - alreadyAllocatedCents

  const investmentGoalsTargetCents = investmentGoals.reduce((sum, g) => sum + g.monthlyContributionCents, 0)
  // Achado de 09/09/2026: a soma das metas ativas nem sempre reflete o que
  // dá pra investir de verdade no mês (pode ficar desproporcional à renda
  // real) — `investmentPlannedCents`, quando configurado, substitui a soma
  // inteira, mesmo formato "vazio deriva" de `proLaboreCents`.
  const investmentTargetCents = settings.investmentPlannedCents ?? investmentGoalsTargetCents
  const isCurrentPeriod = period === todayIso().slice(0, 7)

  const unorderedDestinations: Array<Omit<Destination, 'priority' | 'priorityReason'>> = [
    {
      key: 'reserve',
      label: 'Reserva de emergência',
      targetCents: reserve.gapCents,
      realizedCents: reserveRealizedCents,
      differenceCents: reserve.gapCents - reserveRealizedCents,
      // targetCents aqui é o GAP restante, não uma meta mensal fixa — gap
      // zero é a reserva completa (`met`), nunca "sem meta configurada"
      // (que é o que targetState leria de um alvo igual a zero).
      state: reserve.gapCents <= 0 ? 'met' : targetState(reserveRealizedCents, reserve.gapCents, isCurrentPeriod),
      assumptions: {
        formula: 'meta = o que falta para completar a reserva; realizado = aportes do período nos ativos marcados como reserva',
        metaDaReservaCents: reserve.targetCents,
        reservaAtualCents: reserve.currentCents,
        multiplo: reserve.multiple,
        origem: 'specs/investments',
      },
    },
    {
      key: 'investment',
      label: 'Investimento',
      targetCents: investmentTargetCents,
      realizedCents: investmentRealizedCents,
      differenceCents: investmentTargetCents - investmentRealizedCents,
      state: targetState(investmentRealizedCents, investmentTargetCents, isCurrentPeriod),
      assumptions:
        settings.investmentPlannedCents !== null
          ? {
              formula: 'meta = valor informado manualmente nos parâmetros; realizado = compras do período fora da reserva',
              investimentoPlanejadoCents: settings.investmentPlannedCents,
              somaDasMetasAtivasCents: investmentGoalsTargetCents,
              origem: 'configurado nos parâmetros do motor financeiro',
            }
          : {
              formula: 'meta = soma do aporte mensal das metas de investimento ativas; realizado = compras do período fora da reserva',
              metasAtivas: investmentGoals.length,
              origem: 'specs/investments (investment_goals)',
            },
    },
    {
      key: 'debt',
      label: 'Dívida',
      targetCents: debt.scheduledCents,
      realizedCents: debtRealizedCents,
      differenceCents: debt.scheduledCents - debtRealizedCents,
      state: targetState(debtRealizedCents, debt.scheduledCents, isCurrentPeriod),
      assumptions: {
        formula: 'meta = parcelas programadas do mês; realizado = pagamentos registrados no período',
        dividasAtivas: debt.debts.length,
        parcelaMinimaTotalCents: debt.minimumCents,
        origem: 'specs/debt (debt_payments)',
      },
    },
    {
      key: 'free',
      label: 'Livre',
      targetCents: null,
      realizedCents: 0,
      differenceCents: null,
      state: 'no_target',
      assumptions: {
        formula: 'o que resta depois de compromissos, faturas abertas dos cartões e metas; por definição não tem meta configurada',
        valorDisponivelCents: availableCents,
        origem: 'este cálculo',
      },
    },
  ]

  // Por prioridade (decisions/0047): o primeiro com valor faltando é a recomendação.
  const destinations = prioritizeDestinations(unorderedDestinations)
  const first = destinations[0]!
  const firstPending = isPending(first)
  const recommendation: AllocationRecommendation | null =
    period < todayIso().slice(0, 7)
      ? null
      : {
          key: firstPending ? first.key : 'free',
          label: firstPending ? first.label : 'Livre',
          missingCents: firstPending ? first.differenceCents : null,
          coverableCents: Math.max(0, firstPending ? Math.min(availableCents, first.differenceCents!) : availableCents),
          allClear: !firstPending,
        }

  return {
    period,
    availableCents,
    terms: {
      consolidatedBalanceCents,
      futureCommitmentsCents,
      provisionedCardBillCents,
      alreadyAllocatedCents,
    },
    destinations,
    recommendation,
    assumptions: {
      formula:
        'saldo consolidado, menos compromissos futuros confirmados, menos as faturas abertas dos cartões, menos o valor já destinado a metas no período',
      periodo: period,
      intervalo: { from: start, to: end },
      saldoConsolidadoCents: consolidatedBalanceCents,
      contasSomadas: balances.length,
      compromissosFuturosCents: futureCommitmentsCents,
      compromissosFuturosCount: pending.length,
      compromissosFuturosOrigem: 'specs/cash-flow-reconciliation (transactions pendentes)',
      limiteCartaoComprometidoCents: provisionedCardBillCents,
      limiteCartaoOrigem: 'fatura aberta de cada cartão ligado ao Open Finance (o que vence neste ciclo); cartão medido à mão entra pelo limite usado, por não ter fatura',
      jaDestinadoAMetasCents: alreadyAllocatedCents,
      jaDestinadoDetalhe: {
        reservaCents: reserveRealizedCents,
        investimentoCents: investmentRealizedCents,
        dividaCents: debtRealizedCents,
      },
      ordemDosDestinos: PRIORITY_CRITERION,
      ...(balanceDeltaCents !== 0
        ? {
            ajusteHipoteticoSaldoCents: balanceDeltaCents,
            notaDeSimulacao:
              'este saldo inclui um ajuste hipotético pedido pelo simulador, não o estado real do ledger',
          }
        : {}),
    },
  }
}

export type YearlyDestinationProgress = { targetCents: number; realizedCents: number; state: GoalState }

export type YearlyDestinations = {
  year: string
  monthsElapsed: number
  investment: YearlyDestinationProgress
  debt: YearlyDestinationProgress
  reserve: YearlyDestinationProgress
}

/**
 * Item pedido em 07/09/2026: "Modo mês" (specs/dashboard) vira "Modo ano"
 * quando o seletor de período do Painel está em "Máximo" — Investimento e
 * Dívida somam o realizado/meta de cada mês já decorrido do ano (mesmas
 * três fontes de `availableForAllocation`, só que por `Promise.all` mês a
 * mês em vez de uma chamada só), igual `goalHistory` já faz pra Metas.
 *
 * Reserva é diferente dos outros dois: `reserve.gapCents` é o que FALTA
 * pra completar a reserva HOJE, não uma meta mensal recorrente — não dá
 * pra somar doze meses de "o que falta" sem inflar o alvo. Fica como
 * snapshot atual (mesma leitura de "Modo mês"), só o realizado (aportes)
 * soma o ano — o mesmo descompasso fluxo-contra-estoque que "Modo mês" já
 * tinha por mês, agora por ano.
 */
export async function yearlyDestinationsProgress(year: string): Promise<YearlyDestinations> {
  const today = todayIso()
  const currentYear = today.slice(0, 4)
  const monthsElapsed = year === currentYear ? Number(today.slice(5, 7)) : year < currentYear ? 12 : 0
  const periods = Array.from({ length: monthsElapsed }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
  const isCurrent = year === currentYear

  // A parcela programada é a mesma em todos os meses: lida uma vez, em sequência
  // (pooler das Edge Functions), em vez de uma leitura por mês.
  const { scheduledCents } = await debtSchedule()
  // O realizado dos 12 meses vem agrupado em 3 consultas (`historyInputs`), não 3 por mês.
  const realized = periods.length > 0 ? (await historyInputs(periods[0]!, periods[periods.length - 1]!, { withPending: false })).realized : new Map<string, { reserve: number; investment: number; debt: number }>()
  const perMonth = periods.map((period) => {
    const r = realized.get(period)
    return { investedCents: r?.investment ?? 0, reserveCents: r?.reserve ?? 0, debtPaid: r?.debt ?? 0, scheduledCents }
  })
  const investmentGoals = await listGoals()
  const reserve = await reserveStatus()
  const settings = await getSettings()

  const investmentRealizedCents = perMonth.reduce((sum, m) => sum + m.investedCents, 0)
  const reserveRealizedCents = perMonth.reduce((sum, m) => sum + m.reserveCents, 0)
  const debtRealizedCents = perMonth.reduce((sum, m) => sum + m.debtPaid, 0)
  const debtTargetCents = perMonth.reduce((sum, m) => sum + m.scheduledCents, 0)
  // Mesmo override de `availableForAllocation`: um valor mensal planejado
  // substitui a soma das metas, cada mês do ano decorrido pesando igual.
  const investmentMonthlyTargetCents =
    settings.investmentPlannedCents ?? investmentGoals.reduce((sum, g) => sum + g.monthlyContributionCents, 0)
  const investmentTargetCents = investmentMonthlyTargetCents * monthsElapsed

  return {
    year,
    monthsElapsed,
    investment: {
      targetCents: investmentTargetCents,
      realizedCents: investmentRealizedCents,
      state: targetState(investmentRealizedCents, investmentTargetCents, isCurrent),
    },
    debt: {
      targetCents: debtTargetCents,
      realizedCents: debtRealizedCents,
      state: targetState(debtRealizedCents, debtTargetCents, isCurrent),
    },
    reserve: {
      targetCents: reserve.gapCents,
      realizedCents: reserveRealizedCents,
      state: reserve.gapCents <= 0 ? 'met' : targetState(reserveRealizedCents, reserve.gapCents, isCurrent),
    },
  }
}

/**
 * Recordes observacionais do motor financeiro — estudo de viabilidade #5,
 * 29/08/2026. Nenhuma tabela nova: "maior disponível" reusa
 * `availableForAllocation(period)` sem alterá-la, num loop sequencial
 * (mesmo padrão de `goalHistory`/`healthScoreHistory` — nunca `Promise.all`
 * entre períodos, cada `availableForAllocation` já faz seu próprio fan-out
 * interno). "Dias desde o último saldo negativo" é uma derivação diferente
 * (saldo consolidado dia a dia, não "disponível"): soma corrida do saldo de
 * abertura de todas as contas mais os lançamentos confirmados até cada dia,
 * uma única query com janela SQL, sem precisar materializar uma linha por
 * dia em código.
 */
export type FinancialEngineRecords = {
  highestAvailable: { periodo: string; valorCents: number } | null
  daysSinceNegativeBalance: number | null
  /** null quando o saldo NUNCA ficou negativo no histórico observado */
  lastNegativeOn: string | null
}

export async function financialEngineRecords(months = 24): Promise<FinancialEngineRecords> {
  const currentPeriod = todayIso().slice(0, 7)
  const periods = periodRange(addMonths(currentPeriod, -(months - 1)), currentPeriod)

  let highestAvailable: { periodo: string; valorCents: number } | null = null
  const shared = { ...(await availabilityShared()), history: await historyInputs(periods[0]!, periods[periods.length - 1]!) }
  for (const period of periods) {
    const { availableCents } = await availableForAllocation(period, {}, shared)
    if (highestAvailable === null || availableCents > highestAvailable.valorCents) {
      highestAvailable = { periodo: period, valorCents: availableCents }
    }
  }

  const openingTotal = (
    await db.execute<{ total: number }>(sql`select coalesce(sum(opening_balance_cents), 0) as total from accounts where archived = false and kind <> 'credit_card'`)
  )[0]?.total ?? 0

  const rows = await db.execute<{ day: string; runningCents: number }>(sql`
    select
      day,
      ${openingTotal} + sum(daily_delta) over (order by day) as "runningCents"
    from (
      select posted_on as day, sum(amount_cents) as daily_delta
      from transactions
      where pending = false and ignored = false
        and account_id not in (select id from accounts where kind = 'credit_card')
      group by posted_on
    ) x
    order by day
  `)

  let lastNegativeOn: string | null = null
  for (const row of rows) {
    if (row.runningCents < 0) lastNegativeOn = row.day
  }

  const daysSinceNegativeBalance =
    lastNegativeOn === null
      ? null
      : Math.round((Date.parse(todayIso()) - Date.parse(lastNegativeOn)) / 86_400_000)

  return { highestAvailable, daysSinceNegativeBalance, lastNegativeOn }
}

/* ------------------------------------------------------------------ *
 * Ponto de equilíbrio de faturamento
 * ------------------------------------------------------------------ */
export type BreakEvenLine = {
  key: string
  label: string
  amountCents: number
  assumptions: Assumptions
}

export type BreakEven = {
  period: string
  /** null when the parameters make the equilibrium unreachable (tax at or above 100% of revenue) */
  breakEvenCents: number | null
  lines: BreakEvenLine[]
  billedCents: number
  differenceCents: number | null
  /**
   * Receita bruta dos 12 meses anteriores ao período, derivada do ledger.
   * Não entra em nenhuma conta: existe para o usuário conferir a alíquota
   * efetiva que ele mesmo configurou contra a faixa em que o faturamento
   * dele realmente está.
   */
  rbt12Cents: number
  /** meses da janela de 12 com movimento registrado; abaixo de 12 o RBT12 está incompleto */
  rbt12CoveredMonths: number
  assumptions: Assumptions
}

/**
 * Pró-labore derived from the ledger rather than typed in: the paired PJ to
 * PF transfer for the period, the same pairing `specs/dre` reconciles the
 * two columns with (services/transfers.ts). An explicit value in the params
 * overrides it, and `assumptions.origem` always says which of the two the
 * number came from.
 */
async function proLaboreFor(
  period: string,
  params: BreakEvenParams,
  origin: ParamOrigin,
): Promise<{ cents: number; origin: string }> {
  if (params.proLaboreCents !== null) {
    return {
      cents: params.proLaboreCents,
      origin: origin === 'requisição' ? 'informado na requisição' : 'valor salvo pelo usuário, sobrepondo o derivado',
    }
  }
  if (params.pjAccountId === null || params.pfAccountId === null) {
    return { cents: 0, origin: 'não derivável: contas PJ e PF não informadas' }
  }
  const { start, end } = periodBounds(period)
  const flows = await accountFlows({ from: start, to: end })
  const cents = flows.edges
    .filter((e) => e.fromAccountId === params.pjAccountId && e.toAccountId === params.pfAccountId)
    .reduce((sum, e) => sum + e.amountCents, 0)
  return { cents, origin: 'derivado do repasse pareado PJ para PF no período (specs/dre)' }
}

/**
 * The revenue at which everything already configured is covered.
 *
 * Tax is a share of revenue, which makes this an equation rather than a sum:
 * revenue = fixed + taxRate × revenue, so revenue = fixed ÷ (1 − taxRate).
 * Adding the tax on top of the fixed costs instead would understate the
 * target, because the tax owed grows with the revenue that pays it.
 */
/**
 * `includeGoals: false` responde a outra pergunta: quanto precisa entrar
 * para cobrir só o custo de existir (custos PJ, pró-labore, impostos),
 * sem as metas que o usuário escolheu perseguir — reserva planejada E
 * margem, as duas igualmente discricionárias sobre o custo real de
 * existir. Bug corrigido em 07/09/2026: só `reservePlannedCents` zerava
 * aqui; `marginCents` vazava pro "mínimo" mesmo com a legenda da tela
 * (`FinancialEngine.tsx`) dizendo explicitamente "custos, pró-labore e
 * impostos" — configurar uma margem inflava silenciosamente o número que
 * a própria legenda prometia não incluir.
 *
 * A linha de investimento planejado é REMOVIDA, não zerada. Uma linha de
 * R$ 0,00 na composição diria "a meta foi considerada e vale zero", quando
 * o que aconteceu foi o contrário: ela não entrou nesta conta. Ver
 * `specs/motor-financeiro`, "Ponto de equilíbrio mínimo e com metas".
 */
export async function breakEven(
  period: string,
  overrides: Partial<BreakEvenParams> = {},
  options: { includeGoals?: boolean } = {},
): Promise<BreakEven> {
  const includeGoals = options.includeGoals ?? true
  const { params, origins } = await resolveParams(
    includeGoals ? overrides : { ...overrides, reservePlannedCents: 0, marginCents: 0 },
  )
  const { start, end } = periodBounds(period)

  const [pjTotals, investmentGoals, reserve] = await Promise.all([
    totals({ from: start, to: end, accountId: params.pjAccountId }),
    listGoals(),
    reserveStatus(),
  ])
  const proLabore = await proLaboreFor(period, params, origins.proLaboreCents)
  // Custo fixo da PJ pela Minha empresa (decisions/0045): mediana dos meses com
  // movimento, DAS incluso, em vez do gasto parcial do mês corrente.
  let companyFixedCents: number | null = null
  try {
    companyFixedCents = (await companyOverview(period)).withdrawable?.fixedMonthlyCents ?? null
  } catch (error) {
    logCompanyFailure('financialEngine', error)
    companyFixedCents = null
  }
  const investmentGoalsTargetCents = investmentGoals.reduce((sum, g) => sum + g.monthlyContributionCents, 0)
  const plannedInvestmentCents = params.investmentPlannedCents ?? investmentGoalsTargetCents

  const lines: BreakEvenLine[] = [
    {
      key: 'pj_costs',
      label: 'Custos PJ',
      amountCents: companyFixedCents ?? pjTotals.expenseCents,
      assumptions:
        companyFixedCents !== null
          ? {
              formula: 'custo fixo mensal da PJ: mediana dos meses com movimento, DAS incluso',
              contaPJ: params.pjAccountId,
              gastoRealizadoNoPeriodoCents: pjTotals.expenseCents,
              origem: 'Minha empresa (mesmo número do retirável)',
            }
          : {
              formula: 'despesa realizada no período na conta PJ',
              contaPJ: params.pjAccountId,
              escopo: params.pjAccountId === null ? 'ledger inteiro, nenhuma conta PJ informada' : 'apenas a conta PJ informada',
              origem: 'specs/dre',
            },
    },
    {
      key: 'pro_labore',
      label: 'Retirada planejada',
      amountCents: proLabore.cents,
      assumptions: { formula: 'repasse PJ para PF do período', origem: proLabore.origin },
    },
    {
      key: 'planned_investment',
      label: 'Investimento planejado',
      amountCents: plannedInvestmentCents,
      assumptions:
        params.investmentPlannedCents !== null
          ? {
              formula: 'valor informado manualmente nos parâmetros do motor financeiro',
              investimentoPlanejadoCents: params.investmentPlannedCents,
              somaDasMetasAtivasCents: investmentGoalsTargetCents,
              origem: 'configurado nos parâmetros do motor financeiro',
            }
          : {
              formula: 'soma do aporte mensal das metas de investimento ativas',
              metasAtivas: investmentGoals.length,
              origem: 'specs/investments (investment_goals)',
            },
    },
    {
      key: 'planned_reserve',
      label: 'Reserva planejada',
      amountCents: params.reservePlannedCents,
      // The gap travels alongside without being forced into the month: the
      // break-even counts only what the user planned. Where to start closing
      // it is the Motor's recommendation (`availableForAllocation`, decisions/0047).
      assumptions: {
        formula: 'valor que o usuário planeja destinar à reserva neste mês',
        gapDaReservaCents: reserve.gapCents,
        metaDaReservaCents: reserve.targetCents,
        configurado: origins.reservePlannedCents !== 'default',
        origem: origins.reservePlannedCents,
        nota: 'o gap da reserva aparece como referência, nunca como valor assumido para o mês',
      },
    },
    {
      key: 'margin',
      label: 'Margem',
      amountCents: params.marginCents,
      assumptions: {
        formula: 'margem definida pelo usuário sobre o total',
        configurado: origins.marginCents !== 'default',
        origem: origins.marginCents,
      },
    },
  ]

  // Removida, nunca zerada: ver a nota na assinatura desta função.
  const composedLines = includeGoals ? lines : lines.filter((l) => l.key !== 'planned_investment')

  const fixedCents = composedLines.reduce((sum, l) => sum + l.amountCents, 0)
  const taxRate = params.taxRateBps / 10_000
  const reachable = taxRate < 1
  const breakEvenCents = reachable ? Math.round(fixedCents / (1 - taxRate)) : null
  const taxCents = breakEvenCents === null ? 0 : breakEvenCents - fixedCents

  /**
   * RBT12: receita bruta acumulada dos 12 meses ANTERIORES ao período de
   * apuração, derivada do ledger na conta PJ. É a base sobre a qual a
   * alíquota efetiva do Simples Nacional é calculada:
   *
   *   alíquotaEfetiva = (RBT12 × alíquotaNominal - parcelaADeduzir) / RBT12
   *
   * O sistema não calcula essa alíquota: ela depende do anexo aplicável,
   * do Fator R e de tabelas que mudam por lei, dados que este serviço não
   * tem. O que ele faz é mostrar o RBT12 ao lado da alíquota digitada, para que uma
   * alíquota nominal digitada no lugar da efetiva, ou uma alíquota que
   * envelheceu enquanto o faturamento mudava de faixa, fique visível na
   * memória de cálculo em vez de ficar embutida silenciosamente no
   * ponto de equilíbrio e, por ele, em todo preço da Precificação.
   *
   * Vale registrar por ser contraintuitivo: sob o Simples o gross-up NÃO é
   * circular. A alíquota do mês é fixada pelo RBT12, que é histórico e não
   * inclui o mês corrente, então o imposto é de fato proporcional à
   * receita do mês a uma taxa já conhecida, e `receita = custos / (1 - t)`
   * continua exato. O que precisa estar certo é o `t`.
   */
  const rbt12Window = await monthlyTotals({
    endPeriod: addMonths(period, -1),
    months: 12,
    accountId: params.pjAccountId,
  })
  const rbt12Cents = rbt12Window.reduce((sum, m) => sum + m.incomeCents, 0)
  const rbt12CoveredMonths = rbt12Window.filter((m) => m.transactionCount > 0).length

  // The tax line is appended after the equation because its value depends on
  // the result, but it is still a line of the composition, not a footnote.
  composedLines.push({
    key: 'taxes',
    label: 'Impostos estimados',
    amountCents: taxCents,
    assumptions: {
      formula: 'alíquota efetiva configurada aplicada sobre o próprio faturamento de equilíbrio',
      aliquotaEfetivaBps: params.taxRateBps,
      configurado: origins.taxRateBps !== 'default',
      origem: origins.taxRateBps,
      rbt12Cents,
      rbt12JanelaMeses: 12,
      rbt12MesesComMovimento: rbt12CoveredMonths,
      rbt12Escopo:
        params.pjAccountId === null
          ? 'ledger inteiro, nenhuma conta PJ informada'
          : 'apenas a conta PJ informada',
      nota:
        rbt12CoveredMonths < 12
          ? `o ledger cobre ${rbt12CoveredMonths} dos 12 meses anteriores: o RBT12 derivado está incompleto e a faixa do Simples que ele indicaria é menor que a real`
          : 'a alíquota do Simples Nacional é efetiva e varia com o RBT12; confira se a configurada ainda corresponde a esta faixa',
    },
  })

  const billedCents = pjTotals.incomeCents

  return {
    period,
    breakEvenCents,
    lines: composedLines,
    billedCents,
    differenceCents: breakEvenCents === null ? null : billedCents - breakEvenCents,
    rbt12Cents,
    rbt12CoveredMonths,
    assumptions: {
      formula:
        'faturamento de equilíbrio = (custos PJ + pró-labore + investimento planejado + reserva planejada + margem) ÷ (1 menos a alíquota efetiva), porque o imposto incide sobre o próprio faturamento',
      periodo: period,
      intervalo: { from: start, to: end },
      somaDosCustosFixosCents: fixedCents,
      aliquotaEfetivaBps: params.taxRateBps,
      rbt12Cents,
      rbt12MesesComMovimento: rbt12CoveredMonths,
      faturadoNoPeriodoCents: billedCents,
      parametrosUsados: params,
      // Which layer decided each parameter: o default exportado, o valor
      // salvo pelo usuário, ou um override desta requisição.
      origemDosParametros: origins,
      ...(reachable
        ? {}
        : { semDado: 'alíquota igual ou maior que 100% do faturamento: não existe ponto de equilíbrio' }),
    },
  }
}
