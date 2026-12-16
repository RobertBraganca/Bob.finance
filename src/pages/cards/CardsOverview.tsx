import type { ReactNode } from 'react'
import { bps, date as fmtDate, money } from '../../lib/format'
import { tintsFor } from '../../lib/bankColors'
import { Card, Money, Pill, Slab } from '../../components/ui'
import { IvBar, IvKpi } from '../debt/EndividamentoParts'
import type { CardRow } from '../CreditCards'

/** "25/12" */
const dayMonth = (iso: string) => fmtDate(iso).slice(0, 5)

/** "a, b e c" */
function joinPt(items: string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`
}

function usageTone(usedBps: number): 'critical' | 'warning' | 'neutral' {
  if (usedBps >= 9_000) return 'critical'
  if (usedBps >= 7_000) return 'warning'
  return 'neutral'
}

/** Faturas que o banco já informou (só cartões ligados ao Meu Pluggy têm). */
function openBills(cards: CardRow[]) {
  return cards
    .filter((c) => c.openBillCents !== null && c.openBillCents > 0)
    .map((c) => ({ card: c, cents: c.openBillCents! }))
    .sort((a, b) => b.cents - a.cents)
}

/**
 * Linha de números (Figma, Etapa 7 › Cartões): disponível no card escuro,
 * limite total, usado com barra e faturas abertas. No celular fica só o card
 * escuro, com o usado e o limite numa linha embaixo da barra.
 */
export function CardKpis({ cards, mobile }: { cards: CardRow[]; mobile: boolean }) {
  const limit = cards.reduce((s, c) => s + c.creditLimitCents, 0)
  const available = cards.reduce((s, c) => s + c.availableLimitCents, 0)
  const used = cards.reduce((s, c) => s + c.usedCents, 0)
  const usedBps = limit > 0 ? Math.round((used / limit) * 10_000) : 0
  const availableBps = limit > 0 ? Math.round((available / limit) * 10_000) : 0
  const bills = openBills(cards)
  const billsTotal = bills.reduce((s, b) => s + b.cents, 0)
  const dueDates = [...new Set(bills.map((b) => b.card.nextDueOn))].sort().map(dayMonth)
  const allFromBank = cards.every((c) => c.source === 'pluggy')

  const hero = (
    <Slab accent className="pl-kpi pl-kpi--hero iv-hero" title={cards.length === 1 ? 'Limite disponível' : `Disponível nos ${cards.length} cartões`}>
      <span className="pl-kpi__value">
        <Money cents={available} size="hero" />
      </span>
      {mobile ? (
        <span className="pl-kpi__meta cf-card-hero-usage">
          <IvBar usedBps={usedBps} color="var(--brand)" label={`${bps(usedBps, 0)} do limite usado`} />
          <span className="pl-kpi__foot">
            <span>
              Usado {money(used)} · {bps(usedBps, 0)}
            </span>
            <span>Limite {money(limit)}</span>
          </span>
        </span>
      ) : (
        <span className="pl-kpi__meta">
          {limit > 0 && <Pill>{bps(availableBps, 0)} do limite</Pill>}
          <span className="pl-kpi__foot">{allFromBank ? 'somando o que cada banco informou' : 'somando a última leitura de cada cartão'}</span>
        </span>
      )}
    </Slab>
  )

  if (mobile) return hero

  return (
    <div className="ac-row ac-row--four ac-row--stats">
      {hero}
      <IvKpi
        label="Limite total"
        value={<Money cents={limit} size="hero" />}
        foot={cards.length === 1 ? 'em 1 cartão' : `nos ${cards.length} cartões`}
      />
      <IvKpi
        label="Usado"
        value={<Money cents={used} size="hero" />}
        bar={<IvBar usedBps={usedBps} color="var(--brand)" label={`${bps(usedBps, 0)} do limite usado`} />}
        meta={<Pill tone={usageTone(usedBps)}>{bps(usedBps, 0)} do limite</Pill>}
      />
      <IvKpi
        label="Faturas abertas"
        value={bills.length > 0 ? <Money cents={billsTotal} size="hero" /> : <span className="pl-kpi__none">sem fatura</span>}
        foot={bills.length > 0 ? `${dueDates.length === 1 ? 'vence em' : 'vencem em'} ${joinPt(dueDates)}` : 'o banco ainda não informou nenhuma fatura'}
      />
    </div>
  )
}

/** "Próxima fatura" sob a pilha: a do cartão da frente. */
export function NextBill({ card }: { card: CardRow }) {
  return (
    <div className="cf-next-bill">
      <span className="cf-next-bill__text">
        <strong>Próxima fatura</strong>
        <span>
          {card.name} · fecha {dayMonth(card.nextClosingOn)} · vence {dayMonth(card.nextDueOn)}
        </span>
      </span>
      {card.openBillCents !== null ? <Money cents={card.openBillCents} /> : <span className="iv-meta">o banco não informa</span>}
    </div>
  )
}

/** Dia de começar a comprar: o dia seguinte ao fechamento. */
const buyFrom = (closingDay: number) => (closingDay >= 31 ? 1 : closingDay + 1)

/**
 * Calendário do mês (Figma, Etapa 7): onde cada fatura fecha (F) e vence (V)
 * numa régua de 1 a 31, com a melhor janela para comprar (do fechamento ao
 * fim do mês) e as faturas abertas embaixo. No celular vira a lista
 * "Quando comprar".
 */
export function CardCalendar({ cards, mobile }: { cards: CardRow[]; mobile: boolean }) {
  const tints = tintsFor(cards)
  const monthName = new Date().toLocaleDateString('pt-BR', { month: 'long' })
  const pos = (day: number) => `${((Math.min(31, Math.max(1, day)) - 1) / 30) * 100}%`
  const bills = openBills(cards)
  const max = bills[0]?.cents ?? 0
  const dueMonths = [...new Set(bills.map((b) => b.card.nextDueOn.slice(0, 7)))]
  const billsTitle =
    dueMonths.length === 1
      ? `Faturas de ${new Date(`${dueMonths[0]}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long' })}`
      : 'Faturas abertas'

  const buy = (card: CardRow): ReactNode => (
    <span className="cf-cal__buy">
      compre a partir do
      <strong>dia {buyFrom(card.closingDay)}</strong>
    </span>
  )

  if (mobile) {
    return (
      <Card title="Quando comprar" subtitle="Comprar logo depois do fechamento dá o maior prazo para pagar.">
        <ul className="cf-cal-list">
          {cards.map((card) => (
            <li key={card.id}>
              <span className="iv-dot" style={{ background: tints.get(card.id)?.bg }} />
              <span className="cf-cal-list__name">
                <strong>{card.name}</strong>
                <span>
                  fecha {card.closingDay} · vence {card.dueDay}
                </span>
              </span>
              {buy(card)}
            </li>
          ))}
        </ul>
      </Card>
    )
  }

  return (
    <Card title={`Calendário de ${monthName}`} subtitle="Quando cada fatura fecha e vence. Comprar logo depois do fechamento dá o maior prazo para pagar.">
      <div className="cf-cal">
        <div className="cf-cal__row cf-cal__axis" aria-hidden="true">
          <span />
          <span className="cf-cal__track">
            {[1, 10, 20, 31].map((d) => (
              <span key={d} style={{ left: pos(d) }}>
                {d}
              </span>
            ))}
          </span>
          <span />
        </div>
        <ul className="cf-cal__rows">
          {cards.map((card) => (
            <li key={card.id} className="cf-cal__row">
              <span className="cf-cal__name">
                <span className="iv-dot" style={{ background: tints.get(card.id)?.bg }} />
                {card.name}
              </span>
              <span
                className="cf-cal__track"
                role="img"
                aria-label={`${card.name}: fecha dia ${card.closingDay}, vence dia ${card.dueDay}`}
              >
                <span className="cf-cal__line" />
                <span className="cf-cal__window" style={{ left: pos(card.closingDay), right: 0 }} />
                <span className="cf-cal__mark" style={{ left: pos(card.closingDay) }}>
                  F {card.closingDay}
                </span>
                <span className="cf-cal__mark cf-cal__mark--due" style={{ left: pos(card.dueDay) }}>
                  V {card.dueDay}
                </span>
              </span>
              {buy(card)}
            </li>
          ))}
        </ul>
        <div className="cf-cal__legend" aria-hidden="true">
          <span>
            <i className="cf-cal__key" /> F fechamento
          </span>
          <span>
            <i className="cf-cal__key cf-cal__key--due" /> V vencimento
          </span>
          <span>
            <i className="cf-cal__key cf-cal__key--window" /> melhor janela para comprar
          </span>
        </div>
        {bills.length > 0 && (
          <div className="ac-block">
            <p className="ac-eyebrow">
              {billsTitle} · {money(bills.reduce((s, b) => s + b.cents, 0))}
            </p>
            <ul className="cf-bills">
              {bills.map(({ card, cents }) => (
                <li key={card.id}>
                  <span className="cf-bills__head">
                    <span>{card.name}</span>
                    <strong>
                      {money(cents)} · {dayMonth(card.nextDueOn)}
                    </strong>
                  </span>
                  <IvBar usedBps={max > 0 ? Math.round((cents / max) * 10_000) : 0} color={tints.get(card.id)?.bg ?? 'var(--ink-3)'} label={`${card.name}: ${money(cents)}`} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  )
}
