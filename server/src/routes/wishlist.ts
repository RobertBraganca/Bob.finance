import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import * as wishlist from '../services/wishlist'
import { WISHLIST_PRIORITY_KEYS, WISHLIST_SCOPE_KEYS, type WishlistPriority, type WishlistScope } from '../core/wishlist'

/**
 * Lista de desejos em Compras (docs/specs/lista-de-desejos). Mesmas rotas da
 * função Edge `ledger` (`/wishlist/**`). WishlistError vira o status dela
 * (404/409/422). O resumo do Painel é conta pura no navegador sobre
 * GET /wishlist, sem rota própria.
 */

const idParam = z.object({ id: z.coerce.number().int().positive() })
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const scope = z.enum(WISHLIST_SCOPE_KEYS as [WishlistScope, ...WishlistScope[]])
const priority = z.enum(WISHLIST_PRIORITY_KEYS as [WishlistPriority, ...WishlistPriority[]])
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const cents = z.number().int().min(0).max(100_000_000_000)
const url = z.string().trim().max(2000).url().refine((u) => /^https?:\/\//i.test(u), 'use um link http ou https')
const fields = {
  name: z.string().trim().min(1).max(160),
  scope,
  priority: priority.optional(),
  estimatedCents: cents.nullable().optional(),
  targetMonth: month.nullable().optional(),
  url: url.nullable().optional().or(z.literal('').transform(() => null)),
  notes: z.string().max(2000).nullable().optional(),
}

export const wishlistBodies = {
  create: z.object(fields),
  patch: z.object({ ...fields, name: fields.name.optional(), scope: scope.optional(), paidCents: cents.optional(), boughtOn: isoDate.optional() }),
  buy: z.object({ paidCents: cents.optional(), boughtOn: isoDate.optional() }),
  link: z.object({ transactionId: z.number().int().positive() }),
}

async function guarded<T>(reply: FastifyReply, work: () => Promise<T>) {
  try {
    return await work()
  } catch (error) {
    if (error instanceof wishlist.WishlistError) return reply.code(error.status).send({ error: error.message })
    throw error
  }
}

export async function wishlistRoutes(app: FastifyInstance) {
  app.get('/wishlist', async () => ({ items: await wishlist.listWishes() }))
  app.post('/wishlist', async (req, reply) => guarded(reply, () => wishlist.createWish(wishlistBodies.create.parse(req.body))))
  app.patch('/wishlist/:id', async (req, reply) =>
    guarded(reply, () => wishlist.updateWish(idParam.parse(req.params).id, wishlistBodies.patch.parse(req.body))),
  )
  app.delete('/wishlist/:id', async (req, reply) => guarded(reply, () => wishlist.deleteWish(idParam.parse(req.params).id)))
  app.post('/wishlist/:id/buy', async (req, reply) =>
    guarded(reply, () => wishlist.buyWish(idParam.parse(req.params).id, wishlistBodies.buy.parse(req.body ?? {}))),
  )
  app.post('/wishlist/:id/reopen', async (req, reply) => guarded(reply, () => wishlist.reopenWish(idParam.parse(req.params).id)))
  app.get('/wishlist/:id/link-candidates', async (req, reply) =>
    guarded(reply, async () => ({ candidates: await wishlist.wishLinkCandidates(idParam.parse(req.params).id) })),
  )
  app.post('/wishlist/:id/link', async (req, reply) =>
    guarded(reply, () => wishlist.linkWish(idParam.parse(req.params).id, wishlistBodies.link.parse(req.body).transactionId)),
  )
  app.delete('/wishlist/:id/link', async (req, reply) => guarded(reply, () => wishlist.unlinkWish(idParam.parse(req.params).id)))
}
