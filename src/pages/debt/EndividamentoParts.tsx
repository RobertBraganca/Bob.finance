import type { ReactNode } from 'react'
import { bps, date as fmtDate, money } from '../../lib/format'
import { Assumptions, Button, Card, Money, Pill, Slab, type AssumptionBag, type PillTone } from '../../components/ui'
import { ExitCalendarChart } from '../../components/charts/DebtCharts'
import type { DebtV2 } from './DebtV2'

/* ==================================================================
   Peças do Endividamento no layout da Etapa 5 (Figma "Redesign · Etapa 5
   (Investir e dívidas)" em 1440 e "Etapa 9" em 390). Todo número vem de
   `/debts` e `/debts/overview-v2`.
   ================================================================== */

const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)']

export function IvBar({ usedBps, color, label }: { usedBps: number; color: string; label: string }) {
  return (
    <span className="iv-bar" role="img" aria-label={label}>
      <span style={{ width: `${Math.max(0, Math.min(100, usedBps / 100))}%`, background: color }} />
    </span>
  )
}

/** Card de número da linha de KPIs (os quatro com a altura do maior). */
export function IvKpi({
  label,
  value,
  bar,
  meta,
  foot,
  assumptions,
}: {
  label: string
  value: ReactNode
  bar?: ReactNode
  meta?: ReactNode
  foot?: ReactNode
  assumptions?: AssumptionBag | null
}) {
  return (
    <section className="card pl-kpi iv-kpi">
      <span className="card__title-row">
        <span className="pl-kpi__label">{label}</span>
        {assumptions && <Assumptions data={assumptions} compact />}
      </span>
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

/** Faixas da renda comprometida, as mesmas do ⓘ do card. */
function commitmentBand(shareBps: number): { label: string; tone: PillTone; color: string } {
  if (shareBps <= 2000) return { label: 'saudável', tone: 'good', color: 'var(--status-good)' }
  if (shareBps <= 3600) return { label: 'atenção', tone: 'warning', color: 'var(--status-warning)' }
  if (shareBps <= 5000) return { label: 'comprometido', tone: 'warning', color: 'var(--status-serious)' }
  return { label: 'crítico', tone: 'critical', color: 'var(--status-critical)' }
}

/* ---- Linha de números ---------------------------------------------- */
export function DebtKpis({ v2 }: { v2: DebtV2 }) {
  const share = v2.commitment.shareBps
  const band = share === null ? null : commitmentBand(share)
  const cardsShare = v2.total.cents > 0 ? Math.round((v2.total.cardsUsedCents / v2.total.cents) * 10_000) : null
  return (
    <div className="ac-row ac-row--four ac-row--stats">
      <Slab accent className="pl-kpi pl-kpi--hero iv-hero" title="Quanto você deve hoje" assumptions={{ total: v2.assumptions.total ?? '' }}>
        <span className="pl-kpi__value">
          <Money cents={v2.total.cents} size="hero" />
        </span>
        <span className="pl-kpi__meta">
          {v2.total.cents > 0 && cardsShare !== null && (
            <Pill>{v2.total.debtsCents === 0 ? 'tudo em cartões' : `${bps(cardsShare, 0)} em cartões`}</Pill>
          )}
          <span className="pl-kpi__foot">dívidas e acordos: {money(v2.total.debtsCents)}</span>
        </span>
      </Slab>
      <IvKpi
        label="Renda comprometida"
        assumptions={{
          formula: v2.assumptions.comprometimento ?? '',
          faixas: 'Saudável até 20%; Atenção até 36%; Comprometido até 50%; Crítico acima de 50%',
          cartoes: 'cartões medidos à mão não entram: sem a fatura do banco, o app não sabe quanto vence no mês',
        }}
        value={share === null ? <span className="pl-kpi__none">sem renda</span> : <span className="pl-kpi__index">{bps(share, 1)}</span>}
        bar={band && share !== null && <IvBar usedBps={share} color={band.color} label={`${bps(share, 1)} da renda típica`} />}
        meta={band && <Pill tone={band.tone}>{band.label}</Pill>}
        foot={
          v2.income.typicalCents > 0
            ? `${money(v2.commitment.debtCents + v2.commitment.cardCents)} de parcelas e faturas sobre ${money(v2.income.typicalCents)} de renda típica`
            : 'sem receita nas contas pessoais nos últimos 6 meses'
        }
      />
      <IvKpi
        label="Juros deste mês"
        assumptions={{ jurosDoMes: v2.assumptions.jurosDoMes ?? '' }}
        value={<Money cents={v2.cost.monthCents} size="hero" />}
        foot="encargos das últimas faturas e juros das parcelas"
      />
      <IvKpi
        label="Juros em 12 meses"
        assumptions={{ ultimos12Meses: v2.assumptions.juros12m ?? '' }}
        value={<Money cents={v2.cost.last12mCents} size="hero" />}
        foot="cartões e dívidas, inclusive as já encerradas"
      />
    </div>
  )
}

/** Mesma ordem de cor do calendário: só as origens que têm valor em algum mês. */
function sourceColors(v2: DebtV2): Map<string, string> {
  const sources = [...v2.debts.map((d) => `debt:${d.id}`), ...v2.cards.map((c) => `card:${c.id}`)]
  const used = sources.filter((key) => v2.calendar.some((m) => (m.bySource[key] ?? 0) > 0))
  return new Map(used.map((key, i) => [key, SERIES[i % SERIES.length]!]))
}

/* ---- O que sai nos próximos 6 meses -------------------------------- */
export function ExitCalendar({ v2 }: { v2: DebtV2 }) {
  const sources = [
    ...v2.debts.map((d) => ({ key: `debt:${d.id}`, label: d.name, kind: 'debt' as const })),
    ...v2.cards.map((c) => ({ key: `card:${c.id}`, label: c.name, kind: 'card' as const })),
  ]
  const manual = v2.cards.filter((c) => c.source === 'manual')
  return (
    <Card
      className="iv-card"
      title="O que sai nos próximos 6 meses"
      subtitle="Parcelas das dívidas e faturas dos cartões, mês a mês"
      assumptions={{ calendario: v2.assumptions.calendario ?? '', renda: `renda típica pessoal de ${money(v2.income.typicalCents)}` }}
    >
      <ExitCalendarChart months={v2.calendar} sources={sources} incomeCents={v2.income.typicalCents} />
      {manual.length > 0 && (
        <p className="iv-meta iv-foot-note">
          {manual.map((c) => c.name).join(', ')} {manual.length === 1 ? 'está medido' : 'estão medidos'} à mão: a fatura e as parcelas futuras não entram no
          calendário. Ligue em Ajustes, Open Finance, para entrarem.
        </p>
      )}
    </Card>
  )
}

/* ---- Limite usado nos cartões --------------------------------------- */
export function CardLimitsCard({ v2 }: { v2: DebtV2 }) {
  const colors = sourceColors(v2)
  const over = v2.cards.filter((c) => c.usedBps >= 8000).length
  return (
    <Card className="iv-card" title="Limite usado nos cartões" subtitle={over > 0 ? `${over === v2.cards.length ? 'Todos' : over} acima de 80% do limite` : 'Nenhum acima de 80% do limite'}>
      <ul className="iv-limits">
        {v2.cards.map((c) => {
          const color = c.usedBps >= 9_500 ? 'var(--status-critical)' : c.usedBps >= 8_000 ? 'var(--status-warning)' : 'var(--ink-1)'
          return (
            <li key={c.id}>
              <span className="iv-limits__head">
                <span className="iv-dot" style={{ background: colors.get(`card:${c.id}`) ?? 'var(--ink-4)' }} />
                <strong className="truncate">{c.name}</strong>
                <span className="iv-limits__value">
                  {money(c.usedCents)} · {bps(c.usedBps, 0)}
                </span>
              </span>
              <IvBar usedBps={c.usedBps} color={color} label={`${bps(c.usedBps, 0)} do limite de ${c.name}`} />
              <span className="iv-meta">
                {c.openBillCents !== null ? `fatura aberta ${money(c.openBillCents)} · ` : ''}vence {fmtDate(c.dueOn)}
                {c.source === 'manual' && ' · medido à mão'}
              </span>
              {c.linkedDebts.length > 0 && (
                <span className="iv-meta">
                  usado no banco {money(c.grossUsedCents)}, menos {c.linkedDebts.map((d) => `${d.name} (${money(d.balanceCents)})`).join(', ')}, que já conta como dívida
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

/* ---- Quanto o crédito custa: deste mês × últimos 12 meses ---------- */
export function CreditCost({ v2 }: { v2: DebtV2 }) {
  const cardCharges = v2.cards.filter((c) => c.lastChargesCents > 0)
  return (
    <Card
      className="iv-card"
      title="Quanto o crédito custa"
      subtitle="Juros e encargos em reais"
      assumptions={{ jurosDoMes: v2.assumptions.jurosDoMes ?? '', ultimos12Meses: v2.assumptions.juros12m ?? '' }}
    >
      <div className="iv-cost">
        <div className="iv-cost__col">
          <p className="ac-eyebrow">Deste mês · {money(v2.cost.monthCents)}</p>
          <ul className="iv-lines">
            {v2.debts.map((d) => (
              <li key={d.id}>
                <span className="iv-stack iv-stack--tight">
                  <span>{d.name} · juros da parcela</span>
                  <span className="iv-meta">
                    parcela de {money(d.paymentCents)}, {money(d.principalThisMonthCents)} abatem o saldo
                  </span>
                </span>
                <strong className="iv-neg">{money(d.interestThisMonthCents)}</strong>
              </li>
            ))}
            {cardCharges.map((c) => (
              <li key={c.id}>
                <span>{c.name} · encargos da fatura</span>
                <strong className="iv-neg">{money(c.lastChargesCents)}</strong>
              </li>
            ))}
            {v2.debts.length === 0 && cardCharges.length === 0 && (
              <li>
                <span className="iv-meta">Nenhum juro ou encargo neste mês.</span>
              </li>
            )}
          </ul>
        </div>
        <div className="iv-cost__col">
          <p className="ac-eyebrow">Últimos 12 meses · {money(v2.cost.last12mCents)}</p>
          <ul className="iv-lines">
            {v2.cost.last12m.map((i) => (
              <li key={i.key}>
                <span>
                  {i.label}
                  {i.estimated && <span className="iv-meta"> (estimado)</span>}
                </span>
                <strong>{money(i.cents)}</strong>
              </li>
            ))}
            {v2.cost.last12m.length === 0 && (
              <li>
                <span className="iv-meta">Nenhum juro pago nos últimos 12 meses.</span>
              </li>
            )}
          </ul>
        </div>
      </div>
    </Card>
  )
}

/* ---- Dívidas ativas: convite quando não há nenhuma ----------------- */
export function NoActiveDebtCard({ onNew }: { onNew: () => void }) {
  return (
    <Card className="iv-card" title="Dívidas ativas" actions={<Pill tone="good">nenhuma</Pill>}>
      <div className="iv-stack">
        <p className="iv-note">
          Cadastre uma dívida com saldo, taxa e pagamento mensal para ver quando ela acaba, quanto de juros ainda vai pagar e o que muda com um aporte
          extra.
        </p>
        <span>
          <Button variant="primary" size="sm" icon="plus" onClick={onNew}>
            Cadastrar dívida
          </Button>
        </span>
        <div className="ac-block">
          <p className="ac-eyebrow">O que você vai ver</p>
          <ul className="iv-lines">
            {[
              ['Quando acaba', 'mês da última parcela'],
              ['Juros que ainda vai pagar', 'até o fim da dívida'],
              ['Efeito de um aporte extra', 'meses e juros a menos'],
            ].map(([title, meta]) => (
              <li key={title}>
                <span className="iv-stack iv-stack--tight">
                  <span>{title}</span>
                  <span className="iv-meta">{meta}</span>
                </span>
                <span className="iv-meta" aria-hidden="true">
                  -
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Card>
  )
}

/** Parcelas como bolinhas ("●●● 3/3"); acima de 8, só o número. */
export function InstallmentDots({ paid, total }: { paid: number; total: number | null }) {
  if (total === null) return <span className="iv-meta">{paid > 0 ? `${paid} pagas` : '-'}</span>
  const dots = total <= 8 ? Array.from({ length: total }, (_, i) => i < paid) : null
  return (
    <span className="iv-dots" aria-label={`${paid} de ${total} parcelas`}>
      {dots && (
        <span aria-hidden="true">
          {dots.map((filled, i) => (
            <i key={i} className={filled ? 'is-on' : undefined} />
          ))}
        </span>
      )}
      <span className="iv-meta" aria-hidden="true">
        {paid}/{total}
      </span>
    </span>
  )
}

export function SectionCount({ count, one, many, tone = 'warning' }: { count: number; one: string; many: string; tone?: PillTone }) {
  return (
    <Pill tone={tone} icon={tone === 'warning' ? 'alert' : undefined}>
      {count} {count === 1 ? one : many}
    </Pill>
  )
}

