import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { axisMoney, date, dateShort, money, period as fmtPeriod } from '../../lib/format'
import { axisProps, gridProps, MARK, themeFor, type Surface } from '../../lib/chartTheme'
import { useEffectiveSurface } from '../../lib/theme'
import { ChartFrame, makeTooltip, surfaceRing } from './frame'

export type BasketChartPoint = { tripId: number; purchasedOn: string; index: number | null; matched: number; total: number }

const fmtIndex = (v: number | null) => (v === null ? '-' : v.toLocaleString('pt-BR', { maximumFractionDigits: 1 }))

/**
 * Índice da cesta de mercado (docs/specs/lista-de-compras): a primeira compra
 * vale 100 e cada compra seguinte mostra quanto custariam hoje as mesmas
 * quantidades daquela primeira. Só o preço move a linha; levar mais ou menos
 * não. A linha de 100 é a referência.
 */
export function BasketIndexChart({ points, surface = 'paper' }: { points: BasketChartPoint[]; surface?: Surface }) {
  const theme = themeFor(useEffectiveSurface(surface))
  const rows = points.filter((p) => p.index !== null)
  const Tip = makeTooltip<BasketChartPoint>((p) => ({
    title: date(p.purchasedOn),
    rows: [
      { label: 'Índice', value: fmtIndex(p.index) },
      { label: 'Produtos comparados', value: `${p.matched} de ${p.total}` },
    ],
  }))

  return (
    <ChartFrame
      isEmpty={rows.length < 2}
      emptyTitle="Precisa de duas compras"
      emptyBody="O índice compara cada compra com a primeira. Ele aparece a partir da segunda compra concluída com preços."
      table={{
        caption: 'Índice da cesta por compra (primeira compra = 100)',
        rows,
        columns: [
          { header: 'Compra', value: (r) => date(r.purchasedOn) },
          { header: 'Índice', value: (r) => fmtIndex(r.index), align: 'right' },
          { header: 'Produtos comparados', value: (r) => `${r.matched} de ${r.total}`, align: 'right' },
        ],
      }}
    >
      <ResponsiveContainer className="chart__plot" width="100%" height="100%" minHeight={200}>
        <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
          <CartesianGrid {...gridProps(theme)} />
          <XAxis dataKey="purchasedOn" tickFormatter={(d: string) => dateShort(d)} {...axisProps(theme)} />
          <YAxis domain={['auto', 'auto']} tickFormatter={(v: number) => fmtIndex(v)} width={44} {...axisProps(theme)} />
          <ReferenceLine y={100} stroke={theme.neutral} strokeDasharray="4 4" />
          <Tooltip content={<Tip />} />
          <Line
            dataKey="index"
            stroke={theme.primary}
            strokeWidth={MARK.lineWidth}
            dot={{ r: MARK.dotRadius, fill: theme.primary, ...surfaceRing(theme) }}
            activeDot={{ r: MARK.activeDotRadius }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  )
}

export type WishPlanChartPoint = { key: string; byScope: Record<string, number>; count: number }
export type WishPlanScope = { key: string; label: string }

const planLabel = (key: string) => (key === 'atrasado' ? 'Atrasado' : key === 'sem-data' ? 'Sem data' : fmtPeriod(key))
const PLAN_MAX_SERIES = 4
const PLAN_OTHERS = 'outros'

/**
 * Plano da lista de desejos (docs/specs/lista-de-desejos): quanto se pretende
 * gastar em cada mês, um destinatário por cor, empilhados. "Atrasado" (mês-alvo
 * já passou) abre o eixo e "Sem data" fecha; os meses do meio aparecem mesmo
 * vazios, para o espaço entre as compras ficar visível. Só entram os
 * destinatários com valor; a paleta tem quatro cores, então um quinto dobra em
 * "Outros" (cor neutra), como em PartnerEvolutionChart.
 */
export function WishPlanChart({ points, scopes, surface = 'paper' }: { points: WishPlanChartPoint[]; scopes: WishPlanScope[]; surface?: Surface }) {
  const theme = themeFor(useEffectiveSurface(surface))
  const { rows, series } = useMemo(() => {
    const totals = scopes
      .map((s) => ({ ...s, cents: points.reduce((sum, p) => sum + (p.byScope[s.key] ?? 0), 0) }))
      .filter((s) => s.cents > 0)
    // Ordem fixa dos destinatários (a do app), não por valor: a cor de cada um não muda de um mês para outro.
    const shown = totals.length > PLAN_MAX_SERIES ? [...totals].sort((a, b) => b.cents - a.cents).slice(0, PLAN_MAX_SERIES - 1) : totals
    const shownKeys = new Set(shown.map((s) => s.key))
    const folded = totals.filter((s) => !shownKeys.has(s.key))
    const ordered = totals.filter((s) => shownKeys.has(s.key))
    const series = ordered.map((s, i) => ({ key: s.key, label: s.label, color: theme.series[i % theme.series.length]! }))
    if (folded.length > 0) series.push({ key: PLAN_OTHERS, label: `Outros (${folded.map((f) => f.label).join(', ')})`, color: theme.neutral })
    const rows = points.map((p) => {
      const row: Record<string, number | string> = { key: p.key, count: p.count, total: Object.values(p.byScope).reduce((a, b) => a + b, 0) }
      for (const s of ordered) row[s.key] = p.byScope[s.key] ?? 0
      if (folded.length > 0) row[PLAN_OTHERS] = folded.reduce((sum, f) => sum + (p.byScope[f.key] ?? 0), 0)
      return row
    })
    return { rows, series }
  }, [points, scopes, theme])

  const Tip = makeTooltip<Record<string, number | string>>((row) => ({
    title: planLabel(String(row.key)),
    rows: [
      ...series.filter((s) => Number(row[s.key] ?? 0) > 0).map((s) => ({ label: s.label, value: money(Number(row[s.key])), color: s.color })),
      { label: Number(row.count) === 1 ? '1 desejo' : `${row.count} desejos`, value: money(Number(row.total)) },
    ],
  }))

  return (
    <ChartFrame
      isEmpty={series.length === 0}
      emptyTitle="Nenhum desejo com preço"
      emptyBody="Dê um preço estimado aos desejos para ver quanto cada mês vai pedir."
      legend={series.map((s) => ({ label: s.label, color: s.color, shape: 'block' as const }))}
      table={{
        caption: 'Desejos em aberto por mês-alvo',
        rows,
        columns: [
          { header: 'Mês', value: (r) => planLabel(String(r.key)) },
          ...series.map((s) => ({ header: s.label, value: (r: Record<string, number | string>) => money(Number(r[s.key] ?? 0)), align: 'right' as const })),
          { header: 'Desejos', value: (r) => String(r.count), align: 'right' },
        ],
      }}
    >
      <ResponsiveContainer className="chart__plot" width="100%" height="100%" minHeight={200}>
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
          <CartesianGrid {...gridProps(theme)} />
          <XAxis dataKey="key" tickFormatter={planLabel} {...axisProps(theme)} />
          <YAxis tickFormatter={(v: number) => axisMoney(v)} width={46} {...axisProps(theme)} />
          <Tooltip content={<Tip />} cursor={{ fill: theme.grid, opacity: 0.45 }} />
          {series.map((s, i) => (
            <Bar
              key={s.key}
              isAnimationActive={false}
              dataKey={s.key}
              name={s.label}
              stackId="plan"
              fill={s.color}
              maxBarSize={MARK.barMaxWidth}
              radius={i === series.length - 1 ? MARK.barRadius : undefined}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  )
}
