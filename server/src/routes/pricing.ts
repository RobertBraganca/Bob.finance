import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import * as pricing from '../services/pricing'
import * as proposals from '../services/proposals'

/**
 * Precificação de projetos. See `specs/project-pricing`.
 *
 * `/pricing/simulate` is a POST that writes nothing: it takes a body too
 * large for a query string, and it is pure Simulação (`decisions/0010`).
 * Persisting is a separate, explicit call to `/pricing/quotes`.
 */
const idParam = z.object({ id: z.coerce.number().int().positive() })

const directCostSchema = z.object({
  label: z.string().min(1).max(80),
  amountCents: z.number().int(),
})

const simulateBody = z.object({
  estimatedHours: z.number().positive().max(100_000),
  directCosts: z.array(directCostSchema).max(50).optional(),
  complexityOptionId: z.number().int().positive().nullable().optional(),
  urgencyOptionId: z.number().int().positive().nullable().optional(),
  clientSizeOptionId: z.number().int().positive().nullable().optional(),
  usageRightsOptionId: z.number().int().positive().nullable().optional(),
  extraMarginBps: z.number().int().min(0).max(100_000).optional(),
  period: z.string().regex(/^\d{4}-\d{2}$/).optional(),
})

/** Condições comerciais: aceitas na criação e na edição, e (ao contrário
 * dos campos de cálculo) também depois da aprovação — não mexem em preço. */
const commercialTerms = {
  installments: z.number().int().min(1).max(60).optional(),
  paymentTerms: z.string().max(500).nullable().optional(),
}

/* ------------------------------------------------------------------ *
 * Orçamentos de serviço (decisions/0040, specs/service-proposals)
 * ------------------------------------------------------------------ */
const proposalItemSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().max(2000).nullable().optional(),
  unitPriceCents: z.number().int().min(0).max(1_000_000_000),
  quantity: z.number().positive().max(100_000),
  sourceQuoteId: z.number().int().positive().nullable().optional(),
  serviceId: z.number().int().positive().nullable().optional(),
})

const proposalFields = {
  title: z.string().trim().min(1).max(160),
  clientLabel: z.string().trim().min(1).max(160),
  clientId: z.number().int().positive().nullable().optional(),
  status: z.enum(proposals.EDITABLE_STATUSES).optional(),
  discountBps: z.number().int().min(0).max(10_000).optional(),
  validityDays: z.number().int().min(1).max(365).optional(),
  installments: z.number().int().min(1).max(60).optional(),
  paymentTerms: z.string().max(1000).nullable().optional(),
  deliveryTerms: z.string().max(1000).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
  items: z.array(proposalItemSchema).max(100),
}
const proposalCreateBody = z.object({ ...proposalFields, dealId: z.number().int().positive().nullable().optional() })
const proposalPatchBody = z.object(proposalFields).partial()

const proposalListQuery = z.object({
  q: z.string().max(160).optional(),
  status: z.string().optional(),
  sort: z.enum(proposals.PROPOSAL_SORTS).optional(),
  clientId: z.coerce.number().int().positive().optional(),
})

const statusList = (raw: string | undefined) =>
  (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is proposals.ProposalStatus => (proposals.PROPOSAL_STATUSES as readonly string[]).includes(s))

const approveProposalBody = z.object({
  accountId: z.number().int().positive(),
  firstDueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  installments: z.number().int().min(1).max(60).optional(),
  firstAlreadyReceived: z.boolean().optional(),
})

const issuerBody = z
  .object({
    businessName: z.string().max(160).nullable(),
    document: z.string().max(30).nullable(),
    email: z.string().max(160).nullable(),
    phone: z.string().max(40).nullable(),
    logoPath: z.string().max(300).nullable(),
    defaultValidityDays: z.number().int().min(1).max(365),
  })
  .partial()

