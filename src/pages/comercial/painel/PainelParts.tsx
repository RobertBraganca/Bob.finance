import type { ReactNode } from 'react'
import { bps, money, moneyCompact } from '../../../lib/format'
import { Money, Pill, Slab } from '../../../components/ui'
import type { DealFunnelStage, DealStageSlice } from '../../../components/charts/PricingCharts'
import { initials } from '../ui'

/**
 * Peças do Painel do Comercial (Figma, "Redesign · Etapa 6 (Comercial)" em
 * 1440 e "Comercial — Mobile 390" na Etapa 9). Todo número vem das rotas que
 * o Painel já carregava; nada aqui é fixo.
 */

/** Card escuro da linha de números (o primeiro dos quatro). */
export function CmHeroKpi({ label, value, meta, foot }: { label: string; value: ReactNode; meta?: ReactNode; foot?: ReactNode }) {
  return (
    <Slab accent className="pl-kpi pl-kpi--hero cm-kpi" title={label}>
      <span className="pl-kpi__value">{value}</span>
      {(meta || foot) && (
        <span className="pl-kpi__meta">
          {meta}
          {foot && <span className="pl-kpi__foot">{foot}</span>}
        </span>
      )}
    </Slab>
  )
}

/** Valor percentual no lugar do dinheiro (mesma família e tamanho do `Money` herói). */
export function CmFigure({ children, tone }: { children: ReactNode; tone?: 'muted' }) {
  return <span className={`cm-figure${tone ? ` cm-figure--${tone}` : ''}`}>{children}</span>
}

/**
 * Funil em barras horizontais: cada etapa com a contagem à direita e, a
 * partir da segunda, quanto ela é da primeira. "Aprovados" é a única barra
 * verde (desfecho bom); as etapas do caminho ficam em cinza.
 */
export function FunnelBars({ stages }: { stages: DealFunnelStage[] }) {
  const created = stages.find((s) => s.key === 'created')
  const sent = stages.find((s) => s.key === 'sent')
  // Sem rascunho, "Criados" repetiria "Enviados" (mesma regra do gráfico antigo).
  const rows = created && sent && created.count === sent.count ? stages.filter((s) => s.key !== 'created') : stages
  const base = rows[0]?.count ?? 0
  const baseLabel = rows[0]?.label.toLowerCase() ?? ''
  return (
    <ol className="cm-funnel">
      {rows.map((row, index) => {
        const share = base > 0 ? Math.round((row.count / base) * 10_000) : 0
        const note = index === 0 ? null : row.key === 'negotiated' ? `${bps(share, 0)} responderam` : `${bps(share, 0)} dos ${baseLabel}`
        return (
          <li key={row.key} className="cm-funnel__row">
            <span className="cm-funnel__head">
              <span>{row.label}</span>
              <strong className="tabular">{row.count}</strong>
            </span>
            <span className="cm-funnel__track" role="img" aria-label={`${row.label}: ${row.count}${note ? `, ${note}` : ''}`}>
              <span className={row.key === 'approved' ? 'is-good' : undefined} style={{ width: `${base > 0 ? Math.max(2, share / 100) : 0}%` }} />
            </span>
            {note && <span className="cm-funnel__note">{note}</span>}
          </li>
        )
      })}
    </ol>
  )
}

/** Cor de cada estágio na barra empilhada: desfechos nas cores de status, o caminho nas séries. */
const STAGE_COLOR: Record<string, string> = {
  approved: 'var(--status-good)',
  paused: 'var(--neutral-mark)',
  rejected: 'var(--status-critical)',
  negotiating: 'var(--series-1)',
  sent: 'var(--brand-yellow)',
  draft: 'var(--line)',
}

