import { useMemo, useState } from 'react'
import { monthlyReserveCents, WISHLIST_SCOPES, type WishlistScope } from '@shared/wishlist'
import { api } from '../../../lib/api'
import { date, money } from '../../../lib/format'
import { todayIso } from '../../../lib/period'
import { useIsMobile } from '../../../hooks/use-mobile'
import { Button, Card, ConfirmDeleteModal, EmptyState, ListRow, LoadError, Pill, Segmented, SkeletonLines, type ActionMenuItem } from '../../../components/ui'
import { WishBuyModal } from './WishBuyModal'
import { WishLinkModal } from './WishLinkModal'
import { WishModal, wishDeleteCopy } from './WishModal'
import { WishlistByMonth } from './WishlistByMonth'
import { SCOPE_LABEL, WishRow, WishThumb } from './WishRow'
import { useWishlist, useWishMutation, type WishItem } from './useWishlist'

type ScopeFilter = 'todos' | WishlistScope
const BOUGHT_PREVIEW = 8

type WishView = 'mes' | 'lista'
const VIEW_KEY = 'wishlist.view'
const VIEW_OPTIONS: Array<{ value: WishView; label: string }> = [
  { value: 'mes', label: 'Por mês' },
  { value: 'lista', label: 'Lista' },
]
/** A última visão escolhida; "Por mês" é o padrão (bloco 3 do redesign). */
function readView(): WishView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'lista' ? 'lista' : 'mes'
  } catch {
    return 'mes'
  }
}

type Dialog =
  | { kind: 'edit'; wish: WishItem | null; focus?: 'month' }
  | { kind: 'buy'; wish: WishItem }
  | { kind: 'link'; wish: WishItem; title?: string }
  | { kind: 'delete'; wish: WishItem }

/**
 * Lista de desejos (docs/specs/lista-de-desejos): compras planejadas,
 * pessoais ou da casa, com preço estimado e mês-alvo. Em aberto na ordem de
 * compra (mês mais perto, prioridade); comprados abaixo, com o vínculo ao
 * lançamento real. O resumo e o plano por mês ficam no Painel.
 */
