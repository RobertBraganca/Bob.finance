import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../../components/shell/Shell'
import { Card, LoadError, SkeletonLines } from '../../components/ui'
import { AnalysisTab } from './AnalysisTab'
import { LinkModal } from './LinkModal'
import { ListTab } from './ListTab'
import { ShoppingTab } from './ShoppingTab'
import { WishlistTab } from './wishlist/WishlistTab'
import { useActiveTrip, useBudget, useProducts, useTripItems } from './useGrocery'
import './grocery.css'

type Tab = 'lista' | 'mercado' | 'desejos' | 'painel'
const TABS: Array<{ value: Tab; label: string }> = [
  { value: 'painel', label: 'Painel' },
  { value: 'lista', label: 'Lista' },
  { value: 'mercado', label: 'No mercado' },
  { value: 'desejos', label: 'Desejos' },
]
/** Links antigos: a aba Análise virou Painel (08/12/2026). */
const TAB_ALIASES: Record<string, Tab> = { analise: 'painel' }

/**
 * Compras (era Mercado até 08/12/2026). Mercado (docs/specs/lista-de-compras):
 * a lista montada em casa, o total em tempo real no supermercado contra o teto
 * do mês e, com o histórico, quanto a mesma cesta encareceu. Desejos
 * (docs/specs/lista-de-desejos): compras planejadas, pessoais ou da casa, que
 * entram no Painel junto com o mercado. A compra nunca cria lançamento: o gasto real vem do
 * Open Finance e a compra só se vincula a ele. Sem `?aba=`, abre sempre no
 * Painel (pedido de 08/12/2026; antes abria em "No mercado" com compra em
 * andamento, senão em "Lista").
 */
export function GroceryPage() {
  const [params, setParams] = useSearchParams()
  const active = useActiveTrip()
  const products = useProducts()
  const budget = useBudget()
  const trip = active.data ?? null
  const tripItems = useTripItems(trip)
  const [linking, setLinking] = useState<number | null>(null)

  const raw = params.get('aba')
  const requested = (raw && (TAB_ALIASES[raw] ?? raw)) as Tab | null
  const tab: Tab = requested && TABS.some((t) => t.value === requested) ? requested : 'painel'
  const go = (next: Tab) => setParams((p) => {
    const copy = new URLSearchParams(p)
    copy.set('aba', next)
    return copy
  }, { replace: true })

  return (
    <>
      <PageHeader
        title="Compras"
        subtitle="Lista do mercado com o total na hora, lista de desejos e o painel do que se gasta"
        tabs={{ ariaLabel: 'Seções de Compras', value: tab, onChange: go, options: TABS }}
      />
      <div className="page">
        <div className="stack">
          {tab === 'painel' ? (
            <AnalysisTab onOpenWishlist={() => go('desejos')} />
          ) : tab === 'desejos' ? (
            <WishlistTab />
          ) : active.isError ? (
            <LoadError onRetry={() => void active.refetch()} retrying={active.isFetching} />
          ) : active.isLoading ? (
            <Card>
              <SkeletonLines lines={6} />
            </Card>
          ) : tab === 'lista' ? (
            <ListTab trip={trip} tripItems={tripItems} products={products.data ?? []} budget={budget.data} onStarted={() => go('mercado')} />
          ) : (
            <ShoppingTab trip={trip} tripItems={tripItems} products={products.data ?? []} budget={budget.data} onGoToList={() => go('lista')} onFinished={setLinking} />
          )}
        </div>
      </div>
      {linking !== null && (
        <LinkModal tripId={linking} title="Compra concluída. Vincular ao lançamento?" onClose={() => setLinking(null)} onDone={() => setLinking(null)} />
      )}
    </>
  )
}
