/**
 * Validação das rotas da área Comercial (docs/specs/comercial/spec.md), igual
 * no Fastify (server/src/routes/comercial.ts) e na Edge `pricing`. O espelho
 * Deno em `_shared/core/comercialSchemas.ts` é uma cópia com imports `.ts`.
 */
import { z } from 'zod'
import { ALERT_KEYS, DEAL_KINDS, DEAL_ORIGINS, LIFECYCLE_MANUAL, TOUCH_KINDS } from './comercial.ts'

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const text = (max: number) => z.string().max(max).nullable().optional()
const id = z.number().int().positive()
const cents = z.number().int().min(0).max(1_000_000_000)

export const idParamSchema = z.object({ id: z.coerce.number().int().positive() })

const dealFields = {
  title: z.string().trim().min(1).max(160),
  clientId: id.nullable().optional(),
  kind: z.enum(DEAL_KINDS).optional(),
  valueCents: cents.nullable().optional(),
  origin: z.enum(DEAL_ORIGINS).nullable().optional(),
  originNote: text(500),
  agreedNote: text(4000),
  nextStep: text(300),
  nextStepOn: isoDate.nullable().optional(),
  contractStart: isoDate.nullable().optional(),
  contractMonths: z.number().int().min(1).max(240).nullable().optional(),
  autoRenew: z.boolean().optional(),
  adjustmentNote: text(500),
}
export const dealCreateSchema = z.object(dealFields)
export const dealPatchSchema = z.object(dealFields).partial()

export const dealListQuerySchema = z.object({
  kind: z.enum(DEAL_KINDS).optional(),
  alert: z.enum(ALERT_KEYS).optional(),
  clientId: z.coerce.number().int().positive().optional(),
  view: z.enum(['open', 'closed', 'all']).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  q: z.string().max(160).optional(),
})

export const dealStageSchema = z.object({
  stage: z.enum(['contact', 'meeting', 'proposal_sent', 'negotiation', 'lost']),
  lostReason: z.string().trim().max(500).nullable().optional(),
})

export const dealPauseSchema = z.object({ paused: z.boolean() })

const approveQuoteSchema = z.object({
  actualPriceCents: cents.optional(),
  accountId: id.optional(),
  paidOn: isoDate.optional(),
  secondInstallmentOn: isoDate.optional(),
  recurring: z.object({ accountId: id, dueDay: z.number().int().min(1).max(31), startPeriod: period }).optional(),
})
const approveProposalSchema = z.object({
  accountId: id,
  firstDueOn: isoDate,
  installments: z.number().int().min(1).max(60).optional(),
  firstAlreadyReceived: z.boolean().optional(),
})

export const dealWinSchema = z.discriminatedUnion('via', [
  z.object({ via: z.literal('quote'), quoteId: id, approve: approveQuoteSchema }),
  z.object({ via: z.literal('proposal'), proposalId: id, approve: approveProposalSchema }),
  z.object({ via: z.literal('direct'), valueCents: cents.min(1), approve: approveProposalSchema }),
  z.object({ via: z.literal('recurring'), monthlyCents: cents.min(1), accountId: id, dueDay: z.number().int().min(1).max(31), startPeriod: period }),
])

const touchFields = {
  kind: z.enum(TOUCH_KINDS),
  happenedOn: isoDate,
  text: text(4000),
  clientId: id.nullable().optional(),
  personId: id.nullable().optional(),
  dealId: id.nullable().optional(),
}
export const touchCreateSchema = z.object(touchFields)
export const touchPatchSchema = z.object(touchFields).pick({ kind: true, happenedOn: true, text: true, personId: true }).partial()

const personFields = {
  name: z.string().trim().min(1).max(160),
  clientId: id.nullable().optional(),
  role: text(120),
  email: z.string().trim().email().max(200).nullable().optional().or(z.literal('')),
  phone: text(60),
  isPrimary: z.boolean().optional(),
  roleInDeals: text(160),
  notes: text(4000),
}
export const personCreateSchema = z.object(personFields)
export const personPatchSchema = z.object(personFields).partial()

export const peopleQuerySchema = z.object({
  q: z.string().max(160).optional(),
  clientId: z.coerce.number().int().positive().optional(),
})

export const companiesQuerySchema = z.object({
  segment: z.enum(['all', 'lead', 'qualified', 'client', 'recurring', 'no_touch_30', 'no_company']).optional(),
  q: z.string().max(160).optional(),
})

export const lifecycleSchema = z.object({ lifecycleManual: z.enum(LIFECYCLE_MANUAL) })
