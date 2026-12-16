import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ALERT_KEYS, ORIGIN_LABEL, STAGE_LABEL, type AlertKey, type DealKindV2, type OpenStage } from '@shared/comercial'
import { Button, EmptyState, LoadError, Icon, ListRow, Money, Pill, Segmented, SkeletonLines, TextInput } from '../../components/ui'
import { bps, date as fmtDate, money } from '../../lib/format'
import { useIsMobile } from '../../hooks/use-mobile'
import { IvKpi } from '../debt/EndividamentoParts'
import { DealStageControl } from './DealControls'
import { useDeals } from './useComercial'
import { OriginTag, StatPill, Tag } from './ui'
import type { DealListItem } from './types'

/**
 * Funil (docs/specs/comercial; desenho "29 · Negócios · funil" do BERA.OS):
 * as quatro etapas abertas, a geladeira (pausados) e os ganhos e perdidos do
 * ano, cada coluna com o valor somado, para ver as vendas de relance. No
 * celular, as colunas viram chips. Filtros no endereço.
 */

type KindFilter = 'all' | DealKindV2
type ColumnKey = OpenStage | 'fridge' | 'won' | 'lost'

const COLUMNS: Array<{ key: ColumnKey; label: string; empty: string }> = [
  { key: 'contact', label: 'Contato feito', empty: 'Nenhum contato novo.' },
  { key: 'meeting', label: 'Reunião', empty: 'Nenhuma reunião marcada.' },
  { key: 'proposal_sent', label: 'Proposta enviada', empty: 'Nenhuma proposta na rua.' },
  { key: 'negotiation', label: 'Negociação', empty: 'Negócios chegam aqui quando a proposta recebe contraproposta.' },
  { key: 'fridge', label: 'Geladeira', empty: 'Negócio pausado fica aqui até você retomar.' },
  { key: 'won', label: 'Ganho', empty: 'Nenhum negócio ganho no ano.' },
  { key: 'lost', label: 'Perdido', empty: 'Nenhum negócio perdido no ano.' },
]

const ALERT_PILL: Record<AlertKey, { label: (n: number) => string; tone: 'critical' | 'warning' }> = {
  overdue_step: { label: (n) => (n === 1 ? 'passo atrasado' : 'passos atrasados'), tone: 'critical' },
  no_next_step: { label: () => 'sem próximo passo', tone: 'critical' },
  stale: { label: (n) => (n === 1 ? 'parado há mais de 30 dias' : 'parados há mais de 30 dias'), tone: 'warning' },
  no_value: { label: () => 'sem valor informado', tone: 'warning' },
  contract_ending: { label: (n) => (n === 1 ? 'contrato acaba em 30 dias' : 'contratos acabam em 30 dias'), tone: 'warning' },
}

const OPEN_COLUMNS = COLUMNS.filter((c) => c.key !== 'won' && c.key !== 'lost')

const year = () => String(new Date().getFullYear())

function columnOf(d: DealListItem): ColumnKey {
  if (d.stage === 'won' || d.stage === 'lost') return d.stage
  return d.paused ? 'fridge' : d.stage
}

