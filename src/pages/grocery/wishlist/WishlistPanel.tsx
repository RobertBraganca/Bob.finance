import { useMemo } from 'react'
import { WISHLIST_SCOPES, wishlistSummary } from '@shared/wishlist'
import { money, period as fmtPeriod } from '../../../lib/format'
import { todayIso } from '../../../lib/period'
import { Button, Card, EmptyState, KpiTile, LoadError, SkeletonStats } from '../../../components/ui'
import { WishPlanChart } from '../../../components/charts/GroceryCharts'
import { useWishlist } from './useWishlist'

const SCOPE_LABEL = Object.fromEntries(WISHLIST_SCOPES.map((s) => [s.key, s.label])) as Record<string, string>
const NEXT_PREVIEW = 5

/**
 * A lista de desejos no Painel de Compras: quanto está em aberto, quanto os
 * próximos 3 meses pedem, quanto guardar por mês para cumprir as datas e
 * quanto já foi comprado no ano. Conta pura no navegador
 * (shared/wishlist.ts#wishlistSummary) sobre a mesma lista da aba Desejos.
 */
export function WishlistPanel({ year, onOpenList }: { year: string; onOpenList: () => void }) {
  const wishes = useWishlist()
  const current = todayIso().slice(0, 7)
  const summary = useMemo(() => wishlistSummary(wishes.data ?? [], { currentPeriod: current, year }), [wishes.data, current, year])
  const next = (wishes.data ?? []).filter((w) => w.status === 'wanted').slice(0, NEXT_PREVIEW)

  if (wishes.isError) return <LoadError onRetry={() => void wishes.refetch()} retrying={wishes.isFetching} />

  const header = (
    <div className="row row--between row--wrap">
      <h2 className="card__title">Lista de desejos</h2>
      <Button size="sm" variant="quiet" icon="arrowRight" onClick={onOpenList}>
        Abrir a lista
      </Button>
    </div>
  )

  if (!wishes.data) {
    return (
      <section className="stack" aria-label="Lista de desejos">
        {header}
        <SkeletonStats items={4} />
      </section>
    )
  }

  if (wishes.data.length === 0) {
    return (
      <section className="stack" aria-label="Lista de desejos">
        {header}
        <Card muted>
          <EmptyState
            icon="sparkle"
            title="Planeje as próximas compras"
            body="Na aba Desejos, anote o que quer comprar, para você ou para a casa, com preço e mês. Aqui aparece quanto cada mês vai pedir."
          />
        </Card>
      </section>
    )
  }

  const scopes = WISHLIST_SCOPES.filter((s) => summary.openByScope[s.key] > 0)
    .map((s) => `${s.label} ${money(summary.openByScope[s.key])}`)
    .join(' · ')

  return (
    <section className="stack" aria-label="Lista de desejos">
      {header}
      <div className="kpi-row">
        <KpiTile
          label="Desejos em aberto"
          value={money(summary.openCents)}
          foot={
            <span>
              {summary.openCount} {summary.openCount === 1 ? 'desejo' : 'desejos'}
              {scopes ? ` · ${scopes}` : ''}
              {summary.missingEstimate > 0 ? ` · ${summary.missingEstimate} sem preço` : ''}
            </span>
          }
        />
        <KpiTile
          label="Próximos 3 meses"
          value={money(summary.nextCents)}
          foot={
            <span>
              {summary.nextCount} {summary.nextCount === 1 ? 'desejo' : 'desejos'}
              {summary.overdueCount > 0 ? `, ${summary.overdueCount} ${summary.overdueCount === 1 ? 'atrasado' : 'atrasados'}` : ''}
            </span>
          }
        />
        <KpiTile
          label="Guardar por mês"
          value={money(summary.monthlyReserveCents)}
          foot={<span>{summary.monthlyReserveCents > 0 ? 'para comprar cada desejo no mês marcado' : 'dê mês e preço aos desejos'}</span>}
        />
        <KpiTile
          label={`Comprado em ${year}`}
          value={money(summary.boughtYearCents)}
          foot={
            <span>
              {summary.boughtYearCount} {summary.boughtYearCount === 1 ? 'compra' : 'compras'}
              {summary.boughtYearCount > 0 && summary.savedVsEstimateCents !== 0
                ? ` · ${money(Math.abs(summary.savedVsEstimateCents))} ${summary.savedVsEstimateCents > 0 ? 'abaixo' : 'acima'} do estimado`
                : ''}
            </span>
          }
        />
      </div>
      <div className="grid-2" style={{ gap: 'var(--sp-4)' }}>
        <Card title="Plano de compras" subtitle="Desejos em aberto pelo mês em que quer comprar, por destinatário, pelo preço estimado">
          <WishPlanChart points={summary.plan.map((b) => ({ key: b.key, byScope: b.cents, count: b.count }))} scopes={[...WISHLIST_SCOPES]} />
        </Card>
        <Card flush title="Próximas compras" subtitle="Mês mais perto e maior prioridade primeiro">
          {next.length === 0 ? (
            <EmptyState icon="check" title="Nada em aberto" body="Todos os desejos já foram comprados." />
          ) : (
            <ul className="grocery-list grocery-analysis-list" aria-label="Próximas compras">
              {next.map((w) => (
                <li key={w.id} className="grocery-row">
                  <div className="grocery-row__main" style={{ cursor: 'default' }}>
                    <span className="grocery-row__name">{w.name}</span>
                    <span className="grocery-row__sub">
                      {SCOPE_LABEL[w.scope]} · {w.targetMonth ? (w.targetMonth < current ? `atrasado (${fmtPeriod(w.targetMonth)})` : fmtPeriod(w.targetMonth)) : 'sem data'}
                    </span>
                  </div>
                  <strong className="numeral">{w.estimatedCents === null ? <span className="muted">sem preço</span> : money(w.estimatedCents)}</strong>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </section>
  )
}
