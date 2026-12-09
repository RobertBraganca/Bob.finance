/**
 * Regras da área Comercial (docs/specs/comercial/spec.md). Puras: a tela usa
 * no navegador e o servidor no Node; o espelho Deno em
 * `_shared/core/comercial.ts` é uma cópia idêntica. Nada aqui consulta dado.
 */

export const OPEN_STAGES = ['contact', 'meeting', 'proposal_sent', 'negotiation'] as const
export const CLOSED_STAGES = ['won', 'lost'] as const
export const DEAL_STAGES_V2 = [...OPEN_STAGES, ...CLOSED_STAGES] as const

export type OpenStage = (typeof OPEN_STAGES)[number]
export type DealStageV2 = (typeof DEAL_STAGES_V2)[number]

export const DEAL_KINDS = ['one_off', 'recurring'] as const
export type DealKindV2 = (typeof DEAL_KINDS)[number]

export const DEAL_ORIGINS = ['referral', 'instagram', 'website', 'outbound', 'past_client', 'other'] as const
export type DealOrigin = (typeof DEAL_ORIGINS)[number]

export const TOUCH_KINDS = ['call', 'meeting', 'whatsapp', 'email', 'note'] as const
export type TouchKind = (typeof TOUCH_KINDS)[number]

export const LIFECYCLE_MANUAL = ['lead', 'qualified'] as const
export type LifecycleManual = (typeof LIFECYCLE_MANUAL)[number]

export type Lifecycle = LifecycleManual | 'client' | 'recurring_client' | 'former'

export const STAGE_LABEL: Record<DealStageV2, string> = {
  contact: 'Contato feito',
  meeting: 'Reunião',
  proposal_sent: 'Proposta enviada',
  negotiation: 'Negociação',
  won: 'Ganho',
  lost: 'Perdido',
}

export const ORIGIN_LABEL: Record<DealOrigin, string> = {
  referral: 'Indicação',
  instagram: 'Instagram',
  website: 'Site',
  outbound: 'Prospecção ativa',
  past_client: 'Cliente antigo',
  other: 'Outro',
}

export const TOUCH_LABEL: Record<TouchKind, string> = {
  call: 'Ligação',
  meeting: 'Reunião',
  whatsapp: 'WhatsApp',
  email: 'E-mail',
  note: 'Nota',
}

export const LIFECYCLE_LABEL: Record<Lifecycle, string> = {
  lead: 'Lead',
  qualified: 'Qualificado',
  client: 'Cliente',
  recurring_client: 'Cliente recorrente',
  former: 'Antigo',
}

export function isOpenStage(stage: DealStageV2): stage is OpenStage {
  return (OPEN_STAGES as readonly string[]).includes(stage)
}

/* ------------------------------------------------------------------ *
 * Datas (AAAA-MM-DD como texto, sem fuso; timestamps do banco em UTC)
 * ------------------------------------------------------------------ */

const DAY_MS = 86_400_000

function isoToUtcMs(iso: string): number {
  return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))
}

function utcMsToIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

export function addDaysIso(iso: string, days: number): string {
  return utcMsToIso(isoToUtcMs(iso) + days * DAY_MS)
}

/** Dias de `from` até `to` (negativo se `to` vem antes). */
export function daysBetweenIso(from: string, to: string): number {
  return Math.round((isoToUtcMs(to) - isoToUtcMs(from)) / DAY_MS)
}

/** Soma meses mantendo o dia; se o mês não tem o dia, fica no último. */
export function addMonthsIso(iso: string, months: number): string {
  const y = Number(iso.slice(0, 4))
  const m = Number(iso.slice(5, 7)) - 1 + months
  const d = Number(iso.slice(8, 10))
  const year = y + Math.floor(m / 12)
  const month = ((m % 12) + 12) % 12
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return utcMsToIso(Date.UTC(year, month, Math.min(d, last)))
}

/**
 * A data (em São Paulo) de um timestamp `now_iso()` do banco. O Brasil não
 * tem horário de verão desde 2019, então UTC−3 fixo basta.
 */
export function timestampToDateSP(at: string): string {
  return utcMsToIso(Date.parse(at) - 3 * 3_600_000)
}

function periodOf(iso: string): string {
  return iso.slice(0, 7)
}

