import { useMemo, useState } from 'react'
import { monthlyReserveCents, WISHLIST_PRIORITIES, WISHLIST_SCOPES, type WishlistScope } from '@shared/wishlist'
import { date, money, period as fmtPeriod } from '../../../lib/format'
import { todayIso } from '../../../lib/period'
import { Button, Card, EmptyState, Icon, LoadError, SkeletonLines } from '../../../components/ui'
import { WishBuyModal } from './WishBuyModal'
import { WishLinkModal } from './WishLinkModal'
import { WishModal } from './WishModal'
import { useWishlist, type WishItem } from './useWishlist'

type ScopeFilter = 'todos' | WishlistScope
const SCOPE_LABEL = Object.fromEntries(WISHLIST_SCOPES.map((s) => [s.key, s.label])) as Record<WishlistScope, string>
const PRIORITY_LABEL = Object.fromEntries(WISHLIST_PRIORITIES.map((p) => [p.key, p.label.toLowerCase()])) as Record<WishItem['priority'], string>
const BOUGHT_PREVIEW = 8

type Dialog =
  | { kind: 'edit'; wish: WishItem | null }
  | { kind: 'buy'; wish: WishItem }
  | { kind: 'link'; wish: WishItem; title?: string }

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
  const current = todayIso().slice(0, 7)

  const { open, bought } = useMemo(() => {
    const list = (wishes.data ?? []).filter((w) => filter === 'todos' || w.scope === filter)
    return { open: list.filter((w) => w.status === 'wanted'), bought: list.filter((w) => w.status === 'bought') }
  }, [wishes.data, filter])
  const openCents = open.reduce((s, w) => s + (w.estimatedCents ?? 0), 0)
  const reserveCents = open.reduce((s, w) => s + (monthlyReserveCents(w, current) ?? 0), 0)

  if (wishes.isError) return <LoadError onRetry={() => void wishes.refetch()} retrying={wishes.isFetching} />

  return (
    <div className="stack stack--loose">
      <div className="row row--between row--wrap">
        {/* Chips com rolagem, não Segmented: cinco destinatários não cabem lado a lado no celular. */}
        <div className="grocery-chips wish-filter" role="group" aria-label="Filtrar desejos por destinatário">
          {[{ key: 'todos' as const, label: 'Todos' }, ...WISHLIST_SCOPES].map((s) => {
            const count = (wishes.data ?? []).filter((w) => w.status === 'wanted' && (s.key === 'todos' || w.scope === s.key)).length
            return (
              <button key={s.key} type="button" className="grocery-chip" aria-pressed={filter === s.key} onClick={() => setFilter(s.key)}>
                {s.label}
                {count > 0 && <span className="grocery-chip__count">{count}</span>}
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
              <ul className="grocery-list wish-list" aria-label="Desejos em aberto">
                {open.map((w) => (
                  <WishRow key={w.id} wish={w} current={current} onOpen={() => setDialog({ kind: 'edit', wish: w })} onBuy={() => setDialog({ kind: 'buy', wish: w })} />
                ))}
              </ul>
            )}
          </Card>

          {bought.length > 0 && (
            <Card flush title="Comprados" subtitle="O valor pago entra no Painel; vincule ao lançamento para conferir o que foi cobrado.">
              <ul className="grocery-list wish-list" aria-label="Desejos comprados">
                {(showAllBought ? bought : bought.slice(0, BOUGHT_PREVIEW)).map((w) => (
                  <li key={w.id} className="grocery-row">
                    <button type="button" className="grocery-row__main" onClick={() => setDialog({ kind: 'edit', wish: w })}>
                      <span className="grocery-row__name">{w.name}</span>
                      <span className="grocery-row__sub">
                        {SCOPE_LABEL[w.scope]} · {date(w.boughtOn)}
                        {w.transaction ? ` · cobrado ${money(Math.abs(w.transaction.amountCents))}` : ''}
                      </span>
                    </button>
                    <div className="grocery-row__end">
                      <strong className="numeral">{money(w.paidCents ?? 0)}</strong>
                      {w.transactionId === null ? (
                        <Button size="sm" variant="quiet" icon="link" onClick={() => setDialog({ kind: 'link', wish: w })}>
                          Vincular
                        </Button>
                      ) : (
                        <span className="badge badge--good">vinculada</span>
                      )}
                    </div>
                  </li>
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

      {dialog?.kind === 'edit' && <WishModal wish={dialog.wish} defaultScope={filter === 'todos' ? 'pessoal' : filter} onClose={() => setDialog(null)} />}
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

function WishRow({ wish, current, onOpen, onBuy }: { wish: WishItem; current: string; onOpen: () => void; onBuy: () => void }) {
  const overdue = wish.targetMonth !== null && wish.targetMonth < current
  const reserve = monthlyReserveCents(wish, current)
  const parts = [
    SCOPE_LABEL[wish.scope],
    wish.targetMonth ? fmtPeriod(wish.targetMonth) : 'sem data',
    wish.priority !== 'media' ? `prioridade ${PRIORITY_LABEL[wish.priority]}` : null,
    reserve !== null && !overdue && wish.targetMonth !== current ? `${money(reserve)}/mês` : null,
  ].filter(Boolean)
  return (
    <li className="grocery-row">
      <button type="button" className="grocery-row__main" onClick={onOpen}>
        <span className="grocery-row__name">
          {wish.name}
          {overdue && (
            <span className="badge badge--warning" style={{ marginLeft: 'var(--sp-2)' }}>
              atrasado
            </span>
          )}
        </span>
        <span className="grocery-row__sub">{parts.join(' · ')}</span>
      </button>
      {wish.url && (
        <a className="btn btn--quiet btn--sm btn--icon" href={wish.url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir o link de ${wish.name}`} title="Abrir o link">
          <Icon name="globe" size={13} />
        </a>
      )}
      <div className="grocery-row__end">
        <strong className="numeral">{wish.estimatedCents === null ? <span className="muted">sem preço</span> : money(wish.estimatedCents)}</strong>
        <Button size="sm" icon="check" onClick={onBuy}>
          Comprei
        </Button>
      </div>
    </li>
  )
}
