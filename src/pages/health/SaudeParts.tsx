import { Link } from 'react-router-dom'
import type { UseMutationResult } from '@tanstack/react-query'
import { bps, money, periodLong } from '../../lib/format'
import type { NetWorth } from '../../lib/health'
import { Assumptions, Card, Icon, LoadError, Money, Pill, SkeletonLines, Slab, scoreIndicatorState, type MeterState, type PillTone } from '../../components/ui'
import { monthsLabel, type HealthScore, type IndicatorKey, type Runway } from './healthParts'

/* ==================================================================
   Peças da Saúde financeira no layout da Etapa 5 (Figma "Redesign ·
   Etapa 5 (Investir e dívidas)" em 1440 e "Etapa 9" em 390). Todo
   número vem de `/financial-health/*`.
   ================================================================== */

const SCORE_STATE: Record<MeterState, { label: string; tone: PillTone; color: string }> = {
  on_track: { label: 'bom', tone: 'good', color: 'var(--status-good)' },
  met: { label: 'bom', tone: 'good', color: 'var(--status-good)' },
  at_risk: { label: 'atenção', tone: 'warning', color: 'var(--status-warning)' },
  exceeded: { label: 'crítico', tone: 'critical', color: 'var(--status-critical)' },
  missed: { label: 'crítico', tone: 'critical', color: 'var(--status-critical)' },
  no_target: { label: 'sem dado', tone: 'neutral', color: 'var(--ink-4)' },
}

/** De qual tela vem cada indicador, para o "Ver →" da Composição. */
const INDICATOR_SOURCE: Record<IndicatorKey, { label: string; to: string }> = {
  liquidity: { label: 'Patrimônio', to: '/patrimonio' },
  debt: { label: 'Endividamento', to: '/dividas' },
  spending: { label: 'Orçamento', to: '/metas' },
  reserve: { label: 'Investimentos', to: '/investimentos' },
  allocation: { label: 'Investimentos', to: '/investimentos' },
}

function Bar({ bps: value, color, label }: { bps: number; color: string; label: string }) {
  return (
    <span className="iv-bar" role="img" aria-label={label}>
      <span style={{ width: `${Math.max(0, Math.min(100, value / 100))}%`, background: color }} />
    </span>
  )
}

/* ---- Card escuro: Health Score ------------------------------------- */
export function ScoreSlab({ data }: { data: HealthScore }) {
  const scored = data.indicators.filter((i) => i.scoreBps !== null).length
  const state = SCORE_STATE[scoreIndicatorState(data.scoreBps)]
  return (
    <Slab accent className="iv-hero">
      <span className="iv-hero__label">Health Score do mês</span>
      {data.scoreBps === null ? (
        <span className="iv-hero__big iv-hero__big--none">sem dado</span>
      ) : (
        <span className="iv-hero__big">
          {Math.round(data.scoreBps / 100)}
          <small> de 100</small>
        </span>
      )}
      {data.scoreBps !== null && <Bar bps={data.scoreBps} color="var(--on-slab-1)" label={`${Math.round(data.scoreBps / 100)} de 100`} />}
      <span className="iv-hero__meta">
        <Pill tone={state.tone}>{state.label}</Pill>
        <span className="iv-hero__foot">
          {data.scoreBps === null
            ? 'Nenhum dos indicadores tem dado suficiente neste período.'
            : `Média dos ${scored} indicadores abaixo, ponderada pelos pesos que você configurou.`}
        </span>
      </span>
    </Slab>
  )
}

