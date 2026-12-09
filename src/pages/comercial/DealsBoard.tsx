import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ALERT_KEYS, ALERT_LABEL, OPEN_STAGES, STAGE_LABEL, type AlertKey, type DealKindV2, type OpenStage } from '@shared/comercial'
import { Button, Card, EmptyState, Icon, KpiTile, Segmented, SkeletonLines, TextInput } from '../../components/ui'
import { date as fmtDate, money } from '../../lib/format'
import { DealStageControl } from './DealControls'
import { useDeals } from './useComercial'
import type { DealListItem } from './types'

/**
 * Funil (docs/specs/comercial, "UI"): quatro colunas abertas, alertas que
 * filtram, e os fechados numa lista à parte. No celular, as colunas viram
 * chips por estágio. Filtros no endereço, para a lista filtrada ser um link.
 */

type KindFilter = 'all' | DealKindV2
type View = 'funil' | 'fechados'

const yearStart = () => `${new Date().getFullYear()}-01-01`

export function DealsBoard({ onNewDeal }: { onNewDeal: () => void }) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const kind: KindFilter = params.get('tipo') === 'one_off' || params.get('tipo') === 'recurring' ? (params.get('tipo') as DealKindV2) : 'all'
  const alert = ALERT_KEYS.includes(params.get('alerta') as AlertKey) ? (params.get('alerta') as AlertKey) : null
  const view: View = params.get('vista') === 'fechados' ? 'fechados' : 'funil'
  const [chip, setChip] = useState<OpenStage>('contact')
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

  const list = useDeals({
    kind: kind === 'all' ? undefined : kind,
    alert: alert ?? undefined,
    view: view === 'fechados' ? 'closed' : 'open',
    from: view === 'fechados' ? yearStart() : undefined,
    q: debounced || undefined,
  })
  const s = list.data?.summary
  const deals = list.data?.deals ?? []
  const open = (d: DealListItem) => navigate(`/comercial/negocios/${d.id}`)
  const filtered = Boolean(debounced) || kind !== 'all' || alert !== null
  // No celular, abre no primeiro estágio que tem negócio (uma vez por carga).
  const [chipPicked, setChipPicked] = useState(false)
  useEffect(() => {
    if (chipPicked || !list.data) return
    setChipPicked(true)
    const first = OPEN_STAGES.find((stage) => list.data!.deals.some((d) => d.stage === stage))
    if (first) setChip(first)
  }, [chipPicked, list.data])

  return (
    <div className="stack stack--loose">
      <div className="kpi-row kpi-row--3">
        <KpiTile
          accent
          label="Em aberto"
          value={s ? money(s.openValueCents) : '-'}
          foot={s ? <span>{s.openCount === 1 ? '1 negócio aberto' : `${s.openCount} negócios abertos`}</span> : undefined}
          assumptions={{ formula: 'soma do valor informado dos negócios em Contato feito, Reunião, Proposta enviada e Negociação' }}
        />
        <KpiTile
          label="Sem valor"
          value={s ? String(s.noValueCount) : '-'}
          foot={<span>{s?.noValueCount === 1 ? 'negócio aberto sem valor' : 'negócios abertos sem valor'}</span>}
          assumptions={{ formula: 'abertos com valor vazio ou zero; ficam fora do "Em aberto"' }}
        />
        <KpiTile
          label="Precisam de atenção"
          value={s ? String(sumAlerts(s.alerts)) : '-'}
          foot={<span>alertas abertos no funil</span>}
          assumptions={{ formula: 'soma dos alertas: sem próximo passo, passo atrasado, parado há mais de 30 dias, sem valor e contrato acabando em 30 dias' }}
        />
      </div>

      {s && sumAlerts(s.alerts) > 0 && (
        <div className="alert-strip" role="group" aria-label="Alertas do funil">
          {ALERT_KEYS.filter((a) => s.alerts[a] > 0).map((a) => (
            <button
              key={a}
              type="button"
              className={`badge badge--btn ${a === 'overdue_step' ? 'badge--critical' : 'badge--warning'}${alert === a ? ' is-active' : ''}`}
              aria-pressed={alert === a}
              onClick={() => setParam('alerta', alert === a ? null : a)}
            >
              <Icon name={a === 'overdue_step' ? 'clock' : 'alert'} size={11} strokeWidth={2.4} />
              {ALERT_LABEL[a]} <strong className="tabular">{s.alerts[a]}</strong>
            </button>
          ))}
          {alert && (
            <Button variant="quiet" size="sm" icon="x" onClick={() => setParam('alerta', null)}>
              Limpar
            </Button>
          )}
        </div>
      )}

      <div className="row row--wrap" style={{ gap: 'var(--sp-2)' }}>
        <div className="search-field grow" style={{ minWidth: 200 }}>
          <Icon name="search" size={15} />
          <TextInput value={search} onChange={setSearch} placeholder="Negócio ou empresa" ariaLabel="Buscar negócios" />
        </div>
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
        <Segmented
          ariaLabel="Vista"
          value={view}
          onChange={(next) => setParam('vista', next === 'funil' ? null : next)}
          options={[
            { value: 'funil', label: 'Funil' },
            { value: 'fechados', label: 'Fechados no ano' },
          ]}
        />
      </div>

      {list.isError ? (
        <Card>
          <EmptyState icon="alert" title="Falha ao carregar" body="Não foi possível carregar os negócios agora. Tente de novo em instantes." />
        </Card>
      ) : !list.data ? (
        <Card>
          <SkeletonLines lines={5} />
        </Card>
      ) : deals.length === 0 && !filtered && view === 'funil' ? (
        <Card>
          <EmptyState
            icon="target"
            title="Nenhum negócio aberto"
            body="Um negócio nasce no primeiro contato, antes de qualquer orçamento. Registre quem te procurou e acompanhe até fechar."
            action={
              <Button variant="primary" icon="plus" onClick={onNewDeal}>
                Novo negócio
              </Button>
            }
          />
        </Card>
      ) : view === 'fechados' || alert ? (
        <DealTable deals={deals} onOpen={open} closed={view === 'fechados'} />
      ) : (
        <>
          <div className="deal-chips" role="tablist" aria-label="Estágios">
            {OPEN_STAGES.map((stage) => (
              <button
                key={stage}
                type="button"
                role="tab"
                aria-selected={chip === stage}
                className={`deal-chips__chip${chip === stage ? ' is-active' : ''}`}
                onClick={() => setChip(stage)}
              >
                {STAGE_LABEL[stage]} <span className="tabular">{deals.filter((d) => d.stage === stage).length}</span>
              </button>
            ))}
          </div>
          <div className="deal-board deal-board--funnel" role="list" aria-label="Negócios por estágio">
            {OPEN_STAGES.map((stage) => {
              const column = deals.filter((d) => d.stage === stage)
              return (
                <section
                  key={stage}
                  className={`deal-board__col${chip === stage ? ' is-chip-active' : ''}`}
                  role="listitem"
                  aria-label={`${STAGE_LABEL[stage]}: ${column.length}`}
                >
                  <header className="deal-board__head">
                    <span>
                      {STAGE_LABEL[stage]} <span className="muted">{column.length}</span>
                    </span>
                    <span className="tabular muted" style={{ fontWeight: 500 }}>
                      {money(s?.byStage[stage].valueCents ?? 0)}
                    </span>
                  </header>
                  {column.length === 0 ? (
                    <p className="muted" style={{ fontSize: 'var(--text-xs)', margin: 0 }}>
                      Nada aqui.
                    </p>
                  ) : (
                    column.map((d) => <DealCard key={d.id} deal={d} onOpen={() => open(d)} />)
                  )}
                </section>
              )
            })}
          </div>
        </>
      )}
      <button type="button" className="fab-pill" onClick={onNewDeal}>
        <Icon name="plus" size={16} /> Novo negócio
      </button>
    </div>
  )
}

