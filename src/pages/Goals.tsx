import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { currentPeriod, shiftPeriod, todayIso } from '../lib/period'
import { telemetry } from '../lib/telemetry'
import { useMeta } from '../lib/store'
import { bpsToInput, centsToInput, money, parseMoneyInput, parsePercentInput, periodLong } from '../lib/format'
import {
  Button,
  Card,
  ConfirmDeleteModal,
  Field,
  LoadError,
  Modal,
  PeriodNav,
  Select,
  SkeletonLines,
  SkeletonStats,
  TextInput,
  useToast,
} from '../components/ui'
import { PageHeader } from '../components/shell/Shell'
import { RiskRadarCard } from './health/HealthCards'
import {
  BudgetGroupsCard,
  BudgetKpis,
  CapsCard,
  GoalHistoryCard,
  IncomeGoalCard,
  OverrunAlert,
  type CapProgress,
  type GapInProjects,
  type GoalHistory,
  type PeriodProgress,
} from './budget/OrcamentoParts'
import type { MonthBudget } from './budget/types'

/**
 * Orçamento (Etapa 4 do redesign): o mês em quatro números (renda no card
 * escuro, gasto, saldo e teto), os grupos do orçamento, os tetos por TAG ao
 * lado da meta de receita, o radar de risco e o histórico de metas. Mesmo
 * layout com ou sem metas: sem meta, cada card convida a definir a sua.
 */
export function GoalsPage() {
  const meta = useMeta()
  // Sem a data do servidor ainda, a do aparelho: uma data fixa abria a tela
  // em agosto de 2026 ao recarregar (revisão de 09/10/2026).
  const today = meta.data?.today ?? todayIso()
  const [period, setPeriod] = useState(() => today.slice(0, 7))
  const [editing, setEditing] = useState(false)
  const [capModal, setCapModal] = useState(false)
  const [editingCap, setEditingCap] = useState<CapProgress | null>(null)
  const [deletingCap, setDeletingCap] = useState<CapProgress | null>(null)

  const budget = useQuery({
    queryKey: ['budget', period],
    queryFn: () => api.get<MonthBudget>(`/budget/${period}`),
    placeholderData: (previous) => previous,
  })

  const progress = useQuery({
    queryKey: ['goals', period],
    queryFn: () => api.get<PeriodProgress>(`/goals/${period}`),
    enabled: meta.isSuccess,
    placeholderData: (previous) => previous,
  })

  const history = useQuery({
    queryKey: ['goals-history'],
    queryFn: () => api.get<GoalHistory>('/goals-history', { months: 12 }),
  })

  const gapInProjects = useQuery({
    queryKey: ['goals-gap-in-projects', period],
    queryFn: () => api.get<GapInProjects>(`/goals/${period}/gap-in-projects`),
    enabled: meta.isSuccess,
    placeholderData: (previous) => previous,
  })

  const data = progress.data

  return (
    <>
      <PageHeader title="Orçamento" />

      <div className="page ac pl" aria-busy={budget.isFetching || progress.isFetching || undefined}>
        <div className="ac-context-row">
          {/* Sem teto no mês corrente: definir a meta do mês que vem É o caso
              de uso da tela. O limite é o horizonte de materialização de
              pendências (decisions/0028). */}
          <PeriodNav period={period} onChange={setPeriod} max={shiftPeriod(currentPeriod(), 12)} />
          <p className="ac-context">A renda do mês dividida em grupos, com metas e tetos por TAG</p>
          <div className="pl-context-actions">
            <Button icon="target" onClick={() => setEditing(true)} disabled={!data}>
              Definir metas
            </Button>
            <Link to="/metas/ajustar" className="btn btn--ghost">
              Ajustar orçamento
            </Link>
          </div>
        </div>

        {budget.isError && !budget.data ? (
          <Card>
            <LoadError onRetry={() => budget.refetch()} retrying={budget.isFetching} />
          </Card>
        ) : !budget.data ? (
          <SkeletonStats items={4} />
        ) : (
          <BudgetKpis budget={budget.data} progress={data} onEditGoals={() => setEditing(true)} />
        )}

        <OverrunAlert budget={budget.data} progress={data} />

        {budget.data && <BudgetGroupsCard budget={budget.data} period={period} />}

        {progress.isError && !data ? (
          <Card>
            <LoadError title="Falha ao carregar as metas" onRetry={() => progress.refetch()} retrying={progress.isFetching} />
          </Card>
        ) : !data ? (
          <Card>
            <SkeletonLines lines={4} />
          </Card>
        ) : (
          <div className="ac-row ac-row--wide">
            <CapsCard progress={data} onManage={() => setCapModal(true)} onEdit={setEditingCap} onDelete={setDeletingCap} />
            <IncomeGoalCard progress={data} gap={gapInProjects.data} onEdit={() => setEditing(true)} onManageCaps={() => setCapModal(true)} />
          </div>
        )}

        {/* Veio da Saúde financeira (docs/specs/tarefas-comercial-contador). */}
        <RiskRadarCard period={period} />

        <GoalHistoryCard
          history={history.data}
          isError={history.isError && !history.data}
          onRetry={() => history.refetch()}
          selected={period}
          onPick={setPeriod}
        />
      </div>

      {editing && data && <GoalEditor period={period} current={data.goal} onClose={() => setEditing(false)} />}
      {capModal && <CapEditor period={period} caps={data?.caps ?? []} onClose={() => setCapModal(false)} />}
      {editingCap && <CapModal period={period} cap={editingCap} onClose={() => setEditingCap(null)} />}
      {deletingCap && <CapDeleteConfirm period={period} cap={deletingCap} onClose={() => setDeletingCap(null)} />}
    </>
  )
}

