import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { invalidateInvestmentData } from '../../lib/invalidate'
import { bpsToInput, centsToInput, date as fmtDate, money, parseMoneyInput, parsePercentInput } from '../../lib/format'
// Importa do barrel uma vez só. NÃO é reexportado por ele: o barrel
// importando este arquivo, que importa o barrel de volta, fecharia um ciclo
// (mesmo motivo do comentário em SimulatorModal.tsx).
import { ConfirmDeleteModal, Modal, TextInput, useToast, type MeterState } from './index'

/**
 * Uma meta de investimento (`investmentGoals`, `purpose` opcional —
 * `retirement` | `buy_property` | `financial_independence` |
 * `children_education` | `travel`). Extraído de `src/pages/Investments.tsx`
 * (onde nasceu) para `src/components/ui/`, mesmo destino de
 * `SimulatorModal.tsx`, porque `GoalModal` passou a ter um segundo chamador
 * (a página Aposentadoria, que cria/edita a meta de propósito `retirement`
 * sem duplicar este formulário).
 */
export type Goal = {
  id: number
  name: string
  targetValueCents: number
  targetDate: string | null
  monthlyContributionCents: number
  expectedReturnBps: number
  purpose: string | null
  /** meta de imóvel com plano (decisions/0041): a aba Metas mostra o plano no lugar da projeção genérica */
  propertyPlan?: { status: 'planning' | 'purchased' } | null
}

export type Projection = {
  goal: Goal
  series: Array<{ month: number; period: string; baselineCents: number; projectedCents: number; contributedCents: number }>
  currentValueCents: number
  progressBps: number | null
  reachedMonth: number | null
  reachedPeriod: string | null
  onTrack: boolean | null
  state: MeterState
  requiredMonthlyCents: number | null
  projectedAtTargetCents: number | null
  contributionShareOfGapBps: number | null
}

