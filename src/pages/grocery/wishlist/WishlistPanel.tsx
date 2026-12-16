import { useMemo } from 'react'
import { WISHLIST_SCOPES, wishlistSummary } from '@shared/wishlist'
import { money, period as fmtPeriod } from '../../../lib/format'
import { todayIso } from '../../../lib/period'
import { useIsMobile } from '../../../hooks/use-mobile'
import { Card, EmptyState, ListRow, LoadError, Money, Pill, SkeletonStats } from '../../../components/ui'
import { WishPlanChart } from '../../../components/charts/GroceryCharts'
import { GrKpi } from '../panel/PanelParts'
import { SCOPE_LABEL, WishThumb } from './WishRow'
import { useWishlist } from './useWishlist'

const NEXT_PREVIEW = 5
const MONTH_NAME = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

/**
 * A lista de desejos no Painel de Compras (Etapa 4): quanto está em aberto
 * (com a barra por destinatário), quanto os próximos 3 meses pedem, quanto
 * guardar por mês e quanto já foi comprado no ano; as próximas compras e o
 * plano por mês. Conta pura no navegador (shared/wishlist.ts#wishlistSummary)
 * sobre a mesma lista da aba Desejos, que é onde se edita.
 */
export function WishlistPanel({ year, onOpenList }: { year: string; onOpenList: () => void }) {
  const wishes = useWishlist()
  const mobile = useIsMobile()
  const current = todayIso().slice(0, 7)
  const summary = useMemo(() => wishlistSummary(wishes.data ?? [], { currentPeriod: current, year }), [wishes.data, current, year])
  const next = (wishes.data ?? []).filter((w) => w.status === 'wanted').slice(0, NEXT_PREVIEW)

  const header = (
    <div className="gr-section-row">
      <h2 className="gr-section">Lista de desejos</h2>
      <button type="button" className="gr-more" onClick={onOpenList}>
        Abrir a lista →
      </button>
    </div>
  )

  if (wishes.isError)
    return (
      <section className="ac gr-wish" aria-label="Lista de desejos">
        {header}
        <LoadError onRetry={() => void wishes.refetch()} retrying={wishes.isFetching} />
      </section>
    )

  if (!wishes.data) {
    return (
      <section className="ac gr-wish" aria-label="Lista de desejos">
        {header}
        <SkeletonStats items={4} />
      </section>
    )
  }

  if (wishes.data.length === 0) {
    return (
      <section className="ac gr-wish" aria-label="Lista de desejos">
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
  const thisMonth = summary.plan.find((b) => b.key === current)
  const thisMonthScopes = thisMonth ? WISHLIST_SCOPES.filter((s) => thisMonth.cents[s.key] > 0) : []

  return (
    <section className="ac gr-wish" aria-label="Lista de desejos">
      {header}
      <div className="ac-row ac-row--four ac-row--stats">
        <section className="card pl-kpi">
          <span className="pl-kpi__label">Desejos em aberto</span>
          <span className="pl-kpi__value">
            <Money cents={summary.openCents} size="hero" />
          </span>
          {summary.openCents > 0 && (
            <>
              <span className="gr-scope-bar" aria-hidden="true">
                {scopes.map((s) => (
                  <span key={s.key} className={`wish-scope--${s.key}`} style={{ flexGrow: summary.openByScope[s.key] }} />
                ))}
              </span>
              <ul className="gr-scope-legend" aria-label="Em aberto por destinatário">
                {scopes.map((s) => (
                  <li key={s.key} className={`wish-scope--${s.key}`}>
                    <i aria-hidden="true" />
                    {s.label} <span className="sr-only">{money(summary.openByScope[s.key])}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <span className="pl-kpi__foot">
            {summary.openCount} {summary.openCount === 1 ? 'desejo' : 'desejos'}
            {summary.missingEstimate > 0 ? ` · ${summary.missingEstimate} sem preço` : ''}
          </span>
        </section>
        <GrKpi
          label="Próximos 3 meses"
          value={<Money cents={summary.nextCents} size="hero" />}
          foot={`${summary.nextCount} ${summary.nextCount === 1 ? 'desejo' : 'desejos'}${
            summary.overdueCount > 0 ? `, ${summary.overdueCount} ${summary.overdueCount === 1 ? 'atrasado' : 'atrasados'}` : ''
          }`}
        />
        <GrKpi
          label="Guardar por mês"
          value={<Money cents={summary.monthlyReserveCents} size="hero" />}
          foot={summary.monthlyReserveCents > 0 ? 'para comprar cada desejo no mês marcado' : 'dê mês e preço aos desejos'}
        />
        <GrKpi
          label={`Comprado em ${year}`}
          value={<Money cents={summary.boughtYearCents} size="hero" />}
          foot={`${summary.boughtYearCount} ${summary.boughtYearCount === 1 ? 'compra' : 'compras'}${
            summary.boughtYearCount > 0 && summary.savedVsEstimateCents !== 0
              ? ` · ${money(Math.abs(summary.savedVsEstimateCents))} ${summary.savedVsEstimateCents > 0 ? 'abaixo' : 'acima'} do estimado`
              : ''
          }`}
        />
      </div>

      <div className="ac-row ac-row--wide">
        <Card flush title="Próximas compras" subtitle="Mês mais perto e maior prioridade primeiro">
          {next.length === 0 ? (
            <EmptyState icon="check" title="Nada em aberto" body="Todos os desejos já foram comprados." />
          ) : (
            <ul className="gr-next" aria-label="Próximas compras">
              {next.map((w) => {
                const overdue = w.targetMonth !== null && w.targetMonth < current
                return (
                  <ListRow
                    key={w.id}
                    as="li"
                    variant={mobile ? 'mobile' : 'web'}
                    thumb={<WishThumb scope={w.scope} />}
                    title={w.name}
                    meta={
                      <>
                        <Pill>{SCOPE_LABEL[w.scope]}</Pill> {w.targetMonth ? (overdue ? `atrasado (${fmtPeriod(w.targetMonth)})` : fmtPeriod(w.targetMonth)) : 'sem data'}
                      </>
                    }
                    value={w.estimatedCents === null ? <span className="muted">sem preço</span> : money(w.estimatedCents)}
                    openLabel={`Abrir ${w.name} na lista de desejos`}
                    onOpen={onOpenList}
                  />
                )
              })}
            </ul>
          )}
        </Card>
        <Card title="Plano de compras" subtitle="Desejos em aberto pelo mês em que você quer comprar, pelo preço estimado">
          <WishPlanChart points={summary.plan.map((b) => ({ key: b.key, byScope: b.cents, count: b.count }))} scopes={[...WISHLIST_SCOPES]} />
          <div className="ac-block">
            <h3 className="ac-eyebrow">Como funciona</h3>
            <p className="gr-note">Cada desejo entra no orçamento do mês escolhido. Mude o mês de um desejo na aba Desejos para ver como fica o orçamento.</p>
          </div>
          {thisMonth && thisMonthScopes.length > 0 && (
            <div className="ac-block">
              <h3 className="ac-eyebrow">{MONTH_NAME[Number(current.slice(5, 7)) - 1]}</h3>
              {thisMonthScopes.map((s) => (
                <div key={s.key} className="ac-kv">
                  <span>{s.label}</span>
                  <span>{money(thisMonth.cents[s.key])}</span>
                </div>
              ))}
              <div className="ac-kv ac-kv--total">
                <span>
                  {thisMonth.count} {thisMonth.count === 1 ? 'desejo' : 'desejos'} no mês
                </span>
                <span>{money(thisMonthScopes.reduce((sum, s) => sum + thisMonth.cents[s.key], 0))}</span>
              </div>
            </div>
          )}
        </Card>
      </div>
    </section>
  )
}