function sumAlerts(alerts: Record<AlertKey, number>) {
  return ALERT_KEYS.reduce((sum, a) => sum + alerts[a], 0)
}

function DealCard({ deal: d, onOpen }: { deal: DealListItem; onOpen: () => void }) {
  const overdue = d.alerts.includes('overdue_step')
  return (
    <article className="deal-card">
      <button type="button" className="deal-card__open" onClick={onOpen}>
        <span className="deal-card__meta">{d.clientName ?? 'Sem empresa'}</span>
        <span className="deal-card__title">{d.title}</span>
      </button>
      <div className="row row--wrap" style={{ gap: 'var(--sp-1)' }}>
        {d.valueCents ? (
          <strong className="tabular" style={{ fontSize: 'var(--text-sm)' }}>
            {money(d.valueCents)}
            {d.kind === 'recurring' ? <span className="muted">/mês</span> : null}
          </strong>
        ) : (
          <span className="badge badge--warning">
            <Icon name="alert" size={11} strokeWidth={2.4} />
            Sem valor
          </span>
        )}
        {d.kind === 'recurring' && <span className="badge">Recorrente</span>}
        {d.paused && (
          <span className="badge">
            <Icon name="clock" size={11} strokeWidth={2.4} />
            Pausado
          </span>
        )}
      </div>
      <p className={`deal-card__step${overdue ? ' is-overdue' : ''}`}>
        {d.nextStep ? (
          <>
            {overdue && <Icon name="clock" size={12} />} {d.nextStep}
            {d.nextStepOn ? ` · ${fmtDate(d.nextStepOn)}` : ''}
          </>
        ) : (
          <span className="muted">Sem próximo passo</span>
        )}
      </p>
      <span className="muted tabular" style={{ fontSize: 'var(--text-2xs)' }}>
        {d.daysInStage === 0 ? 'entrou hoje no estágio' : `${d.daysInStage} ${d.daysInStage === 1 ? 'dia' : 'dias'} no estágio`}
      </span>
      <DealStageControl deal={d} />
    </article>
  )
}

