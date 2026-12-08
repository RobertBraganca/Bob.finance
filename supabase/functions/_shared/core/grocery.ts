/**
 * Contas da lista de compras (docs/specs/lista-de-compras). Puras: a tela usa
 * para o total em tempo real (sem esperar a rede) e o servidor para os KPIs,
 * com o mesmo resultado. Nada aqui consulta dado do app.
 *
 * Dinheiro em centavos inteiros; quantidade com até 3 casas (1,250 kg).
 * O preço é sempre por unidade do produto (R$/un, R$/kg, R$/L).
 */

export type GroceryUnit = 'un' | 'kg' | 'L'
export const GROCERY_UNITS: GroceryUnit[] = ['un', 'kg', 'L']

/** Nome para comparar produtos: minúsculas, sem acento, espaços colapsados. */
export function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * qty × preço unitário, TRUNCADO no centavo, como a balança e o cupom fiscal
 * (0,406 kg × R$ 39,80 = 16,1588 sai 16,15 no cupom): assim o total do
 * carrinho bate com o caixa. Conta em inteiros (milésimos de unidade) para
 * não herdar erro de ponto flutuante.
 */
export function subtotalCents(qty: number, unitPriceCents: number): number {
  const thousandths = Math.round(qty * 1000)
  return Math.floor((thousandths * unitPriceCents) / 1000)
}

export type CalcItem = {
  productId: number
  plannedQty: number
  /** quantidade real; vazia até preencher no mercado (usa a planejada) */
  qty: number | null
  unitPriceCents: number | null
  checked: boolean
  /** último preço pago em compra concluída (null: produto sem histórico) */
  lastUnitPriceCents: number | null
}

export type TripTotals = {
  /** Σ quantidade planejada × último preço, sem os itens sem histórico */
  plannedCents: number
  missingPriceCount: number
  /** Σ subtotal dos itens marcados com preço */
  realCents: number
  checkedCount: number
  checkedWithoutPriceCount: number
  totalCount: number
}

export function tripTotals(items: CalcItem[]): TripTotals {
  const totals: TripTotals = {
    plannedCents: 0,
    missingPriceCount: 0,
    realCents: 0,
    checkedCount: 0,
    checkedWithoutPriceCount: 0,
    totalCount: items.length,
  }
  for (const it of items) {
    if (it.lastUnitPriceCents === null) totals.missingPriceCount++
    else totals.plannedCents += subtotalCents(it.plannedQty, it.lastUnitPriceCents)

    if (!it.checked) continue
    totals.checkedCount++
    if (it.unitPriceCents === null) totals.checkedWithoutPriceCount++
    else totals.realCents += subtotalCents(it.qty ?? it.plannedQty, it.unitPriceCents)
  }
  return totals
}

/**
 * Quanto sobra do teto de mercado do mês. `spentCents` vem do ledger; uma
 * compra já vinculada ao lançamento real já está nele e não soma de novo.
 * Sem teto, não há saldo (null).
 */
export function budgetBalance(input: {
  capCents: number | null
  spentCents: number
  tripCents: number
  tripLinked: boolean
}): number | null {
  if (input.capCents === null) return null
  return input.capCents - input.spentCents - (input.tripLinked ? 0 : input.tripCents)
}

export type PricePoint = { productId: number; tripId: number; purchasedOn: string; unitPriceCents: number | null }

/** Último preço de cada produto: compra mais recente com preço (empate: id maior). */
export function lastPrices(points: PricePoint[]): Map<number, { unitPriceCents: number; purchasedOn: string }> {
  const best = new Map<number, PricePoint>()
  for (const p of points) {
    if (p.unitPriceCents === null) continue
    const cur = best.get(p.productId)
    if (!cur || p.purchasedOn > cur.purchasedOn || (p.purchasedOn === cur.purchasedOn && p.tripId > cur.tripId)) {
      best.set(p.productId, p)
    }
  }
  const out = new Map<number, { unitPriceCents: number; purchasedOn: string }>()
  for (const [id, p] of best) out.set(id, { unitPriceCents: p.unitPriceCents as number, purchasedOn: p.purchasedOn })
  return out
}

