import { useMemo, type ReactNode } from 'react'
import { Icon, ListRow, Money, Pill, ActionMenu, CategorySelect, type ActionMenuItem } from '../../components/ui'
import { money } from '../../lib/format'

/**
 * Peças de Lançamentos no layout da Etapa 3 do Figma ("Lançamentos — Web
 * 1440 · v3") e da Etapa 9 ("Lançamentos — Mobile 390"). Só apresentação:
 * os dados, filtros e mutações continuam em `Transactions.tsx`.
 */

export type LedgerRow = {
  id: number
  postedOn: string
  description: string
  amountCents: number
  direction: string
  categoryId: number | null
  categoryName: string | null
  categoryColor: string | null
  rawCategory: string | null
  source: string
  categorizedBy: string
  accountId: number
  accountName: string | null
  duplicateAccepted: boolean
  hidden: boolean
  /** Ignorada: continua na lista, riscada, e não entra em nenhum total nem saldo. */
  ignored: boolean
  /** Entrou sozinha pelo Open Finance e ainda não foi conferida (decisions/0039). */
  needsReview: boolean
  pending: boolean
  forecastId: number | null
  debtId: number | null
  creditCardId: number | null
  /**
   * Só em lançamento Sem categoria: a TAG que o mesmo estabelecimento já
   * recebeu antes (memória) ou que uma regra criada depois daria
   * (decisions/0047). Um clique aplica.
   */
  suggestion: { categoryId: number; categoryName: string; source: 'memory' | 'rule' } | null
}

export const PROVENANCE: Record<string, string> = {
  rule: 'regra',
  memory: 'aprendido',
  manual: 'manual',
  raw_category: 'banco',
  none: '-',
}

/**
 * Uma linha MATERIALIZADA (dívida ou previsão recorrente/parcelada, as duas
 * únicas origens que nascem `pending`) já confirmada recua visualmente da
 * que ainda está pendente, com um rótulo pela direção do dinheiro.
 */
export const isSettled = (row: LedgerRow) => (row.debtId !== null || row.forecastId !== null) && !row.pending

/** Os selos de estado da linha, iguais no web e no celular. */
function RowPills({ row }: { row: LedgerRow }) {
  const settled = isSettled(row)
  return (
    <>
      {row.source === 'daily' && <Pill>diário</Pill>}
      {row.pending && <Pill tone="warning">previsto</Pill>}
      {settled && <Pill tone="good">{row.direction === 'in' ? 'recebido' : 'pago'}</Pill>}
      {row.duplicateAccepted && <Pill tone="warning">duplicata aceita</Pill>}
      {row.hidden && <Pill>oculto</Pill>}
      {row.ignored && <Pill>ignorada</Pill>}
      {row.needsReview && <Pill tone="info">entrou sozinha</Pill>}
    </>
  )
}

/**
 * No celular cabe um selo só sob o valor (Etapa 9): o estado que muda o
 * que o número significa. "Entrou sozinha" fica para o web e para a edição.
 */
function MobilePill({ row }: { row: LedgerRow }) {
  if (row.pending) return <Pill tone="warning">previsto</Pill>
  if (row.ignored) return <Pill>ignorada</Pill>
  if (row.hidden) return <Pill>oculto</Pill>
  if (isSettled(row)) return <Pill tone="good">{row.direction === 'in' ? 'recebido' : 'pago'}</Pill>
  return null
}

/** "20/12" no ano corrente; com o ano quando o período cruza anos. */
function shortDate(iso: string) {
  const [y, m, d] = iso.split('-')
  return y === String(new Date().getFullYear()) ? `${d}/${m}` : `${d}/${m}/${y?.slice(2)}`
}

