import type { FastifyInstance, FastifyReply } from 'fastify'
import * as comercial from '../services/comercial'
import * as clientsService from '../services/clients'
import { PricingError } from '../services/pricing'
import {
  companiesQuerySchema,
  dealCreateSchema,
  dealListQuerySchema,
  dealPatchSchema,
  dealPauseSchema,
  dealStageSchema,
  dealWinSchema,
  idParamSchema,
  lifecycleSchema,
  peopleQuerySchema,
  personCreateSchema,
  personPatchSchema,
  touchCreateSchema,
  touchPatchSchema,
} from '../../../shared/comercialSchemas'

/**
 * Área Comercial (docs/specs/comercial/spec.md). Mesmas rotas na função Edge
 * `pricing`. Rotas fixas antes das com `:id`. ComercialError vira o status
 * dela (404, 409 ou 422); PricingError (da aprovação) vira 422.
 */

async function guarded<T>(reply: FastifyReply, run: () => Promise<T>) {
  try {
    return await run()
  } catch (error) {
    if (error instanceof comercial.ComercialError) return reply.code(error.status).send({ error: error.message })
    if (error instanceof PricingError) return reply.code(422).send({ error: error.message })
    throw error
  }
}

const id = (params: unknown) => idParamSchema.parse(params).id

export async function comercialRoutes(app: FastifyInstance) {
  /* ---- negócios ---- */
  app.get('/pricing/deals', async (req) => comercial.listDeals(dealListQuerySchema.parse(req.query)))
  app.get('/pricing/comercial/analytics', async () => comercial.comercialAnalytics())
  app.post('/pricing/deals', async (req, reply) => guarded(reply, () => comercial.createDeal(dealCreateSchema.parse(req.body))))
  app.get('/pricing/deals/:id', async (req, reply) => guarded(reply, () => comercial.dealDetail(id(req.params))))
  app.patch('/pricing/deals/:id', async (req, reply) => guarded(reply, () => comercial.updateDeal(id(req.params), dealPatchSchema.parse(req.body))))
  app.delete('/pricing/deals/:id', async (req, reply) => guarded(reply, () => comercial.deleteDeal(id(req.params))))
  app.post('/pricing/deals/:id/stage', async (req, reply) =>
    guarded(reply, () => {
      const body = dealStageSchema.parse(req.body)
      return comercial.setDealStage(id(req.params), body.stage, body.lostReason)
    }),
  )
  app.post('/pricing/deals/:id/pause', async (req, reply) =>
    guarded(reply, () => comercial.setDealPaused(id(req.params), dealPauseSchema.parse(req.body).paused)),
  )
  app.post('/pricing/deals/:id/win', async (req, reply) => guarded(reply, () => comercial.winDeal(id(req.params), dealWinSchema.parse(req.body))))
  app.post('/pricing/deals/:id/reopen', async (req, reply) => guarded(reply, () => comercial.reopenDeal(id(req.params))))

  /* ---- toques ---- */
  app.post('/pricing/touches', async (req, reply) => guarded(reply, () => comercial.createTouch(touchCreateSchema.parse(req.body))))
  app.patch('/pricing/touches/:id', async (req, reply) =>
    guarded(reply, () => comercial.updateTouch(id(req.params), touchPatchSchema.parse(req.body))),
  )
  app.delete('/pricing/touches/:id', async (req, reply) => guarded(reply, () => comercial.deleteTouch(id(req.params))))

  /* ---- pessoas ---- */
  app.get('/pricing/people', async (req) => ({ people: await comercial.listPeople(peopleQuerySchema.parse(req.query)) }))
  app.post('/pricing/people', async (req, reply) =>
    guarded(reply, () => {
      const body = personCreateSchema.parse(req.body)
      return comercial.createPerson({ ...body, email: body.email || null })
    }),
  )
  app.get('/pricing/people/:id', async (req, reply) => guarded(reply, () => comercial.personDetail(id(req.params))))
  app.patch('/pricing/people/:id', async (req, reply) =>
    guarded(reply, () => {
      const body = personPatchSchema.parse(req.body)
      return comercial.updatePerson(id(req.params), body.email === '' ? { ...body, email: null } : body)
    }),
  )
  app.delete('/pricing/people/:id', async (req, reply) => guarded(reply, () => comercial.deletePerson(id(req.params))))

  /* ---- Base e ficha da empresa ---- */
  app.get('/pricing/base/companies', async (req) => comercial.listCompanies(companiesQuerySchema.parse(req.query)))
  app.get('/pricing/companies/:id', async (req, reply) =>
    guarded(reply, async () => {
      const client = await clientsService.getClient(id(req.params))
      const extras = await comercial.companyExtras(id(req.params))
      if (!client || !extras) return reply.code(404).send({ error: 'empresa não encontrada' })
      return { ...client, ...extras }
    }),
  )
  app.patch('/pricing/companies/:id/lifecycle', async (req, reply) =>
    guarded(reply, () => comercial.setLifecycleManual(id(req.params), lifecycleSchema.parse(req.body).lifecycleManual)),
  )
}

