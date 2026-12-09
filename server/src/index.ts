import Fastify from 'fastify'
import cors from '@fastify/cors'
import { ZodError } from 'zod'
import { seed } from './db/seed'
import { ledgerRoutes } from './routes/ledger'
import { insightsRoutes } from './routes/insights'
import { pricingRoutes } from './routes/pricing'
import { assistantRoutes } from './routes/assistant'
import { clientsRoutes } from './routes/clients'
import { comercialRoutes } from './routes/comercial'
import { groceryRoutes } from './routes/grocery'
import { wishlistRoutes } from './routes/wishlist'
import { accountantRoutes } from './routes/accountant'
import { simulateRoutes } from './routes/simulate'
import { friendlyErrorMessage } from './core/errors'
import { runInRequestScope } from './core/requestCache'

// Secrets (e.g. BRAPI_TOKEN) live in .env, gitignored — never hardcoded in
// source. Missing the file is fine (local dev without any external API
// keys configured yet), so this is a no-op rather than a startup failure.
try {
  process.loadEnvFile()
} catch {
  // no .env — every process.env.* read below just stays undefined
}

/**
 * Deliberately NOT `PORT`: dev tooling and preview harnesses set that for the
 * web server, and the API silently stealing it collides with Vite.
 */
const PORT = Number(process.env.FINANCE_API_PORT ?? 3001)
const HOST = process.env.FINANCE_API_HOST ?? '127.0.0.1'

const app = Fastify({
  logger: { transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } } },
  // Statements are text; 25 MB covers years of history in one upload.
  bodyLimit: 25 * 1024 * 1024,
})

// Um escopo de cache por requisição (core/requestCache): as telas leem as mesmas
// funções caras várias vezes, e aqui cada uma roda uma vez por requisição.
app.addHook('onRequest', (_req, _reply, done) => runInRequestScope(done))

// Zod failures are user input problems, not server faults.
app.setErrorHandler((error: unknown, _req, reply) => {
  if (error instanceof ZodError) {
    return reply.code(400).send({ error: 'dados inválidos', issues: error.issues })
  }
  app.log.error(error)
  const status =
    typeof error === 'object' && error !== null && 'statusCode' in error
      ? Number((error as { statusCode?: number }).statusCode) || 500
      : 500
  return reply.code(status).send({ error: friendlyErrorMessage(error) })
})

await app.register(cors, { origin: true })
await app.register(ledgerRoutes, { prefix: '/api' })
await app.register(insightsRoutes, { prefix: '/api' })
await app.register(pricingRoutes, { prefix: '/api' })
await app.register(simulateRoutes, { prefix: '/api' })
await app.register(assistantRoutes, { prefix: '/api' })
await app.register(clientsRoutes, { prefix: '/api' })
await app.register(comercialRoutes, { prefix: '/api' })
await app.register(groceryRoutes, { prefix: '/api' })
await app.register(wishlistRoutes, { prefix: '/api' })
await app.register(accountantRoutes, { prefix: '/api' })

app.get('/api/health', async () => ({ ok: true, db: 'supabase' }))

// Seed on boot: `npm run dev` is the only setup step there is. Schema
// migrations run separately via `supabase db push` (decisions/0026).
const seeded = await seed()

await app.listen({ port: PORT, host: HOST })
app.log.info(
  `Supabase (BOB.FINANÇA) — ${seeded.categories} categorias, ${seeded.profiles} perfis, ${seeded.rules} regras`,
)
