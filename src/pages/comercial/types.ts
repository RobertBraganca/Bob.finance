import type {
  AlertKey,
  BillingMonth,
  DealKindV2,
  DealOrigin,
  DealStageV2,
  Lifecycle,
  LifecycleManual,
  OpenStage,
  TimelineSegment,
  TouchKind,
} from '@shared/comercial'
import type { IconName } from '../../components/ui'

/**
 * Área Comercial (docs/specs/comercial/spec.md) no formato que as rotas de
 * `server/src/services/comercial.ts` devolvem.
 */

export type Deal = {
  id: number
  title: string
  clientId: number | null
  stage: DealStageV2
  paused: boolean
  kind: DealKindV2
  valueCents: number | null
  lostReason: string | null
  origin: DealOrigin | null
  originNote: string | null
  agreedNote: string | null
  nextStep: string | null
  nextStepOn: string | null
  contractStart: string | null
  contractMonths: number | null
  autoRenew: boolean
  adjustmentNote: string | null
  openedOn: string
  closedOn: string | null
  createdAt: string
  updatedAt: string
}

export type DealListItem = Deal & {
  clientName: string | null
  alerts: AlertKey[]
  daysInStage: number
  lastMovedAt: string
  documentCount: number
}

export type DealsResponse = {
  deals: DealListItem[]
  summary: {
    openCount: number
    openValueCents: number
    noValueCount: number
    byStage: Record<OpenStage, { count: number; valueCents: number }>
    alerts: Record<AlertKey, number>
  }
}

export type TrailItem = {
  key: string
  date: string
  at: string | null
  type: 'touch' | 'stage' | 'document' | 'revenue'
  title: string
  text: string | null
  touchId?: number
  touchKind?: TouchKind
  dealId?: number | null
  dealTitle?: string | null
  personName?: string | null
  amountCents?: number
}

export type Person = {
  id: number
  clientId: number | null
  name: string
  role: string | null
  email: string | null
  phone: string | null
  isPrimary: boolean
  roleInDeals: string | null
  notes: string | null
}

export type DealDocument = {
  kind: 'quote' | 'proposal'
  id: number
  label: string
  status: string
  valueCents: number
  createdAt: string
  sentAt: string | null
}

export type DealDetail = {
  deal: Deal
  client: { id: number; name: string } | null
  people: Person[]
  alerts: AlertKey[]
  timeline: TimelineSegment[]
  cycleDays: number
  documents: DealDocument[]
  revenue: Array<{ id: number; postedOn: string; description: string; amountCents: number; pending: boolean; forecastId: number | null }>
  revenueReceivedCents: number
  billing: {
    months: BillingMonth[]
    paidCents: number
    pendingCents: number
    toInvoiceCents: number
    endsOn: string | null
  } | null
  trail: TrailItem[]
}

export type CompanyRow = {
  id: number
  name: string
  segment: string | null
  lifecycle: Lifecycle
  lifecycleManual: LifecycleManual
  lastTouchOn: string | null
  openDeals: number
  revenueYearCents: number
  origin: DealOrigin | null
  originLabel: string | null
}

export type BaseSegment = 'all' | 'lead' | 'qualified' | 'client' | 'recurring' | 'no_touch_30' | 'no_company'

export type CompaniesResponse = {
  companies: CompanyRow[]
  orphanDeals: Array<{ id: number; title: string; stage: DealStageV2; valueCents: number | null; openedOn: string }>
  counts: Record<BaseSegment, number>
}

export type PersonRow = Person & { clientName: string | null; lastTouchOn: string | null }

export type CompanyExtras = {
  lifecycle: Lifecycle
  lifecycleManual: LifecycleManual
  lifecycleEditable: boolean
  people: Person[]
  deals: Deal[]
  trail: TrailItem[]
}

export type PersonDetail = {
  person: Person
  client: { id: number; name: string } | null
  deals: Deal[]
  trail: TrailItem[]
}

export const TOUCH_ICON: Record<TouchKind, IconName> = {
  call: 'bell',
  meeting: 'calendar',
  whatsapp: 'message',
  email: 'send',
  note: 'pencil',
}

export const TRAIL_ICON: Record<TrailItem['type'], IconName> = {
  touch: 'message',
  stage: 'arrowRight',
  document: 'file',
  revenue: 'banknote',
}

/** Tom do selo de ciclo de vida: cliente é o único "bom"; antigo é neutro. */
export const LIFECYCLE_BADGE: Record<Lifecycle, string> = {
  lead: 'badge',
  qualified: 'badge badge--info',
  client: 'badge badge--good',
  recurring_client: 'badge badge--good',
  former: 'badge',
}
