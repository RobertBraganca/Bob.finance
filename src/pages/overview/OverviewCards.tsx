import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { bps, money, date as fmtDate } from '../../lib/format'
import { tintsFor } from '../../lib/bankColors'
import type { AccountBalance } from '../../lib/store'
import { ActionMenu, Assumptions, Icon, Money, Pill, type AssumptionBag, type PillTone } from '../../components/ui'
import { CardStack } from '../cards/CardStack'
import type { CardRow } from '../CreditCards'

/*
 * Peças da Visão geral do redesign (Figma "Redesign · Visão geral (v5.1)" e
 * "Etapa 9 · Mobile"). Todas recebem dado pronto: quem busca é a página.
 */

/** O "↗" do canto do card: leva para a tela dona do número. */
export function OvArrow({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="ov-arrow" aria-label={label} title={label}>
      <Icon name="arrowUpRight" size={14} />
    </Link>
  )
}

/** Abre o painel do assistente pelo mesmo atalho do teclado (Ctrl+K), sem duplicar o estado dele. */
export function openAssistant() {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))
}

/* ------------------------------------------------------------------ *
 * Herói: resultado do período em número grande + quatro números
 * ------------------------------------------------------------------ */
export function HeroResult({
  label,
  netCents,
  incomeCents,
  expenseCents,
  balanceCents,
  forecast,
  chips,
  assumptions,
}: {
  label: string
  netCents: number
  incomeCents: number
  expenseCents: number
  balanceCents: number
  forecast: { label: string; cents: number } | null
  chips: Array<{ tone: PillTone; text: string }>
  assumptions: AssumptionBag
}) {
  return (
    <section className="ov-hero__result" aria-label="Resultado do período">
      <div className="ov-hero__label">
        <span className="ov-eyebrow">{label}</span>
        <Assumptions data={assumptions} compact />
      </div>
      <div className="ov-hero__figure">
        <Money cents={netCents} size="hero" className={`ov-hero__money${netCents < 0 ? ' money--down' : ''}`} />
        {chips.length > 0 && (
          <div className="ov-hero__chips">
            {chips.map((chip) => (
              <Pill key={chip.text} tone={chip.tone}>
                {chip.text}
              </Pill>
            ))}
          </div>
        )}
      </div>
      <dl className="ov-hero__kpis">
        <div>
          <dt className="ov-eyebrow">
            <span className="ov-dot ov-dot--in" aria-hidden="true" />
            Recebido
          </dt>
          <dd className="tabular">{money(incomeCents)}</dd>
        </div>
        <div>
          <dt className="ov-eyebrow">
            <span className="ov-dot ov-dot--out" aria-hidden="true" />
            Gasto
          </dt>
          <dd className="tabular">{money(expenseCents)}</dd>
        </div>
        <div>
          <dt className="ov-eyebrow">Saldo em conta</dt>
          <dd className={`tabular${balanceCents < 0 ? ' neg' : ''}`}>{money(balanceCents)}</dd>
        </div>
        {forecast && (
          <div>
            <dt className="ov-eyebrow">{forecast.label}</dt>
            <dd className={`tabular${forecast.cents < 0 ? ' neg' : ''}`}>{money(forecast.cents)}</dd>
          </div>
        )}
      </dl>
    </section>
  )
}

/* ------------------------------------------------------------------ *
 * O card escuro da tela: resumo do período em frases + atalhos
 * ------------------------------------------------------------------ */
export function AssistantCard({ subtitle, text, askLabel }: { subtitle: string; text: string; askLabel: string | null }) {
  return (
    <div className="ov-hero__assistant">
      <section className="slab slab--accent on-slab ov-assistant" aria-label="Resumo do assistente">
        <header className="ov-assistant__head">
          <span className="ov-assistant__badge" aria-hidden="true">
            B
          </span>
          <span className="stack" style={{ gap: 0 }}>
            <strong className="ov-assistant__title">Assistente</strong>
            <span className="ov-assistant__sub">{subtitle}</span>
          </span>
        </header>
        <p className="ov-assistant__text">{text}</p>
        <div className="row row--wrap" style={{ gap: 'var(--sp-2)' }}>
          <Link to="/lancamentos" className="ov-assistant__chip">
            Ver lançamentos
          </Link>
          {askLabel && (
            <button type="button" className="ov-assistant__chip" onClick={openAssistant}>
              {askLabel}
            </button>
          )}
        </div>
      </section>
      <button type="button" className="ov-ask" onClick={openAssistant}>
        Perguntar ao assistente <Icon name="arrowRight" size={14} />
      </button>
    </div>
  )
}

/* ------------------------------------------------------------------ *
 * Sobrou do que entrou: anel com a taxa de poupança do período
 * ------------------------------------------------------------------ */
