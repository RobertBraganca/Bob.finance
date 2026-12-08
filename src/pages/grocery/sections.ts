import { GROCERY_SECTIONS, searchProducts, suggestSection, type GrocerySection } from '@shared/grocery'
import type { GroceryItem, GroceryProduct } from './types'

/** Rótulo da seção. */
export const sectionLabel = (key: GrocerySection) => GROCERY_SECTIONS.find((s) => s.key === key)?.label ?? 'Outros'

/** Seção de um item: a do item, senão a do catálogo, senão a sugerida pelo nome. */
export function sectionOf(item: Pick<GroceryItem, 'productId' | 'name' | 'section'>, catalog: Map<number, GroceryProduct>): GrocerySection {
  return item.section ?? catalog.get(item.productId)?.section ?? suggestSection(item.name)
}

export type SectionFilter = GrocerySection | 'todas'

/**
 * O que a lista mostra com a busca e o chip de seção aplicados, já agrupado
 * por seção na ordem do mercado. A busca usa as mesmas regras da adição
 * (sem acento, todas as palavras, sinônimos).
 */
export function visibleGroups<T extends GroceryItem>(
  items: T[],
  catalog: Map<number, GroceryProduct>,
  query: string,
  filter: SectionFilter,
): Array<{ section: GrocerySection; label: string; items: T[] }> {
  const searched = query.trim() ? searchProducts(query, items) : items
  const bySection = new Map<GrocerySection, T[]>()
  for (const item of searched) {
    const section = sectionOf(item, catalog)
    if (filter !== 'todas' && section !== filter) continue
    bySection.set(section, [...(bySection.get(section) ?? []), item])
  }
  return GROCERY_SECTIONS.filter((s) => bySection.has(s.key)).map((s) => ({
    section: s.key,
    label: s.label,
    items: [...(bySection.get(s.key) ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
  }))
}

/** Seções que têm item na lista, com a contagem, para os chips. */
export function sectionCounts(items: GroceryItem[], catalog: Map<number, GroceryProduct>) {
  const counts = new Map<GrocerySection, number>()
  for (const item of items) {
    const s = sectionOf(item, catalog)
    counts.set(s, (counts.get(s) ?? 0) + 1)
  }
  return GROCERY_SECTIONS.filter((s) => counts.has(s.key)).map((s) => ({ ...s, count: counts.get(s.key) ?? 0 }))
}
