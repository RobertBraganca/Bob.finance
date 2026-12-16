import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { subtotalCents } from '@shared/grocery'
import { api, ApiError } from '../../lib/api'
import { date, money } from '../../lib/format'
import { useIsMobile } from '../../hooks/use-mobile'
import { Button, Card, ConfirmDeleteModal, EmptyState, Icon, useToast } from '../../components/ui'
import { ListToolbar } from './ListToolbar'
import { BudgetFooter, SyncIndicator, qtyStep } from './parts'
import { visibleGroups, type SectionFilter } from './sections'
import { groceryKeys, type useTripItems } from './useGrocery'
import { fmtQty, type GroceryBudget, type GroceryProduct, type GroceryTrip, type TripSummary } from './types'

type TripItems = ReturnType<typeof useTripItems>

/** Leva o foco para a busca da lista, que é também onde se adiciona produto. */
const focusSearch = () => document.querySelector<HTMLInputElement>('.grocery-search__input')?.focus()

/**
 * Montar a lista em casa (Etapa 10 › Compras · Lista): à esquerda, como
 * começar e o previsto da lista contra o teto do mês; à direita, os produtos
 * por seção com a quantidade e o subtotal pelo último preço pago. No celular
 * a lista vem primeiro e o previsto fica no rodapé fixo.
 */
