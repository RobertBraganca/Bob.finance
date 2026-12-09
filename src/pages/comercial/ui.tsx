import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ORIGIN_LABEL, type DealOrigin } from '@shared/comercial'

/**
 * Peças visuais da área Comercial, no desenho do BERA.OS (Figma, seção
 * "05 · Comercial") com as cores do sistema: rótulo em caixa alta, linhas
 * separadas por fio, cabeçalho em cartão e o bloco escuro de destaque.
 */

export function Panel({
  label,
  count,
  action,
  children,
  flush,
  className = '',
}: {
  label?: ReactNode
  count?: ReactNode
  action?: ReactNode
  children: ReactNode
  flush?: boolean
  className?: string
}) {
  return (
    <section className={`cx-panel${flush ? ' cx-panel--flush' : ''} ${className}`}>
      {(label || count != null || action) && (
        <header className="cx-panel__head">
          <span className="cx-eyebrow">{label}</span>
          {action ?? (count != null ? <span className="cx-panel__count tabular">{count}</span> : null)}
        </header>
      )}
      {children}
    </section>
  )
}

/** Uma linha "rótulo em cima, valor embaixo", com um selo opcional à direita. */
export function KvRow({ label, value, tag }: { label: string; value: ReactNode; tag?: ReactNode }) {
  return (
    <div className="cx-kv">
      <div className="cx-kv__main">
        <span className="cx-kv__label">{label}</span>
        <span className="cx-kv__value">{value ?? <span className="muted">-</span>}</span>
      </div>
      {tag}
    </div>
  )
}

/** Linha de lista: título, linha de apoio e algo à direita. */
export function ListRow({ title, sub, right, onClick }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; onClick?: () => void }) {
  const body = (
    <>
      <span className="cx-row__main">
        <span className="cx-row__title">{title}</span>
        {sub && <span className="cx-row__sub">{sub}</span>}
      </span>
      {right != null && <span className="cx-row__right">{right}</span>}
    </>
  )
  return onClick ? (
    <button type="button" className="cx-row cx-row--button" onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="cx-row">{body}</div>
  )
}

export function MoreLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="cx-more" onClick={onClick}>
      {children}
    </button>
  )
}

/** Selo pequeno em caixa alta com um ponto, para a procedência do negócio. */
export function OriginTag({ origin }: { origin: DealOrigin | null }) {
  if (!origin) return null
  return <span className="cx-tag">{ORIGIN_LABEL[origin]}</span>
}

export function Tag({ children, tone }: { children: ReactNode; tone?: 'good' | 'warning' | 'critical' | 'dark' }) {
  return <span className={`cx-tag${tone ? ` cx-tag--${tone}` : ''}`}>{children}</span>
}

/** Pílula grande de resumo: número em destaque e o que ele conta. */
export function StatPill({
  value,
  label,
  tone,
  active,
  onClick,
}: {
  value: ReactNode
  label: ReactNode
  tone?: 'critical' | 'warning'
  active?: boolean
  onClick?: () => void
}) {
  const cls = `cx-pill${tone ? ` cx-pill--${tone}` : ''}${active ? ' is-active' : ''}`
  const body = (
    <>
      <strong className="tabular">{value}</strong> {label}
    </>
  )
  return onClick ? (
    <button type="button" className={cls} aria-pressed={active} onClick={onClick}>
      {body}
    </button>
  ) : (
    <span className={cls}>{body}</span>
  )
}

/** Bloco escuro de destaque (o "este negócio virou..." do desenho). */
export function Callout({ label, children, actions }: { label: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="cx-callout on-slab slab--accent">
      <span className="cx-eyebrow">{label}</span>
      <div className="cx-callout__body">{children}</div>
      {actions && <div className="cx-callout__actions">{actions}</div>}
    </section>
  )
}

/** Escolha em cartão (Pontual / Recorrente). */
export function ChoiceCard({ checked, title, sub, onClick }: { checked: boolean; title: string; sub: string; onClick?: () => void }) {
  return (
    <button type="button" className={`cx-choice${checked ? ' is-checked' : ''}`} aria-pressed={checked} onClick={onClick} disabled={!onClick}>
      <span className="cx-choice__title">
        <span className="cx-choice__dot" aria-hidden />
        {title}
      </span>
      <span className="cx-choice__sub">{sub}</span>
    </button>
  )
}

/**
 * Navegação de seções em abas com sublinhado. Sempre uma linha só: no
 * celular rola de lado, com a borda esmaecida avisando que tem mais, e a aba
 * ativa entra na tela sozinha. (Quebrar em duas linhas desiguais lia como
 * menu quebrado, e a pílula ativa parecia mais um botão.)
 */
export function SectionTabs<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
  ariaLabel: string
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: false, end: false })
  const measure = () => {
    const el = listRef.current
    if (!el) return
    setEdges({ start: el.scrollLeft > 4, end: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 })
  }
  useEffect(() => {
    const el = listRef.current
    const active = el?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (el && active) el.scrollTo({ left: active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2, behavior: 'smooth' })
    measure()
  }, [value])
  useEffect(() => {
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  return (
    <div className={`cx-sectabs${edges.start ? ' has-start' : ''}${edges.end ? ' has-end' : ''}`}>
      <div ref={listRef} className="cx-sectabs__list" role="tablist" aria-label={ariaLabel} onScroll={measure}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={o.value === value}
            className={`cx-sectabs__tab${o.value === value ? ' is-active' : ''}`}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : (parts[0]?.[1] ?? ''))).toUpperCase()
}
