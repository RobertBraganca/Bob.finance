import { addMonths, compareWishes, WISHLIST_SCOPE_KEYS, type WishlistPriority, type WishlistScope } from '@shared/wishlist'
import { money, period as fmtPeriod, periodLong } from '../../../lib/format'

/**
 * Contas da visão "Por mês" da aba Desejos (redesign, bloco 3). Puras: a
 * tela usa no navegador e scripts/wishlist/months.test.ts no Node. Só
 * recebem desejos em aberto (status 'wanted'); quem chama filtra.
 */

export type MonthWish = {
  id: number
  name: string
  scope: WishlistScope
  priority: WishlistPriority
  estimatedCents: number | null
  targetMonth: string | null
  url: string | null
}

type ScopeCents = Record<WishlistScope, number>
const zeroScopes = (): ScopeCents => Object.fromEntries(WISHLIST_SCOPE_KEYS.map((k) => [k, 0])) as ScopeCents
const cents = (w: MonthWish) => w.estimatedCents ?? 0
const sum = (list: MonthWish[]) => list.reduce((s, w) => s + cents(w), 0)

/* ---- Loja pelo link --------------------------------------------- */

/** Rótulo de quem não tem link. */
export const NO_STORE = 'Sem loja'

/** Lojas conhecidas: trecho do hostname → nome e artigo ("no Mercado Livre", "na Amazon"). */
const KNOWN_STORES: Array<{ match: string[]; name: string; article: 'o' | 'a' }> = [
  { match: ['mercadolivre', 'mercadolibre'], name: 'Mercado Livre', article: 'o' },
  { match: ['madeiramadeira'], name: 'MadeiraMadeira', article: 'a' },
  { match: ['magazineluiza', 'magalu'], name: 'Magalu', article: 'a' },
  { match: ['casasbahia'], name: 'Casas Bahia', article: 'a' },
  { match: ['amazon'], name: 'Amazon', article: 'a' },
  { match: ['shopee'], name: 'Shopee', article: 'a' },
  { match: ['telhanorte'], name: 'Telhanorte', article: 'a' },
  { match: ['leroymerlin'], name: 'Leroy Merlin', article: 'a' },
]
/** Sufixos que não nomeiam a loja: "loja.com.br" → "loja". */
const SUFFIXES = new Set(['com', 'br', 'net', 'org', 'io', 'co', 'shop', 'store', 'online', 'app', 'uk', 'us', 'pt', 'ar', 'mx'])

/** Nome da loja a partir do link, ou null se não houver link legível. */
export function storeName(url: string | null): string | null {
  if (!url) return null
  let host: string
  try {
    host = new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase()
  } catch {
    return null
  }
  host = host.replace(/^www\./, '')
  const known = KNOWN_STORES.find((s) => s.match.some((m) => host.includes(m)))
  if (known) return known.name
  const labels = host.split('.').filter(Boolean)
  while (labels.length > 1 && SUFFIXES.has(labels[labels.length - 1]!)) labels.pop()
  const main = labels[labels.length - 1]
  if (!main) return null
  return main.charAt(0).toUpperCase() + main.slice(1)
}

/** "no Mercado Livre", "na Amazon"; loja desconhecida: "em Fulano". */
export function storeIn(store: string): string {
  const known = KNOWN_STORES.find((s) => s.name === store)
  return known ? `${known.article === 'a' ? 'na' : 'no'} ${store}` : `em ${store}`
}

/** "do Mercado Livre", "da Amazon"; loja desconhecida: "de Fulano". */
export function storeOf(store: string): string {
  const known = KNOWN_STORES.find((s) => s.name === store)
  return known ? `${known.article === 'a' ? 'da' : 'do'} ${store}` : `de ${store}`
}

export type StoreGroup = { store: string; cents: number; count: number }