export function ListTab({
  trip,
  tripItems,
  products,
  budget,
  onStarted,
}: {
  trip: GroceryTrip | null
  tripItems: TripItems
  products: GroceryProduct[]
  budget: GroceryBudget | undefined
  onStarted: () => void
}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const mobile = useIsMobile()
  const [discarding, setDiscarding] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<SectionFilter>('todas')
  const catalog = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  const refresh = () => queryClient.invalidateQueries({ queryKey: groceryKeys.active })
  const fail = (fallback: string) => (e: unknown) => toast(e instanceof ApiError ? e.message : fallback, 'error')
  const trips = useQuery({
    queryKey: groceryKeys.trips('all'),
    queryFn: () => api.get<{ trips: TripSummary[] }>('/grocery/trips').then((r) => r.trips),
    enabled: !trip,
  })
  const lastTrip = trips.data?.[0] ?? null

  const create = useMutation({
    mutationFn: (from: 'empty' | 'last') => api.post<GroceryTrip>('/grocery/trips', { from }),
    onSuccess: (created) => queryClient.setQueryData(groceryKeys.active, created),
    onError: fail('Não foi possível criar a lista. Confira a conexão e tente de novo.'),
  })
  const start = useMutation({
    mutationFn: async () => {
      if (!(await tripItems.drain())) throw new Error('fila')
      return api.post<GroceryTrip>(`/grocery/trips/${trip!.id}/status`, { status: 'shopping' })
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(groceryKeys.active, updated)
      onStarted()
    },
    onError: fail('Ainda há itens sem salvar. Quando a conexão voltar, tente de novo.'),
  })
  const discard = useMutation({
    mutationFn: () => api.del(`/grocery/trips/${trip!.id}`),
    onSuccess: () => {
      setDiscarding(false)
      void refresh()
    },
    onError: fail('Não foi possível descartar a lista.'),
  })

  if (!trip) {
    return (
      <div className="gr-split">
        <Card className="gr-aside" title="Monte a próxima compra" subtitle="O previsto usa o último preço que você pagou em cada produto">
          <div className="gr-starts">
            <button type="button" className="gr-start" onClick={() => create.mutate('last')} disabled={create.isPending || (trips.isSuccess && !lastTrip)}>
              <strong>
                {create.isPending && create.variables === 'last' && <Icon name="loader" size={14} className="spin" />}
                Repetir última compra
              </strong>
              <small>
                {lastTrip
                  ? `Compra de ${date(lastTrip.purchasedOn)} · ${lastTrip.itemCount} ${lastTrip.itemCount === 1 ? 'item' : 'itens'} · ${money(lastTrip.realCents)}`
                  : trips.isSuccess ? 'Ainda não há compra concluída para repetir' : 'Os mesmos produtos da compra anterior'}
              </small>
            </button>
            <button type="button" className="gr-start" onClick={() => create.mutate('empty')} disabled={create.isPending}>
              <strong>
                {create.isPending && create.variables === 'empty' && <Icon name="loader" size={14} className="spin" />}
                Nova lista
              </strong>
              <small>Comece do zero e escolha os produtos</small>
            </button>
          </div>
        </Card>
        <Card className="gr-main">
          <EmptyState
            icon="cart"
            title="Nenhuma lista em montagem"
            body="Escolha os produtos e as quantidades em casa. Repita a última compra ou comece uma lista nova."
          />
        </Card>
      </div>
    )
  }

  const { items, totals, setItem, removeItem } = tripItems
  const groups = visibleGroups(items, catalog, query, filter)
  const filtered = query.trim() !== '' || filter !== 'todas'

  const footer = (
    <BudgetFooter mode="home" totals={totals} budget={budget}>
      <div className="row row--between row--wrap grocery-footer__actions">
        {trip.status === 'planning' ? (
          // Só ícone: com o texto, os dois botões quebravam em duas linhas no celular.
          <Button variant="quiet" icon="trash" title="Descartar lista" onClick={() => setDiscarding(true)} />
        ) : (
          <span />
        )}
        {trip.status === 'planning' ? (
          <Button variant="primary" icon="cart" loading={start.isPending} onClick={() => start.mutate()} disabled={items.length === 0}>
            Começar compra
          </Button>
        ) : (
          <Button variant="primary" icon="cart" onClick={onStarted}>
            Ir para o mercado
          </Button>
        )}
      </div>
    </BudgetFooter>
  )

  return (
    <div className="gr-split">
      {!mobile && (
        <Card
          className="gr-aside"
          title="Monte a próxima compra"
          subtitle={trip.status === 'shopping' ? 'Compra em andamento: o que mudar aqui aparece na aba No mercado.' : 'O previsto usa o último preço que você pagou em cada produto'}
        >
          {footer}
        </Card>
      )}
      <div className="gr-main">
        <Card
          title="Lista da próxima compra"
          subtitle={`${items.length} ${items.length === 1 ? 'produto' : 'produtos'} · ajuste as quantidades antes de sair`}
          actions={
            <>
              <SyncIndicator status={tripItems.status} pending={tripItems.pending} />
              <Button icon="plus" onClick={focusSearch}>
                Adicionar produto
              </Button>
            </>
          }
        >
          <ListToolbar
            items={items}
            products={products}
            catalog={catalog}
            query={query}
            onQuery={setQuery}
            filter={filter}
            onFilter={setFilter}
            onAdd={(p) => setItem({ productId: p.id, name: p.name, unit: p.unit }, { plannedQty: p.defaultQty })}
          />
          {items.length === 0 ? (
            <p className="muted">Nenhum produto ainda. Digite na busca acima para adicionar.</p>
          ) : groups.length === 0 ? (
            <p className="muted">Nada na lista com esse filtro{query.trim() ? `. Para adicionar “${query.trim()}”, use a sugestão acima.` : '.'}</p>
          ) : (
            <div>
              {groups.map((group) => (
                <section key={group.section} aria-label={group.label}>
                  <h3 className="grocery-section__head">
                    <span>{group.label}</span>
                    <span>{group.items.length}</span>
                  </h3>
                  <ul className="grocery-list">
                    {group.items.map((item) => {
                      const step = qtyStep(item.unit)
                      const last = item.plannedQty - step <= 0
                      return (
                        <li key={item.productId} className="grocery-row">
                          <div className="grocery-row__main" style={{ cursor: 'default' }}>
                            <span className="grocery-row__name">{item.name}</span>
                            <span className="grocery-row__sub" style={item.lastUnitPriceCents === null ? { color: 'var(--status-warning)' } : undefined}>
                              {item.lastUnitPriceCents === null ? 'sem preço ainda' : `último preço ${money(item.lastUnitPriceCents)}/${item.unit}`}
                            </span>
                          </div>
                          <div className="grocery-stepper">
                            <Button
                              size="sm"
                              variant="quiet"
                              icon={last ? 'trash' : 'minus'}
                              title={last ? `Tirar ${item.name} da lista` : `Menos ${item.name}`}
                              onClick={() => (last ? removeItem(item) : setItem(item, { plannedQty: Math.round((item.plannedQty - step) * 1000) / 1000 }))}
                            />
                            <span className="grocery-stepper__value">
                              {fmtQty(item.plannedQty)} {item.unit}
                            </span>
                            <Button
                              size="sm"
                              variant="quiet"
                              icon="plus"
                              title={`Mais ${item.name}`}
                              onClick={() => setItem(item, { plannedQty: Math.round((item.plannedQty + step) * 1000) / 1000 })}
                            />
                          </div>
                          <strong className="gr-subtotal numeral">
                            {item.lastUnitPriceCents === null ? <span className="muted">-</span> : money(subtotalCents(item.plannedQty, item.lastUnitPriceCents))}
                          </strong>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
          {filtered && groups.length > 0 && (
            <Button
              size="sm"
              variant="quiet"
              onClick={() => {
                setQuery('')
                setFilter('todas')
              }}
            >
              Mostrar a lista toda
            </Button>
          )}
        </Card>
        {mobile && footer}
      </div>

      {discarding && (
        <ConfirmDeleteModal
          title="Descartar esta lista?"
          body={`Isto apaga a lista com ${items.length} ${items.length === 1 ? 'produto' : 'produtos'}. Os produtos continuam no catálogo e o histórico de preços não muda.`}
          confirmLabel="Descartar lista"
          pending={discard.isPending}
          onConfirm={() => discard.mutate()}
          onCancel={() => setDiscarding(false)}
        />
      )}
    </div>
  )
}
