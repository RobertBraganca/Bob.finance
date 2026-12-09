/**
 * Aplica supabase/migrations/20261208200000_comercial.sql.
 *
 *   npx tsx scripts/comercial/apply-schema.ts          ensaio: roda tudo numa
 *                                                      transação e desfaz
 *   npx tsx scripts/comercial/apply-schema.ts --apply  grava e registra em
 *                                                      supabase_migrations
 *
 * A migração só acrescenta, então o ensaio prova que ela roda sobre os dados
 * reais (FKs, checks, triggers) sem deixar nada para trás.
 */
import { readFileSync } from 'node:fs'
import postgres from 'postgres'

try {
  process.loadEnvFile()
} catch {
  // sem .env
}

const VERSION = '20261208200000'
const NAME = 'comercial'
const apply = process.argv.includes('--apply')
const body = readFileSync(new URL(`../../supabase/migrations/${VERSION}_${NAME}.sql`, import.meta.url), 'utf8')

function env(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} não configurado (.env)`)
  return value
}
const sql = postgres({
  host: env('SUPABASE_DB_HOST'),
  port: Number(process.env.SUPABASE_DB_PORT ?? 5432),
  username: env('SUPABASE_DB_USER'),
  password: env('SUPABASE_DB_PASSWORD'),
  database: process.env.SUPABASE_DB_NAME ?? 'postgres',
  ssl: 'require',
  max: 1,
  onnotice: () => {},
})

class Rollback extends Error {}

try {
  const already = await sql`select 1 from supabase_migrations.schema_migrations where version = ${VERSION}`
  if (already.length) {
    console.log(`${VERSION} já registrada; nada a fazer.`)
  } else {
    await sql
      .begin(async (tx) => {
        await tx.unsafe(body)
        const tables = await tx`
          select table_name from information_schema.tables
          where table_schema = 'public' and table_name in ('deals', 'deal_stage_history', 'people', 'touches')
          order by table_name`
        const cols = await tx`
          select table_name, column_name from information_schema.columns
          where table_schema = 'public'
            and ((table_name = 'clients' and column_name = 'lifecycle_manual')
              or (table_name in ('service_proposals', 'project_quotes') and column_name = 'deal_id')
              or (table_name in ('cash_flow_forecasts', 'transactions') and column_name = 'source_deal_id'))
          order by table_name`
        console.log('tabelas:', tables.map((r) => r.table_name).join(', '))
        console.log('colunas:', cols.map((r) => `${r.table_name}.${r.column_name}`).join(', '))
        // um negócio de ensaio passa pelos checks e pelo trigger
        const [d] = await tx`insert into deals (title) values ('[ensaio]') returning id, stage, opened_on`
        console.log('negócio de ensaio:', d)
        if (!apply) throw new Rollback()
        await tx`delete from deals where id = ${d!.id}`
        await tx`
          insert into supabase_migrations.schema_migrations (version, name, statements)
          values (${VERSION}, ${NAME}, array[${body}]::text[])`
      })
      .catch((e) => {
        if (!(e instanceof Rollback)) throw e
      })
    console.log(apply ? 'Aplicada e registrada.' : 'Ensaio ok, nada gravado (use --apply para gravar).')
  }
} finally {
  await sql.end()
}
