import { useEffect, useState } from 'react'
import { WISHLIST_PRIORITIES, WISHLIST_SCOPES, type WishlistPriority, type WishlistScope } from '@shared/wishlist'
import { api } from '../../../lib/api'
import { centsToInput, money, parseMoneyInput } from '../../../lib/format'
import { todayIso } from '../../../lib/period'
import { Button, Field, Icon, Modal, Segmented, TextInput } from '../../../components/ui'
import { useWishMutation, type WishFields, type WishItem } from './useWishlist'

/** Textos da confirmação de exclusão, iguais no rodapé do modal e no "⋯" da lista. */
export function wishDeleteCopy(wish: WishItem) {
  return {
    title: `Excluir ${wish.name}?`,
    body:
      wish.status === 'bought'
        ? 'Sai do histórico de comprados e do Painel. O lançamento vinculado, se houver, continua em Lançamentos.'
        : 'Sai da lista de desejos e do plano do Painel. Não dá para desfazer.',
    confirmLabel: 'Excluir desejo',
  }
}

/**
 * Criar ou editar um desejo. Só o nome é obrigatório; preço estimado e mês
 * alimentam o plano do Painel e a reserva mensal. Num desejo já comprado, o
 * valor pago e a data também se editam, e ele pode voltar para a lista.
 */
