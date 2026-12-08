import { useState } from 'react'
import { api } from '../../../lib/api'
import { centsToInput, money, parseMoneyInput } from '../../../lib/format'
import { todayIso } from '../../../lib/period'
import { Button, Field, Modal, TextInput } from '../../../components/ui'
import { useWishMutation, type WishItem } from './useWishlist'

/**
 * "Comprei": valor pago (já preenchido com a estimativa) e data. Não cria
 * lançamento: o gasto real chega pelo Open Finance e o passo seguinte oferece
 * o vínculo.
 */
export function WishBuyModal({ wish, onClose, onBought }: { wish: WishItem; onClose: () => void; onBought: (wish: WishItem) => void }) {
  const [paid, setPaid] = useState(centsToInput(wish.estimatedCents))
  const [boughtOn, setBoughtOn] = useState(todayIso())
  const [error, setError] = useState<string | null>(null)
  const buy = useWishMutation((body: { paidCents: number; boughtOn: string }) => api.post<WishItem>(`/wishlist/${wish.id}/buy`, body), {
    success: `${wish.name} foi para os comprados`,
    fallback: 'Não foi possível marcar como comprado. Confira a conexão e tente de novo.',
    onSuccess: onBought,
  })
  const paidCents = parseMoneyInput(paid)
  const diff = paidCents !== null && wish.estimatedCents !== null ? paidCents - wish.estimatedCents : null

  const submit = () => {
    if (paidCents === null || paidCents < 0) return setError('Digite quanto pagou, por exemplo 329,90.')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(boughtOn)) return setError('Escolha a data da compra.')
    setError(null)
    buy.mutate({ paidCents, boughtOn })
  }

  return (
    <Modal
      title={`Comprei: ${wish.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" icon="check" loading={buy.isPending} onClick={submit}>
            Marcar como comprado
          </Button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <div className="grid-2" style={{ gap: 'var(--sp-3)' }}>
          <Field label="Valor pago (R$)" hint={wish.estimatedCents !== null ? `Estimado: ${money(wish.estimatedCents)}` : 'Sem estimativa'}>
            {(id) => <TextInput id={id} numeral value={paid} onChange={setPaid} placeholder="0,00" />}
          </Field>
          <Field label="Data da compra">{(id) => <TextInput id={id} type="date" value={boughtOn} onChange={setBoughtOn} max={todayIso()} />}</Field>
        </div>
        {diff !== null && diff !== 0 && (
          <span className="muted" aria-live="polite">
            {money(Math.abs(diff))} {diff < 0 ? 'abaixo' : 'acima'} do estimado
          </span>
        )}
        {error && <span className="field__error">{error}</span>}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
