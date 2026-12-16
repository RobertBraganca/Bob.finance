import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../../components/shell/Shell'
import { Card, LoadError, Select, SkeletonLines } from '../../components/ui'
import { todayIso } from '../../lib/period'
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

/** A frase de contexto ao lado das abas (Etapa 4 e Etapa 10). */
const CONTEXT: Record<Tab, string> = {
  painel: 'Gasto real vem dos lançamentos; preços e índice vêm das listas concluídas.',
  lista: 'Monte a lista em casa; no mercado você só marca o que pegou.',
  mercado: 'Toque para marcar; o preço do produto pode ser corrigido na hora.',
  desejos: 'Compras planejadas, para você ou para a casa, com preço e mês.',
}

/**
 * Compras (era Mercado até 08/12/2026). Mercado (docs/specs/lista-de-compras):
 * a lista montada em casa, o total em tempo real no supermercado contra o teto
 * do mês e, com o histórico, quanto a mesma cesta encareceu. Desejos
 * (docs/specs/lista-de-desejos): compras planejadas, pessoais ou da casa, que
 * entram no Painel junto com o mercado. A compra nunca cria lançamento: o gasto real vem do
 * Open Finance e a compra só se vincula a ele. Sem `?aba=`, abre sempre no
 * Painel (pedido de 08/12/2026; antes abria em "No mercado" com compra em
 * andamento, senão em "Lista").
 *
 * Etapa 4 do redesign: as abas viram pílulas no contexto do topo, com a
 * frase da aba e, no Painel, o ano.
 */
export function GroceryPage() {
  const [params, setParams] = useSearchParams()
  const active = useActiveTrip()
  const products = useProducts()
  const budget = useBudget()
  const trip = active.data ?? null
  const tripItems = useTripItems(trip)
  const [linking, setLinking] = useState<number | null>(null)
  const thisYear = todayIso().slice(0, 4)
  const [year, setYear] = useState(thisYear)
  const years = Array.from({ length: 4 }, (_, i) => String(Number(thisYear) - i))

  const raw = params.get('aba')
  const requested = (raw && (TAB_ALIASES[raw] ?? raw)) as Tab | null
  const tab: Tab = requested && TABS.some((t) => t.value === requested) ? requested : 'painel'
  const go = (next: Tab) =>
    setParams(
      (p) => {
        const copy = new URLSearchParams(p)
        copy.set('aba', next)
        return copy
      },
      { replace: true },
    )

  return (
    <>
      <PageHeader title="Compras" />
      <div className="page ac gr">
        <div className="ac-context-row gr-context">
          <div className="lc-tabs" role="tablist" aria-label="Seções de Compras">
            {TABS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={tab === option.value}
                className="lc-tabs__btn"
                onClick={() => go(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="ac-context">{CONTEXT[tab]}</p>
          {tab === 'painel' && (
            <div className="pl-context-actions">
              <Select<string> value={year} onChange={(v) => v && setYear(v)} options={years.map((y) => ({ value: y, label: y }))} toolbar ariaLabel="Ano" />
            </div>
          )}
        </div>
        {tab === 'painel' ? (
          <AnalysisTab year={year} onOpenWishlist={() => go('desejos')} />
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
      {linking !== null && (
        <LinkModal tripId={linking} title="Compra concluída. Vincular ao lançamento?" onClose={() => setLinking(null)} onDone={() => setLinking(null)} />
      )}
    </>
  )
}
