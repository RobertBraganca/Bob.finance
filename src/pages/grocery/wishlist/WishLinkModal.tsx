import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../../lib/api'
import { date, money } from '../../../lib/format'
import { Button, EmptyState, Modal, SkeletonLines } from '../../../components/ui'
import { useWishMutation, wishKeys, type WishItem, type WishLinkCandidate } from './useWishlist'

/**
 * Liga o desejo comprado ao lançamento real (Open Finance), como a compra de
 * mercado. Nada é criado: só se escolhe qual dos lançamentos que já chegaram é
 * esta compra. Compra parcelada: escolha a primeira parcela.
 */
export function WishLinkModal({ wish, title = 'Vincular ao lançamento', onClose }: { wish: WishItem; title?: string; onClose: () => void }) {
  const [chosen, setChosen] = useState<number | null>(null)
  const candidates = useQuery({
    queryKey: wishKeys.candidates(wish.id),
    queryFn: () => api.get<{ candidates: WishLinkCandidate[] }>(`/wishlist/${wish.id}/link-candidates`).then((r) => r.candidates),
  })
  const selected = chosen ?? candidates.data?.[0]?.id ?? null
  const link = useWishMutation((transactionId: number) => api.post<WishItem>(`/wishlist/${wish.id}/link`, { transactionId }), {
    success: 'Compra vinculada ao lançamento',
    fallback: 'Não foi possível vincular. Tente de novo.',
    onSuccess: onClose,
  })

  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Vincular depois
          </Button>
          <Button variant="primary" icon="link" disabled={selected === null} loading={link.isPending} onClick={() => selected !== null && link.mutate(selected)}>
            Vincular
          </Button>
        </>
      }
    >
      {candidates.isLoading ? (
        <SkeletonLines lines={3} />
      ) : !candidates.data || candidates.data.length === 0 ? (
        <EmptyState
          icon="clock"
          title="O lançamento ainda não chegou"
          body="O Open Finance pode levar alguns dias. A compra fica salva sem vínculo; dá para vincular depois pela lista de comprados."
        />
      ) : (
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="muted" style={{ marginBottom: 'var(--sp-2)' }}>
            Saídas de 3 dias antes a 7 dias depois da compra, do valor mais perto ao mais longe. Parcelado: escolha a primeira parcela.
          </legend>
          <ul className="grocery-candidates">
            {candidates.data.map((c) => (
              <li key={c.id}>
                <label className="grocery-candidate">
                  <input type="radio" name="wish-link" checked={selected === c.id} onChange={() => setChosen(c.id)} />
                  <span className="stack stack--tight" style={{ flex: 1, minWidth: 0 }}>
                    <span className="truncate">{c.description}</span>
                    <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                      {date(c.postedOn)}
                      {c.accountName ? ` · ${c.accountName}` : ''} ·{' '}
                      {c.differenceCents === 0 ? 'mesmo valor pago' : `${money(Math.abs(c.differenceCents))} ${c.differenceCents > 0 ? 'a mais' : 'a menos'} que o pago`}
                    </span>
                  </span>
                  <strong className="numeral">{money(Math.abs(c.amountCents))}</strong>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
    </Modal>
  )
}