function DealTable({ deals, onOpen, closed }: { deals: DealListItem[]; onOpen: (d: DealListItem) => void; closed: boolean }) {
  if (deals.length === 0) {
    return (
      <Card>
        <EmptyState icon="search" title="Nada com esse filtro" body={closed ? 'Nenhum negócio ganho ou perdido neste ano.' : 'Nenhum negócio combina com a busca ou o filtro.'} />
      </Card>
    )
  }
  return (
    <Card flush title={closed ? 'Fechados no ano' : 'Negócios'} subtitle={`${deals.length} ${deals.length === 1 ? 'negócio' : 'negócios'}`}>
      <div className="table-wrap">
        <table className="table table--stack-mobile table--stack-compact table--clickable">
          <thead>
            <tr>
              <th scope="col">Negócio</th>
              <th scope="col">{closed ? 'Desfecho' : 'Estágio'}</th>
              <th scope="col">{closed ? 'Fechado em' : 'Próximo passo'}</th>
              <th scope="col" className="table__num">
                Valor
              </th>
            </tr>
          </thead>
          <tbody>
            {deals.map((d) => (
              <tr
                key={d.id}
                tabIndex={0}
                onClick={() => onOpen(d)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') onOpen(d)
                }}
              >
                <td data-label="__lead">
                  <strong style={{ fontWeight: 600 }}>{d.title}</strong>
                  <span className="muted" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>
                    {d.clientName ?? 'Sem empresa'}
                  </span>
                </td>
                <td data-label={closed ? 'Desfecho' : 'Estágio'}>
                  {d.stage === 'won' ? (
                    <span className="badge badge--good">
                      <Icon name="check" size={11} strokeWidth={2.4} />
                      Ganho
                    </span>
                  ) : d.stage === 'lost' ? (
                    <span className="badge">
                      <Icon name="x" size={11} strokeWidth={2.4} />
                      Perdido{d.lostReason ? `: ${d.lostReason}` : ''}
                    </span>
                  ) : (
                    STAGE_LABEL[d.stage]
                  )}
                </td>
                <td data-label={closed ? 'Fechado em' : 'Próximo passo'}>
                  {closed ? fmtDate(d.closedOn) : (d.nextStep ?? <span className="muted">sem próximo passo</span>)}
                </td>
                <td className="table__num" data-label="Valor">
                  {d.valueCents ? <strong className="tabular">{money(d.valueCents)}</strong> : <span className="muted">sem valor</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