/** Desejos agrupados por loja (sem link vai para "Sem loja"), maior valor primeiro. */
export function groupByStore(list: MonthWish[]): StoreGroup[] {
  const map = new Map<string, StoreGroup>()
  for (const w of list) {
    const store = storeName(w.url) ?? NO_STORE
    const g = map.get(store) ?? { store, cents: 0, count: 0 }
    g.cents += cents(w)
    g.count += 1
    map.set(store, g)
  }
  return [...map.values()].sort((a, b) => b.cents - a.cents || b.count - a.count || a.store.localeCompare(b.store, 'pt-BR'))
}

/** As `top` maiores lojas e o resto somado ("Outras N lojas"). */
export function topStores(list: MonthWish[], top = 3): { top: StoreGroup[]; others: { stores: number; cents: number; count: number } | null } {
  const groups = groupByStore(list)
  const rest = groups.slice(top)
  return {
    top: groups.slice(0, top),
    others: rest.length === 0 ? null : { stores: rest.length, cents: rest.reduce((s, g) => s + g.cents, 0), count: rest.reduce((s, g) => s + g.count, 0) },
  }
}

/* ---- Meses ------------------------------------------------------ */

/** "dezembro" (sem o ano). */
export const monthName = (p: string) => periodLong(p).split(' de ')[0]!
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** "a, b e c" */
export function joinPt(parts: string[]): string {
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`
}

/** Dias até o fim do mês de `todayIso` (YYYY-MM-DD), sem contar hoje: 16/12 → 15. */
export function daysLeftInMonth(todayIso: string): number {
  const [y, m, d] = todayIso.split('-').map(Number) as [number, number, number]
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return last - d
}

/**
 * O mês em destaque: o atual, se tem desejo marcado para ele; senão o
 * próximo mês que tem. Sem nenhum desejo com mês a partir de hoje, o atual.
 */
export function targetMonthOf(list: MonthWish[], current: string): { month: string; isCurrent: boolean } {
  const future = list.map((w) => w.targetMonth).filter((m): m is string => m !== null && m >= current)
  if (future.length === 0 || future.includes(current)) return { month: current, isCurrent: true }
  const month = future.sort()[0]!
  return { month, isCurrent: month === current }
}

export type MonthSectionKey = 'atrasados' | 'alvo' | 'seguinte' | 'depois' | 'sem-data'
export type MonthSection = { key: MonthSectionKey; title: string; items: MonthWish[]; cents: number; month: string | null }

/**
 * As seções da lista: atrasados, o mês alvo, o mês seguinte, "Mais pra
 * frente" (depois do seguinte) e "Sem data". Só as que têm desejos, cada
 * uma na ordem da lista (mês, prioridade, nome).
 */
export function monthSections(list: MonthWish[], current: string, target: string): MonthSection[] {
  const next = addMonths(target, 1)
  const buckets: Record<MonthSectionKey, MonthWish[]> = { atrasados: [], alvo: [], seguinte: [], depois: [], 'sem-data': [] }
  for (const w of [...list].sort(compareWishes)) {
    const m = w.targetMonth
    if (m === null) buckets['sem-data'].push(w)
    else if (m < current) buckets.atrasados.push(w)
    else if (m <= target) buckets.alvo.push(w)
    else if (m === next) buckets.seguinte.push(w)
    else buckets.depois.push(w)
  }
  const titles: Record<MonthSectionKey, string> = {
    atrasados: 'Atrasados',
    alvo: capitalize(periodLong(target)),
    seguinte: capitalize(periodLong(next)),
    depois: 'Mais pra frente',
    'sem-data': 'Sem data',
  }
  const months: Record<MonthSectionKey, string | null> = { atrasados: null, alvo: target, seguinte: next, depois: null, 'sem-data': null }
  return (Object.keys(buckets) as MonthSectionKey[])
    .filter((k) => buckets[k].length > 0)
    .map((k) => ({ key: k, title: titles[k], items: buckets[k], cents: sum(buckets[k]), month: months[k] }))
}

/** Em que seção cai um mês do plano (para o clique na barra). */
export function sectionForMonth(key: string, current: string, target: string): MonthSectionKey {
  if (key === 'atrasado') return 'atrasados'
  if (key === 'sem-data') return 'sem-data'
  if (key < current) return 'atrasados'
  if (key <= target) return 'alvo'
  if (key === addMonths(target, 1)) return 'seguinte'
  return 'depois'
}

/* ---- Plano por mês ---------------------------------------------- */

export type PlanColumn = { key: string; byScope: ScopeCents; cents: number; count: number }

/** Quantos meses o plano mostra antes de juntar o resto em "depois". */
export const PLAN_MAX_MONTHS = 12

/**
 * Colunas do plano: "atrasado" (se houver), cada mês do atual até o último
 * com desejo (vazios inclusive, para o espaço livre aparecer), e "sem-data"
 * no fim. Passando de `PLAN_MAX_MONTHS` meses, o resto vira "depois".
 */
export function planColumns(list: MonthWish[], current: string): PlanColumn[] {
  const col = (key: string): PlanColumn => ({ key, byScope: zeroScopes(), cents: 0, count: 0 })
  const add = (c: PlanColumn, w: MonthWish) => {
    c.byScope[w.scope] += cents(w)
    c.cents += cents(w)
    c.count += 1
  }
  const overdue = col('atrasado')
  const undated = col('sem-data')
  const later = col('depois')
  const dated = list.filter((w) => w.targetMonth !== null && w.targetMonth >= current)
  const last = dated.reduce((max, w) => (w.targetMonth! > max ? w.targetMonth! : max), current)
  const months: PlanColumn[] = []
  for (let m = current; m <= last && months.length < PLAN_MAX_MONTHS; m = addMonths(m, 1)) months.push(col(m))
  const byKey = new Map(months.map((c) => [c.key, c]))
  for (const w of list) {
    if (w.targetMonth === null) add(undated, w)
    else if (w.targetMonth < current) add(overdue, w)
    else add(byKey.get(w.targetMonth) ?? later, w)
  }
  // Sem nada com mês daqui para frente, o mês atual vazio sozinho não diz nada.
  const showMonths = dated.length > 0 ? months : []
  return [...(overdue.count ? [overdue] : []), ...showMonths, ...(later.count ? [later] : []), ...(undated.count ? [undated] : [])]
}

/** Rótulo da coluna: "Atrasados", "dez/26" (ou "dez" no compacto), "Depois", "Sem data". */
export function planLabel(key: string, compact = false): string {
  if (key === 'atrasado') return compact ? 'atras.' : 'Atrasados'
  if (key === 'sem-data') return compact ? 's/ data' : 'Sem data'
  if (key === 'depois') return 'Depois'
  return compact ? fmtPeriod(key).split('/')[0]! : fmtPeriod(key)
}

/** As frases sob o plano: o mês seguinte que pede mais e os meses livres depois do alvo. */
export function planSentences(columns: PlanColumn[], target: string): string[] {
  const out: string[] = []
  const t = columns.find((c) => c.key === target)
  const next = columns.find((c) => c.key === addMonths(target, 1))
  if (t && next && next.cents > t.cents) out.push(`${capitalize(monthName(next.key))} pede ${money(next.cents)}, mais que ${monthName(target)}.`)
  const free = columns.filter((c) => /^\d{4}-\d{2}$/.test(c.key) && c.key > target && c.count === 0).map((c) => monthName(c.key))
  if (free.length > 0) out.push(`${capitalize(joinPt(free))} ${free.length === 1 ? 'está livre' : 'estão livres'} para remarcar.`)
  return out
}

/* ---- Sugestões -------------------------------------------------- */

export type WishSuggestion =
  | { kind: 'carrinho'; store: string; title: string; body: string; count: number }
  | { kind: 'loja'; store: string; title: string; body: string; count: number }
  | { kind: 'atrasados'; title: string; body: string; count: number }

/** Fração legível: "um terço", "metade", "dois terços"; perto de nenhuma, "%". */
export function readableShare(part: number, whole: number): string {
  if (whole <= 0) return '0%'
  const r = part / whole
  const named: Array<[number, string]> = [
    [1 / 4, 'um quarto'],
    [1 / 3, 'um terço'],
    [1 / 2, 'metade'],
    [2 / 3, 'dois terços'],
    [3 / 4, 'três quartos'],
    [1, 'tudo'],
  ]
  const hit = named.find(([v]) => Math.abs(r - v) <= 0.02)
  return hit ? hit[1] : `${Math.round(r * 100)}%`
}

/**
 * Até 3 sugestões, só as que se aplicam:
 * (a) a loja com mais desejos até o fim do mês alvo (atrasados inclusive), com 2 ou mais;
 * (b) uma loja com 30% ou mais do valor do mês alvo;
 * (c) os atrasados.
 * "Sem loja" nunca vira sugestão de loja.
 */
export function wishSuggestions(list: MonthWish[], current: string, target: string): WishSuggestion[] {
  const out: WishSuggestion[] = []
  const tName = monthName(target)

  const untilTarget = list.filter((w) => w.targetMonth !== null && w.targetMonth <= target)
  const cart = groupByStore(untilTarget)
    .filter((g) => g.store !== NO_STORE && g.count >= 2)
    .sort((a, b) => b.count - a.count || b.cents - a.cents)[0]
  if (cart) {
    const late = untilTarget.filter((w) => w.targetMonth! < current && storeName(w.url) === cart.store).length
    const lateText = late === 0 ? '' : late === 1 ? ', o atrasado inclusive' : `, os ${late} atrasados inclusive`
    out.push({
      kind: 'carrinho',
      store: cart.store,
      count: cart.count,
      title: `Feche um carrinho ${storeIn(cart.store)}`,
      body: `${cart.count} desejos até ${tName}${lateText}: ${money(cart.cents)} num pedido só.`,
    })
  }

  const month = list.filter((w) => w.targetMonth === target)
  const monthCents = sum(month)
  const big = groupByStore(month).find((g) => g.store !== NO_STORE && monthCents > 0 && g.cents / monthCents >= 0.3)
  if (big) {
    const ranked = [...month].sort((a, b) => cents(b) - cents(a))
    let lead = 0
    while (lead < ranked.length && storeName(ranked[lead]!.url) === big.store) lead += 1
    out.push({
      kind: 'loja',
      store: big.store,
      count: big.count,
      title: lead >= 2 ? `Os ${lead} maiores do mês são ${storeOf(big.store)}` : `${big.store} soma ${readableShare(big.cents, monthCents)} de ${tName}`,
      body: `${big.count} ${big.count === 1 ? 'desejo' : 'desejos'}, ${money(big.cents)} de ${money(monthCents)} em ${tName}. Compare o preço antes de fechar.`,
    })
  }

  const late = list.filter((w) => w.targetMonth !== null && w.targetMonth < current)
  if (late.length > 0) {
    const months = [...new Set(late.map((w) => w.targetMonth!))].sort().map((m) => fmtPeriod(m))
    out.push({
      kind: 'atrasados',
      count: late.length,
      title: late.length === 1 ? '1 desejo atrasado' : `${late.length} desejos atrasados`,
      body: `${money(sum(late))} ${late.length === 1 ? 'marcado' : 'marcados'} para ${joinPt(months)}.`,
    })
  }
  return out.slice(0, 3)
}

/** Totais do mês alvo por destinatário, para a barra empilhada do card escuro. */
export function scopeTotals(list: MonthWish[]): ScopeCents {
  const out = zeroScopes()
  for (const w of list) out[w.scope] += cents(w)
  return out
}