export function WishlistTab() {
  const wishes = useWishlist()
  const [filter, setFilter] = useState<ScopeFilter>('todos')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [showAllBought, setShowAllBought] = useState(false)
  const [view, setViewState] = useState<WishView>(readView)
  const setView = (v: WishView) => {
    setViewState(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      // Sem armazenamento (aba privada): a escolha vale só nesta visita.
    }
  }
  const current = todayIso().slice(0, 7)
  const mobile = useIsMobile()
  // Entradas do "⋯" (handoff §5.1): Editar primeiro, ações do item, Excluir por último.
  const menu = (w: WishItem): ActionMenuItem[] => [
    { label: w.status === 'bought' ? 'Editar compra' : 'Editar desejo', icon: 'pencil', onSelect: () => setDialog({ kind: 'edit', wish: w }) },
    ...(w.url ? [{ label: 'Abrir o link', icon: 'globe' as const, onSelect: () => window.open(w.url!, '_blank', 'noopener,noreferrer') }] : []),
    ...(w.status === 'wanted' ? [{ label: 'Mover de mês', icon: 'calendar' as const, onSelect: () => setDialog({ kind: 'edit', wish: w, focus: 'month' }) }] : []),
    { label: 'Excluir', icon: 'trash', danger: true, onSelect: () => setDialog({ kind: 'delete', wish: w }) },
  ]

  const { open, bought } = useMemo(() => {
    const list = (wishes.data ?? []).filter((w) => filter === 'todos' || w.scope === filter)
    return { open: list.filter((w) => w.status === 'wanted'), bought: list.filter((w) => w.status === 'bought') }
  }, [wishes.data, filter])
  const openCents = open.reduce((s, w) => s + (w.estimatedCents ?? 0), 0)
  const reserveCents = open.reduce((s, w) => s + (monthlyReserveCents(w, current) ?? 0), 0)

  if (wishes.isError) return <LoadError onRetry={() => void wishes.refetch()} retrying={wishes.isFetching} />

  return (
    <div className="stack stack--loose">
      <div className="wish-bar">
        <Segmented value={view} options={VIEW_OPTIONS} onChange={setView} ariaLabel="Ver os desejos" />
        {/* Chips com rolagem, não Segmented: cinco destinatários não cabem lado a lado no celular. */}
        <div className="grocery-chips wish-filter" role="group" aria-label="Filtrar desejos por destinatário">
          {[{ key: 'todos' as const, label: 'Todos' }, ...WISHLIST_SCOPES].map((s) => {
            const count = (wishes.data ?? []).filter((w) => w.status === 'wanted' && (s.key === 'todos' || w.scope === s.key)).length
            return (
              <button key={s.key} type="button" className="grocery-chip" aria-pressed={filter === s.key} onClick={() => setFilter(s.key)}>
                {s.key !== 'todos' && <span className={`wish-dot wish-scope--${s.key}`} aria-hidden="true" />}
                {s.label}
                {count > 0 && <span className="grocery-chip__count">· {count}</span>}
              </button>
            )
          })}
        </div>
        <Button variant="primary" icon="plus" onClick={() => setDialog({ kind: 'edit', wish: null })}>
          Novo desejo
        </Button>
      </div>

      {wishes.isLoading ? (
        <Card>
          <SkeletonLines lines={5} />
        </Card>
      ) : (wishes.data ?? []).length === 0 ? (
        <Card>
          <EmptyState
            icon="sparkle"
            title="Nenhum desejo ainda"
            body="Anote o que você quer comprar, para você ou para a casa, com o preço e o mês. O Painel mostra quanto cada mês vai pedir e quanto guardar."
            action={
              <Button variant="primary" icon="plus" onClick={() => setDialog({ kind: 'edit', wish: null })}>
                Adicionar o primeiro
              </Button>
            }
          />
        </Card>
      ) : view === 'mes' ? (
        <WishlistByMonth
          wishes={open}
          current={current}
          mobile={mobile}
          menu={menu}
          onEdit={(w, focus) => setDialog({ kind: 'edit', wish: w, focus })}
          onBuy={(w) => setDialog({ kind: 'buy', wish: w })}
        />
      ) : (
        <>
          <Card
            flush
            title="Quero comprar"
            subtitle={
              open.length === 0
                ? 'Nada em aberto aqui'
                : `${open.length} ${open.length === 1 ? 'desejo' : 'desejos'} · ${money(openCents)}${reserveCents > 0 ? ` · guardar ${money(reserveCents)}/mês para cumprir as datas` : ''}`
            }
          >
            {open.length === 0 ? (
              <EmptyState icon="check" title="Tudo comprado" body="Nenhum desejo em aberto neste filtro." />
            ) : (
              <ul className="list-rows wish-list" aria-label="Desejos em aberto">
                {open.map((w) => (
                  <WishRow
                    key={w.id}
                    wish={w}
                    current={current}
                    mobile={mobile}
                    actions={menu(w)}
                    onOpen={() => setDialog({ kind: 'edit', wish: w })}
                    onBuy={() => setDialog({ kind: 'buy', wish: w })}
                  />
                ))}
              </ul>
            )}
          </Card>

          {bought.length > 0 && (
            <Card flush title="Comprados" subtitle="O valor pago entra no Painel; vincule ao lançamento para conferir o que foi cobrado.">
              <ul className="list-rows wish-list" aria-label="Desejos comprados">
                {(showAllBought ? bought : bought.slice(0, BOUGHT_PREVIEW)).map((w) => (
                  <ListRow
                    key={w.id}
                    as="li"
                    variant={mobile ? 'mobile' : 'web'}
                    thumb={<WishThumb scope={w.scope} />}
                    title={w.name}
                    meta={`${SCOPE_LABEL[w.scope]} · ${date(w.boughtOn)}${w.transaction ? ` · cobrado ${money(Math.abs(w.transaction.amountCents))}` : ''}`}
                    value={money(w.paidCents ?? 0)}
                    openLabel={`Editar compra: ${w.name}`}
                    onOpen={() => setDialog({ kind: 'edit', wish: w })}
                    primaryAction={
                      w.transactionId === null ? (
                        <Button size="sm" variant="quiet" icon="link" onClick={() => setDialog({ kind: 'link', wish: w })}>
                          Vincular
                        </Button>
                      ) : (
                        <Pill tone="good">vinculada</Pill>
                      )
                    }
                    actions={mobile ? undefined : menu(w)}
                  />
                ))}
              </ul>
              {bought.length > BOUGHT_PREVIEW && (
                <div style={{ padding: '0 var(--sp-5) var(--sp-4)' }}>
                  <Button size="sm" variant="quiet" onClick={() => setShowAllBought((v) => !v)}>
                    {showAllBought ? 'Mostrar menos' : `Ver todos (${bought.length})`}
                  </Button>
                </div>
              )}
            </Card>
          )}
        </>
      )}

      {dialog?.kind === 'edit' && (
        <WishModal wish={dialog.wish} focus={dialog.focus} defaultScope={filter === 'todos' ? 'pessoal' : filter} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'delete' && <WishDeleteConfirm wish={dialog.wish} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'buy' && (
        <WishBuyModal
          wish={dialog.wish}
          onClose={() => setDialog(null)}
          onBought={(w) => setDialog({ kind: 'link', wish: w, title: 'Comprado. Vincular ao lançamento?' })}
        />
      )}
      {dialog?.kind === 'link' && <WishLinkModal wish={dialog.wish} title={dialog.title} onClose={() => setDialog(null)} />}
    </div>
  )
}

/** "Excluir" do "⋯": a mesma confirmação do rodapé do WishModal, sem abrir a edição. */
function WishDeleteConfirm({ wish, onClose }: { wish: WishItem; onClose: () => void }) {
  const remove = useWishMutation(() => api.del(`/wishlist/${wish.id}`), {
    success: 'Desejo excluído',
    fallback: 'Não foi possível excluir. Tente de novo.',
    onSuccess: onClose,
  })
  const copy = wishDeleteCopy(wish)
  return (
    <ConfirmDeleteModal
      title={copy.title}
      body={copy.body}
      confirmLabel={copy.confirmLabel}
      pending={remove.isPending}
      onCancel={onClose}
      onConfirm={() => remove.mutate(undefined)}
    />
  )
}
