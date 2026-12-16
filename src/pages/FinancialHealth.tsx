import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { currentPeriod } from '../lib/period'
import { historyNote, type NetWorth } from '../lib/health'
import { useMeta, useRange } from '../lib/store'
import { bpsToInput, parsePercentInput } from '../lib/format'
import {
  Button,
  Card,
  EmptyState,
  SkeletonLines,
  useToast,
  PeriodNav,
  LoadError,
} from '../components/ui'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '../components/ui/dialog'
import { Input } from '../components/ui/input'
import { SimulatorModal } from '../components/ui/SimulatorModal'
import { PageHeader } from '../components/shell/Shell'
import { ScoreHistoryChart, type ScorePoint } from '../components/charts/ScoreHistoryChart'
import { NetWorthHistoryChart, type NetWorthPoint } from '../components/charts/NetWorthHistoryChart'
import { MotorFinanceiroTab, ParamsEditor } from './FinancialEngine'
import { type HealthScore, type RiskRadar, type Runway } from './health/healthParts'
import { RiskTile } from './health/HealthCards'
import { ClosingCard, NetWorthCard, RunwayCard, ScoreComposition, ScoreSlab, type ClosingChecklist } from './health/SaudeParts'

/**
 * Saúde financeira: Health Score, Runway, Radar de risco.
 *
 * Two copy rules from `decisions/0010` are visible in every string on this
 * page. Nothing is phrased as an instruction ("invista", "corte"), only as a
 * description of what the data shows; and every number is followed by its
 * `assumptions`, rendered by the shared `Assumptions` disclosure, because a
 * metric without an auditable calculation does not satisfy the ADR.
 *
 * As of 2026-08-25, os indicadores DA Composição do score usam a mesma
 * régua amarelo/vermelho/verde de todo o resto do app
 * (`scoreIndicatorState`, `src/components/ui/index.tsx`), a pedido direto
 * do usuário. Nunca foi uma questão de decisions/0010 proibir cor aqui —
 * a nota de 0 a 100 já É uma nota, "maior é melhor" universalmente entre
 * os 5 indicadores; colorir é só visualizar o número que a barra já
 * mostra, não inventar uma meta que ninguém configurou. O que decisions/
 * 0010 continua proibindo é o TEXTO: nenhuma destas cores vem com
 * "invista"/"corte" ao lado, só a barra e o rótulo "Como calculamos".
 * O Radar de risco continua sendo o único lugar em que a cor viaja junto
 * com ícone E texto escrito, porque lá o limite é explicitamente
 * configurado pelo usuário.
 */

type HealthSettings = {
  weightLiquidity: number
  weightDebt: number
  weightSpending: number
  weightReserve: number
  weightAllocation: number
  costLookbackMonths: number
  riskCardShareBps: number
  riskReserveCoverageBps: number
  riskAllocationDriftBps: number
  riskSpendingCapBps: number
  riskDebtToIncomeBps: number
  riskPositiveMarginBps: number
}

