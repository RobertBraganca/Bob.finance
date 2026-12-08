/**
 * Contas da lista de desejos (docs/specs/lista-de-desejos). Puras: a aba
 * Desejos e o Painel de Compras usam no navegador, e os testes no Node. Nada
 * aqui consulta dado do app.
 *
 * Um desejo é uma compra planejada (pessoal, casa, pets, bebê ou Rafa) com preço
 * estimado e, opcionalmente, o mês em que se quer comprar. Ele nunca cria
 * lançamento: ao comprar, grava o valor pago e pode apontar para o lançamento
 * real (Open Finance), como a compra de mercado.
 */

/** Para quem é a compra. `hint` explica o rótulo curto no formulário. */
export const WISHLIST_SCOPES = [
  { key: 'pessoal', label: 'Pessoal', hint: 'para você' },
  { key: 'casa', label: 'Casa', hint: 'para a casa' },
  { key: 'pets', label: 'Pets', hint: 'os gatos' },
  { key: 'bebe', label: 'Bebê', hint: 'sua filha' },
  { key: 'rafa', label: 'Rafa', hint: 'compras para a Rafa' },
] as const
export type WishlistScope = (typeof WISHLIST_SCOPES)[number]['key']
export const WISHLIST_SCOPE_KEYS = WISHLIST_SCOPES.map((s) => s.key) as WishlistScope[]

export const WISHLIST_PRIORITIES = [
  { key: 'alta', label: 'Alta' },
  { key: 'media', label: 'Média' },
  { key: 'baixa', label: 'Baixa' },
] as const
export type WishlistPriority = (typeof WISHLIST_PRIORITIES)[number]['key']
export const WISHLIST_PRIORITY_KEYS = WISHLIST_PRIORITIES.map((p) => p.key) as WishlistPriority[]

export type WishlistStatus = 'wanted' | 'bought'

/** O mínimo que as contas precisam de um desejo. */
export type WishCalcItem = {
  scope: WishlistScope
  priority: WishlistPriority
  status: WishlistStatus
  estimatedCents: number | null
  /** YYYY-MM em que se quer comprar */
  targetMonth: string | null
  boughtOn: string | null
  paidCents: number | null
}

/** Meses de `from` até `to` (YYYY-MM), contando os dois: mar→mai = 3. Antes de `from` = 0. */
export function monthsUntil(from: string, to: string): number {
  const [fy, fm] = from.split('-').map(Number) as [number, number]
  const [ty, tm] = to.split('-').map(Number) as [number, number]
  return Math.max(0, (ty - fy) * 12 + (tm - fm) + 1)
}

