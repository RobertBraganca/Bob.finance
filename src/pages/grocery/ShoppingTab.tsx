import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { budgetBalance, subtotalCents } from '@shared/grocery'
import { api, ApiError } from '../../lib/api'
import { money } from '../../lib/format'
import { todayIso } from '../../lib/period'
import { useIsMobile } from '../../hooks/use-mobile'
import { Button, Card, EmptyState, Field, Icon, Modal, Money, Segmented, Slab, TextInput, useToast } from '../../components/ui'
import { ItemModal } from './ItemModal'
import { ListToolbar } from './ListToolbar'
import { BudgetFooter, PriceChange, SyncIndicator } from './parts'
import { sectionOf, visibleGroups, type SectionFilter } from './sections'
import { groceryKeys, type useTripItems } from './useGrocery'
import { fmtQty, type GroceryBudget, type GroceryItem, type GroceryProduct, type GroceryTrip } from './types'

type TripItems = ReturnType<typeof useTripItems>
type View = 'todos' | 'faltam' | 'carrinho'

/**
 * No mercado (Etapa 10 › Compras · No mercado): à esquerda o card escuro do
 * carrinho (total real, quantos itens, contra o previsto e o teto do mês e
 * Concluir compra); à direita a lista, com Todos, Faltam e No carrinho.
 * Toque no item (ou no checkbox) para conferir preço e quantidade. No
 * celular a lista vem primeiro e o total fica no rodapé fixo.
 */
