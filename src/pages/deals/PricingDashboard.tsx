import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { bps, money } from '../../lib/format'
import { DEAL_STAGE_LABEL } from '@shared/deals'
import { DealSentVsApprovedChart, type DealFunnelStage, type DealPeriodPoint, type DealStageSlice } from '../../components/charts/PricingCharts'
import { Button, Card, EmptyState, LoadError, Money, Pill, SkeletonLines } from '../../components/ui'
import { IvKpi } from '../debt/EndividamentoParts'
import { CmFigure, CmHeroKpi, CmSectionHead, FunnelBars, StageValue, TopClientCards, TopServiceCards } from '../comercial/painel/PainelParts'
import type { ClientsResponse } from '../clients/types'
import { useServiceCatalog } from '../services/useServiceCatalog'
import type { DealsSummary } from './types'

type DealsAnalytics = {
  byStage: DealStageSlice[]
  byPeriod: DealPeriodPoint[]
  funnel: DealFunnelStage[]
  totalCount: number
  assumptions: Record<string, unknown>
}

/**
 * Painel de Precificação (aba padrão): o resumo de cima, antes da lista. Os
 * gráficos que eram da aba Cotações, agora com orçamentos e cotações juntos,
 * mais os maiores clientes e os serviços que mais renderam. Só observa
 * (decisions/0010): nada aqui diz o que fazer.
 */
