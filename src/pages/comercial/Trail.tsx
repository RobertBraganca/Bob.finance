import { useId, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { TOUCH_KINDS, TOUCH_LABEL, type TouchKind } from '@shared/comercial'
import { Button, Segmented, Select, TextArea, TextInput } from '../../components/ui'
import { date as fmtDate, money } from '../../lib/format'
import { todayIso } from '../../lib/period'
import { comercialApi, useComercialMutation } from './useComercial'
import { Panel, Tag } from './ui'
import type { Person, TrailItem } from './types'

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
    <Panel
      label="Trilha · tudo que aconteceu"
      action={
        !composing && (
          <button type="button" className="cx-more" onClick={() => setComposing(true)}>
            + registrar toque
          </button>
        )
      }
    >
      {composing && <TouchComposer target={target} people={people} onDone={() => setComposing(false)} />}
      {items.length === 0 ? (
        !composing && <p className="cx-note">Nada registrado ainda. Anote ligações, reuniões e mensagens para retomar a conversa sabendo o contexto.</p>
      ) : (
        <ol className="cx-trail">
          {items.map((t) => (
            <li key={t.key} className={`cx-trail__item cx-trail__item--${t.type}`}>
              <span className="cx-trail__date tabular">{fmtDate(t.date).slice(0, 5)}</span>
              <div className="cx-trail__body">
                <span className="cx-trail__title">
                  {t.title}
                  {t.amountCents ? <span className="tabular">, {money(t.amountCents)}</span> : null}
                </span>
                {t.text && <span className="cx-trail__text">{t.text}</span>}
                <span className="cx-trail__sub">
                  {[t.personName, fmtDate(t.date).slice(6)].filter(Boolean).join(' · ')}
                  {showDeal && t.dealId && t.dealTitle && (
                    <>
                      {' · '}
                      <button type="button" className="link-button" onClick={() => navigate(`/comercial/negocios/${t.dealId}`)}>
                        {t.dealTitle}
                      </button>
                    </>
                  )}
                  {t.touchId && (
                    <>
                      {' · '}
                      <button type="button" className="link-button" onClick={() => remove.mutate(t.touchId!)}>
                        remover
                      </button>
                    </>
                  )}
                </span>
              </div>
              <span className="cx-trail__tag">
                <Tag tone={t.type === 'touch' ? 'dark' : t.type === 'revenue' ? 'good' : undefined}>{TRAIL_TAG[t.type](t)}</Tag>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  )
}

const TRAIL_TAG: Record<TrailItem['type'], (t: TrailItem) => string> = {
  touch: (t) => (t.touchKind ? TOUCH_LABEL[t.touchKind] : 'Toque'),
  stage: () => 'Etapa',
  document: () => 'Documento',
  revenue: () => 'Receita',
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
