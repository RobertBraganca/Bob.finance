import { useId, useState } from 'react'
import { DEAL_ORIGINS, OPEN_STAGES, ORIGIN_LABEL, STAGE_LABEL, isOpenStage, type DealKindV2, type DealOrigin, type OpenStage } from '@shared/comercial'
import { Button, Modal, Segmented, Select, TextArea, TextInput } from '../../components/ui'
import { parseMoneyInput } from '../../lib/format'
import { todayIso } from '../../lib/period'
import { ClientPicker } from '../clients/ClientPicker'
import { comercialApi, useComercialMutation } from './useComercial'
import type { Deal } from './types'

/**
 * Peças do negócio usadas no funil e na ficha (docs/specs/comercial):
 * mudar de estágio por seletor (sem arrastar, porque no celular arrastar é
 * ruim), perder com motivo e criar um negócio novo.
 */

const STAGE_OPTIONS: Array<{ value: OpenStage | 'lost'; label: string }> = [
  ...OPEN_STAGES.map((value) => ({ value, label: STAGE_LABEL[value] })),
  { value: 'lost', label: 'Perdido…' },
]

/** Seletor de estágio. Fica dentro de cartão clicável: segura o clique para não abrir o cartão. */
export function DealStageControl({ deal, compact }: { deal: Pick<Deal, 'id' | 'title' | 'stage'>; compact?: boolean }) {
  const [losing, setLosing] = useState(false)
  const move = useComercialMutation((stage: OpenStage) => comercialApi.setStage(deal.id, stage), {
    success: (_, stage) => `${deal.title}: ${STAGE_LABEL[stage].toLowerCase()}`,
  })
  if (!isOpenStage(deal.stage)) return null
  return (
    <div onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()} className={compact ? 'cx-stage-select' : undefined} style={compact ? undefined : { minWidth: 150, maxWidth: 260 }}>
      <Select
        ariaLabel={`Estágio de ${deal.title}`}
        value={deal.stage}
        options={STAGE_OPTIONS}
        onChange={(next) => {
          if (!next || next === deal.stage) return
          if (next === 'lost') setLosing(true)
          else move.mutate(next)
        }}
      />
      {losing && <LoseDealModal deal={deal} onClose={() => setLosing(false)} />}
    </div>
  )
}

export function LoseDealModal({ deal, onClose }: { deal: Pick<Deal, 'id' | 'title'>; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const fieldId = useId()
  const lose = useComercialMutation(() => comercialApi.setStage(deal.id, 'lost', reason.trim()), {
    success: `${deal.title}: perdido`,
    onSuccess: onClose,
  })
  return (
    <Modal
      title={`Perder ${deal.title}?`}
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="danger" icon="x" onClick={() => lose.mutate(undefined)} disabled={!reason.trim()} loading={lose.isPending}>
            Marcar como perdido
          </Button>
        </>
      }
    >
      <div className="field">
        <label className="field__label" htmlFor={fieldId}>
          Por que não fechou?
        </label>
        <TextInput id={fieldId} value={reason} onChange={setReason} placeholder="Preço, prazo, sumiu, escolheu outro…" />
        <p className="chart__note" style={{ margin: 'var(--sp-2) 0 0' }}>
          O motivo entra no Painel, para você ver o que mais faz perder negócio. Dá para reabrir depois.
        </p>
      </div>
    </Modal>
  )
}

export function NewDealModal({
  onClose,
  onCreated,
  clientId: presetClientId = null,
}: {
  onClose: () => void
  onCreated?: (deal: Deal) => void
  clientId?: number | null
}) {
  const [title, setTitle] = useState('')
  const [clientId, setClientId] = useState<number | null>(presetClientId)
  const [kind, setKind] = useState<DealKindV2>('one_off')
  const [value, setValue] = useState('')
  const [origin, setOrigin] = useState<DealOrigin | null>(null)
  const [originNote, setOriginNote] = useState('')
  const [nextStep, setNextStep] = useState('')
  const [nextStepOn, setNextStepOn] = useState('')
  const ids = { title: useId(), client: useId(), value: useId(), origin: useId(), note: useId(), step: useId(), stepOn: useId() }
  const valueCents = value.trim() ? parseMoneyInput(value) : null

  const create = useComercialMutation(
    () =>
      comercialApi.createDeal({
        title: title.trim(),
        clientId,
        kind,
        valueCents,
        origin,
        originNote: originNote.trim() || null,
        nextStep: nextStep.trim() || null,
        nextStepOn: nextStepOn || null,
      }),
    {
      success: 'Negócio criado em Contato feito',
      onSuccess: (deal) => {
        onCreated?.(deal)
        onClose()
      },
    },
  )

  return (
    <Modal
      title="Novo negócio"
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" icon="plus" onClick={() => create.mutate(undefined)} disabled={!title.trim() || (value.trim() !== '' && valueCents == null)} loading={create.isPending}>
            Criar negócio
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="field">
          <label className="field__label" htmlFor={ids.title}>
            O que está em jogo
          </label>
          <TextInput id={ids.title} value={title} onChange={setTitle} placeholder="Ex.: Site institucional da Padaria Sol" />
        </div>
        <div className="field">
          <label className="field__label" htmlFor={ids.client}>
            Empresa
          </label>
          <ClientPicker id={ids.client} value={clientId} onChange={(c) => setClientId(c?.id ?? null)} />
        </div>
        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: '1 1 180px' }}>
            <span className="field__label">Tipo</span>
            <Segmented
              ariaLabel="Tipo de negócio"
              value={kind}
              onChange={setKind}
              options={[
                { value: 'one_off', label: 'Pontual' },
                { value: 'recurring', label: 'Recorrente' },
              ]}
            />
          </div>
          <div className="field" style={{ flex: '1 1 160px' }}>
            <label className="field__label" htmlFor={ids.value}>
              {kind === 'recurring' ? 'Valor por mês' : 'Valor'} <span className="muted">(se já souber)</span>
            </label>
            <TextInput id={ids.value} value={value} onChange={setValue} numeral placeholder="R$ 0,00" />
          </div>
        </div>
        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: '1 1 180px' }}>
            <label className="field__label" htmlFor={ids.origin}>
              De onde veio
            </label>
            <Select
              id={ids.origin}
              value={origin}
              placeholder="Escolha"
              options={DEAL_ORIGINS.map((o) => ({ value: o, label: ORIGIN_LABEL[o] }))}
              onChange={setOrigin}
            />
          </div>
          <div className="field" style={{ flex: '1 1 180px' }}>
            <label className="field__label" htmlFor={ids.note}>
              Detalhe <span className="muted">(quem indicou, qual post…)</span>
            </label>
            <TextInput id={ids.note} value={originNote} onChange={setOriginNote} />
          </div>
        </div>
        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: '2 1 220px' }}>
            <label className="field__label" htmlFor={ids.step}>
              Próximo passo
            </label>
            <TextInput id={ids.step} value={nextStep} onChange={setNextStep} placeholder="Ex.: Marcar reunião" />
          </div>
          <div className="field" style={{ flex: '1 1 140px' }}>
            <label className="field__label" htmlFor={ids.stepOn}>
              Quando
            </label>
            <TextInput id={ids.stepOn} value={nextStepOn} onChange={setNextStepOn} type="date" min={todayIso()} />
          </div>
        </div>
      </div>
    </Modal>
  )
}

/** Campo de texto longo com rótulo, para "o que foi combinado" e notas. */
export function LongTextField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const id = useId()
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <TextArea id={id} value={value} onChange={onChange} placeholder={placeholder} rows={4} />
    </div>
  )
}
