import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { bps, money, period as fmtPeriod } from '../../lib/format'
import { periodBounds } from '../../lib/period'
import { useRange } from '../../lib/store'
import {
  ActionMenu,
  Button,
  Card,
  EmptyState,
  Icon,
  LoadError,
  METER_LABEL,
  Meter,
  Money,
  Pill,
  Slab,
  type MeterState,
  type PillTone,
} from '../../components/ui'
import type { BudgetLine, MonthBudget } from './types'

/* ==================================================================
   Peças da tela Orçamento no layout da Etapa 4 (Figma "Redesign · Etapa 4
   (Planejar)" em 1440 e "Etapa 9" em 390). Todo número vem de
   `/budget/:period`, `/goals/:period` e `/goals-history`.
   ================================================================== */

export type CapProgress = {
  categoryId: number
  name: string
  color: string
  capCents: number
  spentCents: number
  remainingCents: number
  usedBps: number
  paceCents: number
  state: MeterState
}

export type PeriodProgress = {
  period: string
  isCurrent: boolean
  daysElapsed: number
  daysTotal: number
  goal: {
    incomeTargetCents: number | null
    spendCapCents: number | null
    savingsRateTargetBps: number | null
    note: string | null
  }
  actual: {
    incomeCents: number
    expenseCents: number
    netCents: number
    savingsRateBps: number
    investedCents: number
  }
  progress: {
    income: { targetCents: number | null; actualCents: number; achievedBps: number | null; state: MeterState }
    spend: { capCents: number | null; spentCents: number; usedBps: number | null; paceCents: number | null; state: MeterState }
    savings: { targetBps: number | null; actualBps: number; state: MeterState }
  }
  caps: CapProgress[]
}

export type GapInProjects = {
  gapCents: number | null
  averageQuoteCents: number | null
  projectsNeeded: number | null
  sampleSize: number
}

export type GoalHistory = {
  outcomes: Array<{
    period: string
    incomeCents: number
    expenseCents: number
    savingsRateBps: number
    targets: number
    hits: number
    allHit: boolean
    hasTargets: boolean
  }>
  streak: number
  hitRateBps: number | null
}

const STATE_TONE: Record<MeterState, PillTone> = {
  on_track: 'good',
  met: 'good',
  at_risk: 'warning',
  exceeded: 'critical',
  missed: 'critical',
  no_target: 'neutral',
}

