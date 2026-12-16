import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { money } from '../../lib/format'
import { todayIso } from '../../lib/period'
import { Card, LoadError, Money, Pill, SkeletonStats, Slab } from '../../components/ui'
import { AnnualPaceChart } from '../../components/charts/AnnualPaceChart'
import { BasketIndexChart } from '../../components/charts/GroceryCharts'
import { LinkModal } from './LinkModal'
import { WishlistPanel } from './wishlist/WishlistPanel'
import { GrKpi, PriceCard, TripsCard, fmtIndexValue, indexSpan, peakMonthNote } from './panel/PanelParts'
import { groceryKeys } from './useGrocery'
import { fmtIndex, type GroceryAnalytics, type TripSummary } from './types'

/**
 * Painel de Compras (Etapa 4). Mercado: quanto a mesma cesta encareceu
 * (índice de cesta fixa, das listas), quanto se gasta no ano (o real, do
 * ledger), as compras concluídas com o vínculo ao lançamento e o preço por
 * produto. Lista de desejos: o resumo e o plano (WishlistPanel). O ano vem
 * do seletor no contexto da página.
 */
export function AnalysisTab({ year, onOpenWishlist }: { year: string; onOpenWishlist: () => void }) {
  const thisYear = todayIso().slice(0, 4)
  const [linking, setLinking] = useState<number | null>(null)
  const analytics = useQuery({
    queryKey: groceryKeys.analytics(year),
    queryFn: () => api.get<GroceryAnalytics>('/grocery-insights/analytics', { year }),
  })
  const trips = useQuery({
    queryKey: groceryKeys.trips('all'),
    queryFn: () => api.get<{ trips: TripSummary[] }>('/grocery/trips').then((r) => r.trips),
  })

  const data = analytics.data
  if (analytics.isError) return <LoadError onRetry={() => void analytics.refetch()} retrying={analytics.isFetching} />

  const monthly = (data?.monthly ?? []).map((m) => ({
    monthIndex: Number(m.month),
    currentCents: year === thisYear && m.month > todayIso().slice(5, 7) ? null : m.currentCents,
    previousCents: m.previousCents,
  }))
  const peak = peakMonthNote(monthly, year)
  const span = indexSpan(data?.series ?? [])
  const since = data?.kpis.basketSinceStart ?? null
  const last12 = data?.kpis.basket12m ?? null

  return (
    <div className="ac gr-panel">
      <h2 className="gr-section">Mercado</h2>

      {!data ? (
        <SkeletonStats items={4} />
      ) : (
        <div className="ac-row ac-row--four ac-row--stats">
          <Slab accent className="pl-kpi pl-kpi--hero" title="Cesta desde a 1ª compra">
            <span className="pl-kpi__index">{fmtIndex(since?.index ?? null)}</span>
            <span className="pl-kpi__meta">
              {since && <Pill>{`${since.matched} de ${since.total} produtos`}</Pill>}
              <span className="pl-kpi__foot">{since ? 'mesmos produtos, mesmo preço por unidade' : 'precisa de duas compras com preço'}</span>
            </span>
          </Slab>
          <GrKpi
            label="Cesta nos últimos 12 meses"
            value={<span className="pl-kpi__index">{fmtIndex(last12?.index ?? null)}</span>}
            meta={last12 ? <Pill>{`${last12.matched} de ${last12.total} produtos`}</Pill> : undefined}
            foot={last12 ? undefined : 'sem duas compras na janela'}
          />
          <GrKpi
            label={`Gasto com mercado em ${year}`}
            value={data.kpis.spentYearCents === null ? <span className="pl-kpi__none">-</span> : <Money cents={data.kpis.spentYearCents} size="hero" />}
            foot={data.kpis.spentYearCents === null ? 'sem categoria Supermercado' : 'lançamentos da categoria'}
          />
          <GrKpi
            label="Ticket médio"
            value={data.kpis.avgTicketCents === null ? <span className="pl-kpi__none">-</span> : <Money cents={data.kpis.avgTicketCents} size="hero" />}
            foot={`${data.kpis.tripsCount} ${data.kpis.tripsCount === 1 ? 'compra' : 'compras'} em ${year}${
              data.kpis.tripsCount > 0 && data.kpis.plannedVsRealCents !== 0
                ? ` · ${money(Math.abs(data.kpis.plannedVsRealCents))} ${data.kpis.plannedVsRealCents > 0 ? 'acima' : 'abaixo'} do previsto`
                : ''
            }`}
          />
        </div>
      )}

      <div className="ac-row ac-row--wide">
        <Card title="Gasto mensal com mercado" subtitle={`${year} contra ${Number(year) - 1}, pelos lançamentos`}>
          <AnnualPaceChart currentLabel={year} previousLabel={String(Number(year) - 1)} points={monthly} />
          {peak && <p className="gr-note">{peak}</p>}
        </Card>
        <Card title="Índice da cesta" subtitle="Primeira compra = 100. Só o preço move a linha.">
          {span && (
            <div className="gr-index">
              <span className="pl-kpi__index">{fmtIndexValue(span.last)}</span>
              <Pill tone={span.change > 0 ? 'critical' : span.change < 0 ? 'good' : 'neutral'}>{span.label}</Pill>
            </div>
          )}
          <BasketIndexChart points={data?.series ?? []} />
        </Card>
      </div>

      <TripsCard trips={trips.data} onLink={setLinking} />

      <WishlistPanel year={year} onOpenList={onOpenWishlist} />

      <PriceCard products={data?.products ?? []} />

      {linking !== null && <LinkModal tripId={linking} onClose={() => setLinking(null)} onDone={() => setLinking(null)} />}
    </div>
  )
}