export function GoalModal({
  goal,
  goalPurposes,
  defaultPurpose,
  draft,
  onClose,
}: {
  goal: Goal | null
  goalPurposes: Array<{ value: string; label: string }>
  /**
   * Propósito pré-selecionado ao CRIAR uma meta nova (`goal === null`) —
   * a página Aposentadoria abre este modal já com `retirement` marcado,
   * sem exigir um clique extra. Ignorado ao editar uma meta existente
   * (`goal.purpose` sempre manda). Investimentos > Metas não passa esta
   * prop, então seu comportamento de "nenhum propósito pré-selecionado"
   * continua idêntico.
   */
  defaultPurpose?: string
  /**
   * Meta nova já preenchida (ex.: "Criar meta com este plano" das
   * Calculadoras). Só vale quando `goal` é nulo; nada é gravado até Salvar.
   */
  draft?: Partial<Omit<Goal, 'id'>>
  onClose: () => void
}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const initial = goal ?? draft ?? null
  const [name, setName] = useState(initial?.name ?? '')
  const [target, setTarget] = useState(centsToInput(initial?.targetValueCents ?? null))
  const [targetDate, setTargetDate] = useState(initial?.targetDate ?? '')
  const [monthly, setMonthly] = useState(centsToInput(initial?.monthlyContributionCents ?? null))
  const [expected, setExpected] = useState(bpsToInput(initial?.expectedReturnBps ?? 800))
  const [purpose, setPurpose] = useState<string | null>(initial?.purpose ?? defaultPurpose ?? null)

  const nameFieldId = useId()
  const targetFieldId = useId()
  const targetDateFieldId = useId()
  const monthlyFieldId = useId()
  const expectedFieldId = useId()

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim(),
        targetValueCents: Math.abs(parseMoneyInput(target) ?? 0),
        targetDate: targetDate || null,
        monthlyContributionCents: Math.abs(parseMoneyInput(monthly) ?? 0),
        expectedReturnBps: parsePercentInput(expected) ?? 800,
        purpose,
      }
      return goal ? api.patch(`/investments/goals/${goal.id}`, body) : api.post('/investments/goals', body)
    },
    onSuccess: () => {
      toast(goal ? 'Meta atualizada' : 'Meta criada')
      invalidateInvestmentData(queryClient)
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  const remove = useGoalRemove(goal, onClose)

  return (
    <Modal
      title={goal ? 'Editar meta' : 'Nova meta de investimento'}
      subtitle={goal ? goalSubtitle(goal) : undefined}
      onClose={onClose}
      primary={{ label: 'Salvar', onClick: () => save.mutate(), loading: save.isPending, disabled: !name.trim() }}
      deleteAction={
        goal
          ? {
              confirmTitle: `Excluir ${goal.name}?`,
              confirmBody: GOAL_DELETE_BODY,
              confirmLabel: 'Excluir meta',
              pending: remove.isPending,
              onConfirm: () => remove.mutate(),
            }
          : undefined
      }
    >
      <div className="stack">
        <div className="field">
          <label className="field__label" htmlFor={nameFieldId}>Nome da meta</label>
          <TextInput id={nameFieldId} value={name} onChange={setName} placeholder="ex. Reserva de oportunidade" />
        </div>
        <div className="field">
          <label className="field__label">Propósito (opcional)</label>
          <div className="row row--wrap" style={{ gap: 6 }}>
            {goalPurposes.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`btn btn--sm ${purpose === option.value ? 'btn--primary' : 'btn--ghost'}`}
                onClick={() => setPurpose(purpose === option.value ? null : option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <span className="field__hint">
            Só organiza e identifica a meta, nunca influencia o cálculo de aporte.
          </span>
        </div>
        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: 1, minWidth: 150 }}>
            <label className="field__label" htmlFor={targetFieldId}>Valor-alvo (R$)</label>
            <TextInput id={targetFieldId} value={target} onChange={setTarget} placeholder="0,00" numeral />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 150 }}>
            <label className="field__label" htmlFor={targetDateFieldId}>Data-alvo</label>
            <TextInput id={targetDateFieldId} value={targetDate} onChange={setTargetDate} type="date" />
          </div>
        </div>
        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: 1, minWidth: 150 }}>
            <label className="field__label" htmlFor={monthlyFieldId}>Aporte mensal (R$)</label>
            <TextInput id={monthlyFieldId} value={monthly} onChange={setMonthly} placeholder="0,00" numeral />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 150 }}>
            <label className="field__label" htmlFor={expectedFieldId}>Retorno esperado a.a. (%)</label>
            <TextInput id={expectedFieldId} value={expected} onChange={setExpected} placeholder="8" numeral />
          </div>
        </div>
        <p className="chart__note">
          A projeção usa retorno constante: serve para dimensionar o aporte, não para prever
          mercado.
        </p>
      </div>
    </Modal>
  )
}

const GOAL_DELETE_BODY = 'A meta e a projeção dela saem de Investimentos. Isso não pode ser desfeito.'

/** "Nome · R$ alvo até dd/mm/aaaa": o subtítulo do modal de edição (handoff §5.2). */
function goalSubtitle(goal: Goal) {
  return [goal.name, money(goal.targetValueCents), goal.targetDate ? `até ${fmtDate(goal.targetDate)}` : null].filter(Boolean).join(' · ')
}

function useGoalRemove(goal: Goal | null, onDone: () => void) {
  const toast = useToast()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => api.del(`/investments/goals/${goal!.id}`),
    onSuccess: () => {
      toast('Meta removida')
      invalidateInvestmentData(queryClient)
      onDone()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao remover', 'error'),
  })
}

/** "Excluir" do "⋯" da meta: a mesma confirmação do rodapé do GoalModal, sem abrir a edição. */
export function GoalDeleteConfirm({ goal, onClose }: { goal: Goal; onClose: () => void }) {
  const remove = useGoalRemove(goal, onClose)
  return (
    <ConfirmDeleteModal
      title={`Excluir ${goal.name}?`}
      body={GOAL_DELETE_BODY}
      confirmLabel="Excluir meta"
      pending={remove.isPending}
      onCancel={onClose}
      onConfirm={() => remove.mutate()}
    />
  )
}