export type BasketItem = { productId: number; qty: number; unitPriceCents: number | null }
export type BasketIndex = { index: number | null; matched: number; total: number }

/**
 * Índice de cesta fixa entre a compra-base e outra:
 * 100 × Σ(qty_base × preço_atual) / Σ(qty_base × preço_base), só com os
 * produtos que têm preço nas duas. Comprar mais ou menos não muda o índice;
 * só o preço muda. Uma casa decimal.
 */
export function basketIndex(base: BasketItem[], current: BasketItem[]): BasketIndex {
  const now = new Map<number, number>()
  for (const c of current) if (c.unitPriceCents !== null) now.set(c.productId, c.unitPriceCents)
  const priced = base.filter((b) => b.unitPriceCents !== null)
  let numerator = 0
  let denominator = 0
  let matched = 0
  for (const b of priced) {
    const price = now.get(b.productId)
    if (price === undefined) continue
    matched++
    numerator += subtotalCents(b.qty, price)
    denominator += subtotalCents(b.qty, b.unitPriceCents as number)
  }
  const index = matched > 0 && denominator > 0 ? Math.round((numerator * 1000) / denominator) / 10 : null
  return { index, matched, total: priced.length }
}

export type BasketTrip = { tripId: number; purchasedOn: string; items: BasketItem[] }
export type BasketPoint = BasketIndex & { tripId: number; purchasedOn: string }

/** Série do índice: a primeira compra (por data, depois id) é a base 100. */
export function basketSeries(trips: BasketTrip[]): BasketPoint[] {
  const sorted = [...trips].sort((a, b) => a.purchasedOn.localeCompare(b.purchasedOn) || a.tripId - b.tripId)
  const base = sorted[0]
  if (!base) return []
  return sorted.map((t) => ({ tripId: t.tripId, purchasedOn: t.purchasedOn, ...basketIndex(base.items, t.items) }))
}

/** Variação relativa entre dois preços (0.24 = +24%); sem base, null. */
export function priceChange(firstCents: number | null, lastCents: number | null): number | null {
  if (firstCents === null || lastCents === null || firstCents <= 0) return null
  return Math.round(((lastCents - firstCents) / firstCents) * 10_000) / 10_000
}

function shiftIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Datas em que o lançamento real da compra pode cair: de −1 a +5 dias. */
export function linkWindow(purchasedOn: string): { from: string; to: string } {
  return { from: shiftIso(purchasedOn, -1), to: shiftIso(purchasedOn, 5) }
}

export type LinkCandidate = { id: number; postedOn: string; amountCents: number }

/**
 * Candidatos a lançamento real, do mais provável ao menos: valor mais perto do
 * real da compra, depois data mais perto. `differenceCents` = cobrado − lista
 * (positivo: o caixa cobrou mais do que a lista somou).
 */
export function rankLinkCandidates<T extends LinkCandidate>(
  candidates: T[],
  trip: { realCents: number; purchasedOn: string },
): Array<T & { differenceCents: number }> {
  const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000
  const target = day(trip.purchasedOn)
  return candidates
    .map((c) => ({ ...c, differenceCents: Math.abs(c.amountCents) - trip.realCents }))
    .sort(
      (a, b) =>
        Math.abs(a.differenceCents) - Math.abs(b.differenceCents) ||
        Math.abs(day(a.postedOn) - target) - Math.abs(day(b.postedOn) - target) ||
        a.id - b.id,
    )
}

/* ------------------------------------------------------------------ *
 * Seções do mercado, busca e etiqueta de balança (ajustes de 08/12/2026)
 * ------------------------------------------------------------------ */

export type GrocerySection =
  | 'hortifruti'
  | 'acougue'
  | 'padaria'
  | 'laticinios'
  | 'mercearia'
  | 'bebidas'
  | 'limpeza'
  | 'higiene'
  | 'outros'

