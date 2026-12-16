import type { ReactNode } from 'react'
import { bps, money } from '../../lib/format'
import { Card, Icon, type AssumptionBag } from '../../components/ui'
import type { AllocationSlice } from '../../components/charts/InvestmentCharts'

/* ==================================================================
   Peças da Carteira (Investimentos) no layout da Etapa 5 (Figma
   "Redesign · Etapa 5 (Investir e dívidas)" em 1440 e "Etapa 9" em 390).
   Todo número vem de `/investments` e `/investments/allocation-deviation`.
   ================================================================== */

/** Cor de cada classe: as séries da marca, o cinza para Caixa. */
const CLASS_COLOR: Record<string, string> = {
  stocks: 'var(--series-1)',
  fii: 'var(--series-3)',
  cash: 'var(--ink-4)',
  fixed_income: 'var(--series-2)',
  etf_intl: 'var(--series-4)',
  treasury: 'var(--status-warning)',
  crypto: 'var(--brand-yellow)',
  funds: 'var(--ink-3)',
  pension: 'var(--ink-2)',
  other: 'var(--ink-4)',
}
export const classColor = (assetClass: string) => CLASS_COLOR[assetClass] ?? 'var(--ink-4)'

/** Fora da tolerância de 1 p.p., o "% · meta" fica em vermelho (acima) ou âmbar (abaixo). */
function driftClass(slice: AllocationSlice): string | undefined {
  if (slice.driftBps === null || Math.abs(slice.driftBps) < 100) return undefined
  return slice.driftBps > 0 ? 'iv-neg' : 'iv-warn'
}

/**
 * Alocação: a barra empilhada das classes hoje e, embaixo, uma linha por
 * classe com o % atual, a meta e o valor. Substitui a rosca e o gráfico
 * "Contra a meta": a meta agora mora na própria linha.
 */
export function AllocationPanel({
  allocation,
  targetSumNote,
  assumptions,
  onOpenAlloc,
}: {
  allocation: AllocationSlice[]
  targetSumNote: ReactNode
  assumptions: AssumptionBag | null
  onOpenAlloc: () => void
}) {
  // Só as classes com posição; as que têm meta e nada aplicado aparecem no Rebalanceamento.
  const held = allocation.filter((s) => s.valueCents > 0).sort((a, b) => b.actualBps - a.actualBps)
  return (
    <Card className="iv-card" title="Alocação" subtitle="Por classe, hoje. A meta aparece ao lado." assumptions={assumptions}>
      <div className="iv-stack">
        {held.length > 0 && (
          <span className="iv-alloc" role="img" aria-label={held.map((s) => `${s.label} ${bps(s.actualBps, 1)}`).join(', ')}>
            {held.map((s) => (
              <span key={s.assetClass} style={{ flexGrow: s.actualBps, background: classColor(s.assetClass) }}>
                {s.actualBps >= 1500 && <em>{bps(s.actualBps, 1)}</em>}
              </span>
            ))}
          </span>
        )}
        <ul className="iv-alloc-list">
          {held.map((s) => (
            <li key={s.assetClass}>
              <span className="iv-dot" style={{ background: classColor(s.assetClass) }} />
              <span className="iv-alloc-list__name">{s.label}</span>
              <span className={`iv-alloc-list__pct ${driftClass(s) ?? ''}`}>
                {bps(s.actualBps, 1)}
                {s.targetBps !== null && ` · meta ${bps(s.targetBps, 0)}`}
              </span>
              <strong className="iv-alloc-list__value">{money(s.valueCents)}</strong>
            </li>
          ))}
        </ul>
        {targetSumNote}
        <button type="button" className="iv-arrow-link iv-link-btn" onClick={onOpenAlloc}>
          Definir metas por classe <Icon name="arrowRight" size={13} />
        </button>
      </div>
    </Card>
  )
}

/** Barra da classe na carteira, com a marca da meta por cima. */
export function ClassTargetMeter({ assetClass, actualBps, targetBps }: { assetClass: string; actualBps: number; targetBps: number | null }) {
  const over = targetBps !== null && actualBps - targetBps >= 100
  return (
    <span className="iv-target">
      <span className="iv-target__text">
        <strong className={over ? 'iv-neg' : undefined}>{bps(actualBps, 0)}</strong>
        <span className="iv-meta"> / {targetBps === null ? 'sem meta' : bps(targetBps, 0)}</span>
      </span>
      <span className="iv-target__track" aria-hidden="true">
        <span style={{ width: `${Math.min(100, actualBps / 100)}%`, background: over ? 'var(--status-critical)' : classColor(assetClass) }} />
        {targetBps !== null && <i style={{ left: `${Math.min(100, targetBps / 100)}%` }} />}
      </span>
    </span>
  )
}

/**
 * Barra divergente do rebalanceamento: cinza para o que falta, vermelho para
 * o que sobra, com o tamanho proporcional ao maior desvio da carteira.
 */
export function DriftBar({ driftBps, maxAbsBps }: { driftBps: number | null; maxAbsBps: number }) {
  if (driftBps === null || maxAbsBps === 0) return <span className="iv-drift" aria-hidden="true" />
  const width = Math.max(2, Math.round((Math.abs(driftBps) / maxAbsBps) * 100))
  return (
    <span className="iv-drift" aria-hidden="true">
      <span style={{ width: `${width}%`, background: driftBps > 0 ? 'var(--status-critical)' : 'var(--ink-4)' }} />
    </span>
  )
}
