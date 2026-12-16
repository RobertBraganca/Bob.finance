import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { LIFECYCLE_LABEL, STAGE_LABEL, type Lifecycle } from '@shared/comercial'
import { Card, EmptyState, Icon, SkeletonLines, TextInput } from '../../components/ui'
import { date as fmtDate, money } from '../../lib/format'
import { todayIso } from '../../lib/period'
import { useCompanies, useDeals, usePeople } from './useComercial'
import { OriginTag, Panel, Tag } from './ui'
import type { CompanyRow } from './types'

/**
 * Base comercial (docs/specs/comercial; desenho "32 · Base comercial" do
 * BERA.OS): empresas, pessoas e negócios como recortes de uma base só. Os
 * recortes rápidos ficam em cima, os filtros por ciclo de vida ao lado.
 * Aba, recorte e filtros ficam no endereço.
 */

type Slice = 'all' | 'recurring' | 'open_deals' | 'no_touch_30' | 'no_company'
const SLICES: Array<{ value: Slice; label: string }> = [
  { value: 'all', label: 'Tudo' },
  { value: 'recurring', label: 'Clientes recorrentes' },
  { value: 'open_deals', label: 'Com negócio aberto' },
  { value: 'no_touch_30', label: 'Sem conversa há 30 dias' },
  { value: 'no_company', label: 'Negócios sem empresa' },
]
const LIFECYCLES: Lifecycle[] = ['lead', 'qualified', 'client', 'recurring_client', 'former']

const LIFECYCLE_TONE: Record<Lifecycle, 'good' | 'dark' | undefined> = {
  lead: undefined,
  qualified: 'dark',
  client: 'good',
  recurring_client: 'good',
  former: undefined,
}

function relativeTouch(on: string | null) {
  if (!on) return null
  const today = todayIso()
  if (on === today) return 'hoje'
  return fmtDate(on).slice(0, 5)
}

