import { readFileSync } from 'node:fs'
import { and, eq, sql } from 'drizzle-orm'
import { db } from '../server/src/db/client'
import { groceryProducts, groceryTripItems, groceryTrips } from '../server/src/db/schema'
import { normalizeName, suggestSection, type GroceryUnit } from '../shared/grocery'
import * as grocery from '../server/src/services/grocery'

/**
 * Corrige uma compra concluída pelo cupom fiscal e dá seção aos produtos
 * (ajustes de 08/12/2026 da lista de compras).
 *
 *   npx.cmd tsx scripts/grocery-fix-trip.ts data/grocery-fix-2026-12-08.json            (simula)
 *   npx.cmd tsx scripts/grocery-fix-trip.ts data/grocery-fix-2026-12-08.json --gravar   (grava)
 *
 * Numa transação: renomeia produtos para o nome genérico, troca os itens
 * MARCADOS da compra pelos do cupom (os não marcados ficam como estão), arquiva
 * duplicatas e grava a seção sugerida pelo nome em todo produto ainda em
 * "outros". Simulação desfaz tudo no fim e mostra o total contra o do cupom.
 */

type Fix = {
  tripId: number
  purchasedOn: string
  renames: Array<{ from: string; to: string }>
  archive: Array<{ name: string }>
  items: Array<{ name: string; unit: GroceryUnit; qty: number; unitPriceCents: number }>
}

const file = process.argv[2]
const write = process.argv.includes('--gravar')
if (!file) {
  console.error('uso: tsx scripts/grocery-fix-trip.ts <arquivo.json> [--gravar]')
  process.exit(1)
}
const fix = JSON.parse(readFileSync(file, 'utf8')) as Fix
class DryRun extends Error {}

async function main() {
  try {
    await db.transaction(async (tx) => {
      const hasSection = await tx.execute<{ n: number }>(
        sql`select count(*)::int n from information_schema.columns where table_name = 'grocery_products' and column_name = 'section'`,
      )
      if (!hasSection[0]?.n) {
        if (write) throw new Error('A coluna section não existe: aplique a migração 20261208120000_grocery_sections antes de gravar.')
        // Simulação: aplica a migração dentro da transação, que é desfeita no fim.
        await tx.execute(sql`set local client_min_messages = warning`)
        await tx.execute(sql.raw(readFileSync(new URL('../supabase/migrations/20261208120000_grocery_sections.sql', import.meta.url), 'utf8')))
      }
      const byKey = async (name: string) =>
        (await tx.select().from(groceryProducts).where(eq(groceryProducts.nameKey, normalizeName(name))))[0] ?? null

      for (const r of fix.renames) {
        const p = await byKey(r.from)
        if (!p) {
          if (await byKey(r.to)) continue // já renomeado numa execução anterior
          throw new Error(`renomear: "${r.from}" não existe`)
        }
        await grocery.updateProduct(p.id, { name: r.to }, tx)
      }

      const [trip] = await tx.select().from(groceryTrips).where(eq(groceryTrips.id, fix.tripId))
      if (!trip || trip.status !== 'done' || trip.purchasedOn !== fix.purchasedOn) {
        throw new Error(`compra ${fix.tripId} não está concluída em ${fix.purchasedOn}`)
      }
      await tx.delete(groceryTripItems).where(and(eq(groceryTripItems.tripId, trip.id), eq(groceryTripItems.checked, true)))

      const seen = new Set<number>()
      for (const item of fix.items) {
        const { product } = await grocery.createProduct({ name: item.name, unit: item.unit }, tx)
        if (product.unit !== item.unit) throw new Error(`${item.name}: cadastrado em ${product.unit}, o cupom pede ${item.unit}`)
        if (seen.has(product.id)) throw new Error(`${item.name} aparece duas vezes no arquivo`)
        seen.add(product.id)
        await tx
          .insert(groceryTripItems)
          .values({ tripId: trip.id, productId: product.id, plannedQty: item.qty, qty: item.qty, unitPriceCents: item.unitPriceCents, checked: true, clientRev: 1 })
          .onConflictDoUpdate({
            target: [groceryTripItems.tripId, groceryTripItems.productId],
            set: { qty: item.qty, unitPriceCents: item.unitPriceCents, checked: true },
          })
      }

      for (const a of fix.archive) {
        const p = await byKey(a.name)
        if (p) await grocery.updateProduct(p.id, { archived: true }, tx)
      }

      const products = await tx.select({ id: groceryProducts.id, name: groceryProducts.name, section: groceryProducts.section }).from(groceryProducts)
      let sectioned = 0
      for (const p of products) {
        if (p.section !== 'outros') continue
        const s = suggestSection(p.name)
        if (s === 'outros') continue
        await tx.update(groceryProducts).set({ section: s }).where(eq(groceryProducts.id, p.id))
        sectioned++
      }

      const result = await grocery.getTrip(trip.id, tx)
      const unchecked = await tx.execute<{ n: number }>(sql`select count(*)::int n from grocery_trip_items where trip_id = ${trip.id} and checked = false`)
      console.log(`compra ${trip.id} (${trip.purchasedOn}): ${result.totals.checkedCount} itens marcados, R$ ${(result.totals.realCents / 100).toFixed(2)}; ${unchecked[0]?.n ?? 0} não marcados mantidos`)
      console.log(`renomeados: ${fix.renames.length}; arquivados: ${fix.archive.length}; seção gravada em ${sectioned} produtos`)
      if (!write) throw new DryRun()
    })
  } catch (error) {
    if (!(error instanceof DryRun)) throw error
    console.log('Simulação: nada gravado. Rode com --gravar para gravar.')
  }
  process.exit(0)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
