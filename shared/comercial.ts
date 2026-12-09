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
