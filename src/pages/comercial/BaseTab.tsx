import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { LIFECYCLE_LABEL, ORIGIN_LABEL, STAGE_LABEL, type Lifecycle } from '@shared/comercial'
import { Button, EmptyState, LoadError, Icon, ListRow, Money, Pill, Segmented, SkeletonLines, TextInput, type PillTone } from '../../components/ui'
import { useIsMobile } from '../../hooks/use-mobile'
import { IvKpi } from '../debt/EndividamentoParts'
import { CmFigure } from './painel/PainelParts'
import { date as fmtDate, money } from '../../lib/format'
import { todayIso } from '../../lib/period'
import { useCompanies, useDeals, usePeople } from './useComercial'
import { Tag } from './ui'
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
  { value: 'recurring', label: 'Recorrentes' },
  { value: 'open_deals', label: 'Com negócio aberto' },
  { value: 'no_touch_30', label: 'Sem conversa há 30 dias' },
  { value: 'no_company', label: 'Negócios sem empresa' },
]
const LIFECYCLES: Lifecycle[] = ['lead', 'qualified', 'client', 'recurring_client', 'former']

/** Tom do selo de ciclo (Figma, Etapa 10 › Clientes): lead em âmbar, cliente em verde, recorrente em azul. */
const LIFECYCLE_TONE: Record<Lifecycle, PillTone> = {
  lead: 'warning',
  qualified: 'neutral',
  client: 'good',
  recurring_client: 'info',
  former: 'neutral',
}

function relativeTouch(on: string | null) {
  if (!on) return null
  const today = todayIso()
  if (on === today) return 'hoje'
  return fmtDate(on).slice(0, 5)
}

export function BaseTab({ onNewCompany }: { onNewCompany: () => void }) {
  const navigate = useNavigate()
  const mobile = useIsMobile()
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

  const allCount = (l: Lifecycle) => all.filter((c) => c.lifecycle === l).length
  const clientsCount = allCount('client') + allCount('recurring_client')
  const revenueYear = all.reduce((t, c) => t + (c.revenueYearCents ?? 0), 0)
  const withOpen = all.filter((c) => c.openDeals > 0).length
  const peopleCount = people.data?.people.length ?? null
  const noTouchAtAll = all.length > 0 && all.every((c) => !c.lastTouchOn)
  const orphanCount = companies.data?.counts.no_company ?? 0
  const sliceOptions = SLICES.filter((s) => s.value !== 'no_company' || orphanCount > 0 || slice === 'no_company').map((s) =>
    s.value === 'no_company' ? { value: s.value, label: `${s.label} · ${orphanCount}` } : s,
  )

  return (
    <div className="ac cm-base">
      {/* Linha de números (Figma, Etapa 10 › Comercial · Clientes). */}
      <div className="ac-row ac-row--four ac-row--stats">
        <IvKpi
          label="Empresas"
          value={<CmFigure>{companies.data ? companies.data.counts.all : '-'}</CmFigure>}
          foot={
            companies.data
              ? [
                  `${clientsCount} ${clientsCount === 1 ? 'cliente' : 'clientes'}`,
                  `${allCount('recurring_client')} ${allCount('recurring_client') === 1 ? 'recorrente' : 'recorrentes'}`,
                  `${allCount('lead')} ${allCount('lead') === 1 ? 'lead' : 'leads'}`,
                ].join(' · ')
              : undefined
          }
        />
        <IvKpi label="Pessoas" value={<CmFigure>{peopleCount ?? '-'}</CmFigure>} foot="contatos nas empresas" />
        <IvKpi
          label="Negócios abertos"
          value={<CmFigure>{deals.data ? openDeals : '-'}</CmFigure>}
          foot={companies.data ? (withOpen === 0 ? 'nenhuma empresa com negócio aberto' : `em ${withOpen} ${withOpen === 1 ? 'empresa' : 'empresas'}`) : undefined}
        />
        <IvKpi
          label="Receita no ano"
          value={companies.data ? <Money cents={revenueYear} size="hero" tone={revenueYear > 0 ? 'up' : undefined} /> : '-'}
          foot={companies.data ? `soma das ${all.length} ${all.length === 1 ? 'empresa' : 'empresas'}` : undefined}
        />
      </div>

      <section className="card cm-base-card">
        <header className="card__head">
          <div>
            <h2 className="card__title">Empresas e pessoas</h2>
            <p className="card__sub">Em que pé está cada uma e a última conversa</p>
          </div>
        </header>
        <div className="cm-toolbar">
          <Segmented
            ariaLabel="Ver empresas ou pessoas"
            value={view}
            onChange={(next) => setParam('ver', next === 'empresas' ? null : next)}
            options={[
              { value: 'empresas', label: `Empresas${companies.data ? ` · ${companies.data.counts.all}` : ''}` },
              { value: 'pessoas', label: `Pessoas${peopleCount !== null ? ` · ${peopleCount}` : ''}` },
            ]}
          />
          {view === 'empresas' && (
            <Segmented ariaLabel="Recortes" value={slice} onChange={(next) => setParam('recorte', next === 'all' ? null : next)} options={sliceOptions} />
          )}
          <div className="cm-toolbar__end">
            <div className="search-field cm-toolbar__search">
              <Icon name="search" size={15} />
              <TextInput value={search} onChange={setSearch} placeholder={view === 'empresas' ? 'Nome ou setor' : 'Nome, e-mail ou cargo'} ariaLabel="Buscar nos clientes" />
            </div>
            <Button variant="primary" icon="plus" onClick={onNewCompany}>
              Nova empresa
            </Button>
          </div>
        </div>

        {view === 'pessoas' ? (
          <PeopleTable q={debounced} mobile={mobile} />
        ) : slice === 'no_company' ? (
          <OrphanDeals data={companies.data} loading={!companies.data} />
        ) : (
          <>
            <div className="cm-chips" role="group" aria-label="Ciclo de vida">
              {LIFECYCLES.map((l) => (
                <button
                  key={l}
                  type="button"
                  className={`cm-chip cm-chip--${LIFECYCLE_TONE[l]}${cycles.has(l) ? ' is-active' : ''}`}
                  aria-pressed={cycles.has(l)}
                  onClick={() => toggleCycle(l)}
                >
                  {LIFECYCLE_LABEL[l]} · <span className="tabular">{countBy(l)}</span>
                </button>
              ))}
            </div>
            {companies.isError ? (
              <LoadError title="Falha ao carregar" body="Não foi possível carregar os clientes agora." onRetry={() => companies.refetch()} retrying={companies.isFetching} />
            ) : !companies.data ? (
              <SkeletonLines lines={6} />
            ) : rows.length === 0 ? (
              <EmptyState icon="search" title="Nenhuma empresa aqui" body={debounced ? 'Nada combina com a busca.' : 'Nenhuma empresa neste recorte.'} />
            ) : (
              <CompaniesTable rows={rows} total={all.length} mobile={mobile} onOpen={(c) => navigate(`/comercial/empresas/${c.id}`)} />
            )}
            {noTouchAtAll && (
              <p className="pl-alert cm-alert">
                <Icon name="info" size={15} />
                <span>Nenhuma empresa tem conversa registrada ("nunca"). Registrar o último toque é o que faz o recorte "Sem conversa há 30 dias" funcionar.</span>
              </p>
            )}
          </>
        )}
      </section>
    </div>
  )
}

