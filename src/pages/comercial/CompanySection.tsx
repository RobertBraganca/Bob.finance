import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { LIFECYCLE_LABEL, LIFECYCLE_MANUAL, STAGE_LABEL, isOpenStage } from '@shared/comercial'
import { Segmented } from '../../components/ui'
import { api } from '../../lib/api'
import { date as fmtDate, money } from '../../lib/format'
import { comercialApi, useComercialMutation } from './useComercial'
import { ListRow, MoreLink, Panel, Tag } from './ui'
import type { CompanyExtras } from './types'

/**
 * O lado comercial da ficha da empresa (docs/specs/comercial; desenho
 * "33 · Registro da empresa"): ciclo de vida, negócios e a trilha, lidos de
 * `/pricing/companies/:id`.
 */
export function useCompanyExtras(clientId: number) {
  return useQuery({
    queryKey: ['comercial', 'company', clientId],
    queryFn: () => api.get<CompanyExtras>(`/pricing/companies/${clientId}`),
    enabled: Number.isFinite(clientId),
  })
}

/** Ciclo de vida: Lead/Qualificado você marca; daí em diante vem dos negócios e das receitas. */
export function LifecycleValue({ clientId, extras }: { clientId: number; extras: CompanyExtras }) {
  const setLifecycle = useComercialMutation((value: (typeof LIFECYCLE_MANUAL)[number]) => comercialApi.setLifecycle(clientId, value), {
    success: 'Ciclo de vida salvo',
  })
  if (!extras.lifecycleEditable) return <>{LIFECYCLE_LABEL[extras.lifecycle]}</>
  return (
    <Segmented
      ariaLabel="Ciclo de vida"
      value={extras.lifecycleManual}
      onChange={(next) => setLifecycle.mutate(next)}
      options={LIFECYCLE_MANUAL.map((v) => ({ value: v, label: LIFECYCLE_LABEL[v] }))}
    />
  )
}

export function CompanyDealsPanel({ extras, onNew }: { extras: CompanyExtras; onNew: () => void }) {
  const navigate = useNavigate()
  const ordered = [...extras.deals.filter((d) => isOpenStage(d.stage)), ...extras.deals.filter((d) => !isOpenStage(d.stage))]
  return (
    <Panel label="Negócios" count={extras.deals.length}>
      {ordered.length === 0 && <p className="cx-note">Nenhum negócio com esta empresa ainda.</p>}
      {ordered.map((d) => (
        <ListRow
          key={d.id}
          title={d.title}
          sub={[
            d.valueCents ? `${money(d.valueCents)}${d.kind === 'recurring' ? '/mês' : ''}` : 'sem valor',
            d.stage === 'won' ? `ganho em ${fmtDate(d.closedOn)}` : d.stage === 'lost' ? `perdido em ${fmtDate(d.closedOn)}` : d.paused ? 'na geladeira' : STAGE_LABEL[d.stage],
          ].join(' · ')}
          right={d.stage === 'won' ? <Tag tone="good">Ganho</Tag> : undefined}
          onClick={() => navigate(`/comercial/negocios/${d.id}`)}
        />
      ))}
      <MoreLink onClick={onNew}>novo negócio</MoreLink>
    </Panel>
  )
}