/** Ordem aproximada do caminho no mercado; `short` é o rótulo do chip de filtro. */
export const GROCERY_SECTIONS: Array<{ key: GrocerySection; label: string; short: string }> = [
  { key: 'hortifruti', label: 'Hortifrúti', short: 'Horti' },
  { key: 'acougue', label: 'Açougue e frios', short: 'Açougue' },
  { key: 'padaria', label: 'Padaria', short: 'Padaria' },
  { key: 'laticinios', label: 'Laticínios e ovos', short: 'Laticínios' },
  { key: 'mercearia', label: 'Mercearia', short: 'Mercearia' },
  { key: 'bebidas', label: 'Bebidas', short: 'Bebidas' },
  { key: 'limpeza', label: 'Limpeza', short: 'Limpeza' },
  { key: 'higiene', label: 'Higiene', short: 'Higiene' },
  { key: 'outros', label: 'Outros', short: 'Outros' },
]
export const GROCERY_SECTION_KEYS = GROCERY_SECTIONS.map((s) => s.key)

/**
 * Regras por palavra-chave, a primeira que casa vence: por isso as exceções
 * vêm antes ("leite condensado" é mercearia antes de "leite" ser laticínio,
 * "molho de tomate" antes de "tomate" ser hortifrúti). Só sugere: a seção
 * escolhida pelo usuário é a que vale.
 */
const SECTION_RULES: Array<[GrocerySection, string[]]> = [
  ['mercearia', ['vinagre', 'dueto', 'leite condensado', 'leite em po', 'creme de leite', 'molho', 'extrato de tomate', 'batata palha', 'filtro de cafe', 'farofa']],
  ['limpeza', ['alcool', 'saco de lixo', 'saco alvejado', 'lava-roupas', 'lava roupas', 'sabao']],
  ['higiene', ['papel higienico', 'creme dental', 'pasta de dente', 'escova de dente', 'fio dental', 'sabonete', 'shampoo', 'xampu', 'condicionador', 'desodorante', 'fralda', 'absorvente', 'gilete', 'aparelho de barbear', 'barbeador', 'kit cabelo', 'cotonete', 'lenco umedecido', 'hidratante', 'protetor solar']],
  ['hortifruti', ['banana', 'maca ', 'laranja', 'limao', 'tomate', 'alface', 'cebola', 'alho ', 'batata', 'cenoura', 'fruta', 'verdura', 'legume', 'mamao', 'abacate', 'uva ', 'pera ', 'melancia', 'melao', 'abobora', 'chuchu', 'pepino', 'pimentao', 'couve', 'brocolis', 'repolho', 'manga ', 'abacaxi in natura', 'morango', 'mandioca', 'aipim', 'coentro', 'salsa', 'cheiro verde']],
  ['acougue', ['patinho', 'carne', 'frango', 'file de peito', 'coxa', 'sobrecoxa', 'linguica', 'bacon', 'presunto', 'mortadela', 'salsicha', 'queijo', 'peixe', 'alcatra', 'picanha', 'costela', 'moida', 'bife', 'acem', 'musculo', 'salame', 'peito de peru']],
  ['padaria', ['pao', 'bisnaguinha', 'torrada', 'bolo pronto', 'rosca']],
  ['laticinios', ['leite', 'iogurte', 'manteiga', 'margarina', 'requeijao', 'creme culinario', 'nata', 'ovo', 'coalhada', 'bebida lactea']],
  ['bebidas', ['refrigerante', 'suco', 'agua mineral', 'agua com gas', 'cerveja', 'vinho', 'cha ', 'energetico', 'refresco']],
  ['limpeza', ['detergente', 'amaciante', 'desinfetante', 'agua sanitaria', 'alvejante', 'cif', 'sapolio', 'saponaceo', 'esponja', 'bombril', 'palha de aco', 'multiuso', 'limpador', 'vassoura', 'pano de chao', 'lustra', 'limpa vidro', 'inseticida']],
  ['mercearia', ['arroz', 'feijao', 'acucar', 'cafe', 'macarrao', 'oleo', 'azeite', 'sal ', 'farinha', 'ketchup', 'catchup', 'mostarda', 'maionese', 'biscoito', 'bolacha', 'cookie', 'mistura para bolo', 'milho', 'ervilha', 'pipoca', 'essencia', 'aroma', 'fermento', 'achocolatado', 'cereal', 'aveia', 'tempero', 'vinagre', 'cogumelo', 'chocolate', 'atum', 'sardinha', 'granola', 'gelatina', 'goiabada', 'doce de leite', 'mel ']],
]