/** YYYY-MM somado de `n` meses. */
export function addMonths(period: string, n: number): string {
  const [y, m] = period.split('-').map(Number) as [number, number]
  const total = y * 12 + (m - 1) + n
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`
}

/**
 * Quanto guardar por mês para comprar no mês-alvo: estimativa ÷ meses até lá
 * (o mês atual conta). Mês-alvo já passado (atrasado) pede o valor inteiro
 * agora. Sem estimativa ou sem mês, null.
 */
export function monthlyReserveCents(item: Pick<WishCalcItem, 'estimatedCents' | 'targetMonth'>, currentPeriod: string): number | null {
  if (item.estimatedCents === null || item.targetMonth === null) return null
  const months = Math.max(1, monthsUntil(currentPeriod, item.targetMonth))
  return Math.ceil(item.estimatedCents / months)
}

const PRIORITY_RANK: Record<WishlistPriority, number> = { alta: 0, media: 1, baixa: 2 }

/**
 * Ordem da lista de desejos em aberto: atrasados e mês mais perto primeiro,
 * sem mês no fim; no mesmo mês, prioridade; depois nome.
 */
export function compareWishes<T extends Pick<WishCalcItem, 'targetMonth' | 'priority'> & { name: string }>(a: T, b: T): number {
  const month = (x: T) => x.targetMonth ?? '9999-99'
  return month(a).localeCompare(month(b)) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.name.localeCompare(b.name, 'pt-BR')
}

export type ScopeTotals = Record<WishlistScope, number>
const zeroScopes = (): ScopeTotals => Object.fromEntries(WISHLIST_SCOPE_KEYS.map((k) => [k, 0])) as ScopeTotals

export type WishPlanBucket = {
  /** YYYY-MM, ou 'atrasado' (mês já passou) ou 'sem-data' */
  key: string
  cents: ScopeTotals
  count: number
}

export type WishlistSummary = {
  /** Σ estimativa dos desejos em aberto */
  openCents: number
  openCount: number
  /** em aberto sem preço estimado (ficam fora das somas) */
  missingEstimate: number
  openByScope: ScopeTotals
  /** em aberto com mês-alvo do mês atual até `horizon` − 1 meses à frente, mais os atrasados */
  nextCents: number
  nextCount: number
  overdueCount: number
  /** Σ reserva mensal dos desejos com mês e estimativa */
  monthlyReserveCents: number
  /** comprados no ano */
  boughtYearCents: number
  boughtYearCount: number
  boughtYearByScope: ScopeTotals
  /** Σ (estimado − pago) dos comprados no ano que tinham estimativa; positivo = saiu mais barato */
  savedVsEstimateCents: number
  /** plano por mês: atrasado, os `months` meses a partir do atual e sem data (só os que têm algo, menos os meses) */
  plan: WishPlanBucket[]
}

/**
 * Resumo para o Painel. `currentPeriod` é o mês de hoje (YYYY-MM), `year` o
 * ano dos comprados, `horizon` quantos meses contam como "próximos" (padrão 3)
 * e `months` quantos meses o plano mostra (padrão 6).
 */
export function wishlistSummary(
  items: WishCalcItem[],
  options: { currentPeriod: string; year: string; horizon?: number; months?: number },
): WishlistSummary {
  const horizon = options.horizon ?? 3
  const months = options.months ?? 6
  const lastNext = addMonths(options.currentPeriod, horizon - 1)
  const summary: WishlistSummary = {
    openCents: 0,
    openCount: 0,
    missingEstimate: 0,
    openByScope: zeroScopes(),
    nextCents: 0,
    nextCount: 0,
    overdueCount: 0,
    monthlyReserveCents: 0,
    boughtYearCents: 0,
    boughtYearCount: 0,
    boughtYearByScope: zeroScopes(),
    savedVsEstimateCents: 0,
    plan: [],
  }
  const buckets = new Map<string, WishPlanBucket>()
  const bucket = (key: string) => {
    let b = buckets.get(key)
    if (!b) {
      b = { key, cents: zeroScopes(), count: 0 }
      buckets.set(key, b)
    }
    return b
  }
  for (let i = 0; i < months; i++) bucket(addMonths(options.currentPeriod, i))

  for (const item of items) {
    if (item.status === 'bought') {
      if (item.boughtOn?.startsWith(`${options.year}-`) && item.paidCents !== null) {
        summary.boughtYearCents += item.paidCents
        summary.boughtYearCount += 1
        summary.boughtYearByScope[item.scope] += item.paidCents
        if (item.estimatedCents !== null) summary.savedVsEstimateCents += item.estimatedCents - item.paidCents
      }
      continue
    }
    summary.openCount += 1
    const cents = item.estimatedCents ?? 0
    if (item.estimatedCents === null) summary.missingEstimate += 1
    summary.openCents += cents
    summary.openByScope[item.scope] += cents

    const overdue = item.targetMonth !== null && item.targetMonth < options.currentPeriod
    if (overdue) summary.overdueCount += 1
    if (item.targetMonth !== null && item.targetMonth <= lastNext) {
      summary.nextCents += cents
      summary.nextCount += 1
    }
    const reserve = monthlyReserveCents(item, options.currentPeriod)
    if (reserve !== null) summary.monthlyReserveCents += reserve

    const key = item.targetMonth === null ? 'sem-data' : overdue ? 'atrasado' : item.targetMonth
    if (key === 'sem-data' || key === 'atrasado' || buckets.has(key)) {
      const b = bucket(key)
      b.cents[item.scope] += cents
      b.count += 1
    }
  }

  const ordered = [...buckets.values()].filter((b) => b.key !== 'atrasado' && b.key !== 'sem-data').sort((a, b) => a.key.localeCompare(b.key))
  const overdue = buckets.get('atrasado')
  const undated = buckets.get('sem-data')
  summary.plan = [...(overdue ? [overdue] : []), ...ordered, ...(undated ? [undated] : [])]
  return summary
}

/** Janela de datas dos lançamentos candidatos a vínculo: 3 dias antes a 7 depois da compra. */
export function wishLinkWindow(boughtOn: string): { from: string; to: string } {
  const shift = (iso: string, days: number) => {
    const d = new Date(`${iso}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + days)
    return d.toISOString().slice(0, 10)
  }
  return { from: shift(boughtOn, -3), to: shift(boughtOn, 7) }
}
