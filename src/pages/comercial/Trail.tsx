import { useId, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { TOUCH_KINDS, TOUCH_LABEL, type TouchKind } from '@shared/comercial'
import { Button, Card, EmptyState, Icon, Segmented, Select, TextArea, TextInput } from '../../components/ui'
import { date as fmtDate, money } from '../../lib/format'
import { todayIso } from '../../lib/period'
import { comercialApi, useComercialMutation } from './useComercial'
import { TOUCH_ICON, TRAIL_ICON, type Person, type TrailItem } from './types'

/**
 * Trilha (docs/specs/comercial): toques registrados à mão e os eventos do
 * sistema (estágios, documentos, receitas), mais recente primeiro.
 */
export function TrailCard({
  items,
  target,
  people = [],
  showDeal = false,
}: {
  items: TrailItem[]
  /** a quem o toque novo pertence */
  target: { clientId?: number | null; personId?: number | null; dealId?: number | null }
  people?: Person[]
  showDeal?: boolean
}) {
  const [composing, setComposing] = useState(false)
  const navigate = useNavigate()
  const remove = useComercialMutation((id: number) => comercialApi.deleteTouch(id), { success: 'Toque removido' })

  return (
    <Card
      title="Trilha"
      subtitle="Conversas registradas e o que aconteceu no sistema"
      actions={
        !composing && (
          <Button size="sm" icon="plus" onClick={() => setComposing(true)}>
            Registrar toque
          </Button>
        )
      }
    >
      <div className="stack">
        {composing && <TouchComposer target={target} people={people} onDone={() => setComposing(false)} />}
        {items.length === 0 ? (
          !composing && <EmptyState icon="message" title="Nada registrado ainda" body="Anote ligações, reuniões e mensagens para retomar a conversa sabendo o contexto." />
        ) : (
          <ol className="trail">
            {items.map((t) => (
              <li key={t.key} className={`trail__item trail__item--${t.type}`}>
                <span className="trail__icon" aria-hidden>
                  <Icon name={t.touchKind ? TOUCH_ICON[t.touchKind] : TRAIL_ICON[t.type]} size={14} />
                </span>
                <div className="trail__body">
                  <div className="row row--between" style={{ gap: 'var(--sp-2)', alignItems: 'baseline' }}>
                    <strong className="trail__title">
                      {t.title}
                      {t.personName ? <span className="muted"> · {t.personName}</span> : null}
                      {t.amountCents ? <span className="tabular"> · {money(t.amountCents)}</span> : null}
                    </strong>
                    <span className="muted tabular trail__date">{fmtDate(t.date)}</span>
                  </div>
                  {t.text && <p className="trail__text">{t.text}</p>}
                  <div className="row row--wrap" style={{ gap: 'var(--sp-2)' }}>
                    {showDeal && t.dealId && t.dealTitle && (
                      <button type="button" className="link-button trail__deal" onClick={() => navigate(`/comercial/negocios/${t.dealId}`)}>
                        {t.dealTitle}
                      </button>
                    )}
                    {t.touchId && (
                      <button type="button" className="link-button trail__remove" onClick={() => remove.mutate(t.touchId!)}>
                        remover
                      </button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Card>
  )
}

function TouchComposer({
  target,
  people,
  onDone,
}: {
  target: { clientId?: number | null; personId?: number | null; dealId?: number | null }
  people: Person[]
  onDone: () => void
}) {
  const [kind, setKind] = useState<TouchKind>('call')
  const [happenedOn, setHappenedOn] = useState(todayIso)
  const [text, setText] = useState('')
  const [personId, setPersonId] = useState<number | null>(target.personId ?? null)
  const ids = { date: useId(), text: useId(), person: useId() }
  const save = useComercialMutation(
    () =>
      comercialApi.createTouch({
        kind,
        happenedOn,
        text: text.trim() || null,
        clientId: target.clientId ?? null,
        personId,
        dealId: target.dealId ?? null,
      }),
    { success: 'Toque registrado', onSuccess: onDone },
  )
  return (
    <div className="touch-composer stack">
      <Segmented ariaLabel="Tipo de toque" value={kind} onChange={setKind} options={TOUCH_KINDS.map((k) => ({ value: k, label: TOUCH_LABEL[k] }))} />
      <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
        <div className="field" style={{ flex: '1 1 140px' }}>
          <label className="field__label" htmlFor={ids.date}>
            Quando
          </label>
          <TextInput id={ids.date} value={happenedOn} onChange={setHappenedOn} type="date" max={todayIso()} />
        </div>
        {people.length > 0 && !target.personId && (
          <div className="field" style={{ flex: '2 1 200px' }}>
            <label className="field__label" htmlFor={ids.person}>
              Com quem
            </label>
            <Select
              id={ids.person}
              value={personId ?? 0}
              options={[{ value: 0, label: 'Ninguém em especial' }, ...people.map((p) => ({ value: p.id, label: p.name }))]}
              onChange={(v) => setPersonId(v ? v : null)}
            />
          </div>
        )}
      </div>
      <div className="field">
        <label className="field__label" htmlFor={ids.text}>
          O que foi dito
        </label>
        <TextArea id={ids.text} value={text} onChange={setText} placeholder="Resumo da conversa, combinados, objeções…" />
      </div>
      <div className="row" style={{ gap: 'var(--sp-2)', justifyContent: 'flex-end' }}>
        <Button variant="quiet" onClick={onDone}>
          Cancelar
        </Button>
        <Button variant="primary" icon="check" onClick={() => save.mutate(undefined)} loading={save.isPending} disabled={!happenedOn}>
          Registrar
        </Button>
      </div>
    </div>
  )
}
