import { useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { periodBounds, todayIso } from '../lib/period'
import { useAccounts, useMeta } from '../lib/store'
import {
  date as fmtDate,
  money,
  parseMoneyInput,
  periodLong,
} from '../lib/format'
import {
  Button,
  Card,
  CategorySelect,
  EmptyState,
  Icon,
  LoadError,
  Meter,
  Money,
  Select,
  SkeletonLines,
  Slab,
  StatTile,
  StatusBadge,
  useToast,
  type MeterState,
  PeriodNav,
} from '../components/ui'
import { Input } from '../components/ui/input'
import { PageHeader } from '../components/shell/Shell'
import { SpendAreaChart } from '../components/charts/SpendAreaChart'

type DailyResponse = {
  range: { from: string; to: string }
  period: string
  days: Array<{ day: string; expenseCents: number; transactionCount: number }>
  streak: { days: number; lastEntryOn: string | null }
  pace: {
    daysElapsed: number
    daysTotal: number
    spentCents: number
    capCents: number | null
    paceCents: number | null
    aheadOfPaceCents: number | null
    projectedMonthCents: number
    pendingRestOfMonthCents: number
    dailyMedianCents: number
    dailyAllowanceCents: number | null
    state: MeterState
  }
  /** só no mês corrente: o que vence nos próximos dias e o saldo pessoal projetado */
  upcoming: {
    days: Array<{
      day: string
      items: Array<{ kind: 'expense' | 'income' | 'card'; label: string; amountCents: number; overdue?: boolean }>
      outCents: number
      inCents: number
      balanceCents: number
    }>
    startBalanceCents: number
    nextIncome: { day: string; amountCents: number; label: string } | null
    firstNegativeDay: string | null
  } | null
  receivableCents: number
  assumptions: Record<string, string>
}

export function DailyPage() {
  const meta = useMeta()
  // Sem a data do servidor ainda, a do aparelho: uma data fixa abria a tela
  // em agosto de 2026 ao recarregar, com o lançamento rápido em 19/08
  // (revisão de 09/10/2026).
  const today = meta.data?.today ?? todayIso()
  const [period, setPeriod] = useState(() => today.slice(0, 7))
  /** dia aberto pelo clique no gráfico (ou no "Maior dia") */
  const [openDay, setOpenDay] = useState<string | null>(null)
  const openDayFieldId = useId()

  const daily = useQuery({
    queryKey: ['daily', period],
    queryFn: () => api.get<DailyResponse>('/analytics/daily', { period }),
    enabled: meta.isSuccess,
    placeholderData: (previous) => previous,
  })

  const pace = daily.data?.pace
  // O estado vem do servidor: gasto acima do teto, ou a projeção do mês acima dele.
  const paceState: MeterState = pace?.state ?? 'no_target'

  const daysWithSpend = (daily.data?.days ?? []).filter((d) => d.expenseCents > 0)
  const busiest = daysWithSpend.reduce<{ day: string; expenseCents: number } | null>(
    (max, day) => (max === null || day.expenseCents > max.expenseCents ? day : max),
    null,
  )

  const upcoming = daily.data?.upcoming ?? null
  const weeks = useMemo(
    () => weeklySpend(period, daily.data?.days ?? [], pace?.daysElapsed ?? 0, pace?.daysTotal ?? 0),
    [period, daily.data?.days, pace?.daysElapsed, pace?.daysTotal],
  )
  const overCap = pace?.capCents ? pace.spentCents - pace.capCents : null

  const intensityCard = (
    <Card title="Intensidade por dia" subtitle="Gasto das contas pessoais em cada dia do mês selecionado; clique num dia para ver os lançamentos">
      <SpendAreaChart days={daily.data?.days ?? []} surface="paper" onDayClick={setOpenDay} />
    </Card>
  )

  const statCards = (
    <>
      <Card>
        <StatTile
          label="A receber"
          value={daily.data ? money(daily.data.receivableCents) : '-'}
          foot="entradas pendentes no mês, em todas as contas (a PJ inclusa)"
        />
      </Card>
      <Card
        assumptions={{
          formula: daily.data?.assumptions.projecao ?? '',
          pendenciasDoMes: pace ? money(pace.pendingRestOfMonthCents) : '-',
          ritmoPorDia: pace ? money(pace.dailyMedianCents) : '-',
          cuidado: 'a mediana por dia não repete um gasto único grande, como o aluguel',
        }}
      >
        <StatTile
          label="Ritmo projetado para o mês"
          value={pace ? money(pace.projectedMonthCents) : '-'}
          foot={
            pace?.capCents
              ? pace.projectedMonthCents > pace.capCents
                ? `${money(pace.projectedMonthCents - pace.capCents)} acima do teto`
                : `${money(pace.capCents - pace.projectedMonthCents)} de folga`
              : 'sem teto definido'
          }
        />
      </Card>
      <Card>
        <StatTile
          label="Sobra por dia até o teto"
          value={pace?.dailyAllowanceCents !== null && pace?.dailyAllowanceCents !== undefined ? money(pace.dailyAllowanceCents) : '-'}
          foot={
            pace && pace.daysTotal - pace.daysElapsed > 0
              ? `nos ${pace.daysTotal - pace.daysElapsed} dias restantes, já tirando ${money(pace.pendingRestOfMonthCents)} que vence no mês`
              : 'mês encerrado'
          }
        />
      </Card>
    </>
  )

  const busiestCard = (
    <Card>
      <StatTile
        label="Maior dia"
        value={busiest ? money(busiest.expenseCents) : '-'}
        foot={
          busiest ? (
            <button type="button" className="link-button" onClick={() => setOpenDay(busiest.day)}>
              {fmtDate(busiest.day)} · ver lançamentos
            </button>
          ) : (
            'sem gastos'
          )
        }
      />
      {/* Mesmo atalho do clique no gráfico, para quem usa teclado ou leitor de tela. */}
      <div className="field" style={{ width: 170, marginTop: 'var(--sp-3)' }}>
        <label className="field__label" htmlFor={openDayFieldId}>Ver lançamentos de um dia</label>
        <Input
          id={openDayFieldId}
          type="date"
          value={openDay ?? ''}
          min={periodBounds(period).from}
          max={periodBounds(period).to < today ? periodBounds(period).to : today}
          onChange={(e) => setOpenDay(e.target.value || null)}
        />
      </div>
    </Card>
  )

  return (
    <>
      <PageHeader title="Diário" />

      <div className="page ac">
        <div className="ac-context-row">
          <PeriodNav
            period={period}
            onChange={(next) => {
              setOpenDay(null)
              setPeriod(next)
            }}
            max={today.slice(0, 7)}
          />
          <p className="ac-context">Lance o gasto do dia e veja o que vence até o próximo recebimento.</p>
        </div>

        <QuickAdd today={today} streak={daily.data?.streak ?? null} />

        {daily.isError && (
          <Card>
            <LoadError onRetry={() => daily.refetch()} retrying={daily.isFetching} />
          </Card>
        )}

        {/* Linha 2 do Figma: o card escuro (4) e o que vence até o próximo recebimento (8).
            Fora do mês corrente não há "próximos dias": o gráfico do mês sobe para o lado do card. */}
        <div className="ac-row ac-row--lead">
          <Slab
            accent
            className="ac-hero ac-hero-slab"
            title={`Gasto pessoal em ${periodLong(period)}`}
            assumptions={daily.data ? { gasto: daily.data.assumptions.gasto ?? '', teto: daily.data.assumptions.teto ?? '' } : undefined}
          >
            <span className="hero-figure">{pace ? <Money cents={pace.spentCents} size="hero" /> : '-'}</span>
            <div className="stack stack--tight">
              <div className="row row--between">
                <span className="hero-note tabular">{pace ? `dia ${pace.daysElapsed} de ${pace.daysTotal}` : ''}</span>
                <StatusBadge state={paceState} />
              </div>
              <Meter
                label="Gasto do mês contra o teto"
                usedBps={pace?.capCents ? Math.round((pace.spentCents / pace.capCents) * 10_000) : 0}
                paceBps={pace?.capCents && pace.paceCents !== null ? Math.round((pace.paceCents / pace.capCents) * 10_000) : null}
                state={paceState}
              />
              {pace?.capCents ? (
                <span className="hero-note">
                  Teto do Orçamento{' '}
                  <strong className="tabular" style={{ color: 'var(--on-slab-1)' }}>
                    {money(pace.capCents)}
                  </strong>{' '}
                  · marca branca = ritmo esperado hoje
                </span>
              ) : (
                <span className="hero-note">
                  Sem plano no Orçamento para este mês. <Link to="/metas/ajustar">Definir o plano</Link>
                </span>
              )}
            </div>
            {weeks.length > 0 && (
              <div className="ac-block">
                <p className="ac-eyebrow">Por semana</p>
                {weeks.map((week) => (
                  <div key={week.label} className="ac-meter">
                    <div className="ac-kv">
                      <span>{week.label}</span>
                      <span>{money(week.cents)}</span>
                    </div>
                    <div className="ac-meter__track ac-meter__track--debt">
                      <span style={{ width: `${(week.cents / Math.max(...weeks.map((w) => w.cents), 1)) * 100}%` }} />
                    </div>
                  </div>
                ))}
                {pace && weeks.reduce((sum, w) => sum + w.cents, 0) !== pace.spentCents && (
                  // O gasto do card segue o Orçamento; a série por dia (a do gráfico) traz todas as TAGs.
                  <span className="hero-note">Soma por dia das contas pessoais, com as TAGs fora do Orçamento, como no gráfico de intensidade.</span>
                )}
                {overCap !== null && overCap > 0 && <p className="ac-note">{money(overCap)} acima do teto do Orçamento.</p>}
              </div>
            )}
          </Slab>

          {upcoming ? <UpcomingCard upcoming={upcoming} assumptions={daily.data!.assumptions} /> : intensityCard}
        </div>

        {/* Linha 3: os três números do ritmo (no mês passado, o maior dia entra junto). */}
        <div className={`ac-row ac-row--stats ${upcoming ? 'ac-row--three' : 'ac-row--four'}`}>
          {statCards}
          {!upcoming && busiestCard}
        </div>

        {/* Linha 4: intensidade por dia (8) e o maior dia (4). */}
        {upcoming && (
          <div className="ac-row ac-row--wide">
            {intensityCard}
            {busiestCard}
          </div>
        )}

        {openDay && <DayEntries day={openDay} onClose={() => setOpenDay(null)} />}

        <RecentDaily period={period} />
      </div>
    </>
  )
}

/**
 * Gasto por semana do mês (domingo a sábado), só até o dia de hoje no mês
 * corrente. Soma de `days`, a mesma série do gráfico de intensidade.
 */
function weeklySpend(period: string, days: DailyResponse['days'], daysElapsed: number, daysTotal: number): Array<{ label: string; cents: number }> {
  if (daysTotal === 0) return []
  const byDay = new Map(days.map((d) => [Number(d.day.slice(8, 10)), d.expenseCents]))
  const [year, month] = period.split('-').map(Number) as [number, number]
  const last = daysElapsed > 0 ? Math.min(daysElapsed, daysTotal) : daysTotal
  const mm = String(month).padStart(2, '0')
  const weeks: Array<{ label: string; cents: number }> = []
  let start = 1
  let cents = 0
  for (let day = 1; day <= last; day++) {
    cents += byDay.get(day) ?? 0
    const saturday = new Date(year, month - 1, day).getDay() === 6
    if (saturday || day === last) {
      weeks.push({ label: start === day ? `${day}/${mm}` : `${start} a ${day}/${mm}`, cents })
      start = day + 1
      cents = 0
    }
  }
  return weeks
}

/**
 * Quick-add is deliberately NOT the full transaction form: amount,
 * category, note. Everything else is inferred, so repeated entry is fast.
 */
function QuickAdd({ today, streak }: { today: string; streak: DailyResponse['streak'] | null }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const accounts = useAccounts()
  const amountRef = useRef<HTMLDivElement>(null)

  const [amount, setAmount] = useState('')
  const [categoryId, setCategoryId] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [day, setDay] = useState(today)
  // Última conta usada no lançamento rápido, por aparelho (a primeira da lista podia ser a PJ).
  const [accountId, setAccountIdState] = useState<number | null>(() => {
    try {
      const saved = Number(localStorage.getItem('daily.accountId'))
      return Number.isFinite(saved) && saved > 0 ? saved : null
    } catch {
      return null
    }
  })
  const setAccountId = (id: number | null) => {
    setAccountIdState(id)
    try {
      if (id) localStorage.setItem('daily.accountId', String(id))
    } catch {
      /* armazenamento indisponível: só não lembra */
    }
  }

  const amountFieldId = useId()
  const categoryFieldId = useId()
  const noteFieldId = useId()
  const dayFieldId = useId()
  const accountFieldId = useId()

  const list = accounts.data?.accounts ?? []
  const defaultAccount = (accountId !== null && list.some((a) => a.id === accountId) ? accountId : null) ?? list[0]?.id ?? null

  const add = useMutation({
    mutationFn: () => {
      const cents = parseMoneyInput(amount)
      if (cents === null || cents === 0) throw new Error('informe um valor')
      if (!defaultAccount) throw new Error('cadastre uma conta primeiro')
      return api.post('/transactions', {
        accountId: defaultAccount,
        postedOn: day,
        // A daily log entry is a spend, so the sign is implied.
        amountCents: -Math.abs(cents),
        description: note.trim() || 'Gasto avulso',
        categoryId,
        source: 'daily',
      })
    },
    onSuccess: () => {
      toast(`Lançado ${money(-Math.abs(parseMoneyInput(amount) ?? 0))}`)
      setAmount('')
      setNote('')
      queryClient.invalidateQueries()
      amountRef.current?.querySelector('input')?.focus()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao lançar', 'error'),
  })

  return (
    <Card
      title="Lançamento rápido"
      subtitle="Para o gasto do dia, sem abrir formulário completo"
      actions={
        streak ? (
          <span className="ov-meta" style={{ textAlign: 'right' }}>
            {streak.days
              ? `${streak.days} dia${streak.days > 1 ? 's' : ''} seguido${streak.days > 1 ? 's' : ''} com lançamento`
              : 'Nenhum lançamento no Diário hoje ainda'}
            {streak.lastEntryOn && ` · último em ${fmtDate(streak.lastEntryOn)}`}
          </span>
        ) : undefined
      }
    >
      <form
        className="row row--wrap ac-quick"
        style={{ gap: 'var(--sp-3)', alignItems: 'flex-end' }}
        onSubmit={(event) => {
          event.preventDefault()
          add.mutate()
        }}
      >
        <div className="field" style={{ width: 150 }} ref={amountRef}>
          <label className="field__label" htmlFor={amountFieldId}>Valor</label>
          <Input
            id={amountFieldId}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0,00"
            inputMode="decimal"
            className="text-right tabular-nums"
          />
        </div>
        <div className="field" style={{ minWidth: 200, flex: 1 }}>
          <label className="field__label" htmlFor={categoryFieldId}>TAG</label>
          <CategorySelect id={categoryFieldId} value={categoryId} direction="out" onChange={setCategoryId} />
        </div>
        <div className="field" style={{ minWidth: 180, flex: 1 }}>
          <label className="field__label" htmlFor={noteFieldId}>Nota</label>
          <Input id={noteFieldId} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex. almoço com cliente" />
        </div>
        <div className="field" style={{ width: 150 }}>
          <label className="field__label" htmlFor={dayFieldId}>Data</label>
          <Input id={dayFieldId} value={day} onChange={(e) => setDay(e.target.value)} type="date" max={today} />
        </div>
        <div className="field" style={{ minWidth: 160 }}>
          <label className="field__label" htmlFor={accountFieldId}>Conta</label>
          <Select
            id={accountFieldId}
            value={defaultAccount}
            options={(accounts.data?.accounts ?? []).map((account) => ({
              value: account.id,
              label: account.name,
            }))}
            onChange={setAccountId}
          />
        </div>
        <Button variant="primary" icon="plus" type="submit" disabled={add.isPending}>
          Lançar
        </Button>
      </form>
      <p className="chart__note">
        <Icon name="info" size={12} /> Entradas do diário vão para a mesma tabela de lançamentos que
        os extratos importados, e nenhum painel trata as duas de forma diferente.
      </p>
    </Card>
  )
}

function RecentDaily({ period }: { period: string }) {
  const bounds = useMemo(() => {
    const [y, m] = period.split('-').map(Number) as [number, number]
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
    return { from: `${period}-01`, to: `${period}-${String(last).padStart(2, '0')}` }
  }, [period])

  const query = useQuery({
    queryKey: ['daily-entries', period],
    queryFn: () =>
      api.get<{ rows: Array<{ id: number; postedOn: string; description: string; amountCents: number; categoryName: string | null; categoryColor: string | null }> }>(
        '/transactions',
        { from: bounds.from, to: bounds.to, source: 'daily', limit: 50 },
      ),
  })

  const rows = query.data?.rows ?? []

  return (
    <Card flush title="Lançamentos do diário neste mês">
      {query.isError ? (
        <LoadError
          title="Falha ao carregar lançamentos"
          body="Não foi possível carregar os lançamentos do diário agora. Tente novamente em instantes."
          onRetry={() => query.refetch()}
          retrying={query.isFetching}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="calendar"
          title="Nenhum lançamento rápido neste mês"
          body="Use o formulário acima para registrar gastos do dia a dia."
        />
      ) : (
        <div className="table-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
          <table className="table table--stack-mobile">
            <thead>
              <tr>
                <th scope="col" style={{ width: 110 }}>Data</th>
                <th scope="col">Nota</th>
                <th scope="col" style={{ width: 200 }}>TAG</th>
                <th scope="col" className="table__num" style={{ width: 130 }}>Valor</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="tabular" data-label="Data">{fmtDate(row.postedOn)}</td>
                  <td className="truncate" data-label="Nota">{row.description}</td>
                  <td data-label="TAG">
                    <span className="row" style={{ gap: 'var(--sp-2)' }}>
                      {row.categoryColor && <span className="swatch" style={{ background: row.categoryColor }} />}
                      <span className="truncate">{row.categoryName ?? 'Sem TAG'}</span>
                    </span>
                  </td>
                  <td className="table__num neg" data-label="Valor">{money(row.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

/**
 * Próximos dias (specs/personal-picture): o que vence, dia a dia, e o saldo
 * das contas pessoais depois de cada dia. Só informa; nunca diz o que fazer.
 */
function UpcomingCard({ upcoming, assumptions }: { upcoming: NonNullable<DailyResponse['upcoming']>; assumptions: Record<string, string> }) {
  const withItems = upcoming.days.filter((d) => d.items.length > 0)
  const last = upcoming.days.at(-1)
  const outCents = upcoming.days.reduce((sum, d) => sum + d.outCents, 0)
  const negativeNow = upcoming.startBalanceCents < 0
  return (
    <Card
      title={upcoming.nextIncome ? `Até o próximo recebimento (${fmtDate(upcoming.nextIncome.day)})` : 'Próximos 7 dias'}
      subtitle="O que vence nas contas pessoais e nos cartões pessoais, e o saldo pessoal depois de cada dia"
      assumptions={{ proximosDias: assumptions.proximosDias ?? '', saldoProjetado: assumptions.saldoProjetado ?? '' }}
    >
      <div className="stack">
        <div className="row row--wrap" style={{ gap: 'var(--sp-5)' }}>
          <div className="stack stack--tight">
            <span className="stat__label">Saldo pessoal hoje</span>
            <span className={`numeral ${upcoming.startBalanceCents < 0 ? 'neg' : ''}`} style={{ fontSize: 'var(--text-lg)' }}>
              {money(upcoming.startBalanceCents)}
            </span>
          </div>
          <div className="stack stack--tight">
            <span className="stat__label">Sai no período</span>
            <span className="numeral" style={{ fontSize: 'var(--text-lg)' }}>{money(outCents)}</span>
          </div>
          <div className="stack stack--tight">
            <span className="stat__label">Saldo no fim do período</span>
            <span className={`numeral ${last && last.balanceCents < 0 ? 'neg' : ''}`} style={{ fontSize: 'var(--text-lg)' }}>
              {last ? money(last.balanceCents) : '-'}
            </span>
          </div>
        </div>
        {upcoming.firstNegativeDay && (
          <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
            <Icon name="alert" size={14} />{' '}
            {negativeNow
              ? 'O saldo das contas pessoais já está abaixo de zero hoje.'
              : `O saldo das contas pessoais fica abaixo de zero em ${fmtDate(upcoming.firstNegativeDay)}.`}
            {!upcoming.nextIncome && ' Nenhuma entrada prevista nas contas pessoais no período (a retirada da empresa não é prevista).'}
          </p>
        )}
        {withItems.length === 0 ? (
          <span className="muted" style={{ fontSize: 'var(--text-sm)' }}>Nada vence nas contas pessoais neste período.</span>
        ) : (
          <div className="table-wrap">
            <table className="table table--stack-mobile">
              <thead>
                <tr>
                  <th scope="col" style={{ width: 110 }}>Dia</th>
                  <th scope="col">O que vence</th>
                  <th scope="col" className="table__num" style={{ width: 130 }}>Valor</th>
                  <th scope="col" className="table__num" style={{ width: 150 }}>Saldo depois</th>
                </tr>
              </thead>
              <tbody>
                {withItems.flatMap((d) =>
                  d.items.map((item, i) => (
                    <tr key={`${d.day}-${i}`}>
                      <td className="tabular" data-label="Dia">{i === 0 ? fmtDate(d.day) : ''}</td>
                      <td data-label="O que vence">
                        {item.label}
                        {item.overdue && <span className="badge" style={{ marginLeft: 6 }}>atrasada</span>}
                        {item.kind === 'card' && <span className="badge" style={{ marginLeft: 6 }}>fatura</span>}
                      </td>
                      <td className={`table__num ${item.amountCents < 0 ? 'neg' : 'pos'}`} data-label="Valor">{money(item.amountCents)}</td>
                      <td className={`table__num ${d.balanceCents < 0 ? 'neg' : ''}`} data-label="Saldo depois">
                        {i === d.items.length - 1 ? money(d.balanceCents) : ''}
                      </td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Card>
  )
}

const DAY_ENTRIES_LIMIT = 100

/** Lançamentos de um dia (todas as fontes e contas), aberto pelo gráfico. */
function DayEntries({ day, onClose }: { day: string; onClose: () => void }) {
  const query = useQuery({
    queryKey: ['day-entries', day],
    queryFn: () =>
      api.get<{ rows: Array<{ id: number; description: string; amountCents: number; accountName: string; categoryName: string | null; pending: boolean }> }>(
        '/transactions',
        { from: day, to: day, limit: DAY_ENTRIES_LIMIT },
      ),
  })
  const rows = query.data?.rows ?? []
  return (
    <Card
      flush
      title={`Lançamentos de ${fmtDate(day)} (todas as contas)`}
      actions={
        <Button variant="quiet" size="sm" icon="x" onClick={onClose} aria-label="Fechar os lançamentos do dia">
          Fechar
        </Button>
      }
    >
      {query.isError ? (
        <LoadError onRetry={() => query.refetch()} retrying={query.isFetching} />
      ) : !query.data ? (
        <SkeletonLines lines={3} />
      ) : rows.length === 0 ? (
        <EmptyState icon="calendar" title="Nada neste dia" body="Nenhum lançamento registrado nesta data." />
      ) : (
        <div className="table-wrap">
          {rows.length >= DAY_ENTRIES_LIMIT && (
            <p className="muted" style={{ fontSize: 'var(--text-xs)', margin: 'var(--sp-2) var(--sp-4)' }}>
              Mostrando os {DAY_ENTRIES_LIMIT} primeiros lançamentos do dia; o restante está em Lançamentos.
            </p>
          )}
          <table className="table table--stack-mobile">
            <thead>
              <tr>
                <th scope="col">Descrição</th>
                <th scope="col">Conta</th>
                <th scope="col">TAG</th>
                <th scope="col" className="table__num">Valor</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td data-label="Descrição">
                    {row.description}
                    {row.pending && <span className="badge" style={{ marginLeft: 6 }}>pendente</span>}
                  </td>
                  <td className="muted" data-label="Conta">{row.accountName}</td>
                  <td data-label="TAG">{row.categoryName ?? <span className="muted">Sem TAG</span>}</td>
                  <td className={`table__num ${row.amountCents < 0 ? 'neg' : 'pos'}`} data-label="Valor">{money(row.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
