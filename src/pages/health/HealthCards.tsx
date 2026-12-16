import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { bps, points } from '../../lib/format'
import { Assumptions, Card, EmptyState, LoadError, Pill, SkeletonLines } from '../../components/ui'
import type { RiskRadar, RiskRule } from './healthParts'

/**
 * O radar de risco do mês, mostrado no Orçamento; os limites se ajustam em
 * `/saude`. Etapa 4: um bloco por indicador, lado a lado (dois por linha no
 * celular), com o valor grande e o selo da faixa.
 */
export function RiskRadarCard({ period }: { period: string }) {
  const radar = useQuery({
    queryKey: ['financial-health-radar', period],
    queryFn: () => api.get<RiskRadar>('/financial-health/risk-radar', { period }),
  })
  return (
    <Card
      className="pl-radar"
      title="Radar de risco"
      assumptions={radar.data?.assumptions}
      subtitle="Cada indicador comparado com o limite que você configurou"
      actions={
        <Link to="/saude" className="btn btn--ghost">
          Ajustar limites
        </Link>
      }
    >
      {radar.isError ? (
        <LoadError onRetry={() => radar.refetch()} retrying={radar.isFetching} />
      ) : !radar.data ? (
        <SkeletonLines lines={4} />
      ) : radar.data.rules.length === 0 ? (
        <EmptyState
          icon="info"
          title="Nenhuma regra aplicável neste período"
          body="Uma regra sem dado suficiente fica de fora do radar, em vez de aparecer como se estivesse dentro da faixa."
        />
      ) : (
        <ul className="pl-radar__grid">
          {radar.data.rules.map((rule) => (
            <RiskTile key={rule.key} rule={rule} />
          ))}
        </ul>
      )}
    </Card>
  )
}

/**
 * Três estados, como no `RiskRow` da Saúde: acima da folga (verde), fora da
 * faixa (vermelho) e dentro da faixa (neutro). Observação, nunca
 * comemoração (ADR 0010).
 */
export function RiskTile({ rule }: { rule: RiskRule }) {
  const format = rule.unit === 'points' ? points : bps
  const comparison = rule.direction === 'above' ? 'acima de' : 'abaixo de'
  const limit = `${comparison} ${format(rule.thresholdBps)}`
  return (
    <li className={`pl-risk${rule.outsideRange ? ' pl-risk--out' : ''}`}>
      <span className="pl-risk__label">{rule.label}</span>
      <span className="pl-risk__value">{format(rule.valueBps)}</span>
      {rule.exceedsPositively ? (
        <Pill tone="good" icon="check">
          acima da folga · limite {limit}
        </Pill>
      ) : rule.outsideRange ? (
        <Pill tone="critical" icon="alert">
          fora da faixa · alerta {limit}
        </Pill>
      ) : (
        <Pill icon="info">dentro da faixa · limite {limit}</Pill>
      )}
      <Assumptions data={rule.assumptions} compact />
    </li>
  )
}