export function DealsBoard({ onNewDeal, onSimulate }: { onNewDeal: () => void; onSimulate: () => void }) {
  const navigate = useNavigate()
  const mobile = useIsMobile()
  const [params, setParams] = useSearchParams()
  const kind: KindFilter = params.get('tipo') === 'one_off' || params.get('tipo') === 'recurring' ? (params.get('tipo') as DealKindV2) : 'all'
  const alert = ALERT_KEYS.includes(params.get('alerta') as AlertKey) ? (params.get('alerta') as AlertKey) : null
  const view = params.get('vista') === 'lista' ? 'lista' : 'funil'
  const [chip, setChip] = useState<ColumnKey>('contact')
  const [opened, setOpened] = useState<Set<ColumnKey>>(() => new Set())
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(search.trim()), 250)
    return () => window.clearTimeout(t)
  }, [search])

  const setParam = (key: string, value: string | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )

  const list = useDeals({ kind: kind === 'all' ? undefined : kind, alert: alert ?? undefined, view: 'all', q: debounced || undefined })
  const s = list.data?.summary
  // Ganhos e perdidos: só os fechados neste ano, para a coluna não crescer para sempre.
  const deals = useMemo(
    () => (list.data?.deals ?? []).filter((d) => (d.stage === 'won' || d.stage === 'lost' ? (d.closedOn ?? '').startsWith(year()) : true)),
    [list.data],
  )
  const byColumn = useMemo(() => {
    const map = new Map<ColumnKey, DealListItem[]>(COLUMNS.map((c) => [c.key, []]))
    for (const d of deals) map.get(columnOf(d))!.push(d)
    return map
  }, [deals])
  const sum = (key: ColumnKey) => (byColumn.get(key) ?? []).reduce((total, d) => total + (d.valueCents ?? 0), 0)
  const openDeals = deals.filter((d) => d.stage !== 'won' && d.stage !== 'lost')
  const recurringMonthly = deals.filter((d) => d.kind === 'recurring' && d.stage === 'won').reduce((total, d) => total + (d.valueCents ?? 0), 0)

  const [chipPicked, setChipPicked] = useState(false)
  useEffect(() => {
    if (chipPicked || !list.data) return
    setChipPicked(true)
    const first = COLUMNS.find((c) => (byColumn.get(c.key) ?? []).length > 0)
    if (first) setChip(first.key)
  }, [chipPicked, list.data, byColumn])

  const open = (d: DealListItem) => navigate(`/comercial/negocios/${d.id}`)
  const filtered = Boolean(debounced) || kind !== 'all' || alert !== null

  const won = byColumn.get('won') ?? []
  const lost = byColumn.get('lost') ?? []
  const wonCents = sum('won')
  const lostCents = sum('lost')
  const conversionBps = won.length + lost.length > 0 ? Math.round((won.length / (won.length + lost.length)) * 10_000) : null
  const openCents = openDeals.reduce((t, d) => t + (d.valueCents ?? 0), 0)
  const recurringWon = won.filter((d) => d.kind === 'recurring').length
  const closedKey: 'won' | 'lost' = chip === 'lost' ? 'lost' : 'won'
  const closed = [...(closedKey === 'won' ? won : lost)].sort((x, y) => (y.closedOn ?? '').localeCompare(x.closedOn ?? ''))

  return (
    <div className="ac cm-deals">
      {/* Linha de números (Figma, Etapa 10 › Comercial · Negócios). Segue o filtro de tipo e a busca. */}
      <div className="ac-row ac-row--four ac-row--stats">
        <IvKpi
          label="Em aberto"
          value={list.data ? <Money cents={openCents} size="hero" /> : '-'}
          foot={
            list.data
              ? `${openDeals.length === 1 ? '1 negócio' : `${openDeals.length} negócios`} no funil${s && s.noValueCount > 0 ? ` · ${s.noValueCount} sem valor` : ''}`
              : undefined
          }
        />
        <IvKpi
          label="Recorrente por mês"
          value={list.data ? <Money cents={recurringMonthly} size="hero" tone={recurringMonthly > 0 ? 'up' : undefined} /> : '-'}
          foot={list.data ? (recurringWon === 1 ? '1 contrato ganho' : `${recurringWon} contratos ganhos`) : undefined}
        />
        <IvKpi
          label="Ganhos"
          value={list.data ? <Money cents={wonCents} size="hero" tone={wonCents > 0 ? 'up' : undefined} /> : '-'}
          meta={conversionBps !== null ? <Pill tone="good">{`${bps(conversionBps, 0)} de conversão`}</Pill> : undefined}
          foot={list.data ? `${won.length === 1 ? '1 negócio' : `${won.length} negócios`} em ${year()}` : undefined}
          assumptions={{ conversao: 'Ganhos dividido por ganhos mais perdidos, só os fechados neste ano.' }}
        />
        <IvKpi
          label="Perdidos"
          value={list.data ? <Money cents={lostCents} size="hero" tone={lostCents > 0 ? 'down' : undefined} /> : '-'}
          foot={list.data ? `${lost.length === 1 ? '1 negócio' : `${lost.length} negócios`} em ${year()}` : undefined}
        />
      </div>

      <section className="card cm-board-card">
        <header className="card__head">
          <div>
            <h2 className="card__title">Funil</h2>
            <p className="card__sub">Do primeiro contato até o dinheiro entrar</p>
          </div>
        </header>
        <div className="cm-toolbar">
          <Segmented
            ariaLabel="Tipo de negócio"
            value={kind}
            onChange={(next) => setParam('tipo', next === 'all' ? null : next)}
            options={[
              { value: 'all', label: 'Todos' },
              { value: 'one_off', label: 'Pontuais' },
              { value: 'recurring', label: 'Recorrentes' },
            ]}
          />
          <div className="search-field cm-toolbar__search">
            <Icon name="search" size={15} />
            <TextInput value={search} onChange={setSearch} placeholder="Negócio ou empresa" ariaLabel="Buscar negócios" />
          </div>
          <div className="cm-toolbar__end">
            <Segmented
              ariaLabel="Vista"
              value={view}
              onChange={(next) => setParam('vista', next === 'funil' ? null : next)}
              options={[
                { value: 'funil', label: 'Funil' },
                { value: 'lista', label: 'Lista' },
              ]}
            />
            <Button icon="calculator" onClick={onSimulate} title="Calcular preço">
              <span className="label-desktop">Calcular preço</span>
            </Button>
            <Button variant="primary" icon="plus" onClick={onNewDeal}>
              Novo negócio
            </Button>
          </div>
        </div>

        {s && (ALERT_KEYS.some((a) => s.alerts[a] > 0) || alert) && (
          <div className="cx-pills" role="group" aria-label="Alertas do funil">
            {ALERT_KEYS.filter((a) => s.alerts[a] > 0).map((a) => (
              <StatPill
                key={a}
                value={s.alerts[a]}
                label={ALERT_PILL[a].label(s.alerts[a])}
                tone={ALERT_PILL[a].tone}
                active={alert === a}
                onClick={() => setParam('alerta', alert === a ? null : a)}
              />
            ))}
            {alert && (
              <Button variant="quiet" size="sm" icon="x" onClick={() => setParam('alerta', null)}>
                Limpar filtro
              </Button>
            )}
          </div>
        )}

        {list.isError ? (
          <LoadError title="Falha ao carregar" body="Não foi possível carregar os negócios agora. Tente de novo em instantes." onRetry={() => list.refetch()} retrying={list.isFetching} />
        ) : !list.data ? (
          <SkeletonLines lines={5} />
        ) : deals.length === 0 && !filtered ? (
          <EmptyState
            icon="target"
            title="Nenhum negócio ainda"
            body="Um negócio nasce no primeiro contato, antes de qualquer orçamento. Registre quem te procurou e acompanhe até fechar."
            action={
              <Button variant="primary" icon="plus" onClick={onNewDeal}>
                Novo negócio
              </Button>
            }
          />
        ) : view === 'lista' ? (
          <DealTable deals={deals} onOpen={open} mobile={mobile} />
        ) : (
          <>
            {/* Régua do funil: as sete etapas com valor e quantidade. No desktop leva
                até a coluna (Ganho e Perdido trocam a lista de fechados embaixo); no
                celular escolhe a coluna mostrada. */}
            <div className="cx-strip" role="tablist" aria-label="Etapas do funil">
              {COLUMNS.map((c) => {
                const count = (byColumn.get(c.key) ?? []).length
                return (
                  <button
                    key={c.key}
                    type="button"
                    role="tab"
                    aria-selected={chip === c.key}
                    className={`cx-strip__cell cx-strip__cell--${c.key}${chip === c.key ? ' is-active' : ''}`}
                    onClick={() => {
                      setChip(c.key)
                      const target = c.key === 'won' || c.key === 'lost' ? 'cm-closed' : `cx-col-${c.key}`
                      document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' })
                    }}
                  >
                    <span className="cx-eyebrow">{c.label}</span>
                    <strong className="tabular">{money(sum(c.key))}</strong>
                    <span className="cx-strip__count tabular">{count === 1 ? '1 negócio' : `${count} negócios`}</span>
                  </button>
                )
              })}
            </div>
            {openDeals.length === 0 ? (
              <p className="pl-alert cm-alert">
                <Icon name="info" size={15} />
                <span>
                  {filtered
                    ? 'Nenhum negócio aberto com esse filtro.'
                    : 'Nenhum negócio aberto agora: o funil está vazio da primeira à quinta etapa. Registrar os próximos contatos aqui mostra quanto ainda pode entrar.'}
                </span>
              </p>
            ) : (
              <div className="cx-board cm-board" role="list" aria-label="Negócios por etapa">
                {OPEN_COLUMNS.map((c) => {
                  const column = byColumn.get(c.key) ?? []
                  const total = sum(c.key)
                  const noValue = column.length > 0 && total === 0
                  // Etapa vazia fica recolhida numa faixa estreita: não estica o
                  // funil com colunas em branco. Um clique abre (e fecha de novo).
                  const empty = column.length === 0
                  const collapsed = empty && !opened.has(c.key)
                  const toggle = () =>
                    setOpened((prev) => {
                      const next = new Set(prev)
                      if (next.has(c.key)) next.delete(c.key)
                      else next.add(c.key)
                      return next
                    })
                  return (
                    <section
                      key={c.key}
                      id={`cx-col-${c.key}`}
                      className={`cx-col cx-col--${c.key}${collapsed ? ' is-collapsed' : ''}${chip === c.key ? ' is-chip-active' : ''}`}
                      role="listitem"
                      aria-label={`${c.label}: ${column.length}`}
                    >
                      {collapsed && (
                        <button
                          type="button"
                          className="cx-col__toggle"
                          onClick={toggle}
                          aria-expanded={false}
                          title={`${c.label}: nenhum negócio. Clique para abrir`}
                        >
                          <span className="cx-col__toggle-count tabular">0</span>
                          <span className="cx-col__toggle-label">{c.label}</span>
                        </button>
                      )}
                      <header className="cx-col__head">
                        <span>
                          <span className="cx-eyebrow">{c.label}</span>
                          <span className="cx-col__value tabular">{noValue ? 'valor não informado' : money(total)}</span>
                        </span>
                        <span className="cx-col__count tabular">{column.length}</span>
                      </header>
                      {column.length === 0 ? (
                        <p className="cx-col__empty">
                          {c.empty}
                          {!collapsed && (
                            <button type="button" className="cx-col__collapse" onClick={toggle}>
                              Recolher
                            </button>
                          )}
                        </p>
                      ) : (
                        column.map((d) => <DealCard key={d.id} deal={d} onOpen={() => open(d)} />)
                      )}
                    </section>
                  )
                })}
              </div>
            )}
          </>
        )}
      </section>

      {list.data && view === 'funil' && (deals.length > 0 || filtered) && (
        <section className="card card--flush cm-closed" id="cm-closed">
          <header className="card__head" style={{ padding: 'var(--sp-6) var(--sp-6) 0' }}>
            <div>
              <h2 className="card__title">
                {closedKey === 'won' ? 'Ganhos' : 'Perdidos'} · {closed.length}
              </h2>
              <p className="card__sub">Fechados em {year()}, mais recentes primeiro</p>
            </div>
            <Segmented
              ariaLabel="Fechados"
              value={closedKey}
              onChange={(next) => setChip(next)}
              options={[
                { value: 'won', label: 'Ganhos' },
                { value: 'lost', label: 'Perdidos' },
              ]}
            />
          </header>
          {closed.length === 0 ? (
            <EmptyState icon="info" title={closedKey === 'won' ? 'Nenhum negócio ganho no ano' : 'Nenhum negócio perdido no ano'} />
          ) : (
            <ClosedList deals={closed} onOpen={open} mobile={mobile} />
          )}
        </section>
      )}
    </div>
  )
}