export async function pricingRoutes(app: FastifyInstance) {
  /* ---------------------------------------------------------------- *
   * Settings
   * ---------------------------------------------------------------- */
  app.get('/pricing/settings', async () => ({
    settings: await pricing.getSettings(),
    defaults: pricing.DEFAULT_PRICING_SETTINGS,
  }))

  app.put('/pricing/settings', async (req) => {
    const body = z
      .object({
        availableHoursPerMonth: z.number().int().min(1).max(744).optional(),
        billablePercentageBps: z.number().int().min(1).max(10_000).optional(),
      })
      .parse(req.body)
    return { settings: await pricing.updateSettings(body), defaults: pricing.DEFAULT_PRICING_SETTINGS }
  })

  /* ---------------------------------------------------------------- *
   * Multiplier bank
   * ---------------------------------------------------------------- */
  app.get('/pricing/multipliers', async (req) => {
    const query = z.object({ dimension: z.enum(pricing.PRICING_DIMENSIONS).optional() }).parse(req.query)
    const [multipliers, byDimension] = await Promise.all([
      pricing.listMultipliers(query.dimension),
      pricing.multipliersByDimension(),
    ])
    return {
      multipliers,
      byDimension,
      dimensions: pricing.PRICING_DIMENSIONS.map((value) => ({
        value,
        label: pricing.DIMENSION_LABELS[value],
      })),
    }
  })

  app.post('/pricing/multipliers', async (req) => {
    const body = z
      .object({
        dimension: z.enum(pricing.PRICING_DIMENSIONS),
        label: z.string().min(1).max(60),
        description: z.string().max(200).nullable().optional(),
        multiplierBps: z.number().int().min(1).max(1_000_000),
        sortOrder: z.number().int().optional(),
      })
      .parse(req.body)
    return pricing.createMultiplier(body)
  })

  app.patch('/pricing/multipliers/:id', async (req) => {
    const { id } = idParam.parse(req.params)
    const body = z
      .object({
        label: z.string().min(1).max(60).optional(),
        description: z.string().max(200).nullable().optional(),
        multiplierBps: z.number().int().min(1).max(1_000_000).optional(),
        sortOrder: z.number().int().optional(),
        active: z.boolean().optional(),
      })
      .parse(req.body)
    return pricing.updateMultiplier(id, body)
  })

  app.delete('/pricing/multipliers/:id', async (req) => {
    const { id } = idParam.parse(req.params)
    return pricing.deleteMultiplier(id)
  })

  /* ---------------------------------------------------------------- *
   * Simulation and quotes
   * ---------------------------------------------------------------- */
  app.post('/pricing/simulate', async (req, reply) => {
    const body = simulateBody.parse(req.body)
    try {
      return await pricing.simulate(body)
    } catch (error) {
      // "No basis to calculate" is a state of the user's configuration, not
      // a server fault — same treatment the rest of the app gives a division
      // it refuses to make.
      if (error instanceof pricing.PricingError) return reply.code(422).send({ error: error.message })
      throw error
    }
  })

  /**
   * Os tres graficos da pagina Precificacao num pedido so: rosca por
   * status, enviado x aprovado por mes, e o funil. Antes de /quotes/:id
   * na ordem de registro para "analytics" nao ser lido como um id.
   */
  app.get('/pricing/quotes/analytics', async (req) => {
    const query = z.object({ monthsBack: z.coerce.number().int().min(1).max(60).default(12) }).parse(req.query)
    return pricing.quoteAnalytics(query.monthsBack)
  })

  app.get('/pricing/quotes', async () => ({ quotes: await pricing.listQuotes() }))

  app.post('/pricing/quotes', async (req, reply) => {
    const body = simulateBody
      .extend({
        clientLabel: z.string().min(1).max(120),
        clientId: z.number().int().positive().nullable().optional(),
        dealId: z.number().int().positive().nullable().optional(),
        ...commercialTerms,
      })
      .parse(req.body)
    try {
      return await pricing.saveQuote(body)
    } catch (error) {
      if (error instanceof pricing.PricingError) return reply.code(422).send({ error: error.message })
      throw error
    }
  })

  app.get('/pricing/quotes/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params)
    const quote = await pricing.getQuote(id)
    if (!quote) return reply.code(404).send({ error: 'cotação não encontrada' })
    return quote
  })

  app.patch('/pricing/quotes/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params)
    // Todo campo de simulateBody, mas nenhum obrigatório: um patch pode
    // tocar só um campo (ex. só directCosts) sem reenviar os outros —
    // decisions/0021, updateQuote mescla com o que já existe na linha.
    const body = simulateBody
      .omit({ period: true })
      .partial()
      .extend({ clientLabel: z.string().min(1).max(120).optional(), clientId: z.number().int().positive().nullable().optional(), ...commercialTerms })
      .parse(req.body)
    try {
      const quote = await pricing.updateQuote(id, body)
      if (!quote) return reply.code(404).send({ error: 'cotação não encontrada' })
      return quote
    } catch (error) {
      if (error instanceof pricing.PricingError) return reply.code(422).send({ error: error.message })
      throw error
    }
  })

  app.delete('/pricing/quotes/:id', async (req) => {
    const { id } = idParam.parse(req.params)
    return pricing.deleteQuote(id)
  })

  app.patch('/pricing/quotes/:id/status', async (req, reply) => {
    const { id } = idParam.parse(req.params)
    const body = z.object({ status: z.enum(pricing.QUOTE_STATUSES) }).parse(req.body)
    const quote = await pricing.setQuoteStatus(id, body.status)
    if (!quote) return reply.code(404).send({ error: 'cotação não encontrada' })
    return quote
  })

  app.post('/pricing/quotes/:id/approve', async (req, reply) => {
    const { id } = idParam.parse(req.params)
    const body = z
      .object({
        accountId: z.number().int().positive().optional(),
        paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        actualPriceCents: z.number().int().positive().optional(),
        secondInstallmentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        recurring: z
          .object({
            accountId: z.number().int().positive(),
            dueDay: z.number().int().min(1).max(28),
            startPeriod: z.string().regex(/^\d{4}-\d{2}$/),
          })
          .optional(),
      })
      .parse(req.body)
    try {
      return await pricing.approveQuote(id, body)
    } catch (error) {
      if (error instanceof pricing.PricingError) return reply.code(422).send({ error: error.message })
      throw error
    }
  })

  /* ---------------------------------------------------------------- *
   * Orçamentos de serviço (decisions/0040). Rotas fixas antes das com :id.
   * ---------------------------------------------------------------- */
  const proposalError = (reply: FastifyReply, error: unknown) => {
    if (error instanceof pricing.PricingError) return reply.code(422).send({ error: error.message })
    throw error
  }

  app.get('/pricing/proposals', async (req) => {
    const query = proposalListQuery.parse(req.query)
    return proposals.listProposals({ q: query.q, statuses: statusList(query.status), sort: query.sort, clientId: query.clientId })
  })
  app.get('/pricing/proposals/summary', async () => proposals.proposalsSummary())
  app.get('/pricing/proposals/item-suggestions', async (req) => {
    const { q } = z.object({ q: z.string().max(160).optional() }).parse(req.query)
    return { suggestions: await proposals.itemSuggestions(q) }
  })
  app.get('/pricing/proposals/client-suggestions', async () => ({ clients: await proposals.clientSuggestions() }))
  app.get('/pricing/proposals/quote-options', async () => ({ quotes: await proposals.quotesForPicker() }))
  app.get('/pricing/proposal-issuer', async () => proposals.getIssuer())
  app.put('/pricing/proposal-issuer', async (req) => proposals.updateIssuer(issuerBody.parse(req.body)))

  app.post('/pricing/proposals', async (req, reply) => {
    try {
      return await proposals.createProposal(proposalCreateBody.parse(req.body))
    } catch (error) {
      return proposalError(reply, error)
    }
  })
  app.get('/pricing/proposals/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params)
    const proposal = await proposals.getProposal(id)
    if (!proposal) return reply.code(404).send({ error: 'orçamento não encontrado' })
    return proposal
  })
  app.patch('/pricing/proposals/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params)
    try {
      const proposal = await proposals.updateProposal(id, proposalPatchBody.parse(req.body))
      if (!proposal) return reply.code(404).send({ error: 'orçamento não encontrado' })
      return proposal
    } catch (error) {
      return proposalError(reply, error)
    }
  })
  app.post('/pricing/proposals/:id/status', async (req, reply) => {
    const { id } = idParam.parse(req.params)
    const { status } = z.object({ status: z.enum(proposals.EDITABLE_STATUSES) }).parse(req.body)
    try {
      const proposal = await proposals.setProposalStatus(id, status)
      if (!proposal) return reply.code(404).send({ error: 'orçamento não encontrado' })
      return proposal
    } catch (error) {
      return proposalError(reply, error)
    }
  })
  app.post('/pricing/proposals/:id/mark-sent', async (req, reply) => {
    const { id } = idParam.parse(req.params)
    try {
      const proposal = await proposals.markProposalSent(id)
      if (!proposal) return reply.code(404).send({ error: 'orçamento não encontrado' })
      return proposal
    } catch (error) {
      return proposalError(reply, error)
    }
  })
  app.post('/pricing/proposals/:id/approve', async (req, reply) => {
    const { id } = idParam.parse(req.params)
    try {
      return await proposals.approveProposal(id, approveProposalBody.parse(req.body))
    } catch (error) {
      return proposalError(reply, error)
    }
  })
  app.post('/pricing/proposals/:id/duplicate', async (req, reply) => {
    const { id } = idParam.parse(req.params)
    const proposal = await proposals.duplicateProposal(id)
    if (!proposal) return reply.code(404).send({ error: 'orçamento não encontrado' })
    return proposal
  })
  app.delete('/pricing/proposals/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params)
    try {
      return await proposals.deleteProposal(id)
    } catch (error) {
      return proposalError(reply, error)
    }
  })
}