/** Valor por estágio: total, barra empilhada e a lista com fatia e valor. */
export function StageValue({ slices, labels }: { slices: DealStageSlice[]; labels: Record<string, string> }) {
  const rows = slices.filter((s) => s.recommendedCents > 0 || s.count > 0).sort((a, b) => b.recommendedCents - a.recommendedCents)
  const total = rows.reduce((sum, s) => sum + s.recommendedCents, 0)
  const share = (cents: number) => (total > 0 ? Math.round((cents / total) * 10_000) : 0)
  return (
    <div className="cm-stages">
      <p className="cm-stages__total">
        <span className="cm-compact">{moneyCompact(total)}</span>
        <span>em todos os estágios</span>
      </p>
      <span className="cm-stack" role="img" aria-label={rows.map((s) => `${labels[s.status] ?? s.status} ${bps(share(s.recommendedCents))}`).join(', ')}>
        {rows
          .filter((s) => s.recommendedCents > 0)
          .map((s) => (
            <span key={s.status} style={{ flexGrow: s.recommendedCents, background: STAGE_COLOR[s.status] ?? 'var(--neutral-mark)' }} />
          ))}
      </span>
      <ul className="cm-stages__list">
        {rows.map((s) => (
          <li key={s.status}>
            <span className="cm-dot" style={{ background: STAGE_COLOR[s.status] ?? 'var(--neutral-mark)' }} aria-hidden="true" />
            <span className="cm-stages__name">
              {labels[s.status] ?? s.status}
              <span className="cm-stages__count">{s.count === 1 ? '1 negócio' : `${s.count} negócios`}</span>
            </span>
            <span className="cm-stages__share tabular">{bps(share(s.recommendedCents))}</span>
            <strong className="tabular">{money(s.recommendedCents)}</strong>
          </li>
        ))}
      </ul>
    </div>
  )
}

export type TopClient = { id: number; name: string; forecastCents: number; realizedCents: number }

/** Maiores clientes: um card por cliente, o primeiro em escuro. */
export function TopClientCards({ clients, onOpen }: { clients: TopClient[]; onOpen: (id: number) => void }) {
  const max = Math.max(1, ...clients.map((c) => c.forecastCents))
  return (
    <ol className="cm-cards cm-cards--five">
      {clients.map((c, index) => {
        const lead = index === 0
        const pending = c.forecastCents - c.realizedCents
        return (
          <li key={c.id} className={`cm-rank${lead ? ' cm-rank--lead on-slab slab--accent' : ''}`}>
            <button type="button" className="cm-rank__open" onClick={() => onOpen(c.id)}>
              <span className="cm-rank__top">
                <span className="cm-rank__avatar" aria-hidden="true">
                  {initials(c.name).slice(0, 1)}
                </span>
                <span className="cm-rank__pos">{index + 1}º</span>
              </span>
              <span className="cm-rank__name">{c.name}</span>
              <Money cents={c.forecastCents} size="hero" />
              <span className="cm-bar" aria-hidden="true">
                <span style={{ width: `${Math.max(2, (c.forecastCents / max) * 100)}%` }} />
              </span>
              <span className="cm-rank__meta">
                {pending > 0 ? <Pill>{money(pending)} a receber</Pill> : <Pill tone="good">tudo recebido</Pill>}
                <span className="cm-rank__foot">{money(c.realizedCents)} recebido</span>
              </span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}

export type TopService = { key: string; name: string; revenueCents: number; timesSold: number; catalogued: boolean }

/** Serviços que mais renderam: os três primeiros em cards, com a barra contra o maior. */
export function TopServiceCards({ services }: { services: TopService[] }) {
  const max = Math.max(1, ...services.map((s) => s.revenueCents))
  return (
    <ol className="cm-cards cm-cards--three">
      {services.map((s, index) => (
        <li key={s.key} className="card cm-service">
          <span className="ac-eyebrow">{index + 1}º serviço</span>
          <span className="cm-service__name">{s.name}</span>
          <Money cents={s.revenueCents} size="hero" />
          <span className={`cm-bar${index === 0 ? ' cm-bar--lead' : ''}`} aria-hidden="true">
            <span style={{ width: `${Math.max(2, (s.revenueCents / max) * 100)}%` }} />
          </span>
          <span className="cm-service__meta">
            <span>{s.timesSold === 1 ? '1 venda' : `${s.timesSold} vendas`}</span>
            {!s.catalogued && <Pill>fora do catálogo</Pill>}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** Cabeçalho de seção fora de card (Maiores clientes, Serviços): título, subtítulo e ação. */
export function CmSectionHead({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <header className="cm-section__head">
      <span>
        <h2 className="card__title">{title}</h2>
        {subtitle && <p className="card__sub">{subtitle}</p>}
      </span>
      {action}
    </header>
  )
}