export function StatePill({ state }: { state: MeterState }) {
  return <Pill tone={STATE_TONE[state]}>{METER_LABEL[state].toLowerCase()}</Pill>
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Barra fina de consumo (6 px), com a cor do estado ou do grupo. */
function UsageBar({ usedBps, color, label }: { usedBps: number; color: string; label: string }) {
  const width = Math.max(0, Math.min(100, usedBps / 100))
  return (
    <span className="pl-bar" role="img" aria-label={label}>
      <span style={{ width: `${width}%`, background: color }} />
    </span>
  )
}

/* ---- Linha de números --------------------------------------------- */

function KpiCard({ label, value, bar, meta, foot }: { label: string; value: ReactNode; bar?: ReactNode; meta?: ReactNode; foot?: ReactNode }) {
  return (
    <section className="card pl-kpi">
      <span className="pl-kpi__label">{label}</span>
      <span className="pl-kpi__value">{value}</span>
      {bar}
      {(meta || foot) && (
        <span className="pl-kpi__meta">
          {meta}
          {foot && <span className="pl-kpi__foot">{foot}</span>}
        </span>
      )}
    </section>
  )
}

/**
 * Sua renda (card escuro), Gasto do mês, Saldo restante e Teto de gastos.
 * O teto vem das metas do mês (`/goals/:period`); sem teto, o card convida a
 * definir um.
 */
export function BudgetKpis({ budget, progress, onEditGoals }: { budget: MonthBudget; progress: PeriodProgress | undefined; onEditGoals: () => void }) {
  const income = budget.income
  const share = budget.totals.spentShareBps
  const remaining = budget.totals.remainingCents
  const spend = progress?.progress.spend
  return (
    <div className="ac-row ac-row--four ac-row--stats pl-kpis">
      <Slab accent className="pl-kpi pl-kpi--hero" title="Sua renda" assumptions={budget.assumptions}>
        <span className="pl-kpi__value">
          <Money cents={income.cents} size="hero" />
        </span>
        <span className="pl-kpi__meta">
          {income.estimated && <Pill>estimada</Pill>}
          <span className="pl-kpi__foot">{income.estimated ? `entrou ${money(income.receivedCents)} até agora` : 'soma do que entrou no mês'}</span>
        </span>
      </Slab>
      <KpiCard
        label="Gasto do mês"
        value={<Money cents={budget.totals.spentCents} size="hero" />}
        bar={share !== null && <UsageBar usedBps={share} color="var(--ink-1)" label={`${bps(share, 1)} da renda`} />}
        meta={<Pill>{share === null ? 'sem renda no mês' : `${bps(share, 1)} da renda`}</Pill>}
        foot="sem contar os aportes"
      />
      <KpiCard
        label="Saldo restante"
        value={<Money cents={remaining} size="hero" tone={remaining < 0 ? 'down' : undefined} />}
        meta={<Pill tone={remaining >= 0 ? 'good' : 'critical'}>{remaining >= 0 ? 'sobra' : 'faltou'}</Pill>}
        foot={`renda − gastos − aportes de ${money(budget.totals.contributedCents)}`}
      />
      {spend && spend.capCents !== null ? (
        <KpiCard
          label="Teto de gastos"
          value={<Money cents={spend.spentCents} size="hero" />}
          bar={
            <UsageBar
              usedBps={spend.usedBps ?? 0}
              color={spend.state === 'exceeded' ? 'var(--status-critical)' : spend.state === 'at_risk' ? 'var(--brand-yellow)' : 'var(--status-good)'}
              label={`${bps(spend.usedBps ?? 0, 0)} do teto`}
            />
          }
          meta={<Pill tone={STATE_TONE[spend.state]}>{`${bps(spend.usedBps ?? 0, 0)} · ${METER_LABEL[spend.state].toLowerCase()}`}</Pill>}
          foot={`teto de ${money(spend.capCents)}`}
        />
      ) : (
        <KpiCard
          label="Teto de gastos"
          value={<span className="pl-kpi__none">sem teto</span>}
          meta={
            <Button size="sm" variant="quiet" icon="target" onClick={onEditGoals} disabled={!progress}>
              Definir teto
            </Button>
          }
          foot="o limite total de gastos do mês"
        />
      )}
    </div>
  )
}

/* ---- Alertas de estouro ------------------------------------------- */

/**
 * O que passou do limite no mês: grupos acima do previsto, tetos por TAG
 * estourados e o teto geral. Sempre com ícone e texto (§7: status nunca só
 * na cor). Some quando nada estourou.
 */
export function OverrunAlert({ budget, progress }: { budget: MonthBudget | undefined; progress: PeriodProgress | undefined }) {
  const items: string[] = []
  const spend = progress?.progress.spend
  if (spend && spend.capCents !== null && spend.spentCents > spend.capCents) items.push(`Teto de gastos passou ${money(spend.spentCents - spend.capCents)}`)
  for (const cap of progress?.caps ?? []) if (cap.remainingCents < 0) items.push(`${cap.name} passou ${money(-cap.remainingCents)} do teto`)
  for (const line of budget?.groups ?? [])
    if (line.source === 'categories' && line.plannedCents > 0 && line.remainingCents < 0) items.push(`${line.name} passou ${money(-line.remainingCents)} do previsto`)
  if (items.length === 0) return null
  return (
    <div className="pl-alert" role="status">
      <Icon name="alert" size={16} />
      <div className="pl-alert__text">
        <strong>{items.length === 1 ? '1 limite estourado no mês' : `${items.length} limites estourados no mês`}</strong>
        <span>{items.join(' · ')}</span>
      </div>
    </div>
  )
}

/* ---- Grupos do orçamento ------------------------------------------ */

/** Abre Lançamentos no mês da tela, filtrado pelo grupo. */
function useOpenTransactions(period: string) {
  const range = useRange()
  const navigate = useNavigate()
  return (group: string, name: string) => {
    const { from, to } = periodBounds(period)
    range.setCustom(from, to)
    navigate(`/lancamentos?grupo=${encodeURIComponent(group)}&grupoNome=${encodeURIComponent(name)}`)
  }
}

function groupSituation(line: BudgetLine): { tone: PillTone; label: string } {
  const isContribution = line.source !== 'categories'
  if (line.actualCents === 0) return isContribution ? { tone: line.plannedCents > 0 ? 'warning' : 'neutral', label: 'falta aportar' } : { tone: 'neutral', label: 'sem gastos' }
  if (line.plannedCents === 0) return { tone: 'neutral', label: 'sem previsto' }
  if (line.remainingCents < 0) return { tone: isContribution ? 'good' : 'critical', label: `passou ${money(-line.remainingCents)}` }
  return { tone: 'good', label: isContribution ? `faltam ${money(line.remainingCents)}` : `${money(line.remainingCents)} livres` }
}

/**
 * A renda do mês dividida pelos grupos: a barra de alocação com a legenda e
 * uma tabela (Grupo, Uso do previsto, Gasto, Previsto, Situação). No celular
 * a tabela vira lista (§3). A linha abre os lançamentos do grupo no mês.
 */
export function BudgetGroupsCard({ budget, period }: { budget: MonthBudget; period: string }) {
  const openTransactions = useOpenTransactions(period)
  const navigate = useNavigate()
  const groups = budget.groups
  const ungrouped = budget.ungrouped
  const totalBps = groups.reduce((sum, g) => sum + g.targetBps, 0)
  return (
    <Card
      className="pl-groups"
      title="Grupos do orçamento"
      subtitle="A renda do mês dividida pelo percentual previsto de cada grupo"
      actions={
        <Link to="/metas/ajustar" className="btn btn--ghost">
          Ajustar grupos
        </Link>
      }
    >
      {totalBps > 0 && (
        <>
          <div className="pl-alloc" aria-hidden="true">
            {groups
              .filter((g) => g.targetBps > 0)
              .map((g) => (
                <span key={g.id} style={{ flexGrow: g.targetBps, background: g.color }} />
              ))}
          </div>
          <ul className="pl-legend" aria-label="Percentual previsto por grupo">
            {groups.map((g) => (
              <li key={g.id}>
                <i style={{ background: g.color }} aria-hidden="true" />
                {g.name}
                <strong>{bps(g.targetBps, 0)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="pl-gtable">
        <div className="pl-gtable__head" aria-hidden="true">
          <span>Grupo</span>
          <span>Uso do previsto</span>
          <span className="pl-num">Gasto</span>
          <span className="pl-num">Previsto</span>
          <span className="pl-num">Situação</span>
        </div>
        <ul className="pl-gtable__rows" aria-label="Grupos do orçamento">
          {groups.map((line) => {
            const isContribution = line.source !== 'categories'
            const over = line.remainingCents < 0 && !isContribution
            const situation = groupSituation(line)
            const used = line.usedBps ?? 0
            const meta = [
              isContribution ? plural(line.count, 'aporte', 'aportes') : plural(line.count, 'transação', 'transações'),
              line.pendingCents > 0 ? `a pagar ${money(line.pendingCents)}` : null,
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <li key={line.id}>
                <button
                  type="button"
                  className="pl-grow"
                  style={{ ['--group-color' as string]: line.color }}
                  onClick={() => (isContribution ? navigate('/investimentos?aba=movimentacoes') : openTransactions(String(line.id), line.name))}
                  aria-label={`${line.name}: ${isContribution ? 'aportado' : 'gasto'} ${money(line.actualCents)} de ${money(line.plannedCents)} previstos, ${situation.label}. Abrir ${isContribution ? 'aportes' : 'lançamentos'}`}
                >
                  <span className="pl-grow__name">
                    <i aria-hidden="true" />
                    <span>
                      <strong>{line.name}</strong>
                      <small>{meta}</small>
                      <small className="pl-grow__mobile">
                        {money(line.actualCents)} de {money(line.plannedCents)} · {bps(line.targetBps, 0)}
                      </small>
                    </span>
                  </span>
                  <span className="pl-grow__use">
                    <UsageBar usedBps={used} color={over ? 'var(--status-critical)' : line.color} label={`${bps(used, 0)} do previsto`} />
                    <span className={over ? 'pl-over' : undefined}>{line.usedBps === null ? '-' : bps(line.usedBps, 0)}</span>
                  </span>
                  <span className="pl-num pl-grow__strong">{money(line.actualCents)}</span>
                  <span className="pl-num pl-grow__muted">
                    {money(line.plannedCents)} · {bps(line.targetBps, 0)}
                  </span>
                  <span className="pl-num">
                    <Pill tone={situation.tone}>{situation.label}</Pill>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      {(ungrouped.actualCents !== 0 || ungrouped.pendingCents > 0) && (
        <div className="pl-ungrouped">
          <p>
            {money(ungrouped.actualCents)} em{' '}
            <button type="button" className="pl-link" onClick={() => openTransactions('none', 'Sem grupo')}>
              {plural(ungrouped.count, 'transação', 'transações')}
            </button>{' '}
            de TAGs que ainda não estão em nenhum grupo
            {ungrouped.pendingCents > 0 ? `, mais ${money(ungrouped.pendingCents)} a pagar` : ''}. Contam no gasto do mês, mas não em um previsto.
          </p>
          <Link to="/metas/ajustar?aba=tags" className="btn btn--ghost">
            Escolher grupos
          </Link>
        </div>
      )}
    </Card>
  )
}

/* ---- Tetos por TAG ------------------------------------------------- */

/**
 * Um teto por linha: nome, estado, gasto contra o teto, a barra com a marca
 * do ritmo e o que sobra. A linha abre "Editar teto"; o "⋯" tem Editar e
 * Excluir (§5.1).
 */
export function CapsCard({
  progress,
  onManage,
  onEdit,
  onDelete,
}: {
  progress: PeriodProgress
  onManage: () => void
  onEdit: (cap: CapProgress) => void
  onDelete: (cap: CapProgress) => void
}) {
  const caps = progress.caps
  return (
    <Card
      className="pl-caps"
      title="Tetos por TAG"
      subtitle={`A marca escura em cada barra é o ritmo esperado para hoje${progress.isCurrent ? ` (dia ${progress.daysElapsed} de ${progress.daysTotal})` : ''}`}
      actions={<Button onClick={onManage}>Gerenciar</Button>}
    >
      {caps.length === 0 ? (
        <EmptyState
          icon="target"
          title="Nenhum teto por TAG"
          body="Defina limites nas TAGs que mais pesam para acompanhar cada uma."
          action={
            <Button variant="primary" size="sm" onClick={onManage}>
              Sugerir a partir do histórico
            </Button>
          }
        />
      ) : (
        <ul className="pl-caps__list">
          {caps.map((cap) => (
            <li key={cap.categoryId} className="pl-cap">
              <div className="pl-cap__top">
                <span className="pl-cap__name">
                  <i style={{ background: cap.color }} aria-hidden="true" />
                  <button type="button" className="pl-cap__hit" onClick={() => onEdit(cap)} aria-label={`Editar o teto de ${cap.name}`}>
                    {cap.name}
                  </button>
                  <StatePill state={cap.state} />
                </span>
                <span className="pl-cap__value">
                  {money(cap.spentCents)} <span className="muted">de {money(cap.capCents)}</span>
                </span>
                <ActionMenu
                  itemName={`o teto de ${cap.name}`}
                  items={[
                    { label: 'Editar teto', icon: 'pencil', onSelect: () => onEdit(cap) },
                    { label: 'Excluir teto', icon: 'trash', danger: true, onSelect: () => onDelete(cap) },
                  ]}
                />
              </div>
              <Meter
                label={`Uso do teto de ${cap.name}`}
                usedBps={cap.usedBps}
                paceBps={cap.capCents > 0 ? Math.round((cap.paceCents / cap.capCents) * 10_000) : null}
                state={cap.state}
              />
              <span className={cap.remainingCents < 0 ? 'pl-cap__foot pl-over' : 'pl-cap__foot'}>
                {cap.remainingCents >= 0 ? `${money(cap.remainingCents)} disponível` : `${money(-cap.remainingCents)} acima do teto`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/* ---- Meta de receita ----------------------------------------------- */

/**
 * Meta de receita do mês, a taxa de poupança e o que sobrou. "Editar" escrito
 * sob o valor (card estreito, §5.1) e o "⋯" abrem as metas do mês.
 */
export function IncomeGoalCard({
  progress,
  gap,
  onEdit,
  onManageCaps,
}: {
  progress: PeriodProgress
  gap: GapInProjects | undefined
  onEdit: () => void
  onManageCaps: () => void
}) {
  const income = progress.progress.income
  const savings = progress.progress.savings
  const hasTarget = income.targetCents !== null
  return (
    <Card
      className="pl-goal"
      title="Meta de receita"
      actions={
        <>
          {hasTarget && <StatePill state={income.state} />}
          <ActionMenu
            itemName="as metas do mês"
            items={[
              { label: 'Editar metas do mês', icon: 'pencil', onSelect: onEdit },
              { label: 'Gerenciar tetos por TAG', icon: 'target', onSelect: onManageCaps },
            ]}
          />
        </>
      }
    >
      <span className="pl-goal__value">
        <Money cents={income.actualCents} size="hero" />
      </span>
      {hasTarget ? (
        <>
          <Meter label="Uso da meta de receita" usedBps={income.achievedBps ?? 0} state={income.state} />
          <span className="pl-goal__line">
            {bps(income.achievedBps ?? 0, 0)} da meta de {money(income.targetCents!)}
          </span>
        </>
      ) : (
        <span className="pl-goal__line">entrou no mês, sem meta de receita definida</span>
      )}
      {/* Só com cotação salva suficiente para uma média: sem isso o número de projetos seria inventado (specs/monthly-goals). */}
      {gap?.projectsNeeded !== null && gap?.projectsNeeded !== undefined && (
        <p className="pl-goal__note">
          Faltam {money(gap.gapCents ?? 0)}, mais ou menos {plural(gap.projectsNeeded, 'projeto', 'projetos')} na média{' '}
          {gap.sampleSize === 1 ? 'da última cotação' : `das últimas ${gap.sampleSize} cotações`} ({money(gap.averageQuoteCents ?? 0)}).
        </p>
      )}
      <div className="pl-goal__kvs">
        <div className="ac-kv">
          <span>{progress.isCurrent ? 'Sobrou no mês até agora' : 'Sobrou no mês'}</span>
          <span>{money(progress.actual.netCents)}</span>
        </div>
        <div className="ac-kv">
          <span>Taxa de poupança</span>
          <span>
            {bps(savings.actualBps, 0)}
            {savings.targetBps !== null && <small className="pl-goal__of"> de {bps(savings.targetBps, 0)}</small>}
          </span>
        </div>
      </div>
      <button type="button" className="pl-edit-link" onClick={onEdit}>
        {hasTarget ? 'Editar metas do mês' : 'Definir metas do mês'}
      </button>
    </Card>
  )
}

/* ---- Histórico de metas -------------------------------------------- */

export function GoalHistoryCard({
  history,
  isError,
  onRetry,
  selected,
  onPick,
}: {
  history: GoalHistory | undefined
  isError: boolean
  onRetry: () => void
  selected: string
  onPick: (period: string) => void
}) {
  const streak = history?.streak ?? 0
  return (
    <Card
      className="pl-history"
      title="Histórico de metas"
      subtitle="Meses que bateram todos os alvos definidos"
      actions={
        <dl className="pl-history__stats">
          <div>
            <dt>Sequência atual</dt>
            <dd>{plural(streak, 'mês', 'meses')}</dd>
          </div>
          <div>
            <dt>Taxa de acerto</dt>
            <dd>{history?.hitRateBps === null || history?.hitRateBps === undefined ? '-' : bps(history.hitRateBps, 0)}</dd>
          </div>
        </dl>
      }
    >
      {isError ? (
        <LoadError onRetry={onRetry} />
      ) : (
        <ul className="pl-months" aria-label="Meses">
          {(history?.outcomes ?? []).map((o) => {
            const kind = !o.hasTargets ? 'none' : o.allHit ? 'hit' : o.hits === 0 ? 'miss' : 'partial'
            return (
              <li key={o.period}>
                <button
                  type="button"
                  className={`pl-month pl-month--${kind}`}
                  aria-pressed={o.period === selected}
                  onClick={() => onPick(o.period)}
                >
                  <strong>{fmtPeriod(o.period)}</strong>
                  <span>{money(o.expenseCents)}</span>
                  <small>{o.hasTargets ? `${o.hits}/${o.targets} alvos` : 'sem meta'}</small>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}
