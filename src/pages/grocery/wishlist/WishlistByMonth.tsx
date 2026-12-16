import { useMemo, useState, type ReactNode } from 'react'
import { addMonths, WISHLIST_SCOPES, type WishlistScope } from '@shared/wishlist'
import { money, moneyCompact, periodLong } from '../../../lib/format'
import { todayIso } from '../../../lib/period'
import { Button, Card, EmptyState, Icon, Money, Pill, type ActionMenuItem, type IconName } from '../../../components/ui'
import { WishRow } from './WishRow'
import type { WishItem } from './useWishlist'
import {
  daysLeftInMonth,
  monthName,
  monthSections,
  planColumns,
  planLabel,
  planSentences,
  scopeTotals,
  sectionForMonth,
  storeName,
  storeOf,
  targetMonthOf,
  topStores,
  wishSuggestions,
  type MonthSection,
  type MonthSectionKey,
  type PlanColumn,
  type WishSuggestion,
} from './wishMonths'

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ')
/** Quantos desejos cada seção mostra no web antes do "Ver mais". */
const SECTION_PREVIEW = 5
const sectionId = (key: MonthSectionKey) => `wish-sec-${key}`
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

type Props = {
  /** Desejos em aberto, já filtrados pelo destinatário. */
  wishes: WishItem[]
  current: string
  mobile: boolean
  menu: (w: WishItem) => ActionMenuItem[]
  onEdit: (w: WishItem, focus?: 'month') => void
  onBuy: (w: WishItem) => void
}

/**
 * Visão "Por mês" da aba Desejos (redesign, bloco 3, proposta B do Figma):
 * o mês em destaque num card escuro, sugestões calculadas no navegador, o
 * plano por mês e os desejos em seções (atrasados, o mês, o seguinte e o
 * resto). Tudo sai de `wishMonths.ts`; aqui é só desenho.
 */