export function WishModal({
  wish,
  defaultScope,
  focus,
  onClose,
}: {
  wish: WishItem | null
  defaultScope: WishlistScope
  /** "Mover de mês" do "⋯": abre a edição com o foco no mês-alvo. */
  focus?: 'month'
  onClose: () => void
}) {
  useEffect(() => {
    if (focus !== 'month') return
    // Um quadro depois: o Modal põe o foco no primeiro campo ao montar.
    const frame = requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.modal input[type="month"]')?.focus())
    return () => cancelAnimationFrame(frame)
  }, [focus])
  const [name, setName] = useState(wish?.name ?? '')
  const [scope, setScope] = useState<WishlistScope>(wish?.scope ?? defaultScope)
  const [priority, setPriority] = useState<WishlistPriority>(wish?.priority ?? 'media')
  const [estimate, setEstimate] = useState(centsToInput(wish?.estimatedCents))
  const [month, setMonth] = useState(wish?.targetMonth ?? '')
  const [url, setUrl] = useState(wish?.url ?? '')
  const [notes, setNotes] = useState(wish?.notes ?? '')
  const [paid, setPaid] = useState(centsToInput(wish?.paidCents))
  const [boughtOn, setBoughtOn] = useState(wish?.boughtOn ?? '')
  const [error, setError] = useState<string | null>(null)
  const bought = wish?.status === 'bought'

  const save = useWishMutation(
    (body: Partial<WishFields> & { paidCents?: number; boughtOn?: string }) =>
      wish ? api.patch<WishItem>(`/wishlist/${wish.id}`, body) : api.post<WishItem>('/wishlist', body),
    { success: wish ? 'Desejo salvo' : 'Desejo adicionado', fallback: 'Não foi possível salvar. Confira a conexão e tente de novo.', onSuccess: onClose },
  )
  const remove = useWishMutation(() => api.del(`/wishlist/${wish!.id}`), {
    success: 'Desejo excluído',
    fallback: 'Não foi possível excluir. Tente de novo.',
    onSuccess: onClose,
  })
  const reopen = useWishMutation(() => api.post<WishItem>(`/wishlist/${wish!.id}/reopen`, {}), {
    success: 'Voltou para a lista de desejos',
    fallback: 'Não foi possível desfazer a compra. Tente de novo.',
    onSuccess: onClose,
  })

  const submit = () => {
    if (!name.trim()) return setError('Dê um nome, por exemplo "Air fryer" ou "Tênis de corrida".')
    const estimatedCents = estimate.trim() === '' ? null : parseMoneyInput(estimate)
    if (estimatedCents === null && estimate.trim() !== '') return setError('Preço estimado inválido. Use, por exemplo, 349,90.')
    if (url.trim() && !/^https?:\/\//i.test(url.trim())) return setError('O link precisa começar com http:// ou https://.')
    const body: Partial<WishFields> & { paidCents?: number; boughtOn?: string } = {
      name: name.trim(),
      scope,
      priority,
      estimatedCents,
      targetMonth: month || null,
      url: url.trim() || null,
      notes: notes.trim() || null,
    }
    if (bought) {
      const paidCents = parseMoneyInput(paid)
      if (paidCents === null) return setError('Digite quanto pagou, por exemplo 329,90.')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(boughtOn)) return setError('Escolha a data da compra.')
      body.paidCents = paidCents
      body.boughtOn = boughtOn
    }
    setError(null)
    save.mutate(body)
  }

  // Figma (Modal · Editar desejo): o subtítulo é só o nome do item.
  const subtitle = wish?.name

  return (
    <Modal
      title={wish ? (bought ? 'Editar compra' : 'Editar desejo') : 'Novo desejo'}
      subtitle={subtitle}
      onClose={onClose}
      primary={{ label: 'Salvar', onClick: submit, loading: save.isPending }}
      deleteAction={
        wish
          ? {
              confirmTitle: wishDeleteCopy(wish).title,
              confirmBody: wishDeleteCopy(wish).body,
              confirmLabel: wishDeleteCopy(wish).confirmLabel,
              pending: remove.isPending,
              onConfirm: () => remove.mutate(undefined),
            }
          : undefined
      }
      footer={
        bought ? (
          <Button variant="quiet" icon="refresh" loading={reopen.isPending} onClick={() => reopen.mutate(undefined)}>
            Não comprei, voltar para a lista
          </Button>
        ) : undefined
      }
    >
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        {/* Foto e link (Figma 39:93897). A foto lida do link ainda não existe: o quadro mostra o carrinho na cor de quem é. */}
        <div className="wish-form__photo-row">
          <span className={`wish-form__photo wish-scope--${scope}`} aria-hidden="true">
            <Icon name="cart" size={32} />
            <span className="wish-form__photo-cap">foto do link</span>
          </span>
          <div className="wish-form__photo-fields">
            <Field label="Link do produto">{(id) => <TextInput id={id} type="url" value={url} onChange={setUrl} placeholder="https://" />}</Field>
          </div>
        </div>
        <Field label="O que você quer comprar">{(id) => <TextInput id={id} value={name} onChange={setName} placeholder="Ex.: Air fryer, tênis de corrida" />}</Field>
        <div className="field">
          <span className="field__label" id="wish-scope-label">
            Para
          </span>
          <div className="grocery-chips" role="radiogroup" aria-labelledby="wish-scope-label">
            {WISHLIST_SCOPES.map((s) => (
              <button key={s.key} type="button" role="radio" aria-checked={scope === s.key} className="grocery-chip" onClick={() => setScope(s.key)}>
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid-2" style={{ gap: 'var(--sp-3)' }}>
          <Field label="Preço estimado" hint="Em branco se ainda não pesquisou">
            {(id) => <TextInput id={id} numeral value={estimate} onChange={setEstimate} placeholder="R$ 0,00" />}
          </Field>
          <Field label="Quando quer comprar" hint="Mês-alvo, para o plano e a reserva">
            {(id) => <TextInput id={id} type="month" value={month} onChange={setMonth} min={todayIso().slice(0, 7)} />}
          </Field>
        </div>
        <Field label="Prioridade">
          {() => (
            <Segmented<WishlistPriority>
              block
              ariaLabel="Prioridade"
              value={priority}
              onChange={setPriority}
              options={[...WISHLIST_PRIORITIES].reverse().map((p) => ({ value: p.key, label: p.label }))}
            />
          )}
        </Field>
        <div className="field">
          <label className="field__label" htmlFor="wish-notes">
            Observação <span className="wish-form__optional">opcional</span>
          </label>
          <TextInput id="wish-notes" value={notes} onChange={setNotes} placeholder="Modelo, cor, loja…" />
        </div>
        {bought && (
          <div className="grid-2" style={{ gap: 'var(--sp-3)' }}>
            <Field label="Valor pago (R$)" hint={wish?.estimatedCents != null ? `Estimado: ${money(wish.estimatedCents)}` : undefined}>
              {(id) => <TextInput id={id} numeral value={paid} onChange={setPaid} placeholder="0,00" />}
            </Field>
            <Field label="Data da compra">{(id) => <TextInput id={id} type="date" value={boughtOn} onChange={setBoughtOn} max={todayIso()} />}</Field>
          </div>
        )}
        {error && <span className="field__error">{error}</span>}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
