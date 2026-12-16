import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { api } from '../../lib/api'
import { bps, money, period as fmtPeriod, periodLong } from '../../lib/format'
import { currentPeriod, periodBounds, shiftPeriod } from '../../lib/period'
import { useRange } from '../../lib/store'
import { Button, Card, EmptyState, Icon, LoadError, Meter, Money, PageSkeleton, PeriodNav, Slab, type MeterState } from '../../components/ui'
import { Alert, AlertDescription, AlertTitle } from '../../components/ui/alert'
import { PageHeader } from '../../components/shell/Shell'
import { CompanySeriesChart } from '../../components/charts/CompanyCharts'
import { FormalDreCard, IrpfCard } from '../Dre'
import { CompanySettingsModal } from './CompanySettingsModal'
import type { CompanyOverview } from './types'

const CEILING_STATE: Record<CompanyOverview['ceiling']['state'], MeterState> = { ok: 'on_track', attention: 'at_risk', critical: 'exceeded' }

/**
 * Minha empresa (MEI), specs/company-mei e decisions/0043: quanto dá para
 * retirar este mês sem a PJ ficar sem o colchão, a cascata do faturamento
 * até o que ficou, o teto do MEI e se as retiradas cobrem o custo de vida.
 * Desde decisions/0047 o teto também recomenda o que fazer (CeilingRecommendation).
 */
export function CompanyPage() {
  const range = useRange()
  const [settingsOpen, setSettingsOpen] = useState(false)
  // O mês de referência é o do fim do período global, nunca depois do mês corrente.
  const today = currentPeriod()
  const period = range.to ? (range.to.slice(0, 7) > today ? today : range.to.slice(0, 7)) : today

  const query = useQuery({
    queryKey: ['company', period],
    queryFn: () => api.get<CompanyOverview>('/company/overview', { period }),
    enabled: range.ready,
    placeholderData: (previous) => previous,
  })
  const data = query.data

  const setPeriod = (next: string) => {
    if (next === today) range.setPreset('mtd')
    else {
      const { from, to } = periodBounds(next)
      range.setCustom(from, to)
    }
  }

  return (
    <>
      <PageHeader
        title="Minha empresa"
        actions={
          <Button icon="settings" onClick={() => setSettingsOpen(true)}>
            Ajustar
          </Button>
        }
      />
      <div className="page ac" aria-busy={query.isFetching || undefined}>
        <div className="ac-context-row">
          <PeriodNav period={period} onChange={setPeriod} max={today} />
          <p className="ac-context">Quanto dá para retirar, como fechou o mês e o teto do MEI.</p>
        </div>
        {query.isError && !data ? (
          <Card>
            <LoadError onRetry={() => query.refetch()} retrying={query.isFetching} />
          </Card>
        ) : !data ? (
          <PageSkeleton cards={[{ span: 6, variant: 'stats', height: 220 }, { span: 6, variant: 'lines' }, { span: 12, variant: 'block', height: 260 }]} />
        ) : !data.pjAccount ? (
          <Card>
            <EmptyState
              icon="alert"
              tone="neutral"
              title="Escolha a conta da empresa"
              body="Esta tela lê a conta PJ configurada no Motor financeiro. Configure qual conta é a da empresa por lá."
            />
          </Card>
        ) : (
          <>
            {/* Linha 1 do Figma: card escuro (4) e os 12 meses (8). */}
            <div className="ac-row ac-row--lead">
              <HighlightSlab data={data} />
              <Card title="12 meses" subtitle="Faturamento, o que você retirou e o que gastou na vida pessoal">
                <CompanySeriesChart points={data.series} />
              </Card>
            </div>

            {/* Linha 2: o mês, o teto e a cobertura do custo de vida. */}
            <div className="ac-row ac-row--three">
              <Card title="O mês na empresa" subtitle={`${data.pjAccount.name} · ${periodLong(data.period)}`}>
                <CascadeList data={data} />
              </Card>
              <Card title="Teto do MEI" subtitle={`Faturado em ${data.period.slice(0, 4)} até ${fmtPeriod(data.period)}`} assumptions={{ teto: data.assumptions.teto }}>
                <CeilingBody data={data} />
              </Card>
              <Card title="As retiradas cobrem o custo de vida?" assumptions={{ retiradas: data.assumptions.retiradas, gastosPessoais: data.assumptions.gastosPessoais }}>
                <CoverageBody data={data} />
              </Card>
            </div>

            {/* Linha 3: DRE formal (8) e Imposto de Renda (4). */}
            <div className="ac-row ac-row--wide">
              <FormalDreCard period={data.period} accountLabel={data.pjAccount.name} />
              <IrpfCard year={Number(data.period.slice(0, 4))} />
            </div>
          </>
        )}
      </div>
      {settingsOpen && <CompanySettingsModal onClose={() => setSettingsOpen(false)} />}
    </>
  )
}