function CompaniesTable({ rows, total, mobile, onOpen }: { rows: CompanyRow[]; total: number; mobile: boolean; onOpen: (c: CompanyRow) => void }) {
  const foot = (
    <p className="cm-foot">
      Mostrando {rows.length} de {total} {total === 1 ? 'empresa' : 'empresas'}
    </p>
  )
  if (mobile) {
    return (
      <>
        <ul className="cm-list">
          {rows.map((c) => (
            <ListRow
              key={c.id}
              as="li"
              variant="mobile"
              title={c.name}
              meta={`${LIFECYCLE_LABEL[c.lifecycle]} · ${c.segment ?? 'sem setor'}`}
              value={c.revenueYearCents ? money(c.revenueYearCents) : '-'}
              valueMeta={relativeTouch(c.lastTouchOn) ? `toque ${relativeTouch(c.lastTouchOn)}` : 'nunca'}
              onOpen={() => onOpen(c)}
            />
          ))}
        </ul>
        {foot}
      </>
    )
  }
  return (
    <>
      <div className="table-wrap">
        <table className="table table--clickable cx-table cm-table">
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
                  <Pill tone={LIFECYCLE_TONE[c.lifecycle]}>{LIFECYCLE_LABEL[c.lifecycle]}</Pill>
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
                <td data-label="Procedência">{c.origin ? ORIGIN_LABEL[c.origin] : (c.originLabel ?? <span className="muted">-</span>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {foot}
    </>
  )
}

function OrphanDeals({ data, loading }: { data: ReturnType<typeof useCompanies>['data']; loading: boolean }) {
  const navigate = useNavigate()
  if (loading || !data) return <SkeletonLines lines={4} />
  if (data.orphanDeals.length === 0) return <EmptyState icon="check" title="Todo negócio tem empresa" />
  return (
    <div className="cm-orphans">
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
    </div>
  )
}

function PeopleTable({ q, mobile }: { q: string; mobile: boolean }) {
  const navigate = useNavigate()
  const list = usePeople(q)
  const rows = list.data?.people ?? []
  if (list.isError) return <LoadError title="Falha ao carregar" body="Não foi possível carregar as pessoas agora." onRetry={() => list.refetch()} retrying={list.isFetching} />
  if (!list.data) return <SkeletonLines lines={5} />
  if (rows.length === 0) return <EmptyState icon="user" title="Nenhuma pessoa" body={q ? 'Nada combina com a busca.' : 'Cadastre as pessoas na ficha de cada empresa.'} />
  if (mobile) {
    return (
      <ul className="cm-list">
        {rows.map((p) => (
          <ListRow
            key={p.id}
            as="li"
            variant="mobile"
            title={p.isPrimary ? `${p.name} · principal` : p.name}
            meta={[p.role ?? 'sem cargo', p.clientName ?? 'sem empresa'].join(' · ')}
            valueMeta={relativeTouch(p.lastTouchOn) ? `toque ${relativeTouch(p.lastTouchOn)}` : 'nunca'}
            onOpen={() => navigate(`/comercial/pessoas/${p.id}`)}
          />
        ))}
      </ul>
    )
  }
  return (
    <>
      <div className="table-wrap">
        <table className="table table--clickable cx-table cm-table">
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
                    {p.name} {p.isPrimary && <Pill>Principal</Pill>}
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
    </>
  )
}
