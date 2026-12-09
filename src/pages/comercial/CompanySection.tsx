import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { LIFECYCLE_LABEL, LIFECYCLE_MANUAL, STAGE_LABEL, isOpenStage } from '@shared/comercial'
import { Button, Card, Icon, Segmented } from '../../components/ui'
import { api } from '../../lib/api'
import { date as fmtDate, money } from '../../lib/format'
import { NewDealModal } from './DealControls'
import { TrailCard } from './Trail'
import { comercialApi, useComercialMutation } from './useComercial'
import { LIFECYCLE_BADGE, type CompanyExtras } from './types'

/**
 * O pedaço comercial da ficha da empresa (docs/specs/comercial): ciclo de
 * vida, negócios e trilha. Entra na ficha de cliente que já existe.
 */
export function CompanySection({ clientId }: { clientId: number }) {
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const extras = useQuery({
    queryKey: ['comercial', 'company', clientId],
    queryFn: () => api.get<CompanyExtras>(`/pricing/companies/${clientId}`),
  })
  const setLifecycle = useComercialMutation((value: (typeof LIFECYCLE_MANUAL)[number]) => comercialApi.setLifecycle(clientId, value), {
    success: 'Ciclo de vida salvo',
  })
  const e = extras.data
  if (!e) return null
  const open = e.deals.filter((d) => isOpenStage(d.stage))
  const closed = e.deals.filter((d) => !isOpenStage(d.stage))

  return (
    <>
      <Card
        title="Comercial"
        subtitle={e.lifecycleEditable ? 'Lead ou qualificado você marca; cliente vem dos negócios ganhos e do dinheiro que entrou' : 'Ciclo de vida lido dos negócios ganhos e das receitas'}
        actions={
          <Button size="sm" variant="primary" icon="plus" onClick={() => setCreating(true)}>
            Novo negócio
          </Button>
        }
      >
        <div className="stack">
          <div className="row row--wrap" style={{ gap: 'var(--sp-2)', alignItems: 'center' }}>
            {e.lifecycleEditable ? (
              <Segmented
                ariaLabel="Ciclo de vida"
                value={e.lifecycleManual}
                onChange={(next) => setLifecycle.mutate(next)}
                options={LIFECYCLE_MANUAL.map((v) => ({ value: v, label: LIFECYCLE_LABEL[v] }))}
              />
            ) : (
              <span className={LIFECYCLE_BADGE[e.lifecycle]}>{LIFECYCLE_LABEL[e.lifecycle]}</span>
            )}
          </div>
          {e.deals.length === 0 ? (
            <p className="muted" style={{ margin: 0, fontSize: 'var(--text-sm)' }}>
              Nenhum negócio com esta empresa ainda.
            </p>
          ) : (
            <ul className="plain-list plain-list--rows">
              {[...open, ...closed].map((d) => (
                <li key={d.id} className="row row--between" style={{ gap: 'var(--sp-2)' }}>
                  <button type="button" className="link-button" onClick={() => navigate(`/comercial/negocios/${d.id}`)}>
                    {d.title}
                  </button>
                  <span className="row" style={{ gap: 'var(--sp-2)' }}>
                    <span className={`badge${d.stage === 'won' ? ' badge--good' : ''}`}>
                      {d.stage === 'won' && <Icon name="check" size={11} strokeWidth={2.4} />}
                      {STAGE_LABEL[d.stage]}
                      {!isOpenStage(d.stage) && d.closedOn ? ` · ${fmtDate(d.closedOn)}` : ''}
                    </span>
                    <span className="tabular">{d.valueCents ? money(d.valueCents) : <span className="muted">sem valor</span>}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {e.people.length > 0 && (
            <div className="row row--wrap" style={{ gap: 'var(--sp-2)' }}>
              <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                Pessoas:
              </span>
              {e.people.map((p) => (
                <button key={p.id} type="button" className="link-button" onClick={() => navigate(`/comercial/pessoas/${p.id}`)}>
                  {p.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </Card>
      <TrailCard items={e.trail} target={{ clientId }} people={e.people} showDeal />
      {creating && <NewDealModal clientId={clientId} onClose={() => setCreating(false)} onCreated={(deal) => navigate(`/comercial/negocios/${deal.id}`)} />}
    </>
  )
}