function GoalEditor({ period, current, onClose }: { period: string; current: PeriodProgress['goal']; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [income, setIncome] = useState(centsToInput(current.incomeTargetCents))
  const [cap, setCap] = useState(centsToInput(current.spendCapCents))
  const [savings, setSavings] = useState(bpsToInput(current.savingsRateTargetBps))

  const save = useMutation({
    mutationFn: () =>
      api.put(`/goals/${period}`, {
        incomeTargetCents: income.trim() === '' ? null : parseMoneyInput(income),
        spendCapCents: cap.trim() === '' ? null : parseMoneyInput(cap),
        savingsRateTargetBps: savings.trim() === '' ? null : parsePercentInput(savings),
      }),
    onSuccess: async () => {
      telemetry.action('goals', 'goal_saved')
      toast('Metas salvas')
      // Awaited: reabrir antes do refetch reidrataria do cache pré-edição.
      await queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  const copy = useMutation({
    mutationFn: () => api.post(`/goals/${period}/copy-from/${shiftPeriod(period, -1)}`),
    onSuccess: async () => {
      toast('Metas copiadas do mês anterior')
      await queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao copiar', 'error'),
  })

  const hasAny = current.incomeTargetCents !== null || current.spendCapCents !== null || current.savingsRateTargetBps !== null

  return (
    <Modal
      title={hasAny ? 'Editar metas' : 'Definir metas'}
      subtitle={`Metas de ${periodLong(period)}`}
      onClose={onClose}
      primary={{ label: 'Salvar', onClick: () => save.mutate(), loading: save.isPending }}
    >
      <div className="stack">
        <Field label="Meta de receita (R$)">
          {(id) => <TextInput id={id} value={income} onChange={setIncome} placeholder="0,00" numeral />}
        </Field>
        <Field label="Teto de gastos (R$)">{(id) => <TextInput id={id} value={cap} onChange={setCap} placeholder="0,00" numeral />}</Field>
        <Field label="Taxa de poupança-alvo (%)" hint="Percentual da receita que não é consumido. Aportes em investimentos contam como poupado.">
          {(id) => <TextInput id={id} value={savings} onChange={setSavings} placeholder="0" numeral />}
        </Field>
        <p className="chart__note">
          Metas são guardadas por mês, então mudar o alvo de um mês não reescreve o histórico dos anteriores, e é isso que faz a sequência de acertos significar
          algo.
        </p>
        <div>
          <Button variant="quiet" icon="refresh" onClick={() => copy.mutate()} loading={copy.isPending}>
            Copiar do mês anterior
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/** Editar um teto já definido: o valor, e Excluir no rodapé (§5.2). */
function CapModal({ period, cap, onClose }: { period: string; cap: CapProgress; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState(centsToInput(cap.capCents))
  const parsed = parseMoneyInput(amount)

  const save = useMutation({
    mutationFn: () => api.put(`/goals/${period}/caps/${cap.categoryId}`, { capCents: Math.abs(parsed!) }),
    onSuccess: async () => {
      toast('Teto salvo')
      await queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })
  const remove = useMutation({
    mutationFn: () => api.del(`/goals/${period}/caps/${cap.categoryId}`),
    onSuccess: async () => {
      toast('Teto removido')
      await queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao remover', 'error'),
  })

  return (
    <Modal
      title="Editar teto"
      subtitle={`${cap.name} · ${periodLong(period)}`}
      onClose={onClose}
      primary={{ label: 'Salvar', onClick: () => save.mutate(), loading: save.isPending, disabled: parsed === null }}
      deleteAction={{
        label: 'Excluir teto',
        confirmTitle: `Excluir o teto de ${cap.name}?`,
        confirmBody: 'A TAG deixa de ter limite neste mês. Os lançamentos não mudam. Isso não pode ser desfeito.',
        confirmLabel: 'Excluir teto',
        onConfirm: () => remove.mutate(),
        pending: remove.isPending,
      }}
    >
      <div className="stack">
        <Field label="Teto (R$)" hint={`Gasto no mês até agora: ${money(cap.spentCents)}`}>
          {(id) => <TextInput id={id} value={amount} onChange={setAmount} placeholder="0,00" numeral />}
        </Field>
      </div>
    </Modal>
  )
}

function CapDeleteConfirm({ period, cap, onClose }: { period: string; cap: CapProgress; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: () => api.del(`/goals/${period}/caps/${cap.categoryId}`),
    onSuccess: () => {
      toast('Teto removido')
      void queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao remover', 'error'),
  })
  return (
    <ConfirmDeleteModal
      title={`Excluir o teto de ${cap.name}?`}
      body="A TAG deixa de ter limite neste mês. Os lançamentos não mudam. Isso não pode ser desfeito."
      confirmLabel="Excluir teto"
      pending={remove.isPending}
      onCancel={onClose}
      onConfirm={() => remove.mutate()}
    />
  )
}

function CapEditor({ period, caps, onClose }: { period: string; caps: CapProgress[]; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [categoryId, setCategoryId] = useState<number | null>(null)
  const [amount, setAmount] = useState('')
  const [confirmingCapCategoryId, setConfirmingCapCategoryId] = useState<number | null>(null)

  const suggestions = useQuery({
    queryKey: ['cap-suggestions', period],
    queryFn: () =>
      api.get<{
        suggestions: Array<{ categoryId: number; name: string; color: string; suggestedCapCents: number; basedOnMonths: number }>
      }>(`/goals/${period}/suggestions`),
  })

  const setCap = useMutation({
    mutationFn: (input: { categoryId: number; capCents: number }) => api.put(`/goals/${period}/caps/${input.categoryId}`, { capCents: input.capCents }),
    onSuccess: () => {
      toast('Teto salvo')
      queryClient.invalidateQueries()
      setAmount('')
      setCategoryId(null)
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  const removeCap = useMutation({
    mutationFn: (id: number) => api.del(`/goals/${period}/caps/${id}`),
    onSuccess: () => {
      toast('Teto removido')
      queryClient.invalidateQueries()
      setConfirmingCapCategoryId(null)
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao remover', 'error'),
  })

  const existing = new Set(caps.map((cap) => cap.categoryId))
  const available = (suggestions.data?.suggestions ?? []).filter((s) => !existing.has(s.categoryId))
  const confirmingCap = caps.find((cap) => cap.categoryId === confirmingCapCategoryId) ?? null

  return (
    <>
      <Modal title="Tetos por TAG" subtitle={periodLong(period)} onClose={onClose} wide>
        <div className="stack stack--loose">
          {caps.length > 0 && (
            <div className="stack stack--tight">
              <span className="ac-eyebrow">Tetos definidos</span>
              {caps.map((cap) => (
                <div key={cap.categoryId} className="row row--between">
                  <span className="row" style={{ gap: 'var(--sp-2)' }}>
                    <span className="swatch" style={{ background: cap.color }} />
                    {cap.name}
                  </span>
                  <span className="row">
                    <span className="tabular">{money(cap.capCents)}</span>
                    <Button variant="quiet" size="sm" icon="trash" onClick={() => setConfirmingCapCategoryId(cap.categoryId)} title={`Excluir o teto de ${cap.name}`} />
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="stack stack--tight">
            <span className="ac-eyebrow">Adicionar teto</span>
            <div className="row row--wrap" style={{ gap: 'var(--sp-3)', alignItems: 'flex-end' }}>
              <div style={{ minWidth: 240, flex: 1 }}>
                <Field label="TAG">
                  {(id) => (
                    <Select
                      id={id}
                      value={categoryId}
                      placeholder="Escolha"
                      options={available.map((s) => ({ value: s.categoryId, label: s.name }))}
                      onChange={(value) => {
                        setCategoryId(value)
                        const match = available.find((s) => s.categoryId === value)
                        if (match) setAmount(centsToInput(match.suggestedCapCents))
                      }}
                    />
                  )}
                </Field>
              </div>
              <div style={{ width: 160 }}>
                <Field label="Teto (R$)">{(id) => <TextInput id={id} value={amount} onChange={setAmount} placeholder="0,00" numeral />}</Field>
              </div>
              <Button
                variant="primary"
                icon="plus"
                disabled={categoryId === null || parseMoneyInput(amount) === null}
                onClick={() => setCap.mutate({ categoryId: categoryId!, capCents: Math.abs(parseMoneyInput(amount)!) })}
              >
                Adicionar
              </Button>
            </div>
          </div>

          {available.length > 0 && (
            <div className="stack stack--tight">
              <span className="ac-eyebrow">Sugestões pelo seu histórico</span>
              <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                Média real dos últimos {available[0]!.basedOnMonths} meses, arredondada.
              </p>
              <div className="row row--wrap" style={{ gap: 'var(--sp-2)' }}>
                {available.slice(0, 8).map((suggestion) => (
                  <Button
                    key={suggestion.categoryId}
                    size="sm"
                    icon="plus"
                    onClick={() => setCap.mutate({ categoryId: suggestion.categoryId, capCents: suggestion.suggestedCapCents })}
                  >
                    {suggestion.name} · {money(suggestion.suggestedCapCents)}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
      {confirmingCap && (
        <ConfirmDeleteModal
          title={`Excluir o teto de ${confirmingCap.name}?`}
          body="Isso não pode ser desfeito."
          confirmLabel="Excluir teto"
          pending={removeCap.isPending}
          onCancel={() => setConfirmingCapCategoryId(null)}
          onConfirm={() => removeCap.mutate(confirmingCap.categoryId)}
        />
      )}
    </>
  )
}