function HighlightSlab({ data }: { data: CompanyOverview }) {
  const w = data.withdrawable
  if (!w) {
    const kept = data.cascade.keptCents
    return (
      <Slab accent className="ac-hero" title="Ficou na empresa" subtitle={periodLong(data.period)}>
        <span className="hero-figure">
          <Money cents={kept} size="hero" />
        </span>
        <p className="company-foot">
          {kept < 0
            ? `As retiradas passaram do lucro do mês em ${money(-kept)}: saiu dinheiro de meses anteriores.`
            : `Lucro de ${money(data.cascade.profitCents)} menos ${money(data.cascade.withdrawalsCents)} retirados.`}
        </p>
      </Slab>
    )
  }
  return (
    <Slab
      accent
      className="ac-hero"
      title="Retirada possível este mês"
      assumptions={{ retiradaPossivel: data.assumptions.retiradaPossivel, colchao: data.assumptions.colchao, das: data.assumptions.das }}
    >
      <span className="hero-figure">
        <Money cents={w.withdrawableCents} size="hero" />
      </span>
      <p className="company-foot">
        {w.shortfallCents > 0
          ? `A PJ já está ${money(w.shortfallCents)} abaixo do colchão de ${w.cushionMonths} ${w.cushionMonths === 1 ? 'mês' : 'meses'}.`
          : `Se você retirar até ${money(w.withdrawableCents)}, a PJ fica com o colchão de ${w.cushionMonths} ${w.cushionMonths === 1 ? 'mês' : 'meses'}.`}
      </p>
      <dl className="company-lines company-lines--slab">
        <Line label="Caixa da PJ hoje" value={w.cashCents} />
        <Line label={`DAS do mês ${w.dasDueCents > 0 ? 'a pagar' : 'já pago'}`} value={-w.dasDueCents} />
        <Line label="Contas da PJ a pagar no mês" value={-w.pendingCents} />
        <Line label={`Colchão: ${w.cushionMonths} × ${money(w.fixedMonthlyCents)} de custo fixo`} value={-w.cushionCents} />
        <Line label="Retirada possível" value={w.withdrawableCents} total />
      </dl>
      {w.withdrawnThisMonthCents > 0 && <p className="company-foot">Você já retirou {money(w.withdrawnThisMonthCents)} este mês; o caixa acima é depois disso.</p>}
    </Slab>
  )
}

function Line({ label, value, total }: { label: string; value: number; total?: boolean }) {
  return (
    <div className={`company-line${total ? ' company-line--total' : ''}`}>
      <dt>{label}</dt>
      {/* `|| 0` tira o −0 (DAS e custos zerados chegam como −0 e virariam "-R$ 0,00"). */}
      <dd className="numeral">{value < 0 ? `− ${money(-value)}` : money(value || 0)}</dd>
    </div>
  )
}