/** Ganhos ou perdidos do ano: tabela no web, lista com "›" no celular (§3 do handoff). */
function ClosedList({ deals, onOpen, mobile }: { deals: DealListItem[]; onOpen: (d: DealListItem) => void; mobile: boolean }) {
  const value = (d: DealListItem) =>
    d.valueCents ? `${money(d.valueCents)}${d.kind === 'recurring' ? '/mês' : ''}` : 'sem valor'
  if (mobile) {
    return (
      <ul className="cm-list">
        {deals.map((d) => (
          <ListRow
            key={d.id}
            as="li"
            variant="mobile"
            title={d.clientName ?? 'Sem empresa'}
            meta={`${d.title} · ${d.kind === 'recurring' ? 'Recorrente' : 'Pontual'}`}
            value={value(d)}
            valueMeta={fmtDate(d.closedOn)}
            onOpen={() => onOpen(d)}
          />
        ))}
      </ul>
    )
  }
  return (
    <div className="table-wrap">
      <table className="table table--clickable cx-table cm-table">
        <thead>
          <tr>
            <th scope="col">Empresa</th>
            <th scope="col">Negócio</th>
            <th scope="col">Tipo</th>
            <th scope="col">Fechado em</th>
            <th scope="col" className="table__num">
              Valor
            </th>
          </tr>
        </thead>
        <tbody>
          {deals.map((d) => (
            <tr key={d.id} tabIndex={0} onClick={() => onOpen(d)} onKeyDown={(event) => event.key === 'Enter' && onOpen(d)}>
              <td>
                <span className="cx-row__title">{d.clientName ?? 'Sem empresa'}</span>
                {d.origin && <span className="cx-row__sub">{ORIGIN_LABEL[d.origin].toLowerCase()}</span>}
              </td>
              <td>{d.title}</td>
              <td>
                <Pill tone={d.kind === 'recurring' ? 'info' : 'neutral'}>{d.kind === 'recurring' ? 'Recorrente' : 'Pontual'}</Pill>
              </td>
              <td className="tabular">{fmtDate(d.closedOn)}</td>
              <td className="table__num">
                <strong className="tabular">{value(d)}</strong>
                {d.stage === 'lost' && d.lostReason && <span className="cx-row__sub">{d.lostReason}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DealCard({ deal: d, onOpen }: { deal: DealListItem; onOpen: () => void }) {
  const closed = d.stage === 'won' || d.stage === 'lost'
  const overdue = d.alerts.includes('overdue_step')
  const missingStep = !closed && !d.nextStep
  return (
    <article className={`cx-card${closed ? ' cx-card--closed' : ''}`}>
      <button type="button" className="cx-card__open" onClick={onOpen}>
        <span className="cx-card__top">
          <span className="cx-card__company">{d.clientName ?? 'Sem empresa'}</span>
          <OriginTag origin={d.origin} />
        </span>
        <span className="cx-card__title">{d.title}</span>
        <span className="cx-card__value">
          {d.valueCents ? (
            <strong className="tabular">
              {money(d.valueCents)}
              {d.kind === 'recurring' ? <span className="cx-card__per">/mês</span> : null}
            </strong>
          ) : (
            <strong className="cx-card__novalue">sem valor</strong>
          )}
          <span className="cx-card__days tabular">
            {closed ? fmtDate(d.closedOn) : d.daysInStage === 0 ? 'hoje' : `${d.daysInStage} ${d.daysInStage === 1 ? 'dia' : 'dias'}`}
          </span>
        </span>
        {d.stage === 'lost' ? (
          d.lostReason && <span className="cx-card__step">{d.lostReason}</span>
        ) : !closed ? (
          <span className={`cx-card__step${missingStep || overdue ? ' is-alert' : ''}`}>
            {missingStep ? 'Sem próximo passo agendado' : `${d.nextStep}${d.nextStepOn ? ` até ${fmtDate(d.nextStepOn).slice(0, 5)}` : ''}`}
          </span>
        ) : null}
      </button>
      <div className="cx-card__foot">
        <Tag>{d.kind === 'recurring' ? 'Recorrente' : 'Pontual'}</Tag>
        {!closed && !d.paused && <DealStageControl deal={d} compact />}
      </div>
    </article>
  )
}

function DealTable({ deals, onOpen, mobile }: { deals: DealListItem[]; onOpen: (d: DealListItem) => void; mobile: boolean }) {
  if (deals.length === 0) {
    return <EmptyState icon="search" title="Nada com esse filtro" body="Nenhum negócio combina com a busca ou o filtro." />
  }
  const stageLabel = (d: DealListItem) => (d.stage === 'won' ? 'Ganho' : d.stage === 'lost' ? 'Perdido' : d.paused ? 'Geladeira' : STAGE_LABEL[d.stage])
  if (mobile) {
    return (
      <ul className="cm-list">
        {deals.map((d) => (
          <ListRow
            key={d.id}
            as="li"
            variant="mobile"
            title={d.title}
            meta={`${d.clientName ?? 'Sem empresa'} · ${stageLabel(d)}`}
            value={d.valueCents ? money(d.valueCents) : 'sem valor'}
            valueMeta={d.stage === 'won' || d.stage === 'lost' ? fmtDate(d.closedOn) : (d.nextStep ?? 'sem próximo passo')}
            onOpen={() => onOpen(d)}
          />
        ))}
      </ul>
    )
  }
  return (
    <div className="cm-table-box">
      <div className="table-wrap">
        <table className="table table--stack-mobile table--stack-compact table--clickable">
          <thead>
            <tr>
              <th scope="col">Negócio</th>
              <th scope="col">Etapa</th>
              <th scope="col">Próximo passo</th>
              <th scope="col" className="table__num">
                Valor
              </th>
            </tr>
          </thead>
          <tbody>
            {deals.map((d) => (
              <tr key={d.id} tabIndex={0} onClick={() => onOpen(d)} onKeyDown={(event) => event.key === 'Enter' && onOpen(d)}>
                <td data-label="__lead">
                  <strong style={{ fontWeight: 600 }}>{d.title}</strong>
                  <span className="muted" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>
                    {d.clientName ?? 'Sem empresa'}
                  </span>
                </td>
                <td data-label="Etapa">
                  {d.stage === 'won' ? <Tag tone="good">Ganho</Tag> : d.stage === 'lost' ? <Tag>Perdido</Tag> : d.paused ? <Tag>Geladeira</Tag> : STAGE_LABEL[d.stage]}
                </td>
                <td data-label="Próximo passo">
                  {d.stage === 'won' || d.stage === 'lost' ? (
                    <span className="muted">fechado em {fmtDate(d.closedOn)}</span>
                  ) : (
                    (d.nextStep ?? <span className="muted">sem próximo passo</span>)
                  )}
                </td>
                <td className="table__num" data-label="Valor">
                  {d.valueCents ? <strong className="tabular">{money(d.valueCents)}</strong> : <span className="muted">sem valor</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