/**
 * Seção sugerida pelo nome; nada casou, "outros". Casa no começo de palavra
 * ("pao" não casa com "sabao"); regra que termina em espaço é palavra inteira
 * ("maca " não casa com "macarrao").
 */
export function suggestSection(name: string): GrocerySection {
  const n = ` ${normalizeName(name)} `
  for (const [section, words] of SECTION_RULES) {
    if (words.some((w) => n.includes(` ${w}`))) return section
  }
  return 'outros'
}

/** Grupos de nomes que querem dizer o mesmo produto na busca. */
const SEARCH_SYNONYMS: string[][] = [
  ['pasta de dente', 'creme dental'],
  ['sabao liquido', 'lava-roupas', 'lava roupas'],
  ['gilete', 'aparelho de barbear', 'barbeador'],
  ['bombril', 'palha de aco'],
  ['sapolio', 'saponaceo'],
  ['catchup', 'ketchup'],
  ['xampu', 'shampoo'],
  ['muçarela', 'mussarela', 'mozarela'].map(normalizeName),
]

function matchRank(query: string, name: string): number | null {
  if (name.startsWith(query)) return 0
  const tokens = query.split(' ').filter(Boolean)
  if (tokens.length === 0 || !tokens.every((t) => name.includes(t))) return null
  return tokens.every((t) => name.startsWith(t) || name.includes(` ${t}`)) ? 1 : 2
}

/**
 * Produtos que casam com a busca: sem acento nem caixa, todas as palavras
 * precisam aparecer. O nome que começa com a busca vem antes; sinônimos
 * ("pasta de dente" acha "Creme dental") vêm por último. Empate mantém a
 * ordem recebida.
 */
export function searchProducts<T extends { name: string }>(query: string, products: T[]): T[] {
  const q = normalizeName(query)
  if (!q) return []
  // Sinônimo vale quando a busca contém a frase ("pasta de dente branca") ou é
  // o começo dela, com 3 letras ou mais ("pasta" já acha "Creme dental").
  const alternatives = SEARCH_SYNONYMS.flatMap((group) => {
    const contained = group.find((w) => q.includes(w))
    if (contained) return group.filter((w) => w !== contained).map((w) => q.replace(contained, w))
    const started = q.length >= 3 ? group.find((w) => w.startsWith(q)) : undefined
    return started ? group.filter((w) => w !== started) : []
  })
  const ranked: Array<{ item: T; rank: number; at: number }> = []
  products.forEach((item, at) => {
    const name = normalizeName(item.name)
    const direct = matchRank(q, name)
    const viaSynonym = direct === null ? alternatives.map((alt) => matchRank(alt, name)).find((r) => r !== null) : null
    const rank = direct ?? (viaSynonym !== null && viaSynonym !== undefined ? 3 : null)
    if (rank !== null) ranked.push({ item, rank, at })
  })
  return ranked.sort((a, b) => a.rank - b.rank || a.at - b.at).map((r) => r.item)
}

/**
 * Preço por unidade a partir do total da etiqueta da balança (peso e valor):
 * o que reproduz exatamente o total quando existe; senão, o mais próximo
 * acima. Quantidade zero não tem preço.
 */
export function unitPriceFromLabel(qty: number, totalCents: number): number | null {
  const thousandths = Math.round(qty * 1000)
  if (thousandths <= 0 || totalCents < 0) return null
  const ideal = (totalCents * 1000) / thousandths
  const up = Math.ceil(ideal)
  const exact = [up - 1, up, up + 1]
    .filter((p) => p >= 0 && subtotalCents(qty, p) === totalCents)
    .sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal))[0]
  return exact ?? up
}