/* ---- Composição do score -------------------------------------------- */
export function ScoreComposition({ data }: { data: HealthScore }) {
  return (
    <Card
      className="iv-card"
      title="Composição do score"
      assumptions={data.assumptions}
      subtitle="Cada indicador vai de 0 a 100 e pesa o que você configurou. Um indicador sem dado sai da média."
    >
      <ul className="iv-indicators">
        {data.indicators.map((indicator) => {
          const state = SCORE_STATE[scoreIndicatorState(indicator.scoreBps)]
          const source = INDICATOR_SOURCE[indicator.key]
          const score = indicator.scoreBps === null ? null : Math.round(indicator.scoreBps / 100)
          return (
            <li key={indicator.key} className="iv-indicator">
              <span className="iv-indicator__name">
                <span className="iv-indicator__title">
                  {indicator.label}
                  <Assumptions data={indicator.assumptions} compact />
                </span>
                <span className="iv-meta">
                  {indicator.appliedWeightBps === null ? `peso ${indicator.weight}, fora da média` : `peso ${bps(indicator.appliedWeightBps, 0)}`}
                  {source && ` · vem de ${source.label}`}
                </span>
              </span>
              <span className="iv-indicator__bar">
                <Bar bps={indicator.scoreBps ?? 0} color={state.color} label={`Nota de ${indicator.label}: ${score ?? 'sem dado'}`} />
              </span>
              <span className="iv-indicator__score" style={{ color: state.tone === 'critical' ? 'var(--delta-down)' : undefined }}>
                {score ?? '-'}
              </span>
              <span className="iv-indicator__pill">
                <Pill tone={state.tone}>{state.label}</Pill>
              </span>
              {source && (
                <Link to={source.to} className="iv-arrow-link" aria-label={`Ver ${indicator.label} em ${source.label}`}>
                  Ver <Icon name="arrowRight" size={13} />
                </Link>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

/* ---- Runway --------------------------------------------------------- */
export function RunwayCard({ runway, onRetry }: { runway: { data?: Runway; isError: boolean; isFetching: boolean }; onRetry: () => void }) {
  const data = runway.data
  const main = data?.consolidated
  const empty = main ? main.months !== null && main.months <= 0 : false
  const missingCents = main && main.months !== null && main.months < 1 && main.monthlyCostCents > 0 ? main.monthlyCostCents - main.netWorthCents : null
  return (
    <Card className="iv-card" title="Runway" assumptions={main?.assumptions} subtitle="Quantos meses o dinheiro pessoal cobre o custo de vida, hoje">
      {runway.isError ? (
        <LoadError onRetry={onRetry} retrying={runway.isFetching} />
      ) : !data || !main ? (
        <SkeletonLines lines={4} />
      ) : (
        <div className="iv-stack">
          <span className={`iv-display${empty ? ' iv-neg' : ''}`}>{monthsLabel(main.months)}</span>
          <p className="iv-note">
            {money(main.netWorthCents)} em conta, contra {money(main.monthlyCostCents)} de custo de vida por mês.
          </p>
          {data.scopes
            .filter((scope) => scope.accountId !== null)
            .map((scope) => (
              <div key={scope.accountId} className="ac-kv iv-kv-line">
                <span>{scope.label}</span>
                <strong className={scope.months !== null && scope.months <= 0 ? 'iv-neg' : undefined}>{monthsLabel(scope.months)}</strong>
              </div>
            ))}
          {missingCents !== null && missingCents > 0 && (
            <div className="ac-block">
              <p className="ac-eyebrow">Para ter 1 mês de folga</p>
              <div className="ac-kv">
                <span className="iv-stack iv-stack--tight">
                  <span>Faltam</span>
                  <span className="iv-meta">
                    {main.netWorthCents < 0
                      ? `${money(-main.netWorthCents)} para zerar + ${money(main.monthlyCostCents)} de um mês`
                      : `${money(main.monthlyCostCents)} de um mês, menos ${money(main.netWorthCents)} guardados`}
                  </span>
                </span>
                <strong className="iv-neg">{money(missingCents)}</strong>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  )
}

/* ---- Patrimônio pessoal ----------------------------------------------- */
export function NetWorthCard({ netWorth, onRetry }: { netWorth: { data?: NetWorth; isError: boolean; isFetching: boolean }; onRetry: () => void }) {
  const data = netWorth.data
  const parts = data
    ? [
        { key: 'fin', label: 'Financeiro', cents: Math.max(0, data.financialCents), color: 'var(--series-1)' },
        { key: 'imo', label: 'Imobilizado', cents: Math.max(0, data.illiquidCents), color: 'var(--series-4)' },
        { key: 'div', label: 'Dívida', cents: Math.max(0, data.debtCents), color: 'var(--status-critical)' },
      ].filter((p) => p.cents > 0)
    : []
  const withoutIlliquid = data ? data.liquidityCents - data.illiquidCents : 0
  return (
    <Card className="iv-card" title="Patrimônio pessoal" assumptions={data?.assumptions} subtitle="O que é seu menos o que você deve. A empresa fica à parte.">
      {netWorth.isError ? (
        <LoadError onRetry={onRetry} retrying={netWorth.isFetching} />
      ) : !data ? (
        <SkeletonLines lines={3} />
      ) : (
        <div className="iv-stack">
          <span className="iv-money-hero">
            <Money cents={data.liquidityCents} size="hero" tone={data.liquidityCents < 0 ? 'down' : undefined} />
          </span>
          <Link to="/patrimonio" className="iv-arrow-link iv-arrow-link--strong">
            Ver a composição em Patrimônio <Icon name="arrowRight" size={13} />
          </Link>
          {parts.length > 0 && (
            <div className="ac-block">
              <p className="ac-eyebrow">Peso de cada parte</p>
              <span className="iv-split" role="img" aria-label={parts.map((p) => `${p.label} ${money(p.cents)}`).join(', ')}>
                {parts.map((p) => (
                  <span key={p.key} style={{ flexGrow: p.cents, background: p.color }} />
                ))}
              </span>
              <ul className="iv-legend">
                {parts.map((p) => (
                  <li key={p.key}>
                    <i style={{ background: p.color }} />
                    {p.label}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.illiquidCents > 0 && (
            <div className="ac-kv iv-kv-line">
              <span>Sem o imobilizado</span>
              <strong className={withoutIlliquid < 0 ? 'iv-neg' : undefined}>{money(withoutIlliquid)}</strong>
            </div>
          )}
        </div>
      )}
    </Card>
  )
}

/* ---- Fechamento do mês ---------------------------------------------- */
export type ClosingChecklistItem = { key: string; label: string; kind: 'auto' | 'manual'; done: boolean; detail: string }
export type ClosingChecklist = { period: string; items: ClosingChecklistItem[]; reviewedAt: string | null }

/** Onde cada item do fechamento se resolve (revisão de 09/10/2026). */
const CHECKLIST_LINK: Record<string, string> = {
  categorization: '/lancamentos?uncategorized=1',
  reconciliation: '/',
  'daily-log': '/diario',
  'dre-review': '/dre',
}

export function ClosingCard({
  checklist,
  period,
  toggleReview,
}: {
  checklist: ClosingChecklist | undefined
  period: string | null
  toggleReview: UseMutationResult<ClosingChecklist, Error, boolean>
}) {
  const done = checklist?.items.filter((i) => i.done).length ?? 0
  const total = checklist?.items.length ?? 0
  return (
    <Card
      className="iv-card"
      title="Fechamento do mês"
      subtitle={period ? `O que falta antes de fechar ${periodLong(period)}` : 'O que falta antes de fechar o mês'}
      actions={checklist && <Pill tone={done === total ? 'good' : 'warning'}>{`${done} de ${total}`}</Pill>}
    >
      {!checklist ? (
        <SkeletonLines lines={4} />
      ) : (
        <ul className="iv-checklist">
          {checklist.items.map((item) => (
            <li key={item.key} className={item.done ? 'is-done' : undefined}>
              <span className="iv-checklist__mark" aria-hidden="true">
                {item.done && <Icon name="check" size={11} strokeWidth={3} />}
              </span>
              <span className="iv-checklist__text">
                {CHECKLIST_LINK[item.key] ? <Link to={CHECKLIST_LINK[item.key]!}>{item.label}</Link> : <span>{item.label}</span>}
                {item.kind === 'auto' && <span className="iv-meta">{item.detail}</span>}
                <span className="sr-only">{item.done ? 'feito' : 'pendente'}</span>
              </span>
              {item.kind === 'manual' && (
                <button type="button" className="pl-edit-link" onClick={() => toggleReview.mutate(!item.done)} disabled={toggleReview.isPending}>
                  {item.done ? 'Desmarcar' : 'Marcar revisada'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
