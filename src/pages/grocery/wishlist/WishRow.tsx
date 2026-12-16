import { monthlyReserveCents, WISHLIST_PRIORITIES, WISHLIST_SCOPES, type WishlistScope } from '@shared/wishlist'
import { money, period as fmtPeriod } from '../../../lib/format'
import { Button, Icon, ListRow, Pill, type ActionMenuItem } from '../../../components/ui'
import type { WishItem } from './useWishlist'

export const SCOPE_LABEL = Object.fromEntries(WISHLIST_SCOPES.map((s) => [s.key, s.label])) as Record<WishlistScope, string>
const PRIORITY_LABEL = Object.fromEntries(WISHLIST_PRIORITIES.map((p) => [p.key, p.label.toLowerCase()])) as Record<WishItem['priority'], string>

/** Miniatura provisória do desejo: o carrinho na cor do destinatário (a foto lida do link vem depois, handoff §5.3). */
export function WishThumb({ scope }: { scope: WishlistScope }) {
  return (
    <span className={`wish-thumb wish-thumb--${scope}`} aria-hidden="true">
      <Icon name="cart" size={18} />
    </span>
  )
}

/** Um desejo em aberto (bloco 2): a linha abre a edição, "Comprei" à direita e o "⋯" no web. */
export function WishRow({
  wish,
  current,
  mobile,
  actions,
  onOpen,
  onBuy,
}: {
  wish: WishItem
  current: string
  mobile: boolean
  actions: ActionMenuItem[]
  onOpen: () => void
  onBuy: () => void
}) {
  const overdue = wish.targetMonth !== null && wish.targetMonth < current
  const reserve = monthlyReserveCents(wish, current)
  const parts = [
    SCOPE_LABEL[wish.scope],
    wish.targetMonth ? fmtPeriod(wish.targetMonth) : 'sem data',
    wish.priority !== 'media' ? `prioridade ${PRIORITY_LABEL[wish.priority]}` : null,
    reserve !== null && !overdue && wish.targetMonth !== current ? `${money(reserve)}/mês` : null,
  ].filter(Boolean)
  return (
    <ListRow
      as="li"
      // No celular a linha mostra "›" e a edição abre em tela cheia; o "⋯" sai para caber o "Comprei".
      variant={mobile ? 'mobile' : 'web'}
      thumb={<WishThumb scope={wish.scope} />}
      title={
        <>
          {wish.name}
          {overdue && (
            <Pill tone="warning" className="list-row__badge">
              atrasado
            </Pill>
          )}
        </>
      }
      itemName={wish.name}
      openLabel={`Editar desejo: ${wish.name}${overdue ? ', atrasado' : ''}`}
      meta={parts.join(' · ')}
      value={wish.estimatedCents === null ? <span className="muted">sem preço</span> : money(wish.estimatedCents)}
      onOpen={onOpen}
      primaryAction={
        // No celular só o ícone: com o rótulo, o nome do desejo ficava com duas palavras por linha.
        mobile ? (
          <Button size="sm" icon="check" onClick={onBuy} title={`Comprei ${wish.name}`} />
        ) : (
          <Button size="sm" icon="check" onClick={onBuy}>
            Comprei
          </Button>
        )
      }
      actions={mobile ? undefined : actions}
    />
  )
}