export function BaseTab() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const view = params.get('ver') === 'pessoas' ? 'pessoas' : 'empresas'
  const slice = (SLICES.find((s) => s.value === params.get('recorte'))?.value ?? 'all') as Slice
  const cycles = new Set((params.get('ciclo') ?? '').split(',').filter((c): c is Lifecycle => LIFECYCLES.includes(c as Lifecycle)))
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

  const companies = useCompanies(slice === 'no_company' ? 'no_company' : 'all', debounced)
  const people = usePeople(view === 'pessoas' ? debounced : '')
  const deals = useDeals({ view: 'open' })
  const all = companies.data?.companies ?? []
  const openDeals = deals.data?.summary.openCount ?? 0

  const sliced = useMemo(() => {
    const cutoff = (() => {
      const d = new Date()
      d.setDate(d.getDate() - 30)
      return d.toISOString().slice(0, 10)
    })()
    return all.filter((c) => {
      if (slice === 'recurring') return c.lifecycle === 'recurring_client'
      if (slice === 'open_deals') return c.openDeals > 0
      if (slice === 'no_touch_30') return !c.lastTouchOn || c.lastTouchOn < cutoff
      return true
    })
  }, [all, slice])
  const rows = cycles.size ? sliced.filter((c) => cycles.has(c.lifecycle)) : sliced
  const countBy = (l: Lifecycle) => sliced.filter((c) => c.lifecycle === l).length
  const toggleCycle = (l: Lifecycle) => {
    const next = new Set(cycles)
    if (next.has(l)) next.delete(l)
    else next.add(l)
    setParam('ciclo', next.size ? [...next].join(',') : null)
  }

  return (
    <div className="stack stack--loose">
      <div className="cx-tabs" role="tablist" aria-label="Base comercial">
        <button type="button" role="tab" aria-selected={view === 'empresas'} className={`cx-tabs__tab${view === 'empresas' ? ' is-active' : ''}`} onClick={() => setParam('ver', null)}>
          Empresas <span className="cx-tabs__count tabular">{companies.data?.counts.all ?? '…'}</span>
        </button>
        <button type="button" role="tab" aria-selected={view === 'pessoas'} className={`cx-tabs__tab${view === 'pessoas' ? ' is-active' : ''}`} onClick={() => setParam('ver', 'pessoas')}>
          Pessoas <span className="cx-tabs__count tabular">{people.data ? people.data.people.length : '…'}</span>
        </button>
        <button type="button" role="tab" aria-selected={false} className="cx-tabs__tab" onClick={() => navigate('/comercial/negocios')}>
          Negócios <span className="cx-tabs__count tabular">{openDeals === 1 ? '1 aberto' : `${openDeals} abertos`}</span>
        </button>
        <div className="search-field cx-tabs__search">
          <Icon name="search" size={15} />
          <TextInput value={search} onChange={setSearch} placeholder={view === 'empresas' ? 'Nome ou setor' : 'Nome, e-mail ou cargo'} ariaLabel="Buscar nos clientes" />
        </div>
      </div>

      {view === 'pessoas' ? (
        <PeopleTable q={debounced} />
      ) : (
        <>
          <div className="cx-slices" role="group" aria-label="Recortes">
            <span className="cx-eyebrow">Recortes</span>
            {SLICES.map((s) => (
              <button
                key={s.value}
                type="button"
                className={`cx-slice${slice === s.value ? ' is-active' : ''}`}
                aria-pressed={slice === s.value}
                onClick={() => setParam('recorte', s.value === 'all' ? null : s.value)}
              >
                {s.label}
                {s.value === 'no_company' && companies.data ? <span className="tabular"> {companies.data.counts.no_company}</span> : null}
              </button>
            ))}
          </div>

          {slice === 'no_company' ? (
            <OrphanDeals data={companies.data} loading={!companies.data} />
          ) : (
            <div className="cx-base">
              <aside className="cx-base__filters" aria-label="Filtros">
                <Panel label="Ciclo de vida">
                  <ul className="cx-checks">
                    {LIFECYCLES.map((l) => (
                      <li key={l}>
                        <label className="cx-check">
                          <input type="checkbox" className="checkbox" checked={cycles.has(l)} onChange={() => toggleCycle(l)} />
                          <span>{LIFECYCLE_LABEL[l]}</span>
                          <span className="cx-check__count tabular">{countBy(l)}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </Panel>
              </aside>
              <div className="cx-base__table">
                {companies.isError ? (
                  <Card>
                    <EmptyState icon="alert" title="Falha ao carregar" body="Não foi possível carregar os clientes agora." />
                  </Card>
                ) : !companies.data ? (
                  <Card>
                    <SkeletonLines lines={6} />
                  </Card>
                ) : rows.length === 0 ? (
                  <Card>
                    <EmptyState icon="search" title="Nenhuma empresa aqui" body={debounced ? 'Nada combina com a busca.' : 'Nenhuma empresa neste recorte.'} />
                  </Card>
                ) : (
                  <CompaniesTable rows={rows} total={all.length} onOpen={(c) => navigate(`/comercial/empresas/${c.id}`)} />
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function CompaniesTable({ rows, total, onOpen }: { rows: CompanyRow[]; total: number; onOpen: (c: CompanyRow) => void }) {
  return (
    <Panel flush>
      <div className="table-wrap">
        <table className="table table--stack-mobile table--stack-compact table--clickable cx-table">
          <thead>
            <tr>
              <th scope="col">Empresa</th>
              <th scope="col">Ciclo</th>
              <th scope="col">Último toque</th>
              <th scope="col" className="table__num">
                Neg.
              </th>
              <th scope="col" className="table__num">
                Receita no ano
              </th>
              <th scope="col">Procedência</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} tabIndex={0} onClick={() => onOpen(c)} onKeyDown={(event) => event.key === 'Enter' && onOpen(c)}>
                <td data-label="__lead">
                  <span className="cx-row__title">{c.name}</span>
                  <span className="cx-row__sub">{c.segment ?? 'sem setor'}</span>
                </td>
                <td data-label="Ciclo">
                  <Tag tone={LIFECYCLE_TONE[c.lifecycle]}>{LIFECYCLE_LABEL[c.lifecycle]}</Tag>
                </td>
                <td data-label="Último toque" className="tabular">
                  {relativeTouch(c.lastTouchOn) ?? <span className="cx-warn">nunca</span>}
                </td>
                <td data-label="Negócios abertos" className="table__num tabular">
                  {c.openDeals}
                </td>
                <td className="table__num" data-label="Receita no ano">
                  {c.revenueYearCents ? <span className="tabular">{money(c.revenueYearCents)}</span> : <span className="muted">-</span>}
                </td>
                <td data-label="Procedência">{c.origin ? <OriginTag origin={c.origin} /> : c.originLabel ? <Tag>{c.originLabel}</Tag> : <span className="muted">-</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="cx-panel__foot">
        <span>
          Mostrando {rows.length} de {total} {total === 1 ? 'empresa' : 'empresas'}
        </span>
      </div>
    </Panel>
  )
}

function OrphanDeals({ data, loading }: { data: ReturnType<typeof useCompanies>['data']; loading: boolean }) {
  const navigate = useNavigate()
  if (loading || !data)
    return (
      <Card>
        <SkeletonLines lines={4} />
      </Card>
    )
  if (data.orphanDeals.length === 0)
    return (
      <Card>
        <EmptyState icon="check" title="Todo negócio tem empresa" />
      </Card>
    )
  return (
    <Panel label="Negócios sem empresa" count={data.orphanDeals.length}>
      <p className="cx-note">Abra o negócio e ligue a uma empresa em "O que foi combinado".</p>
      {data.orphanDeals.map((d) => (
        <button key={d.id} type="button" className="cx-row cx-row--button" onClick={() => navigate(`/comercial/negocios/${d.id}`)}>
          <span className="cx-row__main">
            <span className="cx-row__title">{d.title}</span>
            <span className="cx-row__sub">aberto em {fmtDate(d.openedOn)}</span>
          </span>
          <span className="cx-row__right row" style={{ gap: 'var(--sp-3)' }}>
            <span className="tabular">{d.valueCents ? money(d.valueCents) : 'sem valor'}</span>
            <Tag>{STAGE_LABEL[d.stage]}</Tag>
          </span>
        </button>
      ))}
    </Panel>
  )
}

function PeopleTable({ q }: { q: string }) {
  const navigate = useNavigate()
  const list = usePeople(q)
  const rows = list.data?.people ?? []
  if (list.isError)
    return (
      <Card>
        <EmptyState icon="alert" title="Falha ao carregar" body="Não foi possível carregar as pessoas agora." />
      </Card>
    )
  if (!list.data)
    return (
      <Card>
        <SkeletonLines lines={5} />
      </Card>
    )
  if (rows.length === 0)
    return (
      <Card>
        <EmptyState icon="user" title="Nenhuma pessoa" body={q ? 'Nada combina com a busca.' : 'Cadastre as pessoas na ficha de cada empresa.'} />
      </Card>
    )
  return (
    <Panel flush>
      <div className="table-wrap">
        <table className="table table--stack-mobile table--stack-compact table--clickable cx-table">
          <thead>
            <tr>
              <th scope="col">Pessoa</th>
              <th scope="col">Empresa</th>
              <th scope="col">Contato</th>
              <th scope="col">Último toque</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} tabIndex={0} onClick={() => navigate(`/comercial/pessoas/${p.id}`)} onKeyDown={(event) => event.key === 'Enter' && navigate(`/comercial/pessoas/${p.id}`)}>
                <td data-label="__lead">
                  <span className="cx-row__title">
                    {p.name} {p.isPrimary && <Tag tone="dark">Principal</Tag>}
                  </span>
                  <span className="cx-row__sub">{p.role ?? 'sem cargo'}</span>
                </td>
                <td data-label="Empresa">{p.clientName ?? <span className="muted">sem empresa</span>}</td>
                <td data-label="Contato">{[p.email, p.phone].filter(Boolean).join(' · ') || <span className="muted">-</span>}</td>
                <td data-label="Último toque" className="tabular">
                  {relativeTouch(p.lastTouchOn) ?? <span className="cx-warn">nunca</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}
