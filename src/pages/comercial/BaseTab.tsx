import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { LIFECYCLE_LABEL, STAGE_LABEL } from '@shared/comercial'
import { Card, EmptyState, Icon, Segmented, SkeletonLines, TextInput } from '../../components/ui'
import { date as fmtDate, money } from '../../lib/format'
import { useCompanies, usePeople } from './useComercial'
import { LIFECYCLE_BADGE, type BaseSegment } from './types'

/**
 * Base (docs/specs/comercial): empresas por ciclo de vida, com a última
 * conversa, e as pessoas. Segmento e aba ficam no endereço.
 */

const SEGMENTS: Array<{ value: BaseSegment; label: string }> = [
  { value: 'all', label: 'Todas' },
  { value: 'lead', label: 'Leads' },
  { value: 'qualified', label: 'Qualificados' },
  { value: 'client', label: 'Clientes' },
  { value: 'recurring', label: 'Recorrentes' },
  { value: 'no_touch_30', label: 'Sem conversa há 30 dias' },
  { value: 'no_company', label: 'Negócios sem empresa' },
]

export function BaseTab() {
  const [params, setParams] = useSearchParams()
  const view = params.get('ver') === 'pessoas' ? 'pessoas' : 'empresas'
  const segment = (SEGMENTS.find((s) => s.value === params.get('segmento'))?.value ?? 'all') as BaseSegment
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

  return (
    <div className="stack stack--loose">
      <div className="row row--wrap" style={{ gap: 'var(--sp-2)' }}>
        <Segmented
          ariaLabel="Empresas ou pessoas"
          value={view}
          onChange={(next) => setParam('ver', next === 'empresas' ? null : next)}
          options={[
            { value: 'empresas', label: 'Empresas' },
            { value: 'pessoas', label: 'Pessoas' },
          ]}
        />
        <div className="search-field grow" style={{ minWidth: 200 }}>
          <Icon name="search" size={15} />
          <TextInput value={search} onChange={setSearch} placeholder={view === 'empresas' ? 'Nome ou segmento' : 'Nome, e-mail ou cargo'} ariaLabel="Buscar na base" />
        </div>
      </div>
      {view === 'empresas' ? <Companies segment={segment} q={debounced} onSegment={(s) => setParam('segmento', s === 'all' ? null : s)} /> : <People q={debounced} />}
    </div>
  )
}

function Companies({ segment, q, onSegment }: { segment: BaseSegment; q: string; onSegment: (s: BaseSegment) => void }) {
  const navigate = useNavigate()
  const list = useCompanies(segment, q)
  const counts = list.data?.counts
  return (
    <>
      <div className="deal-chips deal-chips--always" role="tablist" aria-label="Segmentos">
        {SEGMENTS.map((s) => (
          <button
            key={s.value}
            type="button"
            role="tab"
            aria-selected={segment === s.value}
            className={`deal-chips__chip${segment === s.value ? ' is-active' : ''}`}
            onClick={() => onSegment(s.value)}
          >
            {s.label} {counts ? <span className="tabular">{counts[s.value]}</span> : null}
          </button>
        ))}
      </div>
      {list.isError ? (
        <Card>
          <EmptyState icon="alert" title="Falha ao carregar" body="Não foi possível carregar a base agora." />
        </Card>
      ) : !list.data ? (
        <Card>
          <SkeletonLines lines={5} />
        </Card>
      ) : segment === 'no_company' ? (
        list.data.orphanDeals.length === 0 ? (
          <Card>
            <EmptyState icon="check" title="Todo negócio tem empresa" />
          </Card>
        ) : (
          <Card flush title="Negócios sem empresa" subtitle="Abra o negócio para ligar a uma empresa">
            <ul className="plain-list plain-list--rows">
              {list.data.orphanDeals.map((d) => (
                <li key={d.id} className="row row--between" style={{ gap: 'var(--sp-2)' }}>
                  <button type="button" className="link-button" onClick={() => navigate(`/comercial/negocios/${d.id}`)}>
                    {d.title}
                  </button>
                  <span className="row" style={{ gap: 'var(--sp-2)' }}>
                    <span className="badge">{STAGE_LABEL[d.stage]}</span>
                    <span className="tabular">{d.valueCents ? money(d.valueCents) : <span className="muted">sem valor</span>}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )
      ) : list.data.companies.length === 0 ? (
        <Card>
          <EmptyState icon="search" title="Nenhuma empresa aqui" body={q ? 'Nada combina com a busca.' : 'Nenhuma empresa neste segmento.'} />
        </Card>
      ) : (
        <Card flush title="Empresas" subtitle={`${list.data.companies.length} ${list.data.companies.length === 1 ? 'empresa' : 'empresas'}`}>
          <div className="table-wrap">
            <table className="table table--stack-mobile table--stack-compact table--clickable">
              <thead>
                <tr>
                  <th scope="col">Empresa</th>
                  <th scope="col">Ciclo</th>
                  <th scope="col">Última conversa</th>
                  <th scope="col">Abertos</th>
                  <th scope="col" className="table__num">
                    Receita no ano
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.data.companies.map((c) => (
                  <tr
                    key={c.id}
                    tabIndex={0}
                    onClick={() => navigate(`/comercial/empresas/${c.id}`)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') navigate(`/comercial/empresas/${c.id}`)
                    }}
                  >
                    <td data-label="__lead">
                      <strong style={{ fontWeight: 600 }}>{c.name}</strong>
                      <span className="muted" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>
                        {[c.segment, c.originLabel].filter(Boolean).join(' · ') || ' '}
                      </span>
                    </td>
                    <td data-label="Ciclo">
                      <span className={LIFECYCLE_BADGE[c.lifecycle]}>{LIFECYCLE_LABEL[c.lifecycle]}</span>
                    </td>
                    <td data-label="Última conversa">{c.lastTouchOn ? fmtDate(c.lastTouchOn) : <span className="muted">nenhuma</span>}</td>
                    <td data-label="Abertos" className="tabular">
                      {c.openDeals || <span className="muted">0</span>}
                    </td>
                    <td className="table__num" data-label="Receita no ano">
                      {c.revenueYearCents ? <strong className="tabular">{money(c.revenueYearCents)}</strong> : <span className="muted">-</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  )
}

function People({ q }: { q: string }) {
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
    <Card flush title="Pessoas" subtitle={`${rows.length} ${rows.length === 1 ? 'pessoa' : 'pessoas'}`}>
      <div className="table-wrap">
        <table className="table table--stack-mobile table--stack-compact table--clickable">
          <thead>
            <tr>
              <th scope="col">Pessoa</th>
              <th scope="col">Empresa</th>
              <th scope="col">Contato</th>
              <th scope="col">Última conversa</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr
                key={p.id}
                tabIndex={0}
                onClick={() => navigate(`/comercial/pessoas/${p.id}`)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') navigate(`/comercial/pessoas/${p.id}`)
                }}
              >
                <td data-label="__lead">
                  <strong style={{ fontWeight: 600 }}>{p.name}</strong>
                  {p.isPrimary && (
                    <span className="badge badge--info" style={{ marginLeft: 6 }}>
                      Principal
                    </span>
                  )}
                  <span className="muted" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>
                    {p.role ?? ' '}
                  </span>
                </td>
                <td data-label="Empresa">{p.clientName ?? <span className="muted">sem empresa</span>}</td>
                <td data-label="Contato">{[p.email, p.phone].filter(Boolean).join(' · ') || <span className="muted">-</span>}</td>
                <td data-label="Última conversa">{p.lastTouchOn ? fmtDate(p.lastTouchOn) : <span className="muted">nenhuma</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