export function ShoppingTab({
  trip,
  tripItems,
  products,
  budget,
  onGoToList,
  onFinished,
}: {
  trip: GroceryTrip | null
  tripItems: TripItems
  products: GroceryProduct[]
  budget: GroceryBudget | undefined
  onGoToList: () => void
  /** compra concluída: a página pergunta o vínculo (esta aba sai da tela quando não há compra ativa) */
  onFinished: (tripId: number) => void
}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const mobile = useIsMobile()
  const [editing, setEditing] = useState<GroceryItem | null>(null)
  const [finishing, setFinishing] = useState(false)
  const [purchasedOn, setPurchasedOn] = useState(todayIso())
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<SectionFilter>('todas')
  const [view, setView] = useState<View>('todos')
  const catalog = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])

  const start = useMutation({
    mutationFn: () => api.post<GroceryTrip>(`/grocery/trips/${trip!.id}/status`, { status: 'shopping' }),
    onSuccess: (updated) => queryClient.setQueryData(groceryKeys.active, updated),
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Não foi possível começar a compra.', 'error'),
  })
  const finish = useMutation({
    mutationFn: async () => {
      if (!(await tripItems.drain())) throw new Error('Ainda há itens sem salvar. Quando a conexão voltar, conclua de novo.')
      return api.post<GroceryTrip>(`/grocery/trips/${trip!.id}/status`, { status: 'done', purchasedOn })
    },
    onSuccess: (done) => {
      setFinishing(false)
      queryClient.setQueryData(groceryKeys.active, null)
      void queryClient.invalidateQueries({ queryKey: ['grocery'] })
      void queryClient.invalidateQueries({ queryKey: ['grocery-analytics'] })
      void queryClient.invalidateQueries({ queryKey: ['grocery-budget'] })
      toast(`Compra concluída: ${money(done.totals.realCents)}`)
      onFinished(done.id)
    },
    onError: (e) => toast(e instanceof Error ? e.message : 'Não foi possível concluir a compra.', 'error'),
  })

  if (!trip) {
    return (
      <Card>
        <EmptyState
          icon="cart"
          title="Nenhuma compra em andamento"
          body="Monte a lista na aba Lista e toque em Começar compra quando chegar ao mercado."
          action={
            <Button variant="primary" onClick={onGoToList}>
              Ir para a lista
            </Button>
          }
        />
      </Card>
    )
  }

  const { items, totals, setItem } = tripItems
  const pending = items.filter((i) => !i.checked)
  const checked = items.filter((i) => i.checked)
  const pendingGroups = view === 'carrinho' ? [] : visibleGroups(pending, catalog, query, filter)
  const done = view === 'faltam' ? [] : visibleGroups(checked, catalog, query, filter).flatMap((g) => g.items)

  // Marcar sempre passa pelo modal (08/12/2026): marcar direto com o último
  // preço e a quantidade planejada escondia preço novo e quantidade diferente.
  const toggle = (item: GroceryItem) => {
    if (item.checked) setItem(item, { checked: false })
    else setEditing(item)
  }

  const row = (item: GroceryItem) => {
    const price = item.unitPriceCents
    const qty = item.qty ?? item.plannedQty
    const shown = item.checked ? price : item.lastUnitPriceCents
    return (
      <li key={item.productId} className={`grocery-row${item.checked ? ' grocery-row--done' : ''}`}>
        <button
          type="button"
          className="grocery-check"
          role="checkbox"
          aria-checked={item.checked}
          aria-label={item.checked ? `Tirar ${item.name} do carrinho` : `Pôr ${item.name} no carrinho`}
          onClick={() => toggle(item)}
        >
          <span className="grocery-check__box">{item.checked && <Icon name="check" size={14} strokeWidth={2.6} />}</span>
        </button>
        <button type="button" className="grocery-row__main" onClick={() => setEditing(item)} aria-label={`Preço e quantidade de ${item.name}`}>
          <span className="grocery-row__name">{item.name}</span>
          <span className="grocery-row__sub">
            {item.checked && price !== null
              ? `${fmtQty(qty)} ${item.unit} × ${money(price)}`
              : item.lastUnitPriceCents !== null
                ? `${fmtQty(qty)} ${item.unit} · últ. ${money(item.lastUnitPriceCents)}/${item.unit}`
                : `${fmtQty(qty)} ${item.unit} · sem preço ainda`}
          </span>
        </button>
        <span className="grocery-row__end">
          {shown !== null && <strong className="numeral">{money(subtotalCents(qty, shown))}</strong>}
          {item.checked && <PriceChange price={price} last={item.lastUnitPriceCents} />}
        </span>
      </li>
    )
  }

  const editingItem = editing
    ? (() => {
        // Item recém-adicionado só existe na fila, sem o último preço: usa o do catálogo.
        const found = items.find((i) => i.productId === editing.productId)
        const base = found ? { ...found, lastUnitPriceCents: found.lastUnitPriceCents ?? editing.lastUnitPriceCents } : editing
        return { ...base, section: sectionOf(base, catalog) }
      })()
    : null

  // O que já está no carrinho contra o previsto desses mesmos itens (quantidade planejada × último preço).
  const compared = checked.filter((i) => i.unitPriceCents !== null && i.lastUnitPriceCents !== null)
  const vsPlanned = compared.reduce((sum, i) => sum + subtotalCents(i.qty ?? i.plannedQty, i.unitPriceCents!) - subtotalCents(i.plannedQty, i.lastUnitPriceCents!), 0)
  const balance = budget ? budgetBalance({ capCents: budget.capCents, spentCents: budget.spentCents, tripCents: totals.realCents, tripLinked: budget.activeTripLinked }) : null

  const finishButton = (
    <Button variant="primary" icon="check" disabled={totals.checkedCount === 0} onClick={() => setFinishing(true)}>
      Concluir compra
    </Button>
  )

  return (
    <div className="gr-split">
      {!mobile && (
        <Slab accent className="gr-cart" title="No carrinho" subtitle="Atualiza a cada item marcado">
          <span className="gr-cart__total" aria-live="polite">
            <Money cents={totals.realCents} size="hero" />
          </span>
          <span className="gr-cart__bar" aria-hidden="true">
            <span style={{ width: `${totals.totalCount ? (totals.checkedCount / totals.totalCount) * 100 : 0}%` }} />
          </span>
          <span className="gr-cart__line">
            {totals.checkedCount} de {totals.totalCount} {totals.totalCount === 1 ? 'produto' : 'produtos'} · previsto {money(totals.plannedCents)}
          </span>
          <p className="gr-cart__note">
            {compared.length === 0
              ? 'Marque os itens para comparar com o previsto.'
              : vsPlanned === 0
                ? 'Até agora, igual ao previsto.'
                : `Até agora, ${money(Math.abs(vsPlanned))} ${vsPlanned > 0 ? 'acima' : 'abaixo'} do previsto.`}
            {totals.checkedWithoutPriceCount > 0 &&
              ` ${totals.checkedWithoutPriceCount} ${totals.checkedWithoutPriceCount === 1 ? 'marcado está sem preço' : 'marcados estão sem preço'}.`}
          </p>
          {budget && budget.categoryId !== null && budget.capCents !== null && balance !== null ? (
            <span className="gr-cart__line">
              {balance < 0 ? `Passa ${money(-balance)} do teto de ${money(budget.capCents)}` : `Sobra ${money(balance)} do teto de ${money(budget.capCents)}`} · já gasto no mês{' '}
              {money(budget.spentCents)}
            </span>
          ) : budget && budget.categoryId !== null ? (
            <span className="gr-cart__line">
              Sem teto de {budget.categoryName} neste mês. <Link to="/metas">Definir teto</Link>
            </span>
          ) : null}
          <div className="gr-cart__actions">
            {finishButton}
            <Button variant="slab" icon="list" onClick={onGoToList}>
              Editar lista
            </Button>
          </div>
        </Slab>
      )}

      <div className="gr-main">
        {trip.status === 'planning' && (
          <Card muted>
            <div className="row row--between row--wrap">
              <span>A lista ainda está em montagem.</span>
              <Button variant="primary" icon="cart" loading={start.isPending} onClick={() => start.mutate()}>
                Começar compra
              </Button>
            </div>
          </Card>
        )}
        <Card title="Lista no mercado" subtitle="Toque para marcar; o preço do produto pode ser corrigido na hora" actions={<SyncIndicator status={tripItems.status} pending={tripItems.pending} />}>
          <Segmented<View>
            ariaLabel="Mostrar"
            value={view}
            onChange={setView}
            options={[
              { value: 'todos', label: `Todos · ${items.length}` },
              { value: 'faltam', label: `Faltam · ${pending.length}` },
              { value: 'carrinho', label: `No carrinho · ${checked.length}` },
            ]}
          />
          <ListToolbar
            items={items}
            products={products}
            catalog={catalog}
            query={query}
            onQuery={setQuery}
            filter={filter}
            onFilter={setFilter}
            onAdd={(p) => {
              const item: GroceryItem = {
                productId: p.id,
                name: p.name,
                unit: p.unit,
                section: p.section,
                plannedQty: p.defaultQty,
                qty: null,
                unitPriceCents: null,
                checked: false,
                clientRev: 0,
                lastUnitPriceCents: p.lastUnitPriceCents,
              }
              setItem(item, { plannedQty: p.defaultQty })
              setEditing(item)
            }}
          />
          {pendingGroups.map((group) => (
            <section key={group.section} aria-label={group.label}>
              <h3 className="grocery-section__head">
                <span>{group.label}</span>
                <span>
                  {group.items.length} {group.items.length === 1 ? 'falta' : 'faltam'}
                </span>
              </h3>
              <ul className="grocery-list">{group.items.map(row)}</ul>
            </section>
          ))}
          {view !== 'carrinho' && items.length > 0 && pending.length === 0 && <p className="muted">Tudo no carrinho.</p>}
          {view !== 'carrinho' && pending.length > 0 && pendingGroups.length === 0 && <p className="muted">Nenhum pendente com esse filtro.</p>}
          {done.length > 0 && (
            <section aria-label="No carrinho">
              <h3 className="grocery-section__head">
                <span>No carrinho</span>
                <span>{done.length}</span>
              </h3>
              <ul className="grocery-list">{done.map(row)}</ul>
            </section>
          )}
          {view === 'carrinho' && checked.length === 0 && <p className="muted">Nada no carrinho ainda.</p>}
        </Card>

        {mobile && (
          <BudgetFooter mode="store" totals={totals} budget={budget}>
            <div className="row row--between row--wrap grocery-footer__actions">
              <Button variant="quiet" icon="list" title="Editar lista" onClick={onGoToList} />
              {finishButton}
            </div>
          </BudgetFooter>
        )}
      </div>

      {editing && editingItem && (
        <ItemModal
          item={editingItem}
          onClose={() => setEditing(null)}
          onUncheck={() => {
            setItem(editing, { checked: false })
            setEditing(null)
          }}
          onSave={({ qty, unitPriceCents }) => {
            setItem(editing, { qty, unitPriceCents, checked: true })
            setEditing(null)
          }}
        />
      )}

      {finishing && (
        <Modal
          title="Concluir compra"
          onClose={() => setFinishing(false)}
          footer={
            <>
              <Button variant="quiet" onClick={() => setFinishing(false)}>
                Voltar
              </Button>
              <Button variant="primary" icon="check" loading={finish.isPending} onClick={() => finish.mutate()}>
                Concluir compra
              </Button>
            </>
          }
        >
          <div className="stack">
            <p>
              {totals.checkedCount} {totals.checkedCount === 1 ? 'item' : 'itens'} no carrinho, total {money(totals.realCents)}.
              {pending.length > 0 && ` ${pending.length} ${pending.length === 1 ? 'item ficou' : 'itens ficaram'} fora e não entram no histórico de preços.`}
            </p>
            {totals.checkedWithoutPriceCount > 0 && (
              <p className="muted">
                {totals.checkedWithoutPriceCount} {totals.checkedWithoutPriceCount === 1 ? 'item marcado está' : 'itens marcados estão'} sem preço e contam R$ 0,00.
              </p>
            )}
            {tripItems.pending > 0 && (
              <p className="muted">
                {tripItems.pending} {tripItems.pending === 1 ? 'edição ainda não foi salva' : 'edições ainda não foram salvas'}. A compra é concluída depois que tudo for enviado.
              </p>
            )}
            <Field label="Data da compra">{(id) => <TextInput id={id} type="date" value={purchasedOn} onChange={setPurchasedOn} max={todayIso()} />}</Field>
          </div>
        </Modal>
      )}
    </div>
  )
}