export function FinancialHealthPage() {
  const meta = useMeta()
  const range = useRange()
  const [period, setPeriod] = useState<string | null>(null)
  /**
   * Fusão de sessão de 10/09/2026: Motor financeiro virou a aba 'motor'
   * desta mesma página (mesmo período, mesma `PeriodNav`), a pedido do
   * usuário. Os dois modais de configuração continuam distintos — pesos e
   * limites do Health Score não têm nada a ver com os parâmetros do motor —
   * só o botão que abre cada um passou a viver no header do pai, visível
   * conforme a aba ativa.
   */
  const [tab, setTab] = useState<'geral' | 'motor'>('geral')
  const [tuningHealth, setTuningHealth] = useState(false)
  const [tuningEngine, setTuningEngine] = useState(false)
  const [simulating, setSimulating] = useState(false)

  // Abre no mês escolhido no filtro do resto do app (revisão beta de
  // 30/09/2026: trocar de tela mudava o mês sem o usuário pedir). Nunca
  // além de hoje, mesmo que exista lançamento confirmado com data futura,
  // nem além do último mês com extrato, para não abrir vazio para quem
  // parou de importar.
  const defaultPeriod = [range.to.slice(0, 7), meta.data?.today?.slice(0, 7), meta.data?.ledger.max?.slice(0, 7)]
    .filter((p): p is string => !!p)
    .sort()[0] ?? null
  const resolvedPeriod = period ?? defaultPeriod

  const score = useQuery({
    queryKey: ['financial-health-score', resolvedPeriod],
    queryFn: () => api.get<HealthScore>('/financial-health/score', { period: resolvedPeriod }),
    enabled: resolvedPeriod !== null,
    placeholderData: (previous) => previous,
  })

  const runway = useQuery({
    queryKey: ['financial-health-runway'],
    queryFn: () => api.get<Runway>('/financial-health/runway'),
    enabled: meta.isSuccess,
  })

  const radar = useQuery({
    queryKey: ['financial-health-radar', resolvedPeriod],
    queryFn: () => api.get<RiskRadar>('/financial-health/risk-radar', { period: resolvedPeriod }),
    enabled: resolvedPeriod !== null,
    placeholderData: (previous) => previous,
  })

  const netWorth = useQuery({
    queryKey: ['financial-health-net-worth'],
    queryFn: () => api.get<NetWorth>('/financial-health/net-worth'),
    enabled: meta.isSuccess,
  })

  const scoreHistory = useQuery({
    queryKey: ['financial-health-score-history'],
    queryFn: () => api.get<{ history: ScorePoint[] }>('/financial-health/score-history', { months: 12 }),
    enabled: meta.isSuccess,
  })

  const netWorthHistory = useQuery({
    queryKey: ['financial-health-net-worth-history'],
    queryFn: () => api.get<{ history: NetWorthPoint[] }>('/financial-health/net-worth-history', { months: 12 }),
    enabled: meta.isSuccess,
  })

  const closingChecklist = useQuery({
    queryKey: ['financial-health-closing-checklist', resolvedPeriod],
    queryFn: () => api.get<ClosingChecklist>('/financial-health/closing-checklist', { period: resolvedPeriod }),
    enabled: resolvedPeriod !== null,
    placeholderData: (previous) => previous,
  })

  const toast = useToast()
  const queryClient = useQueryClient()
  const toggleReview = useMutation({
    mutationFn: (reviewed: boolean) =>
      api.post<ClosingChecklist>('/financial-health/closing-checklist', { period: resolvedPeriod, reviewed }),
    onSuccess: (result) => {
      queryClient.setQueryData(['financial-health-closing-checklist', resolvedPeriod], result)
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao atualizar checklist', 'error'),
  })

  const data = score.data
  const hasLedger = (meta.data?.ledger.count ?? 0) > 0

  return (
    <>
      <PageHeader title="Saúde financeira" />

      <div className="page ac iv">
        {/* Contexto da Etapa 5: abas em pílula, o mês e as ações da aba. */}
        <div className="ac-context-row">
          <div className="lc-tabs" role="tablist" aria-label="Seções de Saúde financeira">
            {(
              [
                { value: 'geral', label: 'Visão geral' },
                { value: 'motor', label: 'Motor financeiro' },
              ] as const
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={tab === option.value}
                className="lc-tabs__btn"
                onClick={() => setTab(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <PeriodNav period={resolvedPeriod ?? currentPeriod()} onChange={setPeriod} />
          <div className="pl-context-actions">
            {tab === 'geral' ? (
              <>
                <Button size="sm" icon="sparkle" onClick={() => setSimulating(true)}>
                  Simular
                </Button>
                <Button size="sm" icon="settings" onClick={() => setTuningHealth(true)}>
                  Pesos e limites
                </Button>
              </>
            ) : (
              <Button size="sm" icon="settings" onClick={() => setTuningEngine(true)}>
                Parâmetros
              </Button>
            )}
          </div>
        </div>

        {tab === 'motor' ? (
          <MotorFinanceiroTab period={resolvedPeriod} />
        ) : meta.isError ? (
          <Card>
            <LoadError onRetry={() => meta.refetch()} retrying={meta.isFetching} />
          </Card>
        ) : !hasLedger ? (
          <Card>
            <EmptyState
              icon="sparkle"
              title="Nenhum dado importado ainda"
              body="A saúde financeira é derivada dos lançamentos, das dívidas, dos cartões e da carteira. Ela aparece assim que houver histórico para ler."
            />
          </Card>
        ) : !data && score.isError ? (
          <Card>
            <LoadError onRetry={() => score.refetch()} retrying={score.isFetching} />
          </Card>
        ) : !data ? (
          <Card>
            <SkeletonLines lines={4} />
          </Card>
        ) : (
          <>
            <div className="ac-row ac-row--lead">
              <ScoreSlab data={data} />
              <Card
                className="iv-card"
                title="Evolução do Health Score"
                subtitle={`Últimos 12 meses. ${historyNote(scoreHistory.data?.history) || 'Meses sem foto mensal usam a dívida, a reserva e a alocação de hoje.'}`}
              >
                {scoreHistory.isError ? (
                  <LoadError onRetry={() => scoreHistory.refetch()} retrying={scoreHistory.isFetching} />
                ) : !scoreHistory.data ? (
                  <SkeletonLines lines={4} />
                ) : (
                  <ScoreHistoryChart points={scoreHistory.data.history} />
                )}
              </Card>
            </div>

            <ScoreComposition data={data} />

            {/* Runway e Patrimônio lado a lado de propósito: os dois somam
                patrimônio com recortes diferentes, e ver os números juntos
                deixa a diferença explícita. */}
            <div className="ac-row ac-row--three">
              <RunwayCard runway={runway} onRetry={() => runway.refetch()} />
              <NetWorthCard netWorth={netWorth} onRetry={() => netWorth.refetch()} />
              <ClosingCard checklist={closingChecklist.data} period={resolvedPeriod} toggleReview={toggleReview} />
            </div>

            <Card
              className="iv-card"
              title="Evolução do patrimônio líquido"
              subtitle={`Patrimônio pessoal, últimos 12 meses. ${historyNote(netWorthHistory.data?.history) || 'Reconstruído com os lançamentos e saldos registrados.'}`}
            >
              {netWorthHistory.isError ? (
                <LoadError onRetry={() => netWorthHistory.refetch()} retrying={netWorthHistory.isFetching} />
              ) : !netWorthHistory.data ? (
                <SkeletonLines lines={4} />
              ) : (
                <NetWorthHistoryChart points={netWorthHistory.data.history} />
              )}
            </Card>

            <Card
              className="pl-radar"
              title="Radar de risco"
              assumptions={radar.data?.assumptions}
              subtitle="Cada indicador comparado com o limite que você configurou"
              actions={
                <Button size="sm" onClick={() => setTuningHealth(true)}>
                  Ajustar limites
                </Button>
              }
            >
              {radar.isError ? (
                <LoadError onRetry={() => radar.refetch()} retrying={radar.isFetching} />
              ) : !radar.data ? (
                <SkeletonLines lines={5} />
              ) : radar.data.rules.length === 0 ? (
                <EmptyState
                  icon="info"
                  title="Nenhuma regra aplicável neste período"
                  body="Uma regra sem dado suficiente fica de fora do radar, em vez de aparecer como se estivesse dentro da faixa."
                />
              ) : (
                <ul className="pl-radar__grid">
                  {radar.data.rules.map((rule) => (
                    <RiskTile key={rule.key} rule={rule} />
                  ))}
                </ul>
              )}
            </Card>
          </>
        )}
      </div>

      {tuningHealth && <SettingsEditor onClose={() => setTuningHealth(false)} />}
      {tuningEngine && <ParamsEditor onClose={() => setTuningEngine(false)} />}
      {simulating && <SimulatorModal onClose={() => setSimulating(false)} />}
    </>
  )
}

function SettingsEditor({ onClose }: { onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const settings = useQuery({
    queryKey: ['financial-health-settings'],
    queryFn: () => api.get<{ settings: HealthSettings; defaults: HealthSettings }>('/financial-health/settings'),
  })

  const [draft, setDraft] = useState<Partial<Record<keyof HealthSettings, string>>>({})
  const current = settings.data?.settings
  const defaults = settings.data?.defaults

  const value = (key: keyof HealthSettings, format: 'int' | 'bps') =>
    draft[key] ??
    (current === undefined
      ? ''
      : format === 'bps'
        ? bpsToInput(current[key])
        : String(current[key]))

  const set = (key: keyof HealthSettings) => (raw: string) =>
    setDraft((previous) => ({ ...previous, [key]: raw }))

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, number> = {}
      const ints: Array<keyof HealthSettings> = [
        'weightLiquidity',
        'weightDebt',
        'weightSpending',
        'weightReserve',
        'weightAllocation',
        'costLookbackMonths',
      ]
      const bpsKeys: Array<keyof HealthSettings> = [
        'riskCardShareBps',
        'riskReserveCoverageBps',
        'riskAllocationDriftBps',
        'riskSpendingCapBps',
        'riskDebtToIncomeBps',
        'riskPositiveMarginBps',
      ]
      for (const key of ints) {
        const raw = draft[key]
        if (raw === undefined || raw.trim() === '') continue
        const parsed = Number(raw.replace(',', '.'))
        if (Number.isFinite(parsed)) body[key] = Math.round(parsed)
      }
      for (const key of bpsKeys) {
        const raw = draft[key]
        if (raw === undefined || raw.trim() === '') continue
        const parsed = parsePercentInput(raw)
        if (parsed !== null) body[key] = parsed
      }
      return api.put('/financial-health/settings', body)
    },
    onSuccess: () => {
      toast('Pesos e limites salvos')
      queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  const restore = () => {
    if (!defaults) return
    setDraft({
      weightLiquidity: String(defaults.weightLiquidity),
      weightDebt: String(defaults.weightDebt),
      weightSpending: String(defaults.weightSpending),
      weightReserve: String(defaults.weightReserve),
      weightAllocation: String(defaults.weightAllocation),
      costLookbackMonths: String(defaults.costLookbackMonths),
      riskCardShareBps: bpsToInput(defaults.riskCardShareBps),
      riskReserveCoverageBps: bpsToInput(defaults.riskReserveCoverageBps),
      riskAllocationDriftBps: bpsToInput(defaults.riskAllocationDriftBps),
      riskSpendingCapBps: bpsToInput(defaults.riskSpendingCapBps),
      riskDebtToIncomeBps: bpsToInput(defaults.riskDebtToIncomeBps),
      riskPositiveMarginBps: bpsToInput(defaults.riskPositiveMarginBps),
    })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[880px]">
        <DialogTitle>Pesos do score e limites do radar</DialogTitle>
        {!current ? (
        <SkeletonLines lines={5} />
      ) : (
        <div className="stack stack--loose">
          <div className="stack stack--tight">
            <span className="label">Pesos do Health Score</span>
            <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
              Os pesos são relativos: não precisam somar 100. Um indicador sem dado no mês sai da
              média, e o peso dele é redistribuído entre os que sobraram.
            </p>
            <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
              <NumberField label="Endividamento" value={value('weightDebt', 'int')} onChange={set('weightDebt')} />
              <NumberField label="Controle de gastos" value={value('weightSpending', 'int')} onChange={set('weightSpending')} />
              <NumberField label="Reserva" value={value('weightReserve', 'int')} onChange={set('weightReserve')} />
              <NumberField label="Metas de alocação" value={value('weightAllocation', 'int')} onChange={set('weightAllocation')} />
            </div>
          </div>

          <div className="stack stack--tight">
            <span className="label">Limites do radar de risco</span>
            <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
              Um indicador só aparece como fora da faixa quando cruza o limite definido aqui.
              Enquanto nenhum limite for alterado, valem os valores sugeridos.
            </p>
            <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
              <NumberField
                label="Cobertura da reserva (%)"
                hint="abaixo disso, fora da faixa"
                value={value('riskReserveCoverageBps', 'bps')}
                onChange={set('riskReserveCoverageBps')}
              />
              <NumberField
                label="Desvio de alocação (p.p.)"
                hint="acima disso, fora da faixa"
                value={value('riskAllocationDriftBps', 'bps')}
                onChange={set('riskAllocationDriftBps')}
              />
              <NumberField
                label="Uso do teto de gasto (%)"
                hint="acima disso, fora da faixa"
                value={value('riskSpendingCapBps', 'bps')}
                onChange={set('riskSpendingCapBps')}
              />
              <NumberField
                label="Renda comprometida (%)"
                hint="acima disso, fora da faixa"
                value={value('riskDebtToIncomeBps', 'bps')}
                onChange={set('riskDebtToIncomeBps')}
              />
            </div>
          </div>

          <div className="stack stack--tight">
            <span className="label">Folga para sinal positivo</span>
            <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
              Um indicador só é marcado como acima da folga quando passa do limite configurado por
              esta margem, para o lado favorável. Estar dentro da faixa não basta: com folga de 20
              p.p., uma cobertura de reserva de 105% contra um limite de 100% continua sendo apenas
              "dentro da faixa".
            </p>
            <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
              <NumberField
                label="Margem de folga (p.p.)"
                hint="quanto além do limite conta como sinal positivo"
                value={value('riskPositiveMarginBps', 'bps')}
                onChange={set('riskPositiveMarginBps')}
              />
            </div>
          </div>

          <p className="chart__note">
            Estes números são seus, não do app. Eles aparecem ao lado de cada indicador na tela e
            dentro da memória de cálculo de cada resposta, para que o resultado sempre possa ser
            conferido contra o limite que o produziu.
          </p>
        </div>
      )}
        <DialogFooter>
          <Button icon="refresh" onClick={restore} disabled={!defaults}>
            Voltar aos valores sugeridos
          </Button>
          <Button variant="primary" icon="check" onClick={() => save.mutate()} disabled={save.isPending} loading={save.isPending}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function NumberField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string
  hint?: string
  value: string
  onChange: (value: string) => void
}) {
  const fieldId = useId()
  return (
    <div className="field" style={{ width: 168 }}>
      <label className="field__label" htmlFor={fieldId}>{label}</label>
      <Input id={fieldId} value={value} onChange={(e) => onChange(e.target.value)} className="text-right tabular-nums" />
      {hint && <span className="field__hint">{hint}</span>}
    </div>
  )
}