export function PricingDashboard() {
  const navigate = useNavigate()
  const summary = useQuery({
    queryKey: ['deals', 'summary'],
    queryFn: () => api.get<DealsSummary>('/pricing/deals/summary'),
  })
  const analytics = useQuery({
    queryKey: ['deals', 'analytics'],
    queryFn: () => api.get<DealsAnalytics>('/pricing/deals/analytics'),
  })
  const clients = useQuery({
    queryKey: ['clients', '', 'all'],
    queryFn: () => api.get<ClientsResponse>('/pricing/clients'),
  })
  const services = useServiceCatalog()
  const platforms = useQuery({
    queryKey: ['partners-recurring'],
    queryFn: () =>
      api.get<{ monthlyAvgCents: number; byPlatform: Array<{ platformId: number; name: string; monthlyAvgCents: number }>; assumptions: { formula: string; separado: string } }>(
        '/partners/recurring',
      ),
  })

  const s = summary.data
  const o = clients.data?.overview
  const a = analytics.data

  const topClients = [...(clients.data?.clients ?? [])]
    .filter((c) => c.metrics.ltvForecastCents > 0)
    .sort((x, y) => y.metrics.ltvForecastCents - x.metrics.ltvForecastCents)
    .slice(0, 5)
  const topServices = [
    ...(services.data?.services ?? []).map((sv) => ({ key: `s-${sv.id}`, name: sv.name, catalogued: true, ...sv.stats })),
    ...(services.data?.uncatalogued ?? []).map((u) => ({ key: `u-${u.title}`, name: u.title, catalogued: false, ...u })),
  ]
    .filter((sv) => sv.revenueCents > 0)
    .sort((x, y) => y.revenueCents - x.revenueCents)
    .slice(0, 5)

  return (
    <div className="ac cm-painel">
      {/* Linha de números (Figma, Etapa 6): o card escuro e três cards com a altura do maior. */}
      <div className="ac-row ac-row--four ac-row--stats">
        <CmHeroKpi
          label="Em aberto"
          value={s ? <Money cents={s.openCents} size="hero" /> : <SkeletonLines lines={1} />}
          meta={s ? <Pill>{s.openCount === 1 ? '1 negócio' : `${s.openCount} negócios`}</Pill> : undefined}
          foot={s ? 'enviados ou em negociação' : undefined}
        />
        <IvKpi
          label={s ? `Aprovados em ${s.year}` : 'Aprovados no ano'}
          value={s ? <Money cents={s.approvedYearCents} size="hero" /> : '-'}
          foot="valor fechado no ano"
          assumptions={s ? { formula: s.assumptions.aprovadoNoAno } : null}
        />
        <IvKpi
          label="Taxa de aprovação"
          value={<CmFigure tone={s?.approvalRateBps == null ? 'muted' : undefined}>{s?.approvalRateBps == null ? 'sem dado' : bps(s.approvalRateBps, 0)}</CmFigure>}
          foot={s ? (s.decidedCount === 0 ? 'nenhum respondido ainda' : `de ${s.decidedCount} ${s.decidedCount === 1 ? 'negócio respondido' : 'negócios respondidos'}`) : undefined}
          assumptions={s ? { formula: s.assumptions.taxa } : null}
        />
        {/* Serviços e plataformas lado a lado, o total por cima (fase 2 do Comercial). */}
        <IvKpi
          label="Receita recorrente"
          value={o && platforms.data ? <Money cents={o.mrrCents + platforms.data.monthlyAvgCents} size="hero" /> : '-'}
          foot={o && platforms.data ? `serviços ${money(o.mrrCents)} · plataformas ${money(platforms.data.monthlyAvgCents)}` : undefined}
          assumptions={{
            servicos: clients.data?.assumptions.mrr ?? '',
            recorrente: clients.data?.assumptions.recorrente ?? '',
            plataformas: platforms.data?.assumptions.formula ?? '',
            separado: platforms.data?.assumptions.separado ?? '',
          }}
        />
      </div>

      <div className="ac-row cm-row--funnel">
        <Card title="Funil de negócios" subtitle="Quantos avançam de etapa em etapa" assumptions={a?.assumptions}>
          {analytics.isError ? (
            <LoadError title="Falha ao carregar" body="Não foi possível carregar o funil agora." onRetry={() => analytics.refetch()} retrying={analytics.isFetching} />
          ) : !a ? (
            <SkeletonLines lines={4} />
          ) : a.funnel.every((f) => f.count === 0) ? (
            <EmptyState icon="info" title="Nenhum negócio ainda" body="Crie um orçamento ou salve uma cotação para o funil aparecer aqui." />
          ) : (
            <>
              <FunnelBars stages={a.funnel} />
              <p className="chart__note">
                Etapas inferidas do estágio atual de cada negócio, não de um histórico. Com retorno: em negociação, pausado, aprovado ou recusado.
              </p>
            </>
          )}
        </Card>

        <Card title="Valor por estágio" subtitle="Onde está o dinheiro dos negócios, estágio a estágio" assumptions={a?.assumptions}>
          {analytics.isError ? (
            <LoadError title="Falha ao carregar" body="Não foi possível carregar o resumo agora." onRetry={() => analytics.refetch()} retrying={analytics.isFetching} />
          ) : !a ? (
            <SkeletonLines lines={4} />
          ) : a.totalCount === 0 ? (
            <EmptyState icon="info" title="Nenhum negócio ainda" body="Crie um orçamento ou salve uma cotação para ele aparecer aqui." />
          ) : (
            <>
              <StageValue slices={a.byStage} labels={DEAL_STAGE_LABEL} />
              {a.totalCount < 10 && (
                <p className="chart__note">
                  {a.totalCount} negócios no total. Com menos de dez, a proporção muda muito a cada novo: leia como retrato de agora, não como
                  tendência.
                </p>
              )}
            </>
          )}
        </Card>
      </div>

      <Card title="Enviado x aprovado" subtitle="Quanto foi proposto e quanto foi fechado, mês a mês" assumptions={a?.assumptions}>
        {analytics.isError ? (
          <LoadError title="Falha ao carregar" body="Não foi possível carregar o resumo agora." onRetry={() => analytics.refetch()} retrying={analytics.isFetching} />
        ) : !a ? (
          <SkeletonLines lines={4} />
        ) : (
          <DealSentVsApprovedChart data={a.byPeriod} surface="paper" height={200} colors={{ sent: 'var(--neutral-mark)', approved: 'var(--status-good)' }} />
        )}
      </Card>

      <section className="cm-section" aria-label="Maiores clientes">
        <CmSectionHead
          title="Maiores clientes"
          subtitle="O que entrou mais o que está a receber, por cliente"
          action={
            <Button size="sm" onClick={() => navigate('/comercial/base')}>
              Ver clientes
            </Button>
          }
        />
        {clients.isError ? (
          <Card>
            <LoadError title="Falha ao carregar" body="Não foi possível carregar os clientes agora." onRetry={() => clients.refetch()} retrying={clients.isFetching} />
          </Card>
        ) : !clients.data ? (
          <Card>
            <SkeletonLines lines={4} />
          </Card>
        ) : topClients.length === 0 ? (
          <Card>
            <EmptyState icon="user" title="Nenhuma receita ligada a clientes" body="Ligue orçamentos e os nomes do extrato aos clientes para eles aparecerem aqui." />
          </Card>
        ) : (
          <TopClientCards
            clients={topClients.map((c) => ({ id: c.id, name: c.name, forecastCents: c.metrics.ltvForecastCents, realizedCents: c.metrics.ltvRealizedCents }))}
            onOpen={(id) => navigate(`/comercial/empresas/${id}`)}
          />
        )}
      </section>

      <section className="cm-section" aria-label="Serviços que mais renderam">
        <CmSectionHead
          title="Serviços que mais renderam"
          subtitle="Nos orçamentos aprovados, com a fatia de cada item no valor fechado"
          action={
            <Button size="sm" onClick={() => navigate('/comercial/servicos')}>
              Ver serviços
            </Button>
          }
        />
        {services.isError ? (
          <Card>
            <LoadError title="Falha ao carregar" body="Não foi possível carregar os serviços agora." onRetry={() => services.refetch()} retrying={services.isFetching} />
          </Card>
        ) : !services.data ? (
          <Card>
            <SkeletonLines lines={4} />
          </Card>
        ) : topServices.length === 0 ? (
          <Card>
            <EmptyState icon="layers" title="Nenhum serviço vendido ainda" body="Os itens dos orçamentos aprovados aparecem aqui." />
          </Card>
        ) : (
          <TopServiceCards services={topServices.slice(0, 3)} />
        )}
      </section>
    </div>
  )
}
