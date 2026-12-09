/**
 * Copia o código de servidor da área Comercial para o espelho Deno
 * (`supabase/functions/_shared`), trocando os imports relativos para `.ts`.
 * Uso: node scripts/comercial/mirror.cjs
 */
const fs = require('fs')
const path = require('path')
const root = path.resolve(__dirname, '../..')

const withTs = (src) => src.replace(/(from\s+'(\.{1,2}\/[^']+?))(?<!\.ts)'/g, "$1.ts'")

const services = ['comercial', 'dealLinks', 'clients', 'pricing', 'proposals', 'cashFlow']
for (const name of services) {
  const from = path.join(root, 'server/src/services', `${name}.ts`)
  const to = path.join(root, 'supabase/functions/_shared/services', `${name}.ts`)
  fs.writeFileSync(to, withTs(fs.readFileSync(from, 'utf8')))
  console.log('services/' + name)
}
for (const name of ['comercial', 'comercialSchemas']) {
  const from = path.join(root, 'shared', `${name}.ts`)
  const to = path.join(root, 'supabase/functions/_shared/core', `${name}.ts`)
  fs.writeFileSync(to, withTs(fs.readFileSync(from, 'utf8')))
  console.log('core/' + name)
}
