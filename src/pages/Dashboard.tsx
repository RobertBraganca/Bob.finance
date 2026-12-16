import { useEffect, useId, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import {
  forwardBoundsFor,
  useAccounts,
  useMeta,
  useRange,
  useUserProfile,
  type Account,
  type RangeContextValue,
  type RangePreset,
} from '../lib/store'
import { periodBounds, shiftPeriod, singleMonthOf, todayIso } from '../lib/period'
import { AccountModal, BalanceCheckModal } from './Settings'
import { categorizeMessage, useSaveAsRulePref, type CategorizeResult } from '../lib/autoRule'
import {
  bps,
  centsToInput,
  money,
  parseMoneyInput,
  period as fmtPeriod,
  periodLong as fmtPeriodLong,
  date as fmtDate,
  MONTHS_SHORT,
} from '../lib/format'
import {
  Bento,
  Button,
  Card,
  CategorySelect,
  ConfirmDeleteModal,
  Delta,
  EmptyState,
  Icon,
  Modal,
  PendingEditScopeModal,
  PendingScopeModal,
  PageSkeleton,
  Pill,
  Segmented,
  Select,
  Slab,
  SkeletonBlock,
  SkeletonLines,
  StatTile,
  TextInput,
  useToast,
  type PendingDeleteScope,
  type PillTone,
  LoadError,
} from '../components/ui'
import { PageHeader, RangeFilter } from '../components/shell/Shell'
import type { CardRow } from './CreditCards'
import {
  AccountsList,
  AssistantCard,
  CardsSummary,
  CompanySummary,
  FlowSummary,
  HeroResult,
  OvArrow,
  SavedRing,
} from './overview/OverviewCards'
import { IncomeExpenseChart } from '../components/charts/IncomeExpenseChart'
import { TransactionForm, type TransactionFormValue } from '../components/forms/TransactionForm'
import { CategoryRing, type Slice } from '../components/charts/CategoryRing'
import { SpendingPaceChart, type SpendingPacePoint } from '../components/charts/SpendingPaceChart'
import { AnnualPaceChart, type AnnualPacePoint } from '../components/charts/AnnualPaceChart'
import { SpendingHeatmap } from '../components/charts/SpendingHeatmap'
import { AnnualSpendingHeatmap } from '../components/charts/AnnualSpendingHeatmap'

type DashboardResponse = {
  range: { from: string; to: string }
  totals: {
    incomeCents: number
    expenseCents: number
    netCents: number
    investedCents: number
    investedGrossCents: number
    redeemedCents: number
    transferCents: number
    savingsRateBps: number
    transactionCount: number
    uncategorizedCount: number
    /** retiradas PJ → PF contadas como receita no escopo pessoal */
    withdrawalsCents?: number
    /** receita pendente (ainda não confirmada) com vencimento dentro do período — "a receber" */
    receivableCents: number
  }
  deltas: {
    incomeBps: number | null
    expenseBps: number | null
    netBps: number | null
    receivableBps: number | null
  }
  byCategory: Slice[]
  byCategoryLeaf: Slice[]
  incomeByCategory: Slice[]
  incomeByCategoryLeaf: Slice[]
}


type PendingRow = {
  id: number
  accountId: number
  accountName: string
  postedOn: string
  description: string
  amountCents: number
  direction: string
  categoryId: number | null
  categoryName: string | null
  forecastId: number | null
  debtId: number | null
  installmentLabel: string | null
  isOverdue: boolean
  manuallyEdited: boolean
}

/** decisions/0024: a forecast whose next occurrence is beyond the
 * materialization horizon has no row in `PendingRow` at all yet — this is
 * what `Ver lançamentos` shows for it instead, so "salvei mas não aparece
 * em lugar nenhum" has an actual answer besides a toast that already
 * scrolled away. */
type ForecastEntry = {
  id: number
  description: string
  amountCents: number
  active: boolean
  nextOccurrencePeriod: string | null
}

type ReconciliationCandidate = {
  pending: PendingRow
  match: { id: number; postedOn: string; description: string; amountCents: number }
}


/** Formato do skeleton do primeiro carregamento — espelha a forma fixa da
 * tela real (saudação, duas linhas de dois cards, lista de pendências),
 * não uma grade de retângulos iguais. */
const DASHBOARD_SKELETON_CARDS: Array<{ span: 6 | 12; variant: 'lines' | 'stats' | 'block'; height?: number }> = [
  { span: 12, variant: 'stats', height: 120 },
  { span: 6, variant: 'block', height: 320 },
  { span: 6, variant: 'block', height: 320 },
  { span: 6, variant: 'block', height: 150 },
  { span: 6, variant: 'block', height: 150 },
  { span: 12, variant: 'lines', height: 180 },
]

/* ------------------------------------------------------------------ *
 * Consultas da Visão geral, definidas uma vez para o card que as mostra e para
 * o pré-carregamento. Antes, cada card só pedia os dados depois que o
 * `/dashboard` voltava (a tela ficava atrás do esqueleto), e os 3,5 s da carga
 * eram três etapas de cerca de 1 s em fila. Agora tudo sai junto.
 * ------------------------------------------------------------------ */
type DailySeriesResponse = { days: Array<{ day: string; expenseCents: number; transactionCount: number }> }

const budgetQuery = (month: string) => ({
  queryKey: ['budget', month],
  queryFn: () => api.get<BudgetLite>(`/budget/${month}`),
})
const companyQuery = (month: string) => ({
  queryKey: ['company-overview', month],
  queryFn: () => api.get<CompanyLite>('/company/overview', { period: month }),
})
const dailySeriesQuery = (period: string, accountId: number | null) => ({
  queryKey: ['daily-series', period, accountId, 'personal'],
  queryFn: () => api.get<DailySeriesResponse>('/analytics/daily-series', { scope: 'personal', period, accountId: accountId ?? undefined }),
})
const historyQuery = (from: string, to: string, accountId: number | null) => ({
  queryKey: ['history-monthly', from, to, accountId, 'personal'],
  queryFn: () =>
    api.get<{ series: Array<{ period: string; incomeCents: number; expenseCents: number; netCents: number }> }>(
      '/analytics/monthly',
      // Mesma base dos KPIs: contas pessoais, com as retiradas da PJ como renda.
      { from, to, accountId: accountId ?? undefined, scope: 'personal' },
    ),
})
const pendingQuery = (flow: 'income' | 'expense', from: string, to: string) => ({
  queryKey: ['cash-flow-pending', flow, from, to],
  queryFn: () => api.get<{ pending: PendingRow[] }>('/cash-flow/pending', { flow, from, to }),
})
const forecastsQuery = () => ({
  queryKey: ['cash-flow-forecasts'],
  queryFn: () => api.get<{ forecasts: ForecastEntry[] }>('/cash-flow/forecasts'),
})
const needsReviewQuery = () => ({
  queryKey: ['transactions', 'needs-review'],
  queryFn: () =>
    api.get<{ rows: AutoEntry[]; total: number }>('/transactions', {
      needsReview: true,
      includeHidden: true,
      sort: 'date_desc',
      limit: AUTO_ENTRIES_SHOWN,
    }),
})
const reconciliationQuery = () => ({
  queryKey: ['reconciliation-candidates'],
  queryFn: () => api.get<{ candidates: ReconciliationCandidate[] }>('/cash-flow/reconciliation-candidates'),
})
const subscriptionQuery = () => ({
  queryKey: ['subscription-candidates'],
  queryFn: () => api.get<{ candidates: SubscriptionCandidate[] }>('/subscriptions/candidates'),
})

/** Dispara as consultas dos cards de uma vez, assim que o período é conhecido (a que falhar aqui é refeita pelo próprio card). */
function useOverviewPrefetch(range: { ready: boolean; preset: RangePreset; from: string; to: string; anchor: string }) {
  const queryClient = useQueryClient()
  useEffect(() => {
    if (!range.ready) return
    const month = singleMonthOf(range)
    const forward = range.preset === 'custom' ? range : forwardBoundsFor(range.preset, range.anchor)
    const jobs = [
      pendingQuery('income', forward.from, forward.to),
      pendingQuery('expense', forward.from, forward.to),
      forecastsQuery(),
      needsReviewQuery(),
      reconciliationQuery(),
      subscriptionQuery(),
      historyQuery(`${shiftPeriod(range.to.slice(0, 7), -5)}-01`, range.to, null),
      ...(month ? [budgetQuery(month), companyQuery(month), dailySeriesQuery(month, null), dailySeriesQuery(shiftPeriod(month, -1), null)] : []),
    ]
    for (const job of jobs) void queryClient.prefetchQuery(job as { queryKey: unknown[]; queryFn: () => Promise<unknown> })
  }, [queryClient, range.ready, range.preset, range.from, range.to, range.anchor]) // eslint-disable-line react-hooks/exhaustive-deps
}

export function Dashboard() {
  // O Painel é sempre a visão consolidada: a barra dele não tem filtro de
  // conta (30/09/2026), então um filtro escolhido em outra tela não pode
  // continuar valendo aqui sem nada na tela que o mostre.
  const range = { ...useRange(), accountId: null }
  const navigate = useNavigate()
  const meta = useMeta()
  const profile = useUserProfile()
  const accountsQuery = useAccounts()
  const [editingAccount, setEditingAccount] = useState<Account | null>(null)
  const [showMore, setShowMore] = useState(() => {
    try {
      return localStorage.getItem('ov.more') === 'open'
    } catch {
      return false
    }
  })
  const toggleMore = () => {
    const next = !showMore
    setShowMore(next)
    try {
      localStorage.setItem('ov.more', next ? 'open' : 'closed')
    } catch {
      /* sem localStorage: só não lembra a escolha */
    }
  }
  const [balanceCheckAccount, setBalanceCheckAccount] = useState<Account | null>(null)
  // Layout fixo (revisão de UX de 26/09/2026). O acordeão "Mostrar mais" saiu
  // em 11/11/2026 com o que restava nele (resultado acumulado, maiores saídas).

  const dashboard = useQuery({
    queryKey: ['dashboard', range.from, range.to, range.accountId, range.preset, 'personal'],
    queryFn: () =>
      api.get<DashboardResponse>('/dashboard', {
        from: range.from,
        to: range.to,
        accountId: range.accountId,
        // Visão geral pessoal (decisions/0045): a PJ aparece na linha da empresa.
        scope: 'personal',
        // decisions/0030: "Período máximo" é a única leitura de "A receber"
        // que deveria olhar pra frente, sem limite — os outros presets
        // continuam restritos ao próprio período, como sempre.
        futureReceivables: range.preset === 'max' ? 1 : undefined,
      }),
    enabled: range.ready,
    // Hold the previous render while refetching — no skeleton flash.
    placeholderData: (previous) => previous,
  })

  const { pjAccountId, loading: pjLoading, error: pjError, retrying: pjRetrying, retry: retryPj } = usePjAccount()
  useOverviewPrefetch(range)

  // Dados dos cards novos do redesign (todos de endpoints que o app já usa).
  const month = singleMonthOf(range)
  const isCurrentMonth = month !== null && month === range.anchor.slice(0, 7)
  const forward = range.preset === 'custom' ? { from: range.from, to: range.to } : forwardBoundsFor(range.preset, range.anchor)
  const pendingIncome = useQuery({ ...pendingQuery('income', forward.from, forward.to), enabled: range.ready, placeholderData: (previous) => previous })
  const pendingExpense = useQuery({ ...pendingQuery('expense', forward.from, forward.to), enabled: range.ready, placeholderData: (previous) => previous })
  const paceCurrent = useQuery({ ...dailySeriesQuery(month ?? '', null), enabled: month !== null })
  const pacePrevious = useQuery({ ...dailySeriesQuery(month ? shiftPeriod(month, -1) : '', null), enabled: month !== null })
  const goals = useQuery({ ...goalsQuery(month ?? ''), enabled: month !== null })
  const cards = useQuery(creditCardsQuery())
  const company = useQuery({ ...companyQuery(month ?? ''), enabled: month !== null && pjAccountId !== null })

  if (meta.isSuccess && !meta.data.hasData) return <FirstRun today={meta.data.today} />
  if (!dashboard.data || pjLoading || pjError) {
    return (
      <>
        <PageHeader title={`${greetingWord(profile.data?.profile.displayName)}!`} filters={<RangeFilter hideAccountFilter />} />
        <div className="page">
          {/* Sem a data do servidor o período não fecha: aviso com "tentar de novo",
              nunca a tela vazia em janeiro (revisão de 09/10/2026). */}
          {meta.isError ? (
            <Card>
              <LoadError onRetry={() => meta.refetch()} retrying={meta.isFetching} />
            </Card>
          ) : dashboard.isError || pjError ? (
            <Card>
              <LoadError onRetry={() => (dashboard.isError ? dashboard.refetch() : retryPj())} retrying={dashboard.isFetching || pjRetrying} />
            </Card>
          ) : (
            <PageSkeleton cards={DASHBOARD_SKELETON_CARDS} />
          )}
        </div>
      </>
    )
  }

  const { totals, deltas, byCategory, byCategoryLeaf, incomeByCategory, incomeByCategoryLeaf } = dashboard.data
  const today = meta.data?.today ?? todayIso()
  const monthWord = month ? monthName(month) : null
  const previousMonthWord = month ? monthName(shiftPeriod(month, -1)) : null

  // Saldo pessoal (decisions/0045): sem a conta PJ e sem as de investimento
  // (carteira não é saldo disponível, revisão beta de 30/09/2026).
  const allAccounts = meta.data?.accounts ?? []
  const scopedAccounts = allAccounts.filter((account) => account.kind !== 'investment' && account.id !== pjAccountId)
  const scopedBalance = scopedAccounts.reduce((sum, account) => sum + account.balanceCents, 0)
  const negativeAccount = [...scopedAccounts].sort((a, b) => a.balanceCents - b.balanceCents).find((a) => a.balanceCents < 0) ?? null

  // Pendências: o que ainda vai entrar e sair. A PJ fica de fora do fluxo pessoal.
  const pendingReady = pendingIncome.data !== undefined && pendingExpense.data !== undefined
  const pendingRows = [
    ...(pendingIncome.data?.pending ?? []).map((r) => ({ ...r, amountCents: Math.abs(r.amountCents) })),
    ...(pendingExpense.data?.pending ?? []).map((r) => ({ ...r, amountCents: -Math.abs(r.amountCents) })),
  ]
  const personalPending = pendingRows.filter((r) => r.accountId !== pjAccountId)
  const companyPending = pendingRows.filter((r) => r.accountId === pjAccountId && r.amountCents > 0)
  const pendingNetCents = personalPending.reduce((sum, r) => sum + r.amountCents, 0)
  const monthEnd = month ? periodBounds(month).to : forward.to
  const forecast =
    isCurrentMonth && range.preset === 'mtd' && pendingReady
      ? { label: `Previsto em ${fmtDate(monthEnd).slice(0, 5)}`, cents: totals.netCents + pendingNetCents }
      : null

  // Ritmo do mês contra o mesmo ponto do mês passado (o mesmo cálculo do card de ritmo).
  const pace = month && paceCurrent.data && pacePrevious.data ? paceOf(paceCurrent.data.days, pacePrevious.data.days, isCurrentMonth ? Number(range.anchor.slice(8, 10)) : 31) : null

  // Cartões: a fatura que vence primeiro avisa a conta negativa.
  const cardRows = cards.data?.cards ?? []
  const nextDue = cardRows.map((c) => c.nextDueOn).filter((d) => d >= today).sort()[0] ?? null

  const heroLabel = month ? (isCurrentMonth && range.preset === 'mtd' ? `Resultado de ${monthWord}, até hoje` : `Resultado de ${monthWord}`) : 'Resultado do período'
  const chips: Array<{ tone: PillTone; text: string }> = []
  if (totals.incomeCents > 0) {
    chips.push(
      totals.netCents >= 0
        ? { tone: 'neutral', text: `sobrou ${Math.round((totals.netCents / totals.incomeCents) * 100)}% do que entrou` }
        : { tone: 'critical', text: `saiu ${money(-totals.netCents)} a mais do que entrou` },
    )
  }
  if (deltas.expenseBps !== null && deltas.expenseBps !== 0) {
    chips.push({
      tone: deltas.expenseBps > 0 ? 'warning' : 'good',
      text: `gasto ${bps(Math.abs(deltas.expenseBps))} ${deltas.expenseBps > 0 ? 'acima' : 'abaixo'} ${previousMonthWord ? `de ${previousMonthWord}` : 'do período anterior'}`,
    })
  }

  // O resumo do card escuro: frases montadas dos mesmos números da tela, nada inventado.
  const summary: string[] = []
  if (pace && monthWord && previousMonthWord && pace.deltaCents !== 0) {
    const pulled = pace.deltaCents > 0 && pace.topDays.length > 0 ? `, puxado ${pace.topDays.length === 1 ? 'pelo dia' : 'pelos dias'} ${joinPt(pace.topDays.map(String))}` : ''
    summary.push(`${capitalize(monthWord)} está ${money(Math.abs(pace.deltaCents))} ${pace.deltaCents > 0 ? 'acima' : 'abaixo'} de ${previousMonthWord} no mesmo ponto do mês${pulled}.`)
  } else {
    summary.push(`No período entrou ${money(totals.incomeCents)} e saiu ${money(totals.expenseCents)}.`)
  }
  if (negativeAccount) {
    summary.push(
      `A ${negativeAccount.name} está negativa em ${money(-negativeAccount.balanceCents)}: se faltou lançar alguma entrada, vale conferir${nextDue ? ` antes da fatura de ${fmtDate(nextDue).slice(0, 5)}` : ''}.`,
    )
  }
  if (totals.uncategorizedCount > 0) {
    summary.push(`${totals.uncategorizedCount.toLocaleString('pt-BR')} ${totals.uncategorizedCount === 1 ? 'lançamento está' : 'lançamentos estão'} sem TAG.`)
  }

  const scopeNote = 'contas pessoais (a conta PJ fica no card da empresa)'
  const companyData = company.data
  const showCompany = month !== null && pjAccountId !== null

  return (
    <>
      <PageHeader title={`${greetingWord(profile.data?.profile.displayName)}!`} filters={<RangeFilter hideAccountFilter />} />

      {/* Enquanto o período novo carrega, os números ainda são do anterior:
          esmaecidos para quem vê e `aria-busy` para quem usa leitor de tela. */}
      <div
        className="page ov"
        aria-busy={dashboard.isFetching || undefined}
        style={{ opacity: dashboard.isFetching ? 0.72 : 1, transition: 'opacity 120ms' }}
      >
        <OpenFinanceAlert />
        <div className="ov-hero">
          <HeroResult
            label={heroLabel}
            netCents={totals.netCents}
            incomeCents={totals.incomeCents}
            expenseCents={totals.expenseCents}
            balanceCents={scopedBalance}
            forecast={forecast}
            chips={chips}
            assumptions={{
              formula:
                'Receitas menos despesas confirmadas no período, nas contas pessoais. Investimentos e transferências entre contas não entram; as retiradas da PJ contam como receita, como no Orçamento. Saldo em conta é o de hoje, sem a PJ e sem investimentos. O previsto soma ao resultado o que ainda está pendente até o fim do mês.',
              receitaDoPeriodoCents: totals.incomeCents,
              gastoCents: totals.expenseCents,
              ...(totals.withdrawalsCents ? { retiradasDaPjCents: totals.withdrawalsCents } : {}),
              saldoPessoalCents: scopedBalance,
              contasSomadas: scopedAccounts.length,
              escopo: scopeNote,
            }}
          />
          <AssistantCard
            subtitle={month ? (isCurrentMonth ? 'Resumo do mês até hoje' : `Resumo de ${monthWord}`) : 'Resumo do período'}
            text={summary.join(' ')}
            askLabel={deltas.expenseBps !== null && deltas.expenseBps > 0 ? 'Por que gastei mais?' : 'O que mudou no mês?'}
          />
        </div>

        <div className="ov-grid">
          {/* Ordem pedida em 16/12/2026: Ritmo, Gasto por dia, Para onde foi, Sobrou, Cartões, Entradas e saídas, Contas, Minha empresa. Fluxo fica ao lado da empresa. */}
          <div className="ov-cell ov-span-2">
            <SpendingPaceCard range={range} />
          </div>
          <div className="ov-cell">
            <SpendingHeatmapCard range={range} />
          </div>
          <div className="ov-cell">
            <TagsCard
              expense={{ slices: byCategory, leaf: byCategoryLeaf }}
              income={{ slices: incomeByCategory, leaf: incomeByCategoryLeaf }}
              uncategorizedCount={totals.uncategorizedCount}
              onSliceClick={(categoryId) => navigate(`/lancamentos?parentCategoryId=${categoryId}`)}
            />
          </div>
          {/* Visão enxuta (16/12/2026): só os três primeiros gráficos; o resto aparece com "Exibir mais". */}
          {showMore && (
            <>
            <div className="ov-cell">
              <Card title="Sobrou do que entrou" subtitle={`Receitas menos gastos ${monthWord ? `de ${monthWord}` : 'do período'}`} actions={<OvArrow to="/metas" label="Abrir Orçamento" />}>
                <SavedRing
                  incomeCents={totals.incomeCents}
                  netCents={totals.netCents}
                  periodWord={monthWord ?? 'o período'}
                  targetBps={goals.data?.goal.savingsRateTargetBps ?? null}
                />
              </Card>
            </div>
            <div className="ov-cell">
              <Card
                title="Cartões de crédito"
                subtitle={
                  cardRows.length > 0
                    ? `${money(cardRows.reduce((s, c) => s + c.availableLimitCents, 0))} disponíveis de ${money(cardRows.reduce((s, c) => s + c.creditLimitCents, 0))}`
                    : 'Limite e fatura de cada cartão'
                }
                actions={<OvArrow to="/cartoes" label="Abrir Cartões" />}
              >
                {cards.isError ? (
                  <LoadError onRetry={() => cards.refetch()} retrying={cards.isFetching} />
                ) : !cards.data ? (
                  <SkeletonBlock height={260} />
                ) : cardRows.length === 0 ? (
                  <EmptyState icon="wallet" title="Nenhum cartão cadastrado" body="Cadastre os cartões para ver limite, fatura e o melhor dia de compra aqui." />
                ) : (
                  <CardsSummary cards={cardRows} />
                )}
              </Card>
            </div>

            <div className="ov-cell ov-hide-mobile ov-span-2">
              <HistoryCard range={range} />
            </div>
            <div className="ov-cell">
              <Card
                title="Contas"
                subtitle="Saldo de hoje em cada conta"
                actions={
                  <Link to="/ajustes" className="btn btn--ghost btn--sm">
                    Gerenciar
                  </Link>
                }
              >
                <AccountsList
                  accounts={allAccounts}
                  pjAccountId={pjAccountId}
                  totalCents={scopedBalance}
                  note={
                    negativeAccount
                      ? `Cubra os ${money(-negativeAccount.balanceCents)} da ${negativeAccount.name}${nextDue ? ` antes da fatura de ${fmtDate(nextDue).slice(0, 5)}` : ''}.`
                      : null
                  }
                  onEdit={(id) => {
                    const full = accountsQuery.data?.accounts.find((a) => a.id === id)
                    if (full) setEditingAccount(full)
                  }}
                  onCheck={(id) => {
                    const full = accountsQuery.data?.accounts.find((a) => a.id === id)
                    if (full) setBalanceCheckAccount(full)
                  }}
                />
              </Card>
            </div>

            {showCompany && (
              <div className="ov-cell">
                <Card
                  title="Minha empresa"
                  subtitle={`${companyData?.pjAccount?.name ?? 'Conta PJ'} · ${monthWord}`}
                  actions={<OvArrow to="/dre" label="Abrir Minha empresa" />}
                >
                  {company.isError ? (
                    <LoadError onRetry={() => company.refetch()} retrying={company.isFetching} />
                  ) : !companyData ? (
                    <SkeletonLines lines={3} />
                  ) : (
                    <CompanySummary
                      withdrawableCents={companyData.withdrawable?.withdrawableCents ?? null}
                      revenueCents={companyData.cascade.revenueCents}
                      withdrawalsCents={companyData.cascade.withdrawalsCents}
                    />
                  )}
                </Card>
              </div>
            )}
            <div className="ov-cell ov-span-2">
              <Card
                title={isCurrentMonth && range.preset === 'mtd' ? 'Fluxo até o fim do mês' : 'O que ainda vai entrar e sair'}
                subtitle={
                  isCurrentMonth && range.preset === 'mtd'
                    ? `O que já aconteceu e o que ainda está previsto para ${monthWord}`
                    : `Pendências de ${fmtDate(forward.from)} a ${fmtDate(forward.to)}`
                }
                actions={<OvArrow to="/lancamentos" label="Abrir Lançamentos" />}
              >
                {pendingIncome.isError || pendingExpense.isError ? (
                  <LoadError
                    onRetry={() => {
                      void pendingIncome.refetch()
                      void pendingExpense.refetch()
                    }}
                    retrying={pendingIncome.isFetching || pendingExpense.isFetching}
                  />
                ) : !pendingReady ? (
                  <SkeletonBlock height={320} />
                ) : (
                  <FlowSummary
                    totals={isCurrentMonth && range.preset === 'mtd' ? { incomeCents: totals.incomeCents, expenseCents: totals.expenseCents } : null}
                    items={personalPending}
                    companyCents={companyPending.reduce((s, r) => s + r.amountCents, 0)}
                    companyCount={companyPending.length}
                    today={today}
                    endDate={forward.to}
                  />
                )}
              </Card>
            </div>

            {/* Fora do Figma, mas é onde se confere o que entrou sozinho e se lança o pendente: fica no fim. */}
            <div className="ov-cell ov-span-3">
              <Card title="Pendências e sugestões">
                <Bento>
                  <AutoEntriesSection />
                  <div className="col-6">
                    <ReconciliationSection />
                  </div>
                  <div className="col-6">
                    <SubscriptionsSection />
                  </div>
                  <div className="col-6">
                    <PendingSection flow="income" title="Receitas pendentes" />
                  </div>
                  <div className="col-6">
                    <PendingSection flow="expense" title="Despesas pendentes" />
                  </div>
                </Bento>
              </Card>
            </div>
            </>
          )}
          <div className="ov-cell ov-span-3 ov-more-toggle">
            <button type="button" className="btn btn--ghost" aria-expanded={showMore} onClick={toggleMore}>
              {showMore ? 'Exibir menos' : 'Exibir mais'}
            </button>
          </div>
        </div>
      </div>

      {editingAccount && <AccountModal account={editingAccount} onClose={() => setEditingAccount(null)} />}
      {balanceCheckAccount && (
        <BalanceCheckModal account={balanceCheckAccount} onClose={() => setBalanceCheckAccount(null)} />
      )}
    </>
  )
}

const monthName = (period: string) => fmtPeriodLong(period).split(' de ')[0]!
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const joinPt = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`)

/** Acumulado do mês até `cutoffDay` contra o mesmo ponto do mês anterior, e os dois dias que mais pesaram. */
function paceOf(
  current: DailySeriesResponse['days'],
  previous: DailySeriesResponse['days'],
  cutoffDay: number,
): { deltaCents: number; topDays: number[] } {
  const upTo = (days: DailySeriesResponse['days']) => days.filter((d) => Number(d.day.slice(8, 10)) <= cutoffDay)
  const sum = (days: DailySeriesResponse['days']) => days.reduce((s, d) => s + d.expenseCents, 0)
  const now = upTo(current)
  const topDays = [...now]
    .filter((d) => d.expenseCents > 0)
    .sort((a, b) => b.expenseCents - a.expenseCents)
    .slice(0, 2)
    .map((d) => Number(d.day.slice(8, 10)))
    .sort((a, b) => a - b)
  return { deltaCents: sum(now) - sum(upTo(previous)), topDays }
}

type GoalsLite = { goal: { savingsRateTargetBps: number | null } }
const goalsQuery = (month: string) => ({
  queryKey: ['goals', month],
  queryFn: () => api.get<GoalsLite>(`/goals/${month}`),
})
const creditCardsQuery = () => ({
  queryKey: ['credit-cards'],
  queryFn: () => api.get<{ cards: CardRow[] }>('/credit-cards'),
})

/* ================================================================== *
 * Números do período
 *
 * Composição pura: nenhum endpoint novo. Os quatro valores vêm do mesmo
 * `/dashboard` que o resto da tela já usa; meta e teto (quando o período é
 * um mês só) vêm de `/goals/{período}`, a mesma fonte de Metas do mês.
 * ================================================================== */

/** O que a Visão geral lê do Orçamento do mês. */
type BudgetLite = {
  plan: { effectivePeriod: string } | null
  income: { typicalCents: number }
  totals: { spentCents: number }
  groups: Array<{ source: string; plannedCents: number }>
}

/** Conta PJ do Motor financeiro: fica fora do pessoal e vai para a linha da empresa. */
function usePjAccount(): { pjAccountId: number | null; loading: boolean; error: boolean; retrying: boolean; retry: () => void } {
  const engineSettings = useQuery({
    queryKey: ['financial-engine-settings'],
    queryFn: () => api.get<{ settings: FinancialEngineSettingsLite }>('/financial-engine/settings'),
  })
  // `loading` evita somar a PJ ao saldo/pendências pessoais enquanto a configuração não chega.
  // Com erro não dá para saber qual conta é a PJ: quem usa mostra o aviso em vez de somar a PJ ao pessoal.
  return {
    pjAccountId: engineSettings.data?.settings.pjAccountId ?? null,
    loading: engineSettings.isPending,
    // Um refetch que falha com o dado antigo em cache não derruba a tela.
    error: engineSettings.isError && engineSettings.data === undefined,
    retrying: engineSettings.isFetching,
    retry: () => void engineSettings.refetch(),
  }
}


function greetingWord(displayName: string | null | undefined): string {
  const hour = new Date().getHours()
  const word = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'
  return displayName ? `${word}, ${displayName}` : word
}

/**
 * Um card só para a quebra por TAG, com Despesas/Receitas num alternador —
 * antes eram dois anéis lado a lado mais uma faixa solta avisando dos
 * lançamentos sem TAG (revisão de 30/09/2026). O aviso virou o link do rodapé.
 */
function TagsCard({
  span,
  expense,
  income,
  uncategorizedCount,
  onSliceClick,
}: {
  span?: 6 | 12
  expense: { slices: Slice[]; leaf: Slice[] }
  income: { slices: Slice[]; leaf: Slice[] }
  uncategorizedCount: number
  onSliceClick: (categoryId: number) => void
}) {
  const [flow, setFlow] = useState<'expense' | 'income'>('expense')
  const data = flow === 'expense' ? expense : income

  return (
    <Card
      span={span}
      title="Para onde foi o dinheiro"
      actions={<OvArrow to="/categorias" label="Abrir TAGs" />}
    >
      <div className="ov-card-bar">
        <span className="card__sub" style={{ margin: 0 }}>Agrupado por TAG-mãe</span>
        <Segmented
          ariaLabel="Fluxo da quebra por TAG"
          value={flow}
          options={[
            { value: 'expense', label: 'Despesas' },
            { value: 'income', label: 'Receitas' },
          ]}
          onChange={setFlow}
        />
      </div>
      <CategoryRing
        key={flow}
        slices={data.slices}
        childSlices={data.leaf}
        surface="paper"
        totalLabel={flow === 'expense' ? 'Total de saídas' : 'Total de entradas'}
        height={200}
        paddingAngle={5}
        cornerRadius={6}
        onSliceClick={onSliceClick}
      />
      <div className="row row--wrap" style={{ gap: 'var(--sp-2) var(--sp-4)', marginTop: 'auto' }}>
        <Link to="/categorias" className="btn btn--quiet btn--sm">
          Ver todas as TAGs
        </Link>
        {uncategorizedCount > 0 && (
          <Link to="/lancamentos?uncategorized=1" className="btn btn--quiet btn--sm">
            <Icon name="tags" size={13} />
            Dar TAG a {uncategorizedCount.toLocaleString('pt-BR')} sem TAG
          </Link>
        )}
      </div>
    </Card>
  )
}

type HistoryWindow = '3' | '6' | '12'

/**
 * Entradas contra saídas mês a mês, olhando para trás a partir do fim do
 * período escolhido no filtro do topo. O alternador escolhe só o tamanho da
 * janela; o ponto final e a conta continuam vindo do filtro único da página.
 */
function HistoryCard({ span, range }: { span?: 6 | 12; range: RangeSubset }) {
  const [months, setMonths] = useState<HistoryWindow>('6')
  const endPeriod = range.to.slice(0, 7)
  const from = `${shiftPeriod(endPeriod, -(Number(months) - 1))}-01`

  const history = useQuery({
    ...historyQuery(from, range.to, range.accountId),
    placeholderData: (previous) => previous,
  })

  return (
    <Card
      span={span}
      title="Entradas e saídas"
      actions={<OvArrow to="/lancamentos" label="Abrir Lançamentos" />}
    >
      <div className="ov-card-bar">
        <span className="card__sub" style={{ margin: 0 }}>Entradas e saídas mês a mês, até {fmtPeriodLong(endPeriod)}</span>
        <Segmented
          ariaLabel="Janela do histórico"
          value={months}
          options={[
            { value: '3', label: '3M' },
            { value: '6', label: '6M' },
            { value: '12', label: '1A' },
          ]}
          onChange={setMonths}
        />
      </div>
      {from > todayIso() ? (
        <EmptyState
          icon="calendar"
          title="Este período ainda não começou"
          body="O histórico mostra o que já aconteceu. Escolha um mês até hoje no seletor do topo."
        />
      ) : history.isError ? (
        <LoadError
          title="Falha ao carregar"
          body="Não foi possível carregar o histórico agora. Tente novamente em instantes."
          onRetry={() => history.refetch()}
          retrying={history.isFetching}
        />
      ) : !history.data ? (
        <SkeletonBlock height={260} />
      ) : (
        <IncomeExpenseChart data={history.data.series} surface="paper" height={260} granularity="month" />
      )}
    </Card>
  )
}

type FinancialEngineSettingsLite = { pjAccountId: number | null; pfAccountId: number | null }



type RangeSubset = Pick<RangeContextValue, 'preset' | 'from' | 'to' | 'anchor' | 'accountId'>

/**
 * Item 7 do backlog de 07/09/2026 ("a Home falta um gráfico de abertura").
 *
 * Um único mês em foco (`singleMonthOf`) dá o gráfico original: dia a dia,
 * mês corrente contra anterior. Qualquer outra seleção (3m/6m/12m/ano/
 * máximo, ou um intervalo personalizado que não é um mês inteiro) não tem
 * um "mês corrente" pra desenhar — vira o mesmo gráfico um grau mais
 * grosso, ano corrente contra anterior, mês a mês (generalização de
 * 07/09/2026: antes este card ignorava o seletor de período do topo por
 * completo e sempre mostrava o mês corrente, não importava o que
 * estivesse selecionado ali).
 */
function SpendingPaceCard({ span, range }: { span?: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12; range: RangeSubset }) {
  const singleMonth = singleMonthOf(range)
  return singleMonth ? (
    <MonthlyPaceCard span={span} period={singleMonth} anchor={range.anchor} accountId={range.accountId} />
  ) : (
    <AnnualPaceCard span={span} anchor={range.anchor} accountId={range.accountId} />
  )
}

function MonthlyPaceCard({
  span,
  period,
  anchor,
  accountId,
}: {
  span?: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12
  period: string
  anchor: string
  accountId: number | null
}) {
  const previousPeriod = shiftPeriod(period, -1)
  const isCurrentMonth = period === anchor.slice(0, 7)
  const cutoffDay = isCurrentMonth ? Number(anchor.slice(8, 10)) : Number(periodBounds(period).to.slice(8, 10))

  const current = useQuery(dailySeriesQuery(period, accountId))
  const previous = useQuery(dailySeriesQuery(previousPeriod, accountId))

  const points: SpendingPacePoint[] = []
  let currentDeltaBps: number | null = null
  let currentDeltaCents: number | null = null

  if (current.data && previous.data) {
    const maxDays = Math.max(current.data.days.length, previous.data.days.length)
    let runningCurrent = 0
    let runningPrevious = 0
    for (let i = 0; i < maxDays; i++) {
      const dayOfMonth = i + 1
      const currentDay = current.data.days[i]
      const previousDay = previous.data.days[i]
      const isFuture = dayOfMonth > cutoffDay
      if (currentDay && !isFuture) runningCurrent += currentDay.expenseCents
      if (previousDay) runningPrevious += previousDay.expenseCents
      points.push({
        dayOfMonth,
        currentCents: currentDay && !isFuture ? runningCurrent : null,
        previousCents: previousDay ? runningPrevious : null,
      })
      if (dayOfMonth === cutoffDay) {
        currentDeltaCents = runningCurrent - runningPrevious
        currentDeltaBps = runningPrevious > 0 ? Math.round((currentDeltaCents / runningPrevious) * 10_000) : null
      }
    }
  }

  return (
    <Card
      span={span}
      title="Ritmo de gastos"
      subtitle="Gasto acumulado do mês, dia a dia, contra o mesmo ponto do mês passado"
      actions={<OvArrow to="/diario" label="Abrir Diário" />}
    >
      {currentDeltaCents !== null && (
        <div className="ov-pace-delta">
              <span className="tabular" style={{ fontSize: 'var(--text-sm)' }}>
                {currentDeltaCents >= 0 ? '+' : ''}
                {money(currentDeltaCents)}
                <span className="muted"> {currentDeltaCents >= 0 ? 'acima' : 'abaixo'}</span>
              </span>
              <Delta bps={currentDeltaBps} label="vs mês passado" invert />
        </div>
      )}
      {!current.data || !previous.data ? (
        <SkeletonBlock height={220} />
      ) : (
        <SpendingPaceChart points={points} surface="paper" />
      )}
    </Card>
  )
}

/**
 * Correção de 07/09/2026 (mesmo dia da primeira versão): "mês a mês contra
 * o ano passado" não é um acumulado subindo o ano inteiro (isso confundia
 * "ritmo" com "resultado do ano") — é cada mês comparado ao MESMO mês do
 * ano anterior, lado a lado. O card ainda resume "quanto já gastei este
 * ano contra o mesmo trecho do ano passado" no canto (útil pra manter),
 * mas o gráfico em si virou duas colunas por mês, não uma linha corrida.
 */
function AnnualPaceCard({
  span,
  anchor,
  accountId,
}: {
  span?: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12
  anchor: string
  accountId: number | null
}) {
  const currentYear = Number(anchor.slice(0, 4))
  const previousYear = currentYear - 1
  const cutoffMonth = Number(anchor.slice(5, 7))

  const current = useQuery({
    queryKey: ['monthly-series', currentYear, accountId],
    queryFn: () =>
      api.get<{ series: Array<{ period: string; expenseCents: number }> }>('/analytics/monthly', {
        scope: 'personal',
        from: `${currentYear}-01-01`,
        to: `${currentYear}-12-31`,
        accountId: accountId ?? undefined,
      }),
  })
  const previous = useQuery({
    queryKey: ['monthly-series', previousYear, accountId],
    queryFn: () =>
      api.get<{ series: Array<{ period: string; expenseCents: number }> }>('/analytics/monthly', {
        scope: 'personal',
        from: `${previousYear}-01-01`,
        to: `${previousYear}-12-31`,
        accountId: accountId ?? undefined,
      }),
  })

  const points: AnnualPacePoint[] = []
  let currentDeltaBps: number | null = null
  let currentDeltaCents: number | null = null

  if (current.data && previous.data) {
    const currentByMonth = new Map(current.data.series.map((m) => [m.period.slice(5, 7), m.expenseCents]))
    const previousByMonth = new Map(previous.data.series.map((m) => [m.period.slice(5, 7), m.expenseCents]))
    // Resumo do canto: só o trecho já decorrido dos dois anos (Jan..mês
    // corrente) — comparar contra o ano passado INTEIRO inflaria o "ano
    // passado" com meses que este ano ainda nem chegou.
    let ytdCurrent = 0
    let ytdPreviousThroughCutoff = 0
    for (let monthIndex = 1; monthIndex <= 12; monthIndex++) {
      const key = String(monthIndex).padStart(2, '0')
      const isFuture = monthIndex > cutoffMonth
      const currentMonthCents = currentByMonth.get(key) ?? 0
      const previousMonthCents = previousByMonth.get(key) ?? 0
      if (!isFuture) {
        ytdCurrent += currentMonthCents
        ytdPreviousThroughCutoff += previousMonthCents
      }
      points.push({
        monthIndex,
        currentCents: isFuture ? null : currentMonthCents,
        previousCents: previousMonthCents,
      })
    }
    currentDeltaCents = ytdCurrent - ytdPreviousThroughCutoff
    currentDeltaBps = ytdPreviousThroughCutoff > 0 ? Math.round((currentDeltaCents / ytdPreviousThroughCutoff) * 10_000) : null
  }

  return (
    <Card
      span={span}
      title="Ritmo de gastos"
      subtitle="Gasto por mês, este ano contra o mesmo mês do ano passado"
      actions={<OvArrow to="/diario" label="Abrir Diário" />}
    >
      {currentDeltaCents !== null && (
        <div className="ov-pace-delta">
              <span className="tabular" style={{ fontSize: 'var(--text-sm)' }}>
                {currentDeltaCents >= 0 ? '+' : ''}
                {money(currentDeltaCents)}
                <span className="muted"> {currentDeltaCents >= 0 ? 'acima' : 'abaixo'}</span>
              </span>
              <Delta bps={currentDeltaBps} label="vs ano passado até aqui" invert />
        </div>
      )}
      {!current.data || !previous.data ? (
        <SkeletonBlock height={220} />
      ) : (
        <AnnualPaceChart points={points} surface="paper" />
      )}
    </Card>
  )
}

/**
 * Item 8 do backlog de 07/09/2026: mesma rota do item 7, só o mês corrente.
 * Mesma generalização de `SpendingPaceCard` (07/09/2026): sem um único mês
 * em foco, vira um mapa de calor por mês do ano em vez de por dia do mês.
 */
function SpendingHeatmapCard({ span, range }: { span?: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12; range: RangeSubset }) {
  const singleMonth = singleMonthOf(range)
  return singleMonth ? (
    <MonthlyHeatmapCard span={span} period={singleMonth} accountId={range.accountId} />
  ) : (
    <AnnualHeatmapCard span={span} anchor={range.anchor} accountId={range.accountId} />
  )
}

function MonthlyHeatmapCard({
  span,
  period,
  accountId,
}: {
  span?: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12
  period: string
  accountId: number | null
}) {
  const current = useQuery(dailySeriesQuery(period, accountId))

  return (
    <Card span={span} title="Gasto por dia" subtitle="Gasto confirmado das contas pessoais, dia a dia" actions={<OvArrow to="/diario" label="Abrir Diário" />}>
      {!current.data ? <SkeletonBlock height={220} /> : <SpendingHeatmap days={current.data.days} surface="paper" />}
    </Card>
  )
}

function AnnualHeatmapCard({
  span,
  anchor,
  accountId,
}: {
  span?: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12
  anchor: string
  accountId: number | null
}) {
  const year = Number(anchor.slice(0, 4))
  const current = useQuery({
    queryKey: ['monthly-series', year, accountId],
    queryFn: () =>
      api.get<{ series: Array<{ period: string; expenseCents: number }> }>('/analytics/monthly', {
        scope: 'personal',
        from: `${year}-01-01`,
        to: `${year}-12-31`,
        accountId: accountId ?? undefined,
      }),
  })

  return (
    <Card span={span} title="Gasto por mês" subtitle="Gasto confirmado das contas pessoais, mês a mês do ano" actions={<OvArrow to="/diario" label="Abrir Diário" />}>
      {!current.data ? <SkeletonBlock height={220} /> : <AnnualSpendingHeatmap months={current.data.series} surface="paper" />}
    </Card>
  )
}


/* ------------------------------------------------------------------ *
 * Pending — a confirmed future receipt/expense the bank hasn't posted
 * yet (a freelancer's recurring retainer, an already-agreed installment
 * deal). Unified with the real ledger (same `transactions` table, same
 * Lançamentos list) rather than a side preview; every totals query
 * excludes it by default, so it can never inflate a closed period's
 * real Entradas/Saídas until reconciled against the real posted row.
 * ------------------------------------------------------------------ */
function PendingSection({ flow, title }: { flow: 'income' | 'expense'; title: string }) {
  const range = useRange()
  const [adding, setAdding] = useState(false)
  const [listing, setListing] = useState(false)

  // "Pendente" is inherently about what hasn't happened YET — but every
  // preset in the shared filter (mtd/3m/6m/12m/ytd/max) looks only
  // BACKWARD from today, so a forecast dated next month never fell
  // inside any of them and the card looked frozen no matter which one
  // was picked. Mirroring the preset into a forward-looking window
  // (see forwardBoundsFor) fixes that; a manually-picked custom range
  // is left exactly as the user set it.
  const { from, to } = range.preset === 'custom' ? range : forwardBoundsFor(range.preset, range.anchor)

  const pending = useQuery({
    ...pendingQuery(flow, from, to),
    enabled: range.ready,
    placeholderData: (previous) => previous,
  })
  const forecasts = useQuery(forecastsQuery())

  const rows = pending.data?.pending ?? []
  // Todas continuam na lista; o número principal é o pessoal, a empresa ao lado (decisions/0045).
  const { pjAccountId, loading: pjLoading, error: pjError, retrying: pjRetrying, retry: retryPj } = usePjAccount()
  const companyCents = rows.filter((r) => r.accountId === pjAccountId).reduce((s, r) => s + Math.abs(r.amountCents), 0)
  const totalCents = rows.filter((r) => r.accountId !== pjAccountId).reduce((s, r) => s + Math.abs(r.amountCents), 0)
  const overdueCount = rows.filter((r) => r.isOverdue).length

  // decisions/0024: a forecast só some "sem aviso" quando o próprio próximo
  // vencimento ainda não materializou — se algum outro ciclo dela já está
  // pendente, ela não é "invisível", só está representada por essa linha.
  const invisibleForecasts = (forecasts.data?.forecasts ?? []).filter(
    (f) =>
      f.active &&
      f.nextOccurrencePeriod !== null &&
      (flow === 'income' ? f.amountCents > 0 : f.amountCents < 0) &&
      !rows.some((r) => r.forecastId === f.id),
  )

  const subtitle =
    range.preset === 'custom'
      ? 'No período selecionado'
      : // "Máximo" no seletor principal é todo o histórico do ledger PRA
        // TRÁS; aqui, pendência é sempre sobre o futuro, e o mesmo preset
        // vira 24 meses À FRENTE (forwardBoundsFor) — mesmo rótulo,
        // sentido oposto, confirmado como fonte real de confusão. O card
        // nunca repete a palavra "Máximo" para essa janela.
        range.preset === 'max'
        ? 'Todo o horizonte à frente'
        : `${fmtDate(from)} a ${fmtDate(to)}`

  return (
    <>
      <div className="stack stack--tight">
        <div className="row row--between row--wrap">
          <div>
            <span className="stat__label">{title}</span>
            <p className="chart__note" style={{ margin: 0 }}>{subtitle}</p>
          </div>
          <div className="row" style={{ gap: 'var(--sp-2)' }}>
            {(rows.length > 0 || invisibleForecasts.length > 0) && (
              <Button variant="ghost" size="sm" icon="list" onClick={() => setListing(true)}>
                Ver lançamentos
              </Button>
            )}
            <Button size="sm" icon="plus" onClick={() => setAdding(true)}>
              Novo
            </Button>
          </div>
        </div>
        {pending.isError || pjError ? (
          <LoadError onRetry={() => (pending.isError ? pending.refetch() : retryPj())} retrying={pending.isFetching || pjRetrying} />
        ) : !pending.data || pjLoading ? (
          <SkeletonLines lines={2} />
        ) : (
          <StatTile
            label={flow === 'income' ? 'Ainda não caiu nas contas pessoais' : 'Ainda não saiu das contas pessoais'}
            value={money(totalCents)}
            large
            foot={companyCents > 0 ? <span className="muted">+ {money(companyCents)} na conta da empresa</span> : undefined}
          />
        )}
        {overdueCount > 0 && (
          <p className="chart__note">
            <span className="badge badge--critical">Atrasado</span> {overdueCount} de período(s) anterior(es) ainda{' '}
            {flow === 'income' ? 'não recebido(s)' : 'não pago(s)'}
          </p>
        )}
        {invisibleForecasts.length > 0 && (
          <p className="chart__note">
            <Icon name="info" size={12} /> {invisibleForecasts.length} previsão(ões) só aparecerá(ão) mais perto da
            data, confira em "Ver lançamentos"
          </p>
        )}
      </div>

      {adding && <PendingModal flow={flow} onClose={() => setAdding(false)} />}
      {listing && (
        <PendingListModal
          flow={flow}
          title={title}
          rows={rows}
          invisibleForecasts={invisibleForecasts}
          onClose={() => setListing(false)}
        />
      )}
    </>
  )
}

/** Full itemized breakdown + delete, opened on demand — the card itself shows only the total. */
function PendingListModal({
  flow,
  title,
  rows,
  invisibleForecasts,
  onClose,
}: {
  flow: 'income' | 'expense'
  title: string
  rows: PendingRow[]
  invisibleForecasts: ForecastEntry[]
  onClose: () => void
}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState<PendingRow | null>(null)
  // Só pergunta escopo quando a linha vem de um template (forecastId) —
  // uma pendência avulsa exclui direto, sem modal extra (decisions/0020).
  const [scopeTarget, setScopeTarget] = useState<PendingRow | null>(null)
  // Mas "direto" não é mais "sem perguntar nada" (revisão de UX copy de
  // 26/09/2026): só não pergunta o ESCOPO, ainda confirma a exclusão.
  const [confirmingPending, setConfirmingPending] = useState<PendingRow | null>(null)

  const remove = useMutation({
    mutationFn: ({ id, scope }: { id: number; scope?: PendingDeleteScope }) =>
      api.del(`/cash-flow/pending/${id}`, scope ? { scope } : {}),
    onSuccess: () => {
      toast('Pendência removida')
      queryClient.invalidateQueries()
      setScopeTarget(null)
      setConfirmingPending(null)
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao excluir', 'error'),
  })

  // decisions/0024: essas linhas não têm transação real ainda — o "remover"
  // aqui apaga a PREVISÃO inteira (endpoint de forecast, não de pendência).
  const [confirmingForecast, setConfirmingForecast] = useState<ForecastEntry | null>(null)
  const removeForecast = useMutation({
    mutationFn: (id: number) => api.del(`/cash-flow/forecasts/${id}`),
    onSuccess: () => {
      toast('Previsão removida')
      queryClient.invalidateQueries()
      setConfirmingForecast(null)
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao excluir', 'error'),
  })

  const settle = useMutation({
    mutationFn: (id: number) => api.post(`/cash-flow/pending/${id}/settle`, {}),
    onSuccess: () => {
      toast(flow === 'income' ? 'Marcada como recebida' : 'Marcada como paga')
      queryClient.invalidateQueries()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao confirmar', 'error'),
  })

  return (
    <Modal title={title} onClose={onClose}>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Descrição</th>
              <th scope="col">Data</th>
              <th scope="col" className="table__num">Valor</th>
              <th scope="col" style={{ width: 104 }} />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  {r.isOverdue && (
                    <span className="badge badge--critical" style={{ marginRight: 6 }}>
                      Atrasado
                    </span>
                  )}
                  {r.description}
                  {r.installmentLabel && (
                    <span className="muted" style={{ fontSize: 'var(--text-2xs)' }}>
                      {' '}
                      · parcela {r.installmentLabel}
                    </span>
                  )}
                  {r.manuallyEdited && (
                    <span
                      className="muted"
                      title="Editada manualmente: não segue mais a dívida/previsão original"
                      style={{ marginLeft: 6, display: 'inline-flex', verticalAlign: 'middle' }}
                    >
                      <Icon name="pencil" size={12} />
                    </span>
                  )}
                  <br />
                  <span className="muted" style={{ fontSize: 'var(--text-2xs)' }}>{r.accountName}</span>
                </td>
                <td className="muted">{fmtDate(r.postedOn)}</td>
                <td className={`table__num ${flow === 'income' ? 'pos' : 'neg'}`}>{money(Math.abs(r.amountCents))}</td>
                <td>
                  <div className="row" style={{ gap: 2 }}>
                    <Button
                      variant="quiet"
                      size="sm"
                      icon="check"
                      onClick={() => settle.mutate(r.id)}
                      disabled={settle.isPending}
                      title={flow === 'income' ? 'Marcar como recebido' : 'Marcar como pago'}
                    />
                    <Button
                      variant="quiet"
                      size="sm"
                      icon="pencil"
                      onClick={() => setEditing(r)}
                      title="Editar pendência"
                    />
                    <Button
                      variant="quiet"
                      size="sm"
                      icon="trash"
                      onClick={() =>
                        r.forecastId !== null || r.debtId !== null ? setScopeTarget(r) : setConfirmingPending(r)
                      }
                      disabled={remove.isPending}
                      title="Remover pendência"
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {invisibleForecasts.length > 0 && (
        <div className="stack stack--tight" style={{ marginTop: 'var(--sp-4)' }}>
          <span className="field__label">Previsões que ainda não aparecem no histórico</span>
          <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
            Salvas normalmente, só ainda não viraram lançamento porque a primeira data está longe demais. Vão
            aparecer sozinhas conforme o mês se aproxima.
          </p>
          <div className="table-wrap">
            <table className="table">
              <tbody>
                {invisibleForecasts.map((f) => (
                  <tr key={f.id}>
                    <td>{f.description}</td>
                    <td className="muted">
                      primeira ocorrência: {f.nextOccurrencePeriod ? fmtPeriodLong(f.nextOccurrencePeriod) : '-'}
                    </td>
                    <td className={`table__num ${flow === 'income' ? 'pos' : 'neg'}`}>
                      {money(Math.abs(f.amountCents))}
                    </td>
                    <td>
                      <Button
                        variant="quiet"
                        size="sm"
                        icon="trash"
                        onClick={() => setConfirmingForecast(f)}
                        disabled={removeForecast.isPending}
                        title="Remover previsão"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editing && <EditPendingModal row={editing} flow={flow} onClose={() => setEditing(null)} />}
      {scopeTarget && (
        <PendingScopeModal
          pending={remove.isPending}
          onCancel={() => setScopeTarget(null)}
          onConfirm={(scope) => remove.mutate({ id: scopeTarget.id, scope })}
        />
      )}
      {confirmingPending && (
        <ConfirmDeleteModal
          title={`Excluir ${confirmingPending.description}?`}
          body="Isso não pode ser desfeito."
          confirmLabel="Excluir pendência"
          pending={remove.isPending}
          onCancel={() => setConfirmingPending(null)}
          onConfirm={() => remove.mutate({ id: confirmingPending.id })}
        />
      )}
      {confirmingForecast && (
        <ConfirmDeleteModal
          title={`Excluir a previsão de ${confirmingForecast.description}?`}
          body="Isso não pode ser desfeito."
          confirmLabel="Excluir previsão"
          pending={removeForecast.isPending}
          onCancel={() => setConfirmingForecast(null)}
          onConfirm={() => removeForecast.mutate(confirmingForecast.id)}
        />
      )}
    </Modal>
  )
}

/** Edits one materialized pending row directly — date, description, amount,
 * account, category — the same PATCH the confirmed-ledger edit modal uses. */
/**
 * Edits one materialized pending row — date, description, amount, account,
 * category, plus the shared "já recebido/pago" toggle (see
 * `components/forms/TransactionForm`). Checking it settles the row the same
 * way the row's own "check" button does; leaving it unchecked just edits
 * the pendência in place. The two paths call the same endpoints, this is
 * just a second way to reach "settle" without closing the editor first.
 */
function EditPendingModal({
  row,
  flow,
  onClose,
}: {
  row: PendingRow
  flow: 'income' | 'expense'
  onClose: () => void
}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  // decisions/0029: só pergunta escopo quando a edição de fato muda um
  // campo que o template governa (descrição/valor/conta).
  const [scopePrompt, setScopePrompt] = useState(false)

  const [value, setValue] = useState<TransactionFormValue>({
    description: row.description,
    postedOn: row.postedOn,
    direction: flow === 'income' ? 'in' : 'out',
    amount: centsToInput(Math.abs(row.amountCents)),
    accountId: row.accountId,
    categoryId: row.categoryId,
    pending: true,
  })

  const save = useMutation({
    mutationFn: async (scope?: PendingDeleteScope) => {
      const rawCents = parseMoneyInput(value.amount)
      if (rawCents === null || rawCents === 0) throw new Error('informe o valor')
      const amountCents = flow === 'income' ? Math.abs(rawCents) : -Math.abs(rawCents)
      if (value.accountId === null) throw new Error('escolha a conta')

      await api.patch(`/transactions/${row.id}`, {
        postedOn: value.postedOn,
        description: value.description.trim(),
        amountCents,
        accountId: value.accountId,
        ...(scope ? { scope } : {}),
      })
      if (value.categoryId !== row.categoryId) {
        await api.post('/transactions/categorize', { ids: [row.id], categoryId: value.categoryId, saveAsRule: false })
      }
      if (value.pending === false) {
        await api.post(`/cash-flow/pending/${row.id}/settle`, {})
      }
    },
    onSuccess: async () => {
      toast(
        value.pending === false
          ? flow === 'income'
            ? 'Marcada como recebida'
            : 'Marcada como paga'
          : 'Pendência atualizada',
      )
      // Awaited: reabrir esta pendência antes do refetch reidrataria do
      // cache pré-edição, e uma segunda edição sobrescreveria a primeira.
      await queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  const requestSave = () => {
    const rawCents = parseMoneyInput(value.amount)
    const amountCents = flow === 'income' ? Math.abs(rawCents ?? 0) : -Math.abs(rawCents ?? 0)
    const changesTemplateField =
      value.description.trim() !== row.description || amountCents !== row.amountCents || value.accountId !== row.accountId
    if ((row.forecastId !== null || row.debtId !== null) && changesTemplateField) setScopePrompt(true)
    else save.mutate(undefined)
  }

  return (
    <>
      <Modal
        title="Editar pendência"
        onClose={onClose}
        footer={
          <>
            <Button variant="quiet" onClick={onClose}>
              Cancelar
            </Button>
            <Button variant="primary" icon="check" onClick={requestSave} disabled={save.isPending} loading={save.isPending}>
              Salvar
            </Button>
          </>
        }
      >
        <TransactionForm
          value={value}
          onChange={(patch) => setValue((current) => ({ ...current, ...patch }))}
          showDirection={false}
          showPending
        />
      </Modal>
      {scopePrompt && (
        <PendingEditScopeModal
          pending={save.isPending}
          onCancel={() => setScopePrompt(false)}
          onConfirm={(scope) => save.mutate(scope)}
        />
      )}
    </>
  )
}

function PendingModal({ flow, onClose }: { flow: 'income' | 'expense'; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const meta = useMeta()
  const [description, setDescription] = useState('')
  const [kind, setKind] = useState<'recurring' | 'installment' | 'single'>('recurring')
  const [amount, setAmount] = useState('')
  const [accountId, setAccountId] = useState<number | null>(null)
  const [categoryId, setCategoryId] = useState<number | null>(null)
  const [paymentDate, setPaymentDate] = useState(() => todayIso())
  const [installmentCount, setInstallmentCount] = useState('3')
  const [installmentsRealized, setInstallmentsRealized] = useState('0')
  /**
   * Fim de contrato de uma recorrência: um salário é fixo e só para quando
   * o contrato encerra. O campo `end_period` existia no banco e na API
   * desde sempre e nenhum formulário mandava — então toda recorrência
   * nascia sem fim, e a única saída era apagar ocorrência por ocorrência
   * (02/09/2026). Vazio = sem fim previsto, que segue sendo o padrão.
   */
  const [endMonth, setEndMonth] = useState('')
  const descriptionFieldId = useId()
  const amountFieldId = useId()
  const paymentDateFieldId = useId()
  const accountFieldId = useId()
  const categoryFieldId = useId()
  const installmentCountFieldId = useId()
  const installmentsRealizedFieldId = useId()

  const save = useMutation({
    mutationFn: () => {
      const rawCents = parseMoneyInput(amount)
      if (rawCents === null || rawCents === 0) throw new Error('informe o valor')
      if (accountId === null) throw new Error('escolha a conta')
      const amountCents = flow === 'income' ? Math.abs(rawCents) : -Math.abs(rawCents)
      return api.post<{ nextOccurrencePeriod: string | null }>('/cash-flow/forecasts', {
        description: description.trim(),
        kind,
        amountCents,
        accountId,
        categoryId,
        startPeriod: paymentDate.slice(0, 7),
        dueDay: Number(paymentDate.slice(8, 10)),
        installmentCount: kind === 'installment' ? Math.max(1, Math.round(Number(installmentCount)) || 1) : null,
        installmentsRealized: kind === 'installment' ? Math.max(0, Math.round(Number(installmentsRealized)) || 0) : 0,
        // Só recorrência tem fim de contrato: parcelado já termina pela
        // contagem de parcelas, e pontual acontece uma vez.
        endPeriod: kind === 'recurring' && endMonth !== '' ? endMonth : null,
      })
    },
    onSuccess: (created) => {
      // The first occurrence can land beyond the 6-month materialization
      // horizon (ex. a raise starting after a 5-parcela contract ends) —
      // that used to produce zero visible feedback anywhere, which read
      // exactly like the save had failed (decisions/0020). Naming the next
      // occurrence here, even when nothing materializes yet, closes that gap.
      toast(
        created.nextOccurrencePeriod
          ? `Pendência registrada. Próxima ocorrência: ${fmtPeriodLong(created.nextOccurrencePeriod)}.`
          : 'Pendência registrada.',
      )
      queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  return (
    <Modal
      title={flow === 'income' ? 'Nova receita pendente' : 'Nova despesa pendente'}
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            icon="check"
            onClick={() => save.mutate()}
            disabled={!description.trim() || save.isPending}
          >
            Registrar
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="field">
          <label className="field__label" htmlFor={descriptionFieldId}>Descrição</label>
          <TextInput
            id={descriptionFieldId}
            value={description}
            onChange={setDescription}
            placeholder="ex. BERA, Design UI/UX E-commerce DME"
          />
        </div>

        <div className="field">
          <label className="field__label">Tipo</label>
          <Segmented
            ariaLabel="Tipo de pendência"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'recurring', label: 'Fixo recorrente' },
              { value: 'installment', label: 'Parcelado' },
              { value: 'single', label: 'Pontual' },
            ]}
          />
          <span className="field__hint">
            {kind === 'recurring'
              ? 'Repete todo mês, sempre no mesmo dia a partir da data de pagamento. Sem fim informado, não para.'
              : kind === 'installment'
                ? 'Uma quantidade fixa de parcelas, uma por mês, sempre no mesmo dia a partir da data de pagamento.'
                : 'Uma única ocorrência, exatamente na data informada.'}
          </span>
        </div>

        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: 1, minWidth: 150 }}>
            <label className="field__label" htmlFor={amountFieldId}>
              Valor {kind === 'recurring' ? 'por mês' : kind === 'installment' ? 'por parcela' : ''} (R$)
            </label>
            <TextInput id={amountFieldId} value={amount} onChange={setAmount} placeholder="0,00" numeral />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 150 }}>
            <label className="field__label" htmlFor={paymentDateFieldId}>Data de pagamento</label>
            <TextInput id={paymentDateFieldId} value={paymentDate} onChange={setPaymentDate} type="date" />
            {kind !== 'single' && (
              <span className="field__hint">O dia (não o mês) se repete nas próximas ocorrências.</span>
            )}
          </div>
        </div>

        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: 1, minWidth: 170 }}>
            <label className="field__label" htmlFor={accountFieldId}>Conta esperada</label>
            <Select
              id={accountFieldId}
              value={accountId}
              placeholder="Selecione"
              options={(meta.data?.accounts ?? []).map((a) => ({ value: a.id, label: a.name }))}
              onChange={setAccountId}
            />
            <span className="field__hint">Usada para sugerir a conciliação quando o extrato real chegar.</span>
          </div>
          <div className="field" style={{ flex: 1, minWidth: 170 }}>
            <label className="field__label" htmlFor={categoryFieldId}>TAG (opcional)</label>
            <CategorySelect
              id={categoryFieldId}
              value={categoryId}
              direction={flow === 'income' ? 'in' : 'out'}
              onChange={setCategoryId}
            />
          </div>
        </div>

        {kind === 'recurring' && (
          <div className="field">
            <label className="field__label" htmlFor="forecast-end">
              Até quando <span className="muted">(opcional)</span>
            </label>
            <TextInput
              id="forecast-end"
              value={endMonth}
              onChange={setEndMonth}
              type="month"
              min={paymentDate.slice(0, 7)}
            />
            <span className="field__hint">
              {endMonth === ''
                ? 'Vazio: repete sem data de término. Preencha com o encerramento do contrato para o planejamento parar ali.'
                : `Última ocorrência em ${endMonth}. Depois disso nada é lançado.`}
            </span>
          </div>
        )}

        {kind === 'installment' && (
          <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
            <div className="field" style={{ flex: 1, minWidth: 150 }}>
              <label className="field__label" htmlFor={installmentCountFieldId}>Total de parcelas</label>
              <TextInput
                id={installmentCountFieldId}
                value={installmentCount}
                onChange={setInstallmentCount}
                placeholder="ex. 3"
                numeral
              />
            </div>
            <div className="field" style={{ flex: 1, minWidth: 150 }}>
              <label className="field__label" htmlFor={installmentsRealizedFieldId}>
                Parcelas já confirmadas/recebidas
              </label>
              <TextInput
                id={installmentsRealizedFieldId}
                value={installmentsRealized}
                onChange={setInstallmentsRealized}
                placeholder="ex. 1"
                numeral
              />
              <span className="field__hint">A pendência só materializa as parcelas futuras, a partir da próxima.</span>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}

/**
 * Suggested pairs only — an amount + date-window match is a candidate,
 * never proof, so the user confirms each one by hand before the
 * pending placeholder is dropped in favour of the real posted row.
 */
type AutoEntry = {
  id: number
  postedOn: string
  description: string
  amountCents: number
  accountName: string
  categoryName: string | null
  /** TAG que o mesmo estabelecimento já recebeu antes (decisions/0047); só sem TAG */
  suggestion: { categoryId: number; categoryName: string; source: 'memory' | 'rule' } | null
}

const AUTO_ENTRIES_SHOWN = 5

/**
 * O que entrou sozinho pelo Open Finance e ainda não foi conferido
 * (decisions/0039). Some quando não há nada. "Conferida" tira da lista;
 * dar TAG ou editar o lançamento também tira (é conferir). Sem TAG é o caso
 * mais comum, por isso o atalho para Lançamentos já filtrado.
 */
function AutoEntriesSection() {
  const toast = useToast()
  const queryClient = useQueryClient()

  const entries = useQuery(needsReviewQuery())

  // Sem TAG com sugestão: um clique aplica a TAG e, como em Lançamentos,
  // cria a regra do estabelecimento se a preferência estiver ligada.
  const [saveAsRulePref] = useSaveAsRulePref()
  const applySuggestion = useMutation({
    mutationFn: (row: AutoEntry) =>
      api.post<CategorizeResult>('/transactions/categorize', {
        ids: [row.id],
        categoryId: row.suggestion!.categoryId,
        saveAsRule: saveAsRulePref,
      }),
    onSuccess: (result) => {
      toast(categorizeMessage(result))
      queryClient.invalidateQueries()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao categorizar', 'error'),
  })

  const markReviewed = useMutation({
    mutationFn: (ids?: number[]) => api.post<{ updated: number }>('/transactions/mark-reviewed', ids ? { ids } : {}),
    onSuccess: (result, ids) => {
      if (!ids) toast(`${result.updated} ${result.updated === 1 ? 'entrada conferida' : 'entradas conferidas'}`)
      queryClient.invalidateQueries({ queryKey: ['transactions'] })
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao marcar', 'error'),
  })

  const rows = entries.data?.rows ?? []
  const total = entries.data?.total ?? 0
  if (total === 0) return null

  return (
    <div className="col-12 stack stack--tight">
      <div className="row row--between row--wrap" style={{ gap: 'var(--sp-2)' }}>
        <div>
          <span className="stat__label">Entradas automáticas ({total})</span>
          <p className="chart__note" style={{ margin: 0 }}>
            Vieram do Open Finance sem nenhuma dúvida e já contam nos totais. Confira a TAG de cada uma.
          </p>
        </div>
        <span className="row row--wrap" style={{ gap: 'var(--sp-2)' }}>
          <Link to="/lancamentos?revisar=1" className="btn btn--ghost btn--sm">
            Ver {total === 1 ? 'a entrada' : `as ${total}`}
          </Link>
          <Button size="sm" icon="check" onClick={() => markReviewed.mutate(undefined)} loading={markReviewed.isPending && !markReviewed.variables}>
            Marcar todas como conferidas
          </Button>
        </span>
      </div>
      {rows.map((row) => (
        <div key={row.id} className="row row--between row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="truncate">
              <strong>{row.description}</strong>
            </div>
            <div className="muted" style={{ fontSize: 'var(--text-xs)' }}>
              {fmtDate(row.postedOn)} · {row.accountName} ·{' '}
              {row.categoryName ?? <span style={{ color: 'var(--status-warning)' }}>sem TAG</span>}
              {row.categoryName === null && row.suggestion && (
                <>
                  {' · '}
                  <button
                    type="button"
                    className="badge badge--info"
                    style={{ cursor: 'pointer', border: 0 }}
                    disabled={applySuggestion.isPending}
                    title={
                      row.suggestion.source === 'memory'
                        ? 'Este estabelecimento já recebeu esta TAG antes'
                        : 'Uma regra sua casa com este lançamento'
                    }
                    onClick={() => applySuggestion.mutate(row)}
                  >
                    Usar {row.suggestion.categoryName}?
                  </button>
                </>
              )}
            </div>
          </div>
          <span className="row" style={{ gap: 'var(--sp-2)' }}>
            <strong className={`tabular ${row.amountCents < 0 ? 'neg' : 'pos'}`}>{money(row.amountCents)}</strong>
            <Button
              variant="quiet"
              size="sm"
              icon="check"
              title="Marcar como conferida"
              onClick={() => markReviewed.mutate([row.id])}
              disabled={markReviewed.isPending}
            />
          </span>
        </div>
      ))}
    </div>
  )
}

function ReconciliationSection() {
  const toast = useToast()
  const queryClient = useQueryClient()

  const candidates = useQuery(reconciliationQuery())

  const confirm = useMutation({
    mutationFn: ({ pendingId, matchId }: { pendingId: number; matchId: number }) =>
      api.post(`/cash-flow/pending/${pendingId}/confirm-match`, { matchId }),
    onSuccess: () => {
      toast('Conciliado: a pendência foi substituída pelo lançamento real')
      queryClient.invalidateQueries()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao conciliar', 'error'),
  })

  const dismiss = useMutation({
    mutationFn: ({ pendingId, matchId }: { pendingId: number; matchId: number }) =>
      api.post('/cash-flow/reconciliation-candidates/dismiss', { pendingId, matchId }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reconciliation-candidates'] }),
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao remover', 'error'),
  })

  const rows = candidates.data?.candidates ?? []
  if (rows.length === 0) return null

  return (
    <div className="stack stack--tight">
      <div>
        <span className="stat__label">Possíveis conciliações</span>
        <p className="chart__note" style={{ margin: 0 }}>Mesma conta, mesmo valor, data próxima: confirme se é o mesmo lançamento</p>
      </div>
      {rows.map(({ pending, match }) => (
        <div key={`${pending.id}-${match.id}`} className="row row--between row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="truncate">
              <strong>{pending.description}</strong>
              <span className="muted"> · previsto para {fmtPeriod(pending.postedOn.slice(0, 7))}</span>
            </div>
            <div className="muted" style={{ fontSize: 'var(--text-xs)' }}>
              Recebido em {fmtDate(match.postedOn)}
            </div>
          </div>
          <span className="row" style={{ gap: 'var(--sp-2)' }}>
            <strong className="tabular">{money(match.amountCents)}</strong>
            <Button
              size="sm"
              variant="primary"
              icon="check"
              onClick={() => confirm.mutate({ pendingId: pending.id, matchId: match.id })}
            >
              É o mesmo
            </Button>
            <Button
              variant="quiet"
              size="sm"
              icon="x"
              title="Não é o mesmo, remover esta sugestão"
              onClick={() => dismiss.mutate({ pendingId: pending.id, matchId: match.id })}
            />
          </span>
        </div>
      ))}
    </div>
  )
}

type SubscriptionCandidate = {
  signature: string
  description: string
  occurrences: number
  avgAmountCents: number
  lastPostedOn: string
  accountId: number
  categoryId: number | null
}

/**
 * Item 8 do backlog de 07/09/2026: sugestão de assinatura recorrente por
 * padrão de comerciante — mesmo padrão de sugestão revisável de
 * `ReconciliationSection` acima, nunca aplicação automática (decisions/0003).
 * "Aceitar" vira uma previsão recorrente de verdade (Motor financeiro/
 * Painel passam a mostrá-la); "Não é assinatura" descarta e nunca mais
 * sugere este comerciante.
 */
function SubscriptionsSection() {
  const toast = useToast()
  const queryClient = useQueryClient()

  const candidates = useQuery(subscriptionQuery())

  const confirm = useMutation({
    mutationFn: (signature: string) => api.post('/subscriptions/confirm', { signature }),
    onSuccess: () => {
      toast('Virou uma previsão recorrente')
      queryClient.invalidateQueries()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao confirmar', 'error'),
  })

  const dismiss = useMutation({
    mutationFn: (signature: string) => api.post('/subscriptions/dismiss', { signature }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['subscription-candidates'] }),
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao remover', 'error'),
  })

  const rows = candidates.data?.candidates ?? []
  if (rows.length === 0) return null

  return (
    <div className="stack stack--tight">
      <div>
        <span className="stat__label">Possíveis assinaturas</span>
        <p className="chart__note" style={{ margin: 0 }}>Mesmo valor, todo mês, no mesmo comerciante: confirme se é uma assinatura</p>
      </div>
      {rows.map((candidate) => (
        <div key={candidate.signature} className="row row--between row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="truncate">
              <strong>{candidate.description}</strong>
            </div>
            <div className="muted" style={{ fontSize: 'var(--text-xs)' }}>
              {candidate.occurrences}x, última em {fmtDate(candidate.lastPostedOn)}
            </div>
          </div>
          <span className="row" style={{ gap: 'var(--sp-2)' }}>
            <strong className="tabular">{money(candidate.avgAmountCents)}</strong>
            <Button
              size="sm"
              variant="primary"
              icon="check"
              disabled={confirm.isPending}
              onClick={() => confirm.mutate(candidate.signature)}
            >
              É assinatura
            </Button>
            <Button
              variant="quiet"
              size="sm"
              icon="x"
              title="Não é uma assinatura, remover esta sugestão"
              disabled={dismiss.isPending}
              onClick={() => dismiss.mutate(candidate.signature)}
            />
          </span>
        </div>
      ))}
    </div>
  )
}

/**
 * Open Finance parado (Etapa 12 › "Aviso na Visão geral"): enquanto uma
 * conexão do Meu Pluggy estiver com erro, o aviso sobe para o topo do painel
 * e leva para Contas e bancos, onde fica o Sincronizar e o motivo completo.
 */
function OpenFinanceAlert() {
  const connections = useQuery({
    queryKey: ['bank-connections'],
    queryFn: () => api.get<{ connections: Array<{ id: number; accountName: string; lastError: string | null }> }>('/bank-connections'),
  })
  const broken = (connections.data?.connections ?? []).filter((c) => c.lastError)
  if (broken.length === 0) return null
  const names = joinPt(broken.map((c) => c.accountName))
  return (
    <div className="ov-of-alert" role="alert">
      <span className="ov-of-alert__icon" aria-hidden="true">
        <Icon name="bank" size={18} strokeWidth={2} />
      </span>
      <span className="ov-of-alert__text">
        <strong>{broken.length === 1 ? `${names} parou de sincronizar` : `${names} pararam de sincronizar`}</strong>
        <span>O saldo e os lançamentos {broken.length === 1 ? 'dessa conta' : 'dessas contas'} podem estar desatualizados. Reconecte no Meu Pluggy e sincronize de novo.</span>
      </span>
      <Link to="/ajustes" className="btn btn--primary btn--sm">
        Reconectar
      </Link>
    </div>
  )
}

/**
 * Primeiro acesso (Etapa 8 › "Visão geral · primeiro acesso"): aparece
 * enquanto o ledger está vazio (`meta.hasData === false`). À esquerda, o
 * card escuro com o progresso e o que cada passo desbloqueia; à direita,
 * os cinco passos na ordem que dá resultado mais rápido. Embaixo, os
 * números e gráficos da Visão geral no estado vazio, com o porquê.
 *
 * O que já está feito vem de dados que o app já tem: o perfil (tipo de uso)
 * e as conexões do Open Finance. Trazer o histórico, conferir as TAGs e o
 * orçamento só fazem sentido com lançamentos, que é justamente o que falta
 * enquanto esta tela aparece.
 */
type FirstRunStep = { key: string; title: string; detail: string; to: string; action: string; done: boolean }

function FirstRun({ today }: { today: string }) {
  const profile = useUserProfile()
  const connections = useQuery({
    queryKey: ['bank-connections'],
    queryFn: () => api.get<{ connections: Array<{ id: number }> }>('/bank-connections'),
  })
  const connected = (connections.data?.connections.length ?? 0) > 0
  const month = today.slice(0, 7)
  const monthWord = monthName(month)

  const steps: FirstRunStep[] = [
    {
      key: 'perfil',
      title: 'Escolher o tipo de uso',
      detail: 'Pessoal ou Freelancer. Decide quais telas aparecem.',
      to: '/perfil',
      action: 'Ver perfil',
      done: profile.data !== undefined,
    },
    {
      key: 'banco',
      title: 'Conectar uma conta pelo Open Finance',
      detail: 'Os lançamentos chegam sozinhos, todo dia.',
      to: '/ajustes',
      action: 'Conectar banco',
      done: connected,
    },
    {
      key: 'historico',
      title: 'Trazer o histórico',
      detail: 'Importe extratos em CSV dos meses anteriores.',
      to: '/importar',
      action: 'Importar extratos',
      done: false,
    },
    { key: 'tags', title: 'Conferir as TAGs', detail: 'As regras categorizam sozinhas; você só corrige.', to: '/categorias', action: 'Ver TAGs', done: false },
    {
      key: 'orcamento',
      title: 'Definir o orçamento do mês',
      detail: 'Quanto da renda vai para cada grupo.',
      to: '/metas/ajustar',
      action: 'Montar orçamento',
      done: false,
    },
  ]
  const doneCount = steps.filter((s) => s.done).length
  const next = steps.find((s) => !s.done) ?? steps[0]!

  const unlocks = [
    { icon: 'arrowDownLeft' as const, tone: 'in', title: 'O que entrou e saiu', detail: 'Resultado, receitas e despesas do mês', step: 2 },
    { icon: 'tags' as const, tone: 'out', title: 'Para onde foi o dinheiro', detail: 'Gasto por TAG e mapa de calor por dia', step: 4 },
    { icon: 'target' as const, tone: 'plan', title: 'Quanto sobra no fim do mês', detail: 'Ritmo de gastos e fluxo até o dia 31', step: 5 },
  ]

  const numbers = [
    { label: 'Resultado do mês', hint: 'aparece com o primeiro lançamento' },
    { label: 'Receitas', hint: `nenhuma receita em ${monthWord} ainda` },
    { label: 'Despesas', hint: `nenhuma despesa em ${monthWord} ainda` },
    { label: 'Saldo em conta', hint: 'conecte uma conta para ver o saldo' },
  ]
  const lastSix = Array.from({ length: 6 }, (_, i) => shiftPeriod(month, i - 5))

  return (
    <>
      <PageHeader title="Visão geral" />
      <div className="page fr">
        <div className="fr-hello">
          <h2 className="fr-hello__title">{greetingWord(profile.data?.profile.displayName)}</h2>
          <p className="fr-hello__sub">Vamos montar o seu mês. Leva uns 10 minutos, e dá para parar e voltar.</p>
        </div>

        <div className="fr-start">
          <section className="fr-guide" aria-labelledby="fr-guide-title">
            <span className="fr-guide__eyebrow" id="fr-guide-title">
              Comece por aqui
            </span>
            <span className="fr-guide__count">
              {doneCount} de {steps.length}
            </span>
            <div className="fr-guide__bar" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={doneCount} aria-label="Passos concluídos">
              {steps.map((s) => (
                <span key={s.key} className={s.done ? 'is-done' : undefined} />
              ))}
            </div>
            <p className="fr-guide__text">Com uma conta conectada, a Visão geral já mostra o mês: o que entrou, o que saiu e para onde foi.</p>
            <hr className="fr-guide__rule" />
            <span className="fr-guide__eyebrow">O que cada passo desbloqueia</span>
            <ul className="fr-unlocks">
              {unlocks.map((u) => (
                <li key={u.title} className="fr-unlock">
                  <span className={`fr-unlock__icon fr-unlock__icon--${u.tone}`} aria-hidden="true">
                    <Icon name={u.icon} size={18} strokeWidth={2} />
                  </span>
                  <span className="fr-unlock__text">
                    <strong>{u.title}</strong>
                    <span>{u.detail}</span>
                  </span>
                  <span className="fr-unlock__step">passo {u.step}</span>
                </li>
              ))}
            </ul>
            <div className="fr-guide__next">
              <span>Próximo passo · leva uns 2 minutos</span>
              <Link to={next.to} className="btn btn--primary fr-guide__cta">
                {next.action}
              </Link>
            </div>
          </section>

          <section className="card fr-steps" aria-labelledby="fr-steps-title">
            <div className="fr-steps__head">
              <h3 className="h3" id="fr-steps-title">
                Seus primeiros passos
              </h3>
              <p className="fr-steps__sub">Na ordem que dá resultado mais rápido</p>
            </div>
            <ol className="fr-steps__list">
              {steps.map((s, i) => (
                <li key={s.key} className={['fr-step', s.done && 'is-done', s === next && 'is-next'].filter(Boolean).join(' ')}>
                  <span className="fr-step__n" aria-hidden="true">
                    {s.done ? <Icon name="check" size={14} strokeWidth={2.6} /> : i + 1}
                  </span>
                  <span className="fr-step__text">
                    <strong>{s.title}</strong>
                    <span>{s.detail}</span>
                  </span>
                  {s.done ? (
                    <Pill tone="good">feito</Pill>
                  ) : (
                    <Link to={s.to} className={`btn btn--sm ${s === next ? 'btn--primary' : 'btn--ghost'}`}>
                      {s.action}
                    </Link>
                  )}
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="fr-numbers">
          {numbers.map((n) => (
            <div key={n.label} className="card fr-number">
              <span className="fr-number__label">{n.label}</span>
              <span className="fr-number__value" role="img" aria-label="sem dados" />
              <span className="fr-number__hint">{n.hint}</span>
            </div>
          ))}
        </div>

        <div className="fr-charts">
          <Card title="Para onde foi" subtitle="Despesas por TAG">
            <div className="fr-ring" aria-hidden="true" />
            <p className="fr-chart-note">As despesas aparecem aqui, agrupadas pela TAG-mãe, assim que chegarem.</p>
          </Card>
          <Card title="Entradas e saídas" subtitle="Últimos 6 meses">
            <div className="fr-bars" aria-hidden="true">
              {lastSix.map((p) => (
                <span key={p} className="fr-bars__month">
                  <span className="fr-bars__pair">
                    <i />
                    <i />
                  </span>
                  {MONTHS_SHORT[Number(p.slice(5, 7)) - 1]}/{p.slice(2, 4)}
                </span>
              ))}
            </div>
            <div className="fr-chart-foot">
              <span>Traga o histórico para comparar os meses desde o primeiro dia.</span>
              <Link to="/importar" className="btn btn--ghost btn--sm">
                Importar extratos
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </>
  )
}

/**
 * A empresa numa linha (decisions/0045): o que a PJ faturou e repassou no
 * mês e quanto dá para retirar hoje, com o link para a Minha empresa. Fica
 * fora dos números pessoais do topo.
 */
type CompanyLite = {
  pjAccount: { name: string } | null
  cascade: { revenueCents: number; withdrawalsCents: number }
  withdrawable: { withdrawableCents: number } | null
}