export function WishlistByMonth({ wishes, current, mobile, menu, onEdit, onBuy }: Props) {
  const { month: target, isCurrent } = useMemo(() => targetMonthOf(wishes, current), [wishes, current])
  const [store, setStore] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<MonthSectionKey>>(() => new Set(['atrasados', 'alvo']))
  const [showAll, setShowAll] = useState<Set<MonthSectionKey>>(() => new Set())

  const sectionWishes = useMemo(() => (store === null ? wishes : wishes.filter((w) => storeName(w.url) === store)), [wishes, store])
  const sections = useMemo(() => monthSections(sectionWishes, current, target), [sectionWishes, current, target])
  const columns = useMemo(() => planColumns(wishes, current), [wishes, current])
  const suggestions = useMemo(() => wishSuggestions(wishes, current, target), [wishes, current, target])

  const byId = useMemo(() => new Map(wishes.map((w) => [w.id, w])), [wishes])

  /** Abre a seção (e, se pedido, mostra todos) e rola até ela depois do próximo quadro. */
  const goTo = (key: MonthSectionKey, all = false) => {
    setExpanded((s) => new Set(s).add(key))
    if (all) setShowAll((s) => new Set(s).add(key))
    requestAnimationFrame(() => {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      document.getElementById(sectionId(key))?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
    })
  }
  const toggle = (key: MonthSectionKey) =>
    setExpanded((s) => {
      const next = new Set(s)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  if (wishes.length === 0) {
    return (
      <Card>
        <EmptyState icon="check" title="Tudo comprado" body="Nenhum desejo em aberto neste filtro." />
      </Card>
    )
  }

  const runSuggestion = (s: WishSuggestion) => {
    if (s.kind === 'atrasados') goTo('atrasados')
    else {
      setStore(s.store)
      // Os desejos da loja até o mês alvo ficam em atrasados e no mês; abre os dois.
      setExpanded((e) => new Set(e).add('atrasados').add('alvo'))
      goTo('alvo', true)
    }
  }

  return (
    <div className="stack stack--loose">
      <div className="wish-top">
        <MonthHero
          wishes={wishes}
          current={current}
          target={target}
          isCurrent={isCurrent}
          onSeeAll={() => goTo('alvo', true)}
          onReschedule={() => goTo('alvo')}
        />
        <Suggestions items={suggestions} onRun={runSuggestion} />
      </div>

      <MonthPlan columns={columns} target={target} mobile={mobile} onPick={(key) => goTo(sectionForMonth(key, current, target))} />

      {store !== null && (
        <div className="wish-store-filter" role="status">
          <span>
            Só os desejos {storeOf(store)} ({sectionWishes.length})
          </span>
          <Button size="sm" variant="quiet" icon="x" onClick={() => setStore(null)}>
            Ver todos
          </Button>
        </div>
      )}

      {sections.map((sec) => (
        <MonthSectionCard
          key={sec.key}
          section={sec}
          open={expanded.has(sec.key)}
          all={mobile || showAll.has(sec.key)}
          onToggle={() => toggle(sec.key)}
          onShowAll={() => setShowAll((s) => new Set(s).add(sec.key))}
          onReschedule={() => {
            const first = byId.get(sec.items[0]!.id)
            if (first) onEdit(first, 'month')
          }}
          renderRow={(id) => {
            const w = byId.get(id)!
            return <WishRow key={w.id} wish={w} current={current} mobile={mobile} actions={menu(w)} onOpen={() => onEdit(w)} onBuy={() => onBuy(w)} />
          }}
        />
      ))}
    </div>
  )
}

/* ---- Card escuro: o mês em destaque ----------------------------- */

function MonthHero({
  wishes,
  current,
  target,
  isCurrent,
  onSeeAll,
  onReschedule,
}: {
  wishes: WishItem[]
  current: string
  target: string
  isCurrent: boolean
  onSeeAll: () => void
  onReschedule: () => void
}) {
  const month = wishes.filter((w) => w.targetMonth === target)
  const total = month.reduce((s, w) => s + (w.estimatedCents ?? 0), 0)
  const high = month.filter((w) => w.priority === 'alta').length
  const days = daysLeftInMonth(todayIso())
  const byScope = scopeTotals(month)
  const scopes = WISHLIST_SCOPES.filter((s) => byScope[s.key] > 0)
  const stores = topStores(month)
  const name = monthName(target)
  const next = monthName(addMonths(target, 1))
  const eyebrow = isCurrent ? `${periodLong(target)} · este mês` : `${periodLong(target)} · próximo mês com desejos`

  if (month.length === 0) {
    return (
      <section className="slab slab--accent on-slab wish-hero" aria-label="Este mês">
        <p className="wish-hero__eyebrow">{periodLong(current)} · este mês</p>
        <p className="wish-hero__meta">Nenhum desejo com mês marcado daqui para frente. Dê um mês aos desejos para ver quanto cada um pede.</p>
      </section>
    )
  }

  return (
    <section className="slab slab--accent on-slab wish-hero" aria-label={`Desejos de ${periodLong(target)}`}>
      <div className="wish-hero__top">
        <p className="wish-hero__eyebrow">{eyebrow}</p>
        {isCurrent && <Pill tone="neutral">{days === 0 ? 'último dia' : days === 1 ? 'falta 1 dia' : `faltam ${days} dias`}</Pill>}
      </div>
      <Money cents={total} size="hero" />
      <p className="wish-hero__meta">
        {month.length} {plural(month.length, 'desejo', 'desejos')}
        {high > 0 && ` · ${high === month.length ? (high === 1 ? 'de prioridade alta' : 'todos de prioridade alta') : `${high} de prioridade alta`}`}
      </p>

      {total > 0 && (
        <div className="wish-hero__scopes">
          <div className="wish-stack" role="img" aria-label={`Por destinatário: ${scopes.map((s) => `${s.label} ${money(byScope[s.key])}`).join(', ')}`}>
            {scopes.map((s) => (
              <span key={s.key} className={`wish-stack__seg wish-scope--${s.key}`} style={{ flexGrow: byScope[s.key] }} />
            ))}
          </div>
          <ul className="wish-legend" aria-hidden="true">
            {scopes.map((s) => (
              <li key={s.key}>
                <span className={`wish-dot wish-scope--${s.key}`} />
                {s.label} <strong>{money(byScope[s.key])}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="wish-stores">
        <p className="wish-hero__eyebrow">Por loja</p>
        <ul className="wish-stores__list">
          {stores.top.map((g) => (
            <li key={g.store}>
              <span className="wish-stores__name">{g.store}</span>
              <strong className="numeral">{money(g.cents)}</strong>
              <span className="wish-stores__count">
                {g.count} {plural(g.count, 'desejo', 'desejos')}
              </span>
            </li>
          ))}
        </ul>
        {stores.others && (
          <p className="wish-stores__others">
            Outras {stores.others.stores} {plural(stores.others.stores, 'loja', 'lojas')}: <strong className="numeral">{money(stores.others.cents)}</strong>
          </p>
        )}
      </div>

      <div className="wish-hero__actions">
        <Button variant="primary" icon="arrowRight" onClick={onSeeAll}>
          {month.length === 1 ? `Ver o desejo de ${name}` : `Ver os ${month.length} de ${name}`}
        </Button>
        <Button variant="slab" icon="calendar" onClick={onReschedule}>
          Remarcar o que fica para {next}
        </Button>
      </div>
    </section>
  )
}

/* ---- Sugestões ------------------------------------------------- */

const SUGGESTION_ICON: Record<WishSuggestion['kind'], IconName> = { carrinho: 'cart', loja: 'sparkle', atrasados: 'alert' }

function Suggestions({ items, onRun }: { items: WishSuggestion[]; onRun: (s: WishSuggestion) => void }) {
  return (
    <Card title="Sugestões" className="wish-suggest">
      {items.length === 0 ? (
        <p className="muted">Nada a sugerir agora: nenhum carrinho para juntar e nada atrasado.</p>
      ) : (
        <ul className="wish-suggest__list" aria-label="Sugestões">
          {items.map((s) => (
            <li key={s.kind} className={cx('wish-suggest__item', s.kind === 'atrasados' && 'wish-suggest__item--late')}>
              <span className="wish-suggest__icon" aria-hidden="true">
                <Icon name={SUGGESTION_ICON[s.kind]} size={16} />
              </span>
              <div className="wish-suggest__body">
                <strong>{s.title}</strong>
                <p>{s.body}</p>
                <Button size="sm" variant="quiet" icon="arrowRight" onClick={() => onRun(s)}>
                  {s.kind === 'atrasados' ? 'Resolver' : s.count === 1 ? 'Ver o desejo' : `Ver os ${s.count}`}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/* ---- Plano por mês ---------------------------------------------- */

function MonthPlan({
  columns,
  target,
  mobile,
  onPick,
}: {
  columns: PlanColumn[]
  target: string
  mobile: boolean
  onPick: (key: string) => void
}) {
  const total = columns.reduce((s, c) => s + c.cents, 0)
  const max = Math.max(1, ...columns.map((c) => c.cents))
  const scopes = WISHLIST_SCOPES.filter((s) => columns.some((c) => c.byScope[s.key] > 0))
  const sentences = planSentences(columns, target)
  const longLabel = (key: string) => (/^\d{4}-\d{2}$/.test(key) ? periodLong(key) : planLabel(key).toLowerCase())

  return (
    <Card
      title="Plano por mês"
      subtitle="Desejos em aberto pelo mês marcado, por destinatário. Toque num mês para ver os desejos."
      actions={<Money cents={total} />}
      className="wish-plan-card"
    >
      <div className={cx('wish-plan', mobile && 'wish-plan--compact')}>
        {columns.map((c) => {
          const label = planLabel(c.key, mobile)
          const isTarget = c.key === target
          if (c.count === 0) {
            return (
              <div key={c.key} className={cx('wish-plan__col', 'wish-plan__col--empty', isTarget && 'wish-plan__col--target')} aria-hidden="true">
                <span className="wish-plan__value" />
                <span className="wish-plan__plot">
                  <span className="wish-plan__dash" />
                </span>
                <span className="wish-plan__label">{label}</span>
              </div>
            )
          }
          return (
            <button
              key={c.key}
              type="button"
              className={cx('wish-plan__col', isTarget && 'wish-plan__col--target', c.key === 'atrasado' && 'wish-plan__col--late')}
              aria-label={`${longLabel(c.key)}: ${money(c.cents)}, ${c.count} ${plural(c.count, 'desejo', 'desejos')}`}
              onClick={() => onPick(c.key)}
            >
              <span className="wish-plan__value">{moneyCompact(c.cents)}</span>
              <span className="wish-plan__plot">
                <span className="wish-plan__bar" style={{ height: `${Math.max(2, (c.cents / max) * 100)}%` }}>
                  {scopes
                    .filter((s) => c.byScope[s.key] > 0)
                    .map((s) => (
                      <span key={s.key} className={`wish-plan__seg wish-scope--${s.key}`} style={{ flexGrow: c.byScope[s.key] }} />
                    ))}
                </span>
              </span>
              <span className="wish-plan__label">{label}</span>
            </button>
          )
        })}
      </div>

      <ul className="wish-legend wish-legend--paper" aria-hidden="true">
        {scopes.map((s) => (
          <li key={s.key}>
            <span className={`wish-dot wish-scope--${s.key}`} />
            {s.label}
          </li>
        ))}
      </ul>

      {sentences.length > 0 && <p className="wish-plan__note">{sentences.join(' ')}</p>}

      <table className="sr-only">
        <caption>Desejos em aberto por mês marcado</caption>
        <thead>
          <tr>
            <th scope="col">Mês</th>
            {scopes.map((s) => (
              <th key={s.key} scope="col">
                {s.label}
              </th>
            ))}
            <th scope="col">Total</th>
            <th scope="col">Desejos</th>
          </tr>
        </thead>
        <tbody>
          {columns.map((c) => (
            <tr key={c.key}>
              <th scope="row">{longLabel(c.key)}</th>
              {scopes.map((s) => (
                <td key={s.key}>{money(c.byScope[s.key as WishlistScope])}</td>
              ))}
              <td>{money(c.cents)}</td>
              <td>{c.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

/* ---- Seção de um mês ------------------------------------------- */

function MonthSectionCard({
  section,
  open,
  all,
  onToggle,
  onShowAll,
  onReschedule,
  renderRow,
}: {
  section: MonthSection
  open: boolean
  all: boolean
  onToggle: () => void
  onShowAll: () => void
  onReschedule: () => void
  renderRow: (id: number) => ReactNode
}) {
  const n = section.items.length
  const shown = all ? section.items : section.items.slice(0, SECTION_PREVIEW)
  const listId = `${sectionId(section.key)}-list`
  const late = section.key === 'atrasados'
  return (
    <section id={sectionId(section.key)} className={cx('card card--flush wish-sec', late && 'wish-sec--late')} aria-label={section.title}>
      <header className="wish-sec__head">
        <button type="button" className="wish-sec__toggle" aria-expanded={open} aria-controls={listId} onClick={onToggle}>
          <Icon name="chevronDown" size={16} className={cx('wish-sec__chev', !open && 'wish-sec__chev--closed')} />
          <span className="wish-sec__title">{section.title}</span>
          <span className="wish-sec__sum">
            {n} · {money(section.cents)}
          </span>
        </button>
        {late && (
          <Button size="sm" variant="quiet" icon="calendar" onClick={onReschedule}>
            {n === 1 ? 'Remarcar o atrasado' : `Remarcar os ${n}`}
          </Button>
        )}
      </header>
      {open && (
        <div id={listId}>
          <ul className="list-rows wish-list" aria-label={`Desejos: ${section.title}`}>
            {shown.map((w) => renderRow(w.id))}
          </ul>
          {shown.length < n && (
            <div className="wish-sec__more">
              <Button size="sm" variant="quiet" onClick={onShowAll}>
                Ver mais {n - shown.length} {plural(n - shown.length, 'desejo', 'desejos')}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
