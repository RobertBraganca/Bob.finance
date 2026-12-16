import type { IconName } from '../../components/ui/Icon'
import { Icon, Money } from '../../components/ui'
import { money, period as fmtPeriod } from '../../lib/format'
import type { NetWorth } from '../../lib/health'
import { fmtGrowth, netWorthGrowth, type NetWorthPoint } from '../../components/charts/NetWorthHistoryChart'

/**
 * Peças do Patrimônio no layout da Etapa 2 do Figma: o corpo do card
 * escuro (com o peso de cada parte) e os blocos de rodapé da Composição.
 * Tudo derivado de `/financial-health/net-worth`; nada é fixo aqui.
 */

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)

/** Corpo do card escuro: número, as três partes e o peso de cada uma. */
export function PatrimonioHero({ nw }: { nw: NetWorth | undefined }) {
  // Base do peso: o que existe (financeiro + imobilizado); a dívida aparece como fração negativa dela.
  const fin = Math.max(0, nw?.financialCents ?? 0)
  const ill = Math.max(0, nw?.illiquidCents ?? 0)
  const debt = Math.max(0, nw?.debtCents ?? 0)
  const base = fin + ill
  const barTotal = fin + ill + debt
  const withoutIlliquid = nw ? nw.liquidityCents - nw.illiquidCents : 0

  return (
    <div className="ac-hero stack" style={{ gap: 'var(--sp-4)' }}>
      <span className="hero-figure">{nw ? <Money cents={nw.liquidityCents} size="hero" /> : '-'}</span>
      <div className="ac-hero__lines">
        <HeroLine label="Financeiro" cents={nw ? nw.financialCents : null} />
        <HeroLine label="Imobilizado" cents={nw ? nw.illiquidCents : null} />
        <HeroLine label="Dívida" cents={nw ? (nw.debtCents ? -nw.debtCents : 0) : null} />
      </div>
      <p className="hero-note" style={{ margin: 0 }}>
        A dívida é a mesma do Endividamento, sem os cartões da empresa; a conta PJ fica à parte.
      </p>

      {nw && base > 0 && (
        <div className="ac-block">
          <p className="ac-eyebrow">Peso de cada parte</p>
          <div className="ac-stack-bar" aria-hidden="true">
            {fin > 0 && <span className="ac-c-fin" style={{ flex: fin / barTotal }} />}
            {ill > 0 && <span className="ac-c-ill" style={{ flex: ill / barTotal }} />}
            {debt > 0 && <span className="ac-c-debt" style={{ flex: debt / barTotal }} />}
          </div>
          <div className="ac-legend">
            <span>
              <i className="ac-c-fin" />
              Financeiro {pct(fin, base)}%
            </span>
            <span>
              <i className="ac-c-ill" />
              Imobilizado {pct(ill, base)}%
            </span>
            {debt > 0 && (
              <span>
                <i className="ac-c-debt" />
                Dívida −{pct(debt, base)}%
              </span>
            )}
          </div>
          {nw.illiquidCents > 0 && (
            <p className="ac-note">
              Sem o imobilizado, o patrimônio seria {money(withoutIlliquid)}: o bem segura o número, mas não paga conta.
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function HeroLine({ label, cents }: { label: string; cents: number | null }) {
  return (
    <div className="ac-kv">
      <span>{label}</span>
      <span>{cents === null ? '-' : cents < 0 ? `- ${money(-cents)}` : money(cents)}</span>
    </div>
  )
}

/**
 * "O que existe x o que se deve": saldo positivo, investimentos e bens de
 * um lado; dívidas, cartões e saldo negativo de conta do outro. A diferença
 * dos dois é o patrimônio do card escuro.
 */
export function ExistsVsOwes({ nw }: { nw: NetWorth }) {
  const investments = nw.financialCents - nw.balanceCents
  const exists = Math.max(0, nw.balanceCents) + Math.max(0, investments) + Math.max(0, nw.illiquidCents)
  const owes = nw.debtCents + Math.max(0, -nw.balanceCents) + Math.max(0, -investments)
  const top = Math.max(exists, owes)
  if (top === 0) return null
  return (
    <div className="ac-block">
      <p className="ac-eyebrow">O que existe x o que se deve</p>
      <div className="ac-meter">
        <div className="ac-kv">
          <span>Existe</span>
          <span>{money(exists)}</span>
        </div>
        <div className="ac-meter__track">
          <span style={{ width: `${(exists / top) * 100}%` }} />
        </div>
      </div>
      <div className="ac-meter">
        <div className="ac-kv">
          <span>Deve</span>
          <span>{money(owes)}</span>
        </div>
        <div className="ac-meter__track ac-meter__track--debt">
          <span style={{ width: `${(owes / top) * 100}%` }} />
        </div>
      </div>
    </div>
  )
}

/**
 * Uma linha da Composição: ícone, rótulo, valor. Mesmo desenho das linhas
 * do card Empresa, para a página ter UM padrão de lista de valores.
 */
export function CompositionRow({ icon, label, value, negative }: { icon: IconName; label: string; value: string; negative?: boolean }) {
  return (
    <div className="asset-row">
      <span className="row" style={{ gap: 'var(--sp-3)', minWidth: 0 }}>
        <span className="icon-chip icon-chip--sm">
          <Icon name={icon} size={14} />
        </span>
        {/* Sem truncate: quebrar em duas linhas custa altura, nunca legibilidade (26/09/2026). */}
        <span style={{ minWidth: 0 }}>{label}</span>
      </span>
      <span className="tabular" style={{ fontWeight: 600, flex: 'none', color: negative ? 'var(--delta-down)' : undefined }}>
        {value}
      </span>
    </div>
  )
}

/**
 * Quanto o patrimônio cresce: o último mês contra o anterior, a média mensal
 * da janela (composta) e o acumulado. Sem dois meses comparáveis, não aparece.
 */
export function GrowthRow({ points }: { points: NetWorthPoint[] }) {
  const g = netWorthGrowth(points)
  if (g.comparable === 0) return null
  const tone = (v: number | null) => (v === null || v === 0 ? '' : v > 0 ? 'pos' : 'neg')
  const last = points.at(-1)
  const items = [
    { label: last ? `${fmtPeriod(last.period)} x mês anterior` : 'Último mês', value: g.lastMonth, digits: 1, foot: `${g.upMonths} de ${g.comparable} meses cresceram` },
    { label: 'Média por mês', value: g.monthlyAverage, digits: 2, foot: 'composta' },
    { label: `Em ${g.months} meses`, value: g.total, digits: 1, foot: 'do primeiro ao último' },
  ]
  return (
    <dl
      className="growth-strip"
      title="Média composta = (patrimônio do último mês ÷ do primeiro)^(1 ÷ meses) − 1. +10% e depois −10% dá −0,5% por mês, não zero."
    >
      {items.map((item) => (
        <div key={item.label} className="growth-strip__item">
          <dt>{item.label}</dt>
          <dd className={`tabular ${tone(item.value)}`}>{fmtGrowth(item.value, item.digits)}</dd>
          <dd className="growth-strip__foot">{item.foot}</dd>
        </div>
      ))}
    </dl>
  )
}