function CeilingBody({ data }: { data: CompanyOverview }) {
  const c = data.ceiling
  const year = Number(data.period.slice(0, 4))
  const monthsSoFar = Number(data.period.slice(5, 7))
  const room = Math.max(0, c.limitCents - c.yearRevenueCents)
  const nextYear = c.paceCents * 12
  return (
    <div className="stack">
      <div className="row row--between" style={{ alignItems: 'baseline', flexWrap: 'wrap', gap: 'var(--sp-2)' }}>
        <Money cents={c.yearRevenueCents} className="ac-money-lg" />
        <span className="field__hint">
          de {money(c.limitCents)} · {bps(c.usedBps, 0)}
        </span>
      </div>
      <Meter label="Uso do teto de faturamento" usedBps={c.usedBps} paceBps={c.projectedShareBps} state={CEILING_STATE[c.state]} />
      <p className="plan-evidence">
        {c.paceCents > 0
          ? `No ritmo dos últimos 3 meses (${money(c.paceCents)} por mês), o ano fecha em ${money(c.projectedYearCents)}, ${bps(c.projectedShareBps, 0)} do teto.`
          : 'Sem faturamento nos últimos 3 meses para projetar o ano.'}
        {c.reachesInPeriod && ` Nesse ritmo o teto seria alcançado em ${periodLong(c.reachesInPeriod)}.`}
      </p>
      <CeilingRecommendation data={data} />
      <div className="ac-block">
        <p className="ac-eyebrow">Folga até o teto</p>
        <div className="ac-kv">
          <span>Ainda cabe em {year}</span>
          <span className="pos">{money(room)}</span>
        </div>
        {c.paceCents > 0 && (
          <>
            <div className="ac-meter">
              <div className="ac-kv">
                <span>{year + 1} no mesmo ritmo</span>
                <span>
                  {money(nextYear)} · {bps(Math.round((nextYear / c.limitCents) * 10_000), 0)}
                </span>
              </div>
              <div className={`ac-meter__track ${nextYear > c.limitCents ? 'ac-meter__track--debt' : 'ac-meter__track--warn'}`}>
                <span style={{ width: `${Math.min(100, (nextYear / c.limitCents) * 100)}%` }} />
              </div>
            </div>
            <span className="ov-meta">Conta: {money(c.paceCents)} por mês × 12.</span>
          </>
        )}
      </div>
      {monthsSoFar > 0 && c.yearRevenueCents > 0 && (
        <div className="ac-block">
          <p className="ac-eyebrow">Média de {year}</p>
          <div className="ac-kv">
            <span>
              Por mês
              <small>
                {money(c.yearRevenueCents)} ÷ {monthsSoFar}
              </small>
            </span>
            <span>{money(Math.round(c.yearRevenueCents / monthsSoFar))}</span>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * O que fazer com o teto (`decisions/0047`: o app recomenda, não só mostra).
 * A conta mora em `ceilingProjection` (_shared/core/company.ts, `advice`);
 * aqui só a redação. Regra legal do desenquadramento em `MEI_TOLERANCE_BPS`.
 */
function CeilingRecommendation({ data }: { data: CompanyOverview }) {
  const c = data.ceiling
  // `?` : uma Edge Function ainda não publicada com `advice` não derruba a tela.
  const a = c.advice as CompanyOverview['ceiling']['advice'] | undefined
  if (!a || a.kind === 'none') return null
  const next = a.monthsLeft > 0 ? periodLong(shiftPeriod(data.period, 1)).replace(/ de \d{4}$/, '') : null
  // "fature no máximo R$X por mês de dezembro a dezembro" lê mal: com um mês só, nomeia o mês.
  const span = next === null ? null : a.monthsLeft === 1 ? `em ${next}` : `por mês de ${next} a dezembro`
  const fitLine =
    span === null
      ? `Até 31 de dezembro ainda cabem ${money(a.roomCents)} no teto.`
      : a.monthsLeft === 1
        ? `Para caber no teto, fature no máximo ${money(a.roomCents)} ${span}.`
        : `Para caber no teto, fature no máximo ${money(a.monthlyRoomCents ?? 0)} ${span} (${money(a.roomCents)} no total).`
  const tolerance = money(a.toleranceLimitCents)
  const communicate = 'Comunique o desenquadramento no Portal do Simples Nacional até o último dia útil do mês seguinte ao excesso.'

  const content: { variant: 'warning' | 'critical'; title: string; lines: string[] } =
    a.kind === 'retroactive'
      ? {
          variant: 'critical',
          title: 'Passou de 20% acima do teto',
          lines: [
            `O faturado do ano já passou de ${tolerance} (teto + 20%). Isso desenquadra o MEI retroativamente a 1º de janeiro: o ano inteiro passa a pagar os tributos de ME.`,
            `Procure um contador agora para migrar para ME no Simples Nacional e calcular a diferença. ${communicate}`,
          ],
        }
      : a.kind === 'exceeded'
        ? {
            variant: 'critical',
            title: 'Passou do teto do MEI',
            lines: [
              `Você já faturou ${money(c.yearRevenueCents - c.limitCents)} acima do teto. Até ${tolerance} no ano (teto + 20%), o desenquadramento vale a partir de janeiro do ano que vem e o excesso paga DAS complementar.`,
              `Segure o faturamento: ainda cabem ${money(a.toleranceRoomCents)} até dezembro sem cair no desenquadramento retroativo a janeiro. ${communicate} Planeje a migração para ME no Simples Nacional com um contador.`,
            ],
          }
        : a.kind === 'projected_retroactive'
          ? {
              variant: 'critical',
              title: 'No ritmo, o ano passa de 20% acima do teto',
              lines: [
                fitLine,
                `Se o ritmo de ${money(c.paceCents)} por mês continuar, passar de ${tolerance} desenquadra o MEI retroativamente a 1º de janeiro. Se não dá para segurar, considere migrar para ME no Simples Nacional antes disso, com um contador.`,
              ],
            }
          : a.kind === 'projected_over'
            ? {
                variant: 'warning',
                title: 'No ritmo, o ano passa do teto',
                lines: [
                  fitLine,
                  `Passando em até 20% (${tolerance} no ano), o desenquadramento vale a partir de janeiro e o excesso paga DAS complementar; acima disso é retroativo a janeiro. Se o faturamento vai seguir crescendo, planeje migrar para ME no Simples Nacional.`,
                ],
              }
            : {
                variant: 'warning',
                title: 'Perto do teto',
                lines: [`${fitLine} Acompanhe mês a mês: passar do teto desenquadra o MEI.`],
              }

  return (
    <Alert variant={content.variant}>
      <Icon name="alert" size={16} />
      <AlertTitle>{content.title}</AlertTitle>
      <AlertDescription>
        {content.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </AlertDescription>
    </Alert>
  )
}

function CascadeList({ data }: { data: CompanyOverview }) {
  const navigate = useNavigate()
  const range = useRange()
  const c = data.cascade
  const open = () => {
    const { from, to } = periodBounds(data.period)
    range.setCustom(from, to)
    range.setAccountId(data.pjAccount!.id)
    navigate('/lancamentos')
  }
  return (
    <div className="stack">
      <dl className="company-lines">
        <Line label="Faturamento" value={c.revenueCents} />
        <Line label={data.dasPending && c.dasCents === 0 ? `DAS (não apareceu no extrato; previsto ${money(data.dasMonthlyCents)})` : 'DAS'} value={-c.dasCents} />
        <Line label="Custos da empresa" value={-c.costsCents} />
        <Line label="Lucro do mês" value={c.profitCents} total />
        <Line label="Retiradas para a pessoa física" value={-c.withdrawalsCents} />
        <Line label="Ficou na empresa" value={c.keptCents} total />
      </dl>
      <div>
        <Button size="sm" variant="quiet" icon="arrowRight" onClick={open}>
          Ver os lançamentos da PJ no mês
        </Button>
      </div>
    </div>
  )
}

function CoverageBody({ data }: { data: CompanyOverview }) {
  const c = data.coverage
  const month = periodLong(data.period).replace(/ de \d{4}$/, '')
  const top = Math.max(c.withdrawalsCents, c.personalSpentCents, c.livingCostCents)
  const missing = c.personalSpentCents - c.withdrawalsCents
  const bars = [
    { label: 'Retiradas do mês', cents: c.withdrawalsCents, tone: 'ac-meter__track--good' },
    { label: 'Gasto pessoal do mês', cents: c.personalSpentCents, tone: 'ac-meter__track--debt' },
    ...(c.livingCostCents > 0 ? [{ label: 'Custo de vida típico', cents: c.livingCostCents, tone: 'ac-meter__track--muted' }] : []),
  ]
  return (
    <div className="stack">
      <span className="ac-big-number">{c.coverageBps === null ? '-' : bps(c.coverageBps, 0)}</span>
      <p className="plan-evidence">
        {c.coverageBps === null
          ? 'Sem gastos pessoais registrados no mês para comparar.'
          : `As retiradas de ${money(c.withdrawalsCents)} ${c.coverageBps >= 10_000 ? 'cobriram' : 'cobriram só parte de'} os ${money(c.personalSpentCents)} de gastos pessoais do mês.`}
        {c.livingCostCents > 0 && ` O custo de vida típico (o da reserva) é ${money(c.livingCostCents)} por mês.`}
      </p>
      {top > 0 && (
        <div className="ac-block">
          <p className="ac-eyebrow">Comparando</p>
          {bars.map((bar) => (
            <div key={bar.label} className="ac-meter">
              <div className="ac-kv">
                <span>{bar.label}</span>
                <span>{money(bar.cents)}</span>
              </div>
              <div className={`ac-meter__track ${bar.tone}`}>
                <span style={{ width: `${(bar.cents / top) * 100}%` }} />
              </div>
            </div>
          ))}
          {missing > 0 && c.coverageBps !== null && (
            <p className="ac-note">
              Faltaram {money(missing)} para cobrir o gasto de {month}.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