/** "Domingo, 20/12" (sem o "-feira"). */
function dayLabel(iso: string) {
  const weekday = new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long' }).replace('-feira', '')
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${shortDate(iso)}`
}

/* ------------------------------------------------------------------ *
 * Abas da tela (pílula escura), dentro da barra de filtros
 * ------------------------------------------------------------------ */
export function LedgerTabs({
  value,
  onChange,
  ledgerCount,
}: {
  value: 'ledger' | 'installments'
  onChange: (value: 'ledger' | 'installments') => void
  ledgerCount: number | null
}) {
  const options: Array<{ value: 'ledger' | 'installments'; label: string; count?: number | null }> = [
    { value: 'ledger', label: 'Lançamentos', count: ledgerCount },
    { value: 'installments', label: 'Parcelamentos' },
  ]
  return (
    <div className="lc-tabs" role="tablist" aria-label="Seções de Lançamentos">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          className="lc-tabs__btn"
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.count !== undefined && option.count !== null && (
            <span className="lc-tabs__count">{option.count.toLocaleString('pt-BR')}</span>
          )}
        </button>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ *
 * Linha de resumo: Entrou, Saiu e o card escuro do resultado
 * ------------------------------------------------------------------ */
type Totals = { inflowCents: number; outflowCents: number; pendingInflowCents: number; pendingOutflowCents: number }

/**
 * Pago e pendente do mesmo período juntos: a barra mostra quanto do total
 * previsto já foi confirmado (pedido do usuário, 04/09/2026). Não julga
 * nada: ter pendência no período não é bom nem ruim.
 */
function FlowCard({
  label,
  confirmedCents,
  pendingCents,
  pendingWord,
  tone,
}: {
  label: string
  confirmedCents: number | null
  pendingCents: number
  pendingWord: 'a pagar' | 'a receber'
  tone: 'in' | 'out'
}) {
  const totalCents = (confirmedCents ?? 0) + pendingCents
  const pct = totalCents > 0 ? Math.round(((confirmedCents ?? 0) / totalCents) * 1000) / 10 : 0
  return (
    <section className="card lc-flow">
      <p className="ac-eyebrow">{label}</p>
      <span className="lc-flow__value">{confirmedCents === null ? '-' : <Money cents={confirmedCents} size="hero" />}</span>
      <div
        className={`lc-flow__bar lc-flow__bar--${tone}`}
        role="meter"
        aria-label={`${label}: confirmado contra o previsto`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="lc-flow__meta">
        {pendingCents > 0 ? (
          <>
            <Pill tone="warning">
              {money(pendingCents)} {pendingWord}
            </Pill>
            <span>de {money(totalCents)} previstos</span>
          </>
        ) : (
          <span>nada {pendingWord} no período</span>
        )}
      </div>
    </section>
  )
}

export function LedgerSummary({ totals }: { totals: Totals | undefined }) {
  const result = totals ? totals.inflowCents - totals.outflowCents : null
  return (
    <div className="lc-summary">
      <FlowCard
        label="Entrou"
        tone="in"
        confirmedCents={totals?.inflowCents ?? null}
        pendingCents={totals?.pendingInflowCents ?? 0}
        pendingWord="a receber"
      />
      <FlowCard
        label="Saiu"
        tone="out"
        confirmedCents={totals?.outflowCents ?? null}
        pendingCents={totals?.pendingOutflowCents ?? 0}
        pendingWord="a pagar"
      />
      <section className="slab slab--accent on-slab lc-result">
        <p className="ac-eyebrow">Resultado do período</p>
        <span className="lc-flow__value">{result === null ? '-' : <Money cents={result} size="hero" />}</span>
        <p className="hero-note lc-result__note">só o que já foi confirmado</p>
      </section>
    </div>
  )
}

/** Celular (Etapa 9): um card só, resultado em cima, Entrou e Saiu lado a lado. */
export function LedgerSummaryMobile({ totals }: { totals: Totals | undefined }) {
  const result = totals ? totals.inflowCents - totals.outflowCents : null
  return (
    <section className="card lc-msum">
      <div className="lc-msum__top">
        <div>
          <p className="ac-eyebrow">Resultado do período</p>
          <span className="lc-flow__value">
            {result === null ? '-' : <Money cents={result} size="hero" tone={result < 0 ? 'down' : undefined} />}
          </span>
        </div>
        <Pill>só o confirmado</Pill>
      </div>
      <div className="lc-msum__split">
        {(
          [
            ['Entrou', 'in', totals?.inflowCents, totals?.pendingInflowCents, 'a receber'],
            ['Saiu', 'out', totals?.outflowCents, totals?.pendingOutflowCents, 'a pagar'],
          ] as const
        ).map(([label, tone, cents, pending, word]) => (
          <div key={label} className="lc-msum__col">
            <span className="lc-msum__label">
              <i className={`lc-dot lc-dot--${tone}`} aria-hidden="true" />
              {label}
            </span>
            <span>{cents === undefined ? '-' : <Money cents={cents} />}</span>
            <span className="lc-msum__meta">{pending ? `+ ${money(pending)} ${word}` : `nada ${word}`}</span>
          </div>
        ))}
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ *
 * Tabela do web: a linha inteira abre a edição (handoff §5)
 * ------------------------------------------------------------------ */
export function LedgerTable({
  rows,
  selected,
  allSelected,
  onToggle,
  onToggleAll,
  onOpen,
  onCategorize,
  categorizing,
  rowActions,
  quickAction,
}: {
  rows: LedgerRow[]
  selected: Set<number>
  allSelected: boolean
  onToggle: (id: number) => void
  onToggleAll: () => void
  onOpen: (row: LedgerRow) => void
  onCategorize: (row: LedgerRow, categoryId: number | null) => void
  categorizing: boolean
  rowActions: (row: LedgerRow) => ActionMenuItem[]
  /** A ação principal do item, ao lado do "⋯" (ocultar/reexibir). */
  quickAction: (row: LedgerRow) => ReactNode
}) {
  return (
    <div className="lc-table-wrap">
      <div className="lc-table" role="table" aria-label="Lançamentos do período">
        <div className="lc-tr lc-tr--head" role="row">
          <span role="columnheader">
            <input
              type="checkbox"
              className="checkbox"
              checked={allSelected}
              onChange={onToggleAll}
              aria-label="Selecionar todos"
            />
          </span>
          <span role="columnheader">Data</span>
          <span role="columnheader">Descrição</span>
          <span role="columnheader">TAG</span>
          <span role="columnheader">Conta</span>
          <span role="columnheader" className="lc-num">
            Valor
          </span>
          <span role="columnheader">
            <span className="sr-only">Ações</span>
          </span>
        </div>
        {rows.map((row) => (
          <div
            key={row.id}
            role="row"
            className="lc-tr"
            data-selected={selected.has(row.id) || undefined}
            data-settled={isSettled(row) || undefined}
            data-hidden={row.hidden || undefined}
            data-ignored={row.ignored || undefined}
          >
            <span role="cell" className="lc-above">
              <input
                type="checkbox"
                className="checkbox"
                checked={selected.has(row.id)}
                onChange={() => onToggle(row.id)}
                aria-label={`Selecionar ${row.description}`}
              />
            </span>
            <span role="cell" className="lc-date">
              {shortDate(row.postedOn)}
            </span>
            <span role="cell" className="lc-desc">
              <button type="button" className="list-row__hit lc-desc__title" onClick={() => onOpen(row)} title={row.description}>
                <span className="truncate">{row.description}</span>
              </button>
              <span className="lc-desc__meta">
                <span>{PROVENANCE[row.categorizedBy] ?? row.categorizedBy}</span>
                <RowPills row={row} />
              </span>
            </span>
            <span role="cell" className="lc-tag">
              <span className="lc-above lc-tag__pick">
                <span className="lc-swatch" style={{ background: row.categoryColor ?? 'var(--ink-4)' }} aria-hidden="true" />
                <CategorySelect
                  bare
                  value={row.categoryId}
                  direction={row.direction === 'in' ? 'in' : 'out'}
                  onChange={(value) => onCategorize(row, value)}
                />
              </span>
              {row.categoryId === null && row.suggestion && (
                <button
                  type="button"
                  className="pill pill--info lc-above lc-suggest"
                  disabled={categorizing}
                  title={
                    row.suggestion.source === 'memory'
                      ? 'Este estabelecimento já recebeu esta TAG antes'
                      : 'Uma regra sua casa com este lançamento'
                  }
                  onClick={() => onCategorize(row, row.suggestion!.categoryId)}
                >
                  Usar {row.suggestion.categoryName}?
                </button>
              )}
            </span>
            <span role="cell" className="lc-account truncate">
              {row.accountName}
            </span>
            <span role="cell" className={`lc-num lc-value ${row.amountCents < 0 ? 'neg' : 'pos'}`}>
              {money(row.amountCents)}
            </span>
            <span role="cell" className="lc-actions lc-above">
              {quickAction(row)}
              <ActionMenu itemName={row.description} items={rowActions(row)} />
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ *
 * Celular: lista agrupada por dia, a linha abre a edição em tela cheia
 * ------------------------------------------------------------------ */
export function LedgerDayList({
  rows,
  groupByDay,
  onOpen,
}: {
  rows: LedgerRow[]
  /** Só com ordenação por data; ordenado por valor, a lista é uma só. */
  groupByDay: boolean
  onOpen: (row: LedgerRow) => void
}) {
  const groups = useMemo(() => {
    if (!groupByDay) return [{ key: 'all', label: null as string | null, rows }]
    const out: Array<{ key: string; label: string | null; rows: LedgerRow[] }> = []
    for (const row of rows) {
      const last = out[out.length - 1]
      if (last && last.key === row.postedOn) last.rows.push(row)
      else out.push({ key: row.postedOn, label: dayLabel(row.postedOn), rows: [row] })
    }
    return out
  }, [rows, groupByDay])

  return (
    <div className="lc-days">
      {groups.map((group) => (
        <section key={group.key} className="lc-day" aria-label={group.label ?? 'Lançamentos'}>
          {group.label && <h3 className="ac-eyebrow lc-day__label">{group.label}</h3>}
          <ul className="list-rows lc-day__card">
            {group.rows.map((row) => {
              const incoming = row.amountCents >= 0
              const tag = row.categoryName ?? row.rawCategory ?? 'Sem TAG'
              const meta = [tag, row.accountName, groupByDay ? null : shortDate(row.postedOn)].filter(Boolean).join(' · ')
              return (
                <ListRow
                  key={row.id}
                  as="li"
                  variant="mobile"
                  className="lc-mrow"
                  thumb={
                    <span className={`lc-dir lc-dir--${incoming ? 'in' : 'out'}`} aria-hidden="true">
                      <Icon name={incoming ? 'arrowDownLeft' : 'arrowUpRight'} size={16} />
                    </span>
                  }
                  title={row.description}
                  itemName={row.description}
                  meta={meta}
                  value={<span className={incoming ? 'pos' : 'neg'}>{incoming ? `+${money(row.amountCents)}` : money(row.amountCents)}</span>}
                  valueMeta={<MobilePill row={row} />}
                  onOpen={() => onOpen(row)}
                />
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