function shiftPeriod(period: string, n: number): string {
  const total = Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7)) - 1 + n
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`
}

/* ------------------------------------------------------------------ *
 * Contrato recorrente
 * ------------------------------------------------------------------ */

/** Último dia coberto pelo contrato; null quando não tem prazo. */
export function contractEndsOn(start: string, months: number | null): string | null {
  if (months == null) return null
  return addDaysIso(addMonthsIso(start, months), -1)
}

/* ------------------------------------------------------------------ *
 * Alertas do funil
 * ------------------------------------------------------------------ */

export const ALERT_KEYS = ['no_next_step', 'overdue_step', 'stale', 'no_value', 'contract_ending'] as const
export type AlertKey = (typeof ALERT_KEYS)[number]

export const ALERT_LABEL: Record<AlertKey, string> = {
  no_next_step: 'Sem próximo passo',
  overdue_step: 'Próximo passo atrasado',
  stale: 'Parado há mais de 30 dias',
  no_value: 'Sem valor',
  contract_ending: 'Contrato acaba em 30 dias',
}

export const STALE_DAYS = 30
export const CONTRACT_ENDING_DAYS = 30

export type AlertDeal = {
  stage: DealStageV2
  paused: boolean
  kind: DealKindV2
  valueCents: number | null
  nextStep: string | null
  nextStepOn: string | null
  contractStart: string | null
  contractMonths: number | null
  autoRenew: boolean
  /** `changed_at` da última linha de deal_stage_history */
  lastMovedAt: string
  /** `happened_on` do último toque do negócio */
  lastTouchOn: string | null
}

export function dealAlerts(deal: AlertDeal, today: string): AlertKey[] {
  const out: AlertKey[] = []
  if (deal.stage === 'won') {
    if (deal.kind === 'recurring' && deal.contractStart && !deal.autoRenew) {
      const end = contractEndsOn(deal.contractStart, deal.contractMonths)
      if (end) {
        const left = daysBetweenIso(today, end)
        if (left >= 0 && left <= CONTRACT_ENDING_DAYS) out.push('contract_ending')
      }
    }
    return out
  }
  if (!isOpenStage(deal.stage) || deal.paused) return out

  if (!deal.nextStep?.trim()) out.push('no_next_step')
  else if (deal.nextStepOn && deal.nextStepOn < today) out.push('overdue_step')

  const moved = timestampToDateSP(deal.lastMovedAt)
  const lastActivity = deal.lastTouchOn && deal.lastTouchOn > moved ? deal.lastTouchOn : moved
  if (daysBetweenIso(lastActivity, today) > STALE_DAYS) out.push('stale')

  if (!deal.valueCents) out.push('no_value')
  return out
}

/* ------------------------------------------------------------------ *
 * Ciclo de vida da empresa (calculado, nunca gravado)
 * ------------------------------------------------------------------ */

export type LifecycleWonDeal = {
  closedOn: string
  kind: DealKindV2
  contractStart: string | null
  contractMonths: number | null
  autoRenew: boolean
}

export function isContractActive(d: Omit<LifecycleWonDeal, 'closedOn'>, today: string): boolean {
  if (d.kind !== 'recurring' || !d.contractStart || d.contractStart > today) return false
  if (d.contractMonths == null || d.autoRenew) return true
  const end = contractEndsOn(d.contractStart, d.contractMonths)
  return end != null && end >= today
}

export function companyLifecycle(input: {
  manual: LifecycleManual
  wonDeals: LifecycleWonDeal[]
  /** datas das receitas ligadas à empresa (por vínculo, negócio ou documento) */
  revenueDates: string[]
  today: string
}): Lifecycle {
  const { manual, wonDeals, revenueDates, today } = input
  if (wonDeals.some((d) => isContractActive(d, today))) return 'recurring_client'
  const cutoff = addMonthsIso(today, -12)
  const dates = [...wonDeals.map((d) => d.closedOn), ...revenueDates]
  if (dates.some((d) => d >= cutoff)) return 'client'
  if (dates.length > 0) return 'former'
  return manual
}

/* ------------------------------------------------------------------ *
 * Status dos documentos → estágio do negócio
 * ------------------------------------------------------------------ */

export type StageAndPause = { stage: DealStageV2; paused: boolean }

export type QuoteStatusV1 = 'draft' | 'sent' | 'in_review' | 'needs_changes' | 'paused' | 'rejected' | 'approved'
export type ProposalStatusV1 = 'draft' | 'sent' | 'negotiating' | 'paused' | 'approved' | 'rejected'

export function stageFromQuoteStatus(status: QuoteStatusV1): StageAndPause {
  switch (status) {
    case 'draft':
      return { stage: 'contact', paused: false }
    case 'sent':
      return { stage: 'proposal_sent', paused: false }
    case 'in_review':
    case 'needs_changes':
      return { stage: 'negotiation', paused: false }
    case 'paused':
      return { stage: 'negotiation', paused: true }
    case 'approved':
      return { stage: 'won', paused: false }
    case 'rejected':
      return { stage: 'lost', paused: false }
  }
}

export function stageFromProposalStatus(status: ProposalStatusV1): StageAndPause {
  return stageFromQuoteStatus(status === 'negotiating' ? 'in_review' : status)
}

/** Ordem para escolher o documento "mais avançado" de um grupo. */
export const STAGE_RANK: Record<DealStageV2, number> = {
  contact: 0,
  meeting: 1,
  proposal_sent: 2,
  negotiation: 3,
  lost: 4,
  won: 5,
}

/* ------------------------------------------------------------------ *
 * Linha do tempo dos estágios
 * ------------------------------------------------------------------ */

export type HistoryRow = { fromStage: DealStageV2 | null; toStage: DealStageV2; paused: boolean; changedAt: string }
export type TimelineSegment = { stage: DealStageV2; from: string; to: string | null; days: number }

export function stageTimeline(history: HistoryRow[], today: string): TimelineSegment[] {
  const rows = [...history].sort((a, b) => (a.changedAt < b.changedAt ? -1 : a.changedAt > b.changedAt ? 1 : 0))
  const segments: TimelineSegment[] = []
  for (const row of rows) {
    const last = segments[segments.length - 1]
    if (last && last.stage === row.toStage) continue // pausa ou despausa
    const date = timestampToDateSP(row.changedAt)
    if (last) last.to = date
    segments.push({ stage: row.toStage, from: date, to: null, days: 0 })
  }
  for (const s of segments) {
    if (s.to == null && !isOpenStage(s.stage)) s.to = s.from
    s.days = daysBetweenIso(s.from, s.to ?? today)
  }
  return segments
}

/* ------------------------------------------------------------------ *
 * Cobranças do contrato recorrente
 * ------------------------------------------------------------------ */

export type BillingEntry = { period: string; status: 'paid' | 'pending' | 'forecast'; amountCents: number }
export type BillingMonth = { period: string; status: 'paid' | 'pending' | 'forecast' | 'missing'; amountCents: number }
export type ContractBilling = {
  months: BillingMonth[]
  paidCents: number
  pendingCents: number
  /** valor mensal menos o já lançado (pago ou a receber), somado mês a mês */
  toInvoiceCents: number
  endsOn: string | null
}

export function contractBilling(input: {
  start: string
  months: number | null
  monthlyCents: number
  today: string
  entries: BillingEntry[]
}): ContractBilling {
  const { start, months, monthlyCents, today, entries } = input
  const endsOn = contractEndsOn(start, months)
  const first = periodOf(start)
  // uma cobrança por mês de contrato (6 meses = 6 cobranças, mesmo que o
  // último dia caia no 7º mês do calendário)
  const last = months != null ? shiftPeriod(first, months - 1) : shiftPeriod(periodOf(today), 2)

  const result: BillingMonth[] = []
  let paidCents = 0
  let pendingCents = 0
  let toInvoiceCents = 0
  for (let p = first; p <= last; p = shiftPeriod(p, 1)) {
    const inMonth = entries.filter((e) => e.period === p)
    const sum = (s: BillingEntry['status']) => inMonth.filter((e) => e.status === s).reduce((a, e) => a + e.amountCents, 0)
    const paid = sum('paid')
    const pending = sum('pending')
    const forecast = sum('forecast')
    paidCents += paid
    pendingCents += pending
    const launched = paid + pending
    toInvoiceCents += Math.max(0, monthlyCents - launched)
    const status: BillingMonth['status'] = paid > 0 ? 'paid' : pending > 0 ? 'pending' : forecast > 0 ? 'forecast' : 'missing'
    result.push({ period: p, status, amountCents: launched > 0 ? launched : forecast })
  }
  return { months: result, paidCents, pendingCents, toInvoiceCents, endsOn }
}

/* ------------------------------------------------------------------ *
 * Trilha (toques manuais + eventos automáticos)
 * ------------------------------------------------------------------ */

/** Mais recente primeiro; no mesmo dia, quem tem horário vem antes, o mais tarde primeiro. */
export function mergeTrail<T extends { date: string; at: string | null }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1
    if (a.at === b.at) return 0
    if (a.at == null) return 1
    if (b.at == null) return -1
    return a.at < b.at ? 1 : -1
  })
}