export function SavedRing({
  incomeCents,
  netCents,
  periodWord,
  targetBps,
}: {
  incomeCents: number
  netCents: number
  periodWord: string
  targetBps: number | null
}) {
  const rateBps = incomeCents > 0 ? Math.round((netCents / incomeCents) * 10_000) : null
  const share = rateBps === null ? 0 : Math.max(0, Math.min(1, rateBps / 10_000))
  const size = 200
  const stroke = 18
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const targetCents = targetBps !== null && incomeCents > 0 ? Math.round((incomeCents * targetBps) / 10_000) : null
  const missingCents = targetCents !== null ? Math.max(0, targetCents - netCents) : null

  return (
    <div className="ov-saved">
      <div className="ov-saved__ring">
        <svg viewBox={`0 0 ${size} ${size}`} width="100%" height="100%" aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--surface-muted)" strokeWidth={stroke} />
          {share > 0 && (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="var(--series-3)"
              strokeWidth={stroke}
              strokeDasharray={`${share * circumference} ${circumference}`}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          )}
        </svg>
        <span className="ov-saved__pct">
          {rateBps === null ? (
            '-'
          ) : (
            <span>
              <span className={rateBps < 0 ? 'neg' : undefined}>{Math.round(rateBps / 100)}</span>
              <small>%</small>
            </span>
          )}
        </span>
      </div>
      <div className="ov-saved__value">
        <Money cents={netCents} size="kpi" tone={netCents < 0 ? 'down' : undefined} />
        <span className="ov-meta">de {money(incomeCents)} recebidos</span>
      </div>
      {targetBps !== null && targetCents !== null && (
        <div className="ov-note">
          <strong>Meta de {bps(targetBps, 0)}</strong>
          <span>
            {missingCents === 0
              ? `${periodWord} já guardou a meta de ${bps(targetBps, 0)} do que entrou.`
              : `Para guardar ${bps(targetBps, 0)} do que entrou, ${periodWord} precisaria fechar com ${money(targetCents)}. Faltam ${money(missingCents ?? 0)}.`}
          </span>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ *
 * Cartões de crédito: pilha + próxima fatura + melhor dia
 * ------------------------------------------------------------------ */
export function CardsSummary({ cards }: { cards: CardRow[] }) {
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const byDue = [...cards].sort((a, b) => a.nextDueOn.localeCompare(b.nextDueOn))
  const frontId = cards.some((c) => c.id === selectedId) ? selectedId! : (byDue[0]?.id ?? null)
  const front = cards.find((c) => c.id === frontId) ?? null
  if (!front) return null
  const billCents = front.openBillCents ?? front.upcoming[0]?.postedCents ?? null
  const bestDay = nextDay(front.nextClosingOn)

  return (
    <div className="stack" style={{ gap: 'var(--sp-4)' }}>
      <CardStack cards={cards} selectedId={front.id} onSelect={setSelectedId} />
      <div className="ov-kv-line">
        <span className="stack" style={{ gap: 0, minWidth: 0 }}>
          <strong className="ov-row-title">Próxima fatura</strong>
          <span className="ov-meta truncate">
            {front.name} · vence {fmtDate(front.nextDueOn).slice(0, 5)}
          </span>
        </span>
        {billCents !== null ? <Money cents={billCents} size="kpi" /> : <span className="ov-meta">sem valor lido</span>}
      </div>
      <div className="ov-best-day">
        <span>Melhor dia para comprar</span>
        <strong>a partir de {fmtDate(bestDay).slice(0, 5)}</strong>
      </div>
    </div>
  )
}

function nextDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/* ------------------------------------------------------------------ *
 * Fluxo até o fim do mês
 * ------------------------------------------------------------------ */
export type FlowItem = {
  id: number
  postedOn: string
  description: string
  accountName: string
  amountCents: number
  isOverdue: boolean
}

const FLOW_ROWS_SHOWN = 6

export function FlowSummary({
  totals,
  items,
  companyCents,
  companyCount,
  today,
  endDate,
}: {
  /** Só no mês corrente: o que já aconteceu mais o que falta fecha o mês. */
  totals: { incomeCents: number; expenseCents: number } | null
  items: FlowItem[]
  companyCents: number
  companyCount: number
  today: string
  endDate: string
}) {
  const pendingIn = items.filter((i) => i.amountCents > 0).reduce((s, i) => s + i.amountCents, 0)
  const pendingOut = items.filter((i) => i.amountCents < 0).reduce((s, i) => s - i.amountCents, 0)
  const sorted = [...items].sort((a, b) => a.postedOn.localeCompare(b.postedOn))
  const end = fmtDate(endDate).slice(0, 5)

  return (
    <div className="stack" style={{ gap: 'var(--sp-5)' }}>
      {totals && (
        <>
          <div className="ov-flow__totals">
            <FlowTotal
              label="Entradas"
              cents={totals.incomeCents + pendingIn}
              doneCents={totals.incomeCents}
              tone="in"
              foot={`${money(pendingIn)} ainda a receber`}
            />
            <FlowTotal
              label="Saídas"
              cents={totals.expenseCents + pendingOut}
              doneCents={totals.expenseCents}
              tone="out"
              foot={`${money(pendingOut)} ainda a pagar`}
            />
            <FlowTotal
              label="Saldo do fluxo"
              cents={totals.incomeCents + pendingIn - totals.expenseCents - pendingOut}
              doneCents={null}
              tone="net"
              foot={`se nada mudar até ${end}`}
            />
          </div>
          <div className="ov-legend">
            <span>
              <i className="ov-dot ov-dot--in" /> entrou
            </span>
            <span>
              <i className="ov-dot ov-dot--out" /> saiu
            </span>
            <span>
              <i className="ov-dot ov-dot--muted" /> ainda previsto
            </span>
          </div>
        </>
      )}

      <div className="stack" style={{ gap: 'var(--sp-2)' }}>
        <div className="row row--between">
          <span className="ov-eyebrow">O que ainda falta até {end}</span>
          <span className="ov-meta">hoje é {fmtDate(today).slice(0, 5)}</span>
        </div>
        {sorted.length > 0 && <FlowTimeline items={sorted} today={today} endDate={endDate} />}
        {sorted.length === 0 ? (
          <p className="ov-meta" style={{ margin: 0 }}>
            Nada previsto para entrar ou sair das contas pessoais até {end}.
          </p>
        ) : (
          <ul className="ov-flow__list">
            {sorted.slice(0, FLOW_ROWS_SHOWN).map((item) => (
              <li key={item.id} className="ov-flow__row">
                <span className="ov-flow__date tabular">{fmtDate(item.postedOn).slice(0, 5)}</span>
                <span className="stack" style={{ gap: 0, minWidth: 0, flex: 1 }}>
                  <span className="ov-row-title truncate">{item.description}</span>
                  <span className="ov-meta truncate">
                    {item.accountName} · {item.amountCents > 0 ? 'a receber' : 'a pagar'}
                    {item.isOverdue && (
                      <>
                        {' '}
                        <Pill tone="critical">atrasado</Pill>
                      </>
                    )}
                  </span>
                </span>
                <span className={`ov-row-value tabular ${item.amountCents > 0 ? 'pos' : 'neg'}`}>
                  {item.amountCents > 0 ? '+' : ''}
                  {money(item.amountCents)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {sorted.length > FLOW_ROWS_SHOWN && (
          <span className="ov-meta">
            e mais {sorted.length - FLOW_ROWS_SHOWN} até {end}, em Pendências logo abaixo
          </span>
        )}
        {companyCents > 0 && (
          <span className="ov-meta">
            {money(companyCents)} {companyCount === 1 ? 'previsto' : `em ${companyCount} previstos`} na conta da empresa
            ficam fora deste fluxo.
          </span>
        )}
      </div>
    </div>
  )
}

function FlowTotal({
  label,
  cents,
  doneCents,
  tone,
  foot,
}: {
  label: string
  cents: number
  doneCents: number | null
  tone: 'in' | 'out' | 'net'
  foot: string
}) {
  const donePct = doneCents !== null && cents > 0 ? Math.min(100, (doneCents / cents) * 100) : 100
  return (
    <div className="ov-flow__total">
      <span className="ov-flow__label">{label}</span>
      <Money cents={cents} size="kpi" tone={tone === 'net' && cents < 0 ? 'down' : undefined} />
      <span className={`ov-bar ov-bar--${tone}${tone === 'net' && cents < 0 ? ' ov-bar--neg' : ''}`} aria-hidden="true">
        <span style={{ width: `${donePct}%` }} />
      </span>
      <span className="ov-meta">{foot}</span>
    </div>
  )
}

function FlowTimeline({ items, today, endDate }: { items: FlowItem[]; today: string; endDate: string }) {
  const start = Date.parse(`${today}T00:00:00Z`)
  const span = Math.max(1, Date.parse(`${endDate}T00:00:00Z`) - start)
  const at = (iso: string) => Math.max(0, Math.min(100, ((Date.parse(`${iso}T00:00:00Z`) - start) / span) * 100))
  const days = [...new Set(items.map((i) => (i.postedOn < today ? today : i.postedOn)))]
  return (
    <div className="ov-timeline" aria-hidden="true">
      <span className="ov-timeline__line" />
      <span className="ov-timeline__dot ov-timeline__dot--today" style={{ left: '0%' }} />
      {days.map((day) => {
        const ofDay = items.filter((i) => (i.postedOn < today ? today : i.postedOn) === day)
        const tone = ofDay.every((i) => i.amountCents > 0) ? 'in' : ofDay.every((i) => i.amountCents < 0) ? 'out' : 'mix'
        return <span key={day} className={`ov-timeline__dot ov-timeline__dot--${tone}`} style={{ left: `${at(day)}%` }} />
      })}
      <span className="ov-timeline__tick" style={{ left: '0%' }}>
        hoje
      </span>
      <span className="ov-timeline__tick ov-timeline__tick--end" style={{ left: '100%' }}>
        {Number(endDate.slice(8, 10))}
      </span>
    </div>
  )
}

/* ------------------------------------------------------------------ *
 * Contas: saldo somado + uma linha por conta
 * ------------------------------------------------------------------ */
export function AccountsList({
  accounts,
  pjAccountId,
  totalCents,
  note,
  onEdit,
  onCheck,
}: {
  accounts: AccountBalance[]
  pjAccountId: number | null
  totalCents: number
  note: ReactNode
  onEdit: (id: number) => void
  onCheck: (id: number) => void
}) {
  const tints = tintsFor(accounts.map((a) => ({ id: a.id, name: a.name, institution: a.institution })))
  // Negativas primeiro (é o que pede ação), depois pessoais, investimento e a da empresa no fim.
  const rank = (a: AccountBalance) => (a.balanceCents < 0 ? 0 : a.id === pjAccountId ? 3 : a.kind === 'investment' ? 2 : 1)
  const ordered = [...accounts].sort((a, b) => rank(a) - rank(b) || a.balanceCents - b.balanceCents)
  return (
    <div className="stack" style={{ gap: 'var(--sp-3)' }}>
      <div className="stack" style={{ gap: 2 }}>
        <span className="ov-eyebrow">Saldo somado</span>
        <Money cents={totalCents} size="hero" tone={totalCents < 0 ? 'down' : undefined} className="ov-accounts__total" />
      </div>
      <ul className="ov-accounts">
        {ordered.map((account) => {
          const tint = tints.get(account.id)!
          const negative = account.balanceCents < 0
          return (
            <li key={account.id} className={`ov-account${negative ? ' ov-account--neg' : ''}`}>
              <span className="ov-account__avatar" style={{ background: tint.bg, color: tint.ink === 'light' ? '#fff' : 'var(--ink-1)' }} aria-hidden="true">
                {initials(account.name)}
              </span>
              <button type="button" className="ov-account__hit" onClick={() => onEdit(account.id)} aria-label={`Editar ${account.name}`}>
                <span className="ov-row-title truncate">{account.name}</span>
              </button>
              <span className="ov-meta truncate ov-account__meta">
                {account.institution} · {account.id === pjAccountId ? 'empresa' : account.kind === 'investment' ? 'investimento' : 'pessoal'}
              </span>
              <span className="ov-account__value">
                <span className={`ov-row-value tabular${negative ? ' neg' : ''}`}>{money(account.balanceCents)}</span>
                {negative && <span className="ov-meta neg">negativa</span>}
              </span>
              <span className="ov-account__menu">
                <ActionMenu
                  itemName={account.name}
                  items={[
                    { label: 'Editar conta', onSelect: () => onEdit(account.id) },
                    { label: 'Conferir saldo', onSelect: () => onCheck(account.id) },
                  ]}
                />
              </span>
            </li>
          )
        })}
      </ul>
      {note && <p className="ov-note ov-note--plain">{note}</p>}
    </div>
  )
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  return words
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
}

/* ------------------------------------------------------------------ *
 * Minha empresa
 * ------------------------------------------------------------------ */
export function CompanySummary({
  withdrawableCents,
  revenueCents,
  withdrawalsCents,
}: {
  withdrawableCents: number | null
  revenueCents: number
  withdrawalsCents: number
}) {
  return (
    <div className="stack" style={{ gap: 'var(--sp-4)' }}>
      {withdrawableCents !== null && (
        <div className="stack" style={{ gap: 2 }}>
          <span className="ov-row-title">Dá para retirar hoje</span>
          <Money cents={withdrawableCents} size="hero" />
        </div>
      )}
      <dl className="ov-kv">
        <div>
          <dt>Faturou no mês</dt>
          <dd className="tabular">{money(revenueCents)}</dd>
        </div>
        <div>
          <dt>Já repassou para a PF</dt>
          <dd className="tabular">{money(withdrawalsCents)}</dd>
        </div>
      </dl>
    </div>
  )
}
