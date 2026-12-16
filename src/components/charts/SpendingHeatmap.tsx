import { useState } from 'react'
import { money, moneyCompactPlain } from '../../lib/format'
import type { Surface } from '../../lib/chartTheme'
import { EmptyState, Money, Pill } from '../ui'

export type HeatmapDay = { day: string; expenseCents: number; transactionCount: number }

// Abreviação de 3 letras (ajuste de 25/09/2026): mais legível que "D S T Q Q S S".
const WEEKDAY_LABELS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB']
const WEEKDAY_LONG = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

/**
 * Faixas fixas em reais, não proporcionais ao maior dia (redesign v5.1): a
 * legenda diz "R$ 0 … R$ 1 mil+", e a mesma cor quer dizer o mesmo valor em
 * qualquer mês. A cor é o vermelho de saída em opacidades crescentes.
 */
const BANDS_CENTS = [1, 10_000, 25_000, 50_000, 100_000]
const levelOf = (cents: number) => (cents <= 0 ? 0 : BANDS_CENTS.filter((b) => cents >= b).length)

const cellAmount = (cents: number) => (cents >= 100_000 ? moneyCompactPlain(cents) : String(Math.round(cents / 100)))
const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay()
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

/**
 * Gasto por dia do mês (item 8 do backlog de 07/09/2026, redesenhado no
 * redesign v5.1): total do mês, força de cada dia da semana, calendário em
 * faixas de vermelho, o dia em foco num bloco escuro e três números. Mesmo
 * dado de `analytics.ts#dailySeries`, nenhum endpoint novo.
 */
export function SpendingHeatmap({ days }: { days: HeatmapDay[]; surface?: Surface }) {
  const [hovered, setHovered] = useState<HeatmapDay | null>(null)
  // Toque fixa o detalhe (no celular não há hover); clicar de novo desmarca.
  const [selected, setSelected] = useState<HeatmapDay | null>(null)

  const confirmedDays = days.filter((d) => d.transactionCount > 0)
  if (confirmedDays.length === 0) {
    return (
      <EmptyState
        icon="calendar"
        title="Sem gasto confirmado ainda"
        body="O calendário aparece aqui assim que houver pelo menos uma saída confirmada no mês."
      />
    )
  }

  const totalCents = confirmedDays.reduce((sum, d) => sum + d.expenseCents, 0)
  const busiestDay = days.reduce((max, d) => (d.expenseCents > max.expenseCents ? d : max), days[0]!)
  const noSpendDays = days.length - confirmedDays.length
  const avgPerActiveDayCents = Math.round(totalCents / confirmedDays.length)
  const shown = hovered ?? selected ?? busiestDay

  // Força de cada dia da semana: soma do mês, para as barrinhas do cabeçalho.
  const byWeekday = Array.from({ length: 7 }, () => 0)
  for (const d of confirmedDays) byWeekday[weekdayOf(d.day)]! += d.expenseCents
  const maxWeekday = Math.max(...byWeekday)
  const topWeekdays = new Set(
    byWeekday
      .map((cents, i) => ({ cents, i }))
      .filter((w) => w.cents > 0)
      .sort((a, b) => b.cents - a.cents)
      .slice(0, 3)
      .map((w) => w.i),
  )
  const weekendCents = byWeekday[5]! + byWeekday[6]! + byWeekday[0]!
  const weekendBps = totalCents > 0 ? Math.round((weekendCents / totalCents) * 10_000) : 0

  const firstWeekday = weekdayOf(days[0]!.day)
  const cells: Array<HeatmapDay | null> = [...Array.from({ length: firstWeekday }, () => null), ...days]
  const toggle = (cell: HeatmapDay) => setSelected((current) => (current?.day === cell.day ? null : cell))

  const shownShareBps = totalCents > 0 ? Math.round((shown.expenseCents / totalCents) * 10_000) : 0
  const shownTimesAvg = avgPerActiveDayCents > 0 ? shown.expenseCents / avgPerActiveDayCents : 0

  return (
    <div className="heat">
      <div className="heat__top">
        <Money cents={totalCents} size="kpi" />
        {weekendBps > 0 && <Pill tone="warning">{Math.round(weekendBps / 100)}% de sexta a domingo</Pill>}
      </div>

      <div className="heat__grid" role="group" aria-label="Gasto por dia do mês">
        {WEEKDAY_LABELS.map((label, i) => {
          const strong = topWeekdays.has(i)
          const h = maxWeekday > 0 ? Math.max(4, Math.round((byWeekday[i]! / maxWeekday) * 22)) : 4
          return (
            <div key={label} className={`heat__wd${strong ? ' heat__wd--strong' : ''}`}>
              <span className="heat__wd-bar" style={{ height: h }} aria-hidden="true" />
              <span>{label}</span>
            </div>
          )
        })}
        {cells.map((cell, i) => {
          if (cell === null) return <div key={`blank-${i}`} />
          const hasSpend = cell.transactionCount > 0
          const level = hasSpend ? levelOf(cell.expenseCents) : 0
          const isShown = shown.day === cell.day
          return (
            <div
              key={cell.day}
              className={`heat__cell heat__cell--${level}${isShown && hasSpend ? ' heat__cell--on' : ''}`}
              role={hasSpend ? 'button' : undefined}
              tabIndex={hasSpend ? 0 : undefined}
              aria-pressed={hasSpend ? selected?.day === cell.day : undefined}
              aria-label={hasSpend ? `${ddmm(cell.day)}: ${money(cell.expenseCents)} de gasto` : undefined}
              title={hasSpend ? `${ddmm(cell.day)}: ${money(cell.expenseCents)}` : undefined}
              onMouseEnter={() => hasSpend && setHovered(cell)}
              onMouseLeave={() => setHovered((current) => (current?.day === cell.day ? null : current))}
              onClick={() => hasSpend && toggle(cell)}
              onKeyDown={(e) => {
                if (!hasSpend) return
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  toggle(cell)
                }
              }}
            >
              <span className="heat__day">{Number(cell.day.slice(-2))}</span>
              {hasSpend && <span className="heat__amount tabular">{cellAmount(cell.expenseCents)}</span>}
            </div>
          )
        })}
      </div>

      {/* Sempre montado, com altura fixa: trocar de dia só troca o conteúdo (bug de 07/09/2026). */}
      <div className="heat__focus" aria-live="polite">
        <span className="heat__focus-day">
          {WEEKDAY_LONG[weekdayOf(shown.day)]}, {ddmm(shown.day)}
        </span>
        <Money cents={shown.expenseCents} size="kpi" />
        <span className="heat__focus-meta">
          {Math.round(shownShareBps / 100)}% do gasto do mês
          {shownTimesAvg > 0 && ` · ${shownTimesAvg.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}× a média por dia`}
        </span>
      </div>

      <dl className="heat__stats">
        <div>
          <dt>Média por dia</dt>
          <dd className="tabular">{money(avgPerActiveDayCents)}</dd>
        </div>
        <div>
          <dt>Maior dia</dt>
          <dd className="tabular">{ddmm(busiestDay.day)}</dd>
        </div>
        <div>
          <dt>Dias sem saída</dt>
          <dd className="tabular">
            {noSpendDays} de {days.length}
          </dd>
        </div>
      </dl>

      <div className="heat__legend" aria-hidden="true">
        <span>R$ 0</span>
        {[0, 1, 2, 3, 4, 5].map((level) => (
          <span key={level} className={`heat__swatch heat__cell--${level}`} />
        ))}
        <span>R$ 1 mil+</span>
      </div>
    </div>
  )
}
