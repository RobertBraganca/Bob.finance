import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Icon, type IconName } from './Icon'
import { bps, money, signedBps, signedPoints } from '../../lib/format'
import { CategorySelect } from './CategorySelect'
import { FilterSelect } from './FilterSelect'
import { Assumptions, type AssumptionBag } from './Assumptions'
import { DropdownSelect } from './Dropdown'
import { Skeleton } from './skeleton'
import { subscribeToast } from '../../lib/toastBus'

export { Icon, CategorySelect, FilterSelect, Assumptions }
export { PeriodNav } from './PeriodNav'
export { MonthGrid } from './MonthGrid'
export { Bento } from './Bento'
// Componentes do redesign (bloco 1, 15/12/2026; docs/handoff-redesign-figma.md §4).
export { Money } from './Money'
export { Pill, type PillTone } from './Pill'
export { ActionMenu, type ActionMenuItem } from './ActionMenu'
export { ListRow } from './ListRow'
export { OfflineBar } from './OfflineBar'
export type { IconName }
export type { AssumptionBag } from './Assumptions'

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ')

/* ------------------------------------------------------------------ *
 * Cards
 * ------------------------------------------------------------------ */
export function Card({
  title,
  subtitle,
  actions,
  assumptions,
  children,
  span,
  flush,
  muted,
  className,
}: {
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  /**
   * A memória de cálculo do card, como um ⓘ colado no título.
   *
   * Ela vivia solta no fim do corpo, com filete e o rótulo "Como
   * calculamos" — em telas com seis cards derivados isso viravam seis
   * réguas e seis rótulos idênticos disputando espaço com os números.
   * Presa ao título, a divulgação de `decisions/0010` continua a um
   * clique e some do fluxo de leitura (01/09/2026).
   */
  assumptions?: AssumptionBag | null
  children?: ReactNode
  span?: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12
  flush?: boolean
  muted?: boolean
  className?: string
}) {
  return (
    <section
      className={cx(
        'card',
        flush && 'card--flush',
        muted && 'card--muted',
        span && `col-${span}`,
        className,
      )}
    >
      {(title || actions || assumptions) && (
        <header className={cx('card__head', flush && 'card__head--padded')} style={flush ? { padding: 'var(--sp-5) var(--sp-5) 0' } : undefined}>
          <div>
            <div className="card__title-row">
              {title && <h2 className="card__title">{title}</h2>}
              {assumptions && <Assumptions data={assumptions} compact />}
            </div>
            {subtitle && <p className="card__sub">{subtitle}</p>}
          </div>
          {actions && <div className="row">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

/** Ink card. Everything inside gets the on-slab token overrides. */
export function Slab({
  title,
  subtitle,
  actions,
  assumptions,
  children,
  span,
  accent,
  className,
}: {
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  /** Mesmo ⓘ do `Card`, na mesma posição. */
  assumptions?: AssumptionBag | null
  children?: ReactNode
  span?: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12
  accent?: boolean
  className?: string
}) {
  return (
    <section
      className={cx('slab', 'on-slab', accent && 'slab--accent', span && `col-${span}`, className)}
    >
      {(title || actions || assumptions) && (
        <header className="slab__head">
          <div>
            <div className="card__title-row">
              {title && <h2 className="slab__title">{title}</h2>}
              {assumptions && <Assumptions data={assumptions} compact />}
            </div>
            {subtitle && <p className="card__sub">{subtitle}</p>}
          </div>
          {actions && <div className="row">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

/* ------------------------------------------------------------------ *
 * Figures
 * ------------------------------------------------------------------ */
export function Delta({
  bps,
  label,
  unit = 'percent',
  invert = false,
}: {
  bps: number | null
  label?: string
  /**
   * `percent` (padrão) é variação relativa: "receita subiu 12%".
   * `points` é diferença entre duas porcentagens: a participação de
   * parceiros saiu de 14% para 18% — isso é +4 p.p., e imprimir "+4%"
   * afirmaria outra coisa (ver `points` em lib/format.ts, que já existia
   * para o desvio de alocação). Mesma seta, mesmo tamanho: só a unidade
   * muda.
   */
  unit?: 'percent' | 'points'
  /**
   * Quando SUBIR é ruim para esta métrica (ex. despesas, dívida) — inverte
   * só a cor boa/ruim, a seta continua mostrando a direção real da
   * mudança (achado da auditoria de 07/09/2026: "Saídas" e "Ritmo de
   * gastos" no Painel coloriam um aumento de gasto de verde/pra-cima, a
   * mesma leitura de "receita subiu", quando mais gasto é o lado ruim).
   */
  invert?: boolean
}) {
  if (bps === null) {
    return <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>sem base de comparação</span>
  }
  const rising = bps > 0
  const flat = bps === 0
  const good = invert ? !rising : rising
  return (
    <span className="delta" style={{ color: flat ? 'var(--ink-3)' : good ? 'var(--delta-up)' : 'var(--delta-down)' }}>
      {!flat && <Icon name={rising ? 'arrowUpRight' : 'arrowDownLeft'} size={12} strokeWidth={2.2} />}
      {unit === 'points' ? signedPoints(bps) : signedBps(bps)}
      {label && <span className="muted" style={{ fontWeight: 400 }}>{label}</span>}
    </span>
  )
}

/**
 * A single current value plus optional delta — the right form for a
 * headline number. A one-bar bar chart is never the answer.
 */
export function StatTile({
  label,
  value,
  delta,
  deltaLabel,
  deltaUnit,
  deltaInvert,
  foot,
  large,
  spark,
}: {
  label: string
  value: ReactNode
  delta?: number | null
  deltaLabel?: string
  /** Repassado a `Delta` — ver o porquê de `points` lá. */
  deltaUnit?: 'percent' | 'points'
  /** Repassado a `Delta` — ver o porquê de `invert` lá (subir é ruim nesta métrica). */
  deltaInvert?: boolean
  foot?: ReactNode
  large?: boolean
  /** Série curta para a sparkline do tile: a forma do número ao longo do tempo, sem eixo nem rótulo. */
  spark?: number[]
}) {
  return (
    <div className="stat">
      <span className="stat__label">{label}</span>
      <span className={cx('stat__value', large && 'stat__value--lg')}>{value}</span>
      {spark && spark.length > 1 && <Sparkline points={spark} />}
      {(delta !== undefined || foot) && (
        <span className="stat__foot">
          {delta !== undefined && <Delta bps={delta} label={deltaLabel} unit={deltaUnit} invert={deltaInvert} />}
          {foot}
        </span>
      )}
    </div>
  )
}

/**
 * Sparkline: só a forma da série, sem eixo, sem grade, sem rótulo — o
 * número grande logo acima já diz onde ela terminou (regra de "sparkline
 * dentro do card de KPI", revisão de 01/09/2026).
 *
 * SVG à mão em vez de Recharts: aqui não há tooltip, legenda nem eixo para
 * justificar o peso da biblioteca, e o tile pode aparecer várias vezes na
 * mesma tela. `preserveAspectRatio="none"` deixa o desenho esticar na
 * largura do card sem recalcular nada em JS.
 */
function Sparkline({ points }: { points: number[] }) {
  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min
  const step = points.length > 1 ? 100 / (points.length - 1) : 0
  // Série plana (span 0) desenha no meio: dividir por zero daria NaN e o
  // path sumiria sem nenhum aviso.
  const d = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${(i * step).toFixed(2)} ${(span === 0 ? 50 : 100 - ((p - min) / span) * 100).toFixed(2)}`)
    .join(' ')

  return (
    <svg className="sparkline" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="3" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/**
 * KPI da linha de números de uma tela (`.kpi-row`): rótulo com o ⓘ da conta,
 * valor, variação e rodapé. Nasceu no Painel (revisão de 30/09/2026) e veio
 * para cá quando Investimentos passou a usar a mesma linha (04/10/2026):
 * as duas telas abrem com o mesmo bloco, lido do mesmo jeito.
 */
export function KpiTile({
  label,
  value,
  tone,
  accent,
  delta,
  deltaLabel = 'vs. período anterior',
  deltaUnit,
  deltaInvert,
  foot,
  assumptions,
}: {
  label: string
  value: string
  tone?: 'up' | 'down'
  /** O único card de destaque da tela (regra de 01/09/2026: exatamente um por tela). */
  accent?: boolean
  delta?: number | null
  deltaLabel?: string
  deltaUnit?: 'percent' | 'points'
  deltaInvert?: boolean
  foot?: ReactNode
  assumptions?: AssumptionBag | null
}) {
  const body = (
    <>
      <div className="card__title-row">
        <span className="stat__label">{label}</span>
        {assumptions && <Assumptions data={assumptions} compact />}
      </div>
      <span className={cx('stat__value kpi__value', tone && `kpi__value--${tone}`)}>{value}</span>
      {(delta !== undefined || foot) && (
        <span className="stat__foot">
          {delta !== undefined && <Delta bps={delta} label={deltaLabel} unit={deltaUnit} invert={deltaInvert} />}
          {foot}
        </span>
      )}
    </>
  )
  return accent ? (
    <Slab accent className="kpi">
      {body}
    </Slab>
  ) : (
    <section className="card kpi">{body}</section>
  )
}

/** The one number a view leads with. Exactly one per page. */
export function HeroFigure({
  label,
  value,
  delta,
  deltaLabel,
  children,
}: {
  label: string
  /** Texto pronto ou `<Money size="hero">` (redesign, bloco 5). */
  value: ReactNode
  delta?: number | null
  deltaLabel?: string
  children?: ReactNode
}) {
  return (
    <div className="stack stack--tight hero-figure__block">
      <span className="stat__label">{label}</span>
      <span className="hero-figure">{value}</span>
      {delta !== undefined && (
        <span className="stat__foot">
          <Delta bps={delta} label={deltaLabel} />
        </span>
      )}
      {children}
    </div>
  )
}

/* ------------------------------------------------------------------ *
 * Meter — a ratio against a limit, with an optional pace marker.
 * The unfilled track is a lighter step of the same ramp, so state reads
 * across the whole bar rather than only in the filled part.
 * ------------------------------------------------------------------ */
export type MeterState = 'on_track' | 'at_risk' | 'exceeded' | 'met' | 'missed' | 'no_target'

const METER_FILL: Record<MeterState, string> = {
  on_track: 'var(--status-good)',
  met: 'var(--status-good)',
  // A decorative fill, not text, so it takes the vivid brand yellow
  // rather than --status-warning's darker (text-safe) step.
  at_risk: 'var(--brand-yellow)',
  exceeded: 'var(--status-critical)',
  missed: 'var(--status-critical)',
  no_target: 'var(--neutral-mark)',
}

export const METER_LABEL: Record<MeterState, string> = {
  on_track: 'No ritmo',
  met: 'Atingido',
  at_risk: 'Em risco',
  exceeded: 'Estourado',
  missed: 'Não atingido',
  no_target: 'Sem meta',
}

const METER_ICON: Record<MeterState, IconName> = {
  on_track: 'check',
  met: 'check',
  at_risk: 'alert',
  exceeded: 'alert',
  missed: 'x',
  no_target: 'info',
}

/**
 * Uso contra um limite rígido (cartão de crédito, qualquer "não pode
 * passar disso"). Um único classificador para que o mesmo % sempre leia a
 * mesma cor, esteja o cartão sendo mostrado no card do Dashboard ou no
 * modal de limite de `CreditCards.tsx` — nunca um segundo corte inventado
 * por tela. Sem conceito de ritmo/tempo: o limite não muda ao longo do mês.
 */
export function capUsageState(usedBps: number): MeterState {
  if (usedBps >= 10_000) return 'exceeded'
  if (usedBps >= 8_000) return 'at_risk'
  return 'on_track'
}

/**
 * Progresso acumulado até uma meta (reserva de emergência, qualquer "quanto
 * já foi construído até agora"), sem conceito de ritmo mensal — por isso
 * nunca é `capState`, que é sobre não passar de um teto dentro do mês, nem
 * `targetState`, que compara contra um período corrente. O corte em 85%
 * segue o mesmo `AT_RISK_AT` usado no motor financeiro (`server/src/
 * services/goals.ts`), para o "quase lá" ler amarelo do mesmo jeito em
 * qualquer barra de progresso-até-meta do app.
 */
export function targetProgressState(progressBps: number | null): MeterState {
  if (progressBps === null) return 'no_target'
  if (progressBps >= 10_000) return 'met'
  if (progressBps >= 8_500) return 'on_track'
  return 'at_risk'
}

/**
 * Nota de 0 a 100 de um indicador de saúde financeira (liquidez,
 * endividamento, gasto, reserva, alocação) — sempre "maior é melhor", sem
 * meta configurada pelo usuário e sem ritmo dentro do mês, por isso um
 * corte fixo em vez de comparar contra `targetCents`/pace de alguém. Ainda
 * assim é uma NOTA, não uma meta inventada: colorir aqui é visualizar o
 * número que a Composição do score já mostra, não adicionar um julgamento
 * novo sobre um alvo que ninguém escolheu (decisions/0010 continua valendo
 * para o texto — nunca "invista", nunca "corte" — só a cor do número).
 */
export function scoreIndicatorState(scoreBps: number | null): MeterState {
  if (scoreBps === null) return 'no_target'
  if (scoreBps >= 7_000) return 'on_track'
  if (scoreBps >= 4_000) return 'at_risk'
  return 'missed'
}

export function Meter({
  usedBps,
  paceBps,
  state,
  label,
}: {
  usedBps: number
  paceBps?: number | null
  state: MeterState
  /** nome para leitor de tela (o que a barra mede) */
  label: string
}) {
  const width = Math.max(0, Math.min(100, usedBps / 100))
  return (
    // Leitor de tela: o valor vem junto, não só a cor (revisão de 09/10/2026).
    <div className="meter" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(width)}>
      <div className="meter__track">
        {/* Recorte, não largura: animar `width` refaz o layout a cada quadro. */}
        <div
          className="meter__fill"
          style={{ clipPath: `inset(0 ${100 - width}% 0 0 round 9999px)`, background: METER_FILL[state] }}
        />
        {paceBps !== null && paceBps !== undefined && paceBps > 0 && paceBps < 10_000 && (
          <span
            className="meter__pace"
            style={{ left: `${Math.min(100, paceBps / 100)}%` }}
            title="Ritmo esperado para hoje"
          />
        )}
      </div>
    </div>
  )
}

/** Status never rides on colour alone: icon + label always travel with it. */
export function StatusBadge({
  state,
  label,
}: {
  state: MeterState
  /**
   * Troca só as PALAVRAS, nunca o tom nem o ícone: "Pronto para saque" lê
   * melhor que "Atingido" numa plataforma de parceiro, mas continua sendo
   * o mesmo estado `met`, com a mesma cor e o mesmo classificador
   * (`targetProgressState`). Sem isso a alternativa era um badge paralelo
   * por tela, que é como um sistema de status vira três.
   */
  label?: string
}) {
  const tone =
    state === 'met' || state === 'on_track'
      ? 'badge--good'
      : state === 'at_risk'
        ? 'badge--warning'
        : state === 'no_target'
          ? ''
          : 'badge--critical'
  return (
    <span className={cx('badge', tone)}>
      <Icon name={METER_ICON[state]} size={11} strokeWidth={2.4} />
      {label ?? METER_LABEL[state]}
    </span>
  )
}

/* ------------------------------------------------------------------ *
 * Controls
 * ------------------------------------------------------------------ */
export function Button({
  children,
  variant = 'ghost',
  size,
  icon,
  onClick,
  disabled,
  loading,
  type = 'button',
  title,
}: {
  children?: ReactNode
  variant?: 'primary' | 'ghost' | 'quiet' | 'danger' | 'slab'
  size?: 'sm'
  icon?: IconName
  onClick?: () => void
  disabled?: boolean
  /** Ação assíncrona em andamento: troca o ícone por um spinner e bloqueia
   * o clique — sem isto, `disabled={mutation.isPending}` sozinho deixava a
   * ação "travar" sem nenhum sinal de que algo estava acontecendo. */
  loading?: boolean
  type?: 'button' | 'submit'
  title?: string
}) {
  return (
    <button
      type={type}
      /* Sem rótulo, o botão é só o ícone: com o raio de pill (01/09/2026)
         ele viraria uma cápsula oval larga em vez de um alvo redondo. */
      className={cx('btn', `btn--${variant}`, size && `btn--${size}`, children === undefined && 'btn--icon')}
      onClick={onClick}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      /* Só ícone: `title` sozinho não aparece no toque e é lido de forma
         irregular pelos leitores de tela, então ele também vira o nome. */
      aria-label={children === undefined ? title : undefined}
      title={title}
    >
      {loading ? (
        <Icon name="loader" size={size === 'sm' ? 13 : 15} className="spin" />
      ) : (
        icon && <Icon name={icon} size={size === 'sm' ? 13 : 15} />
      )}
      {children}
    </button>
  )
}

/**
 * Escolha única entre poucas opções (redesign, 15/12/2026): substitui os
 * selects de 2 a 3 opções (Entrada/Saída, Baixa/Média/Alta). É um
 * `radiogroup` com foco itinerante: Tab entra só na opção marcada e as
 * setas trocam a escolha, como num grupo de rádios nativo.
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
  block,
}: {
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
  ariaLabel: string
  /** Ex.: `segmented--nav`, a navegação de seções que quebra linha no telefone. */
  className?: string
  /** Ocupa a largura toda, opções com a mesma largura (campo de modal). */
  block?: boolean
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const current = options.findIndex((o) => o.value === value)
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const last = options.length - 1
    const from = current < 0 ? 0 : current
    let next: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = from === last ? 0 : from + 1
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = from === 0 ? last : from - 1
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = last
    if (next === null) return
    event.preventDefault()
    onChange(options[next]!.value)
    refs.current[next]?.focus()
  }
  return (
    <div
      className={cx('segmented', block && 'segmented--block', className)}
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
    >
      {options.map((option, i) => {
        const checked = option.value === value
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            className="segmented__btn"
            aria-checked={checked}
            tabIndex={checked || (current < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string | null
  children: (id: string) => ReactNode
}) {
  const id = useId()
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {error ? <span className="field__error">{error}</span> : hint ? <span className="field__hint">{hint}</span> : null}
    </div>
  )
}

export function TextInput({
  id,
  value,
  onChange,
  placeholder,
  numeral,
  type = 'text',
  min,
  max,
  ariaLabel,
  list,
  autoFocus,
}: {
  id?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  numeral?: boolean
  type?: string
  min?: string | number
  max?: string | number
  /** Nome para leitor de tela quando não há <label> visível (ex.: busca). */
  ariaLabel?: string
  /** id de um <datalist> com sugestões (ex.: clientes já usados). */
  list?: string
  autoFocus?: boolean
}) {
  return (
    <input
      id={id}
      aria-label={ariaLabel}
      list={list}
      autoFocus={autoFocus}
      className={cx('input', numeral && 'input--numeral')}
      value={value}
      type={type}
      /* Valor numérico abre o teclado de números no celular, e não o de letras. */
      inputMode={numeral && type === 'text' ? 'decimal' : undefined}
      min={min}
      max={max}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

/** Texto longo (descrição, observações), mesma moldura do `TextInput`. */
export function TextArea({
  id,
  value,
  onChange,
  placeholder,
  rows = 3,
}: {
  id?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  rows?: number
}) {
  return (
    <textarea
      id={id}
      className="textarea"
      value={value}
      rows={rows}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

export function Select<T extends string | number>({
  id,
  value,
  options,
  onChange,
  placeholder,
  bare,
  toolbar,
  className,
  ariaLabel,
}: {
  id?: string
  value: T | null
  options: Array<{ value: T; label: string }>
  onChange: (value: T | null) => void
  placeholder?: string
  bare?: boolean
  /** Same chrome as a ghost/sm button, for sitting directly beside one in a toolbar row. */
  toolbar?: boolean
  /** Variante visual do gatilho (ex. `select--pill select--good` para status). */
  className?: string
  /** Nome para leitor de tela quando não há `<label>`; o valor atual vai junto. */
  ariaLabel?: string
}) {
  return (
    <DropdownSelect
      groups={[{ options }]}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      renderTrigger={({ label, triggerProps }) => (
        <button
          id={id}
          {...triggerProps}
          {...(ariaLabel ? { 'aria-label': `${ariaLabel}: ${label}` } : {})}
          className={cx('select', bare && 'select--bare', toolbar && 'select--toolbar', className)}
        >
          <span className="select__value truncate">{label}</span>
        </button>
      )}
    />
  )
}

/* ------------------------------------------------------------------ *
 * Empty states — designed, not an afterthought. Every chart and table
 * in this app renders one of these before the first CSV is imported.
 * ------------------------------------------------------------------ */
/**
 * Falha ao carregar (revisão de 07/10/2026): várias telas ficavam em
 * esqueleto para sempre quando a primeira busca falhava, e as que avisavam
 * pediam "tente novamente" sem botão para tentar.
 */
export function LoadError({
  title = 'Falha ao carregar',
  body = 'A conexão falhou ou o servidor demorou a responder. Nada foi alterado: tente de novo em instantes.',
  onRetry,
  retrying,
}: {
  title?: string
  body?: string
  onRetry?: () => void
  retrying?: boolean
}) {
  return (
    <EmptyState
      icon="alert"
      tone="critical"
      title={title}
      body={body}
      action={
        onRetry ? (
          <Button size="sm" loading={retrying} onClick={onRetry}>
            Tentar de novo
          </Button>
        ) : undefined
      }
    />
  )
}

/**
 * Estado vazio (Etapa 12 › "Vazio, carregando e erro"): um só padrão dentro
 * do card. Painel `--surface-muted` de raio 16, ícone num quadrado de 48 px,
 * título que diz o que está vazio, uma frase do porquê e, quando há, a ação
 * que resolve. Tom: neutro, sucesso (ícone verde, ex. "Tudo comprado") ou
 * erro (ícone vermelho, sempre com "Tentar de novo", ver `LoadError`).
 */
export function EmptyState({
  icon = 'sparkle',
  tone,
  title,
  body,
  action,
}: {
  icon?: IconName
  tone?: 'neutral' | 'good' | 'critical'
  title: string
  body?: string
  action?: ReactNode
}) {
  // Sem tom explícito, o ícone decide: alerta é erro (as telas antigas passavam só
  // `icon="alert"`) e o "check" é a lista resolvida ("Tudo comprado"), em verde.
  const resolvedTone = tone ?? (icon === 'alert' ? 'critical' : icon === 'check' ? 'good' : 'neutral')
  return (
    <div className={cx('empty', resolvedTone !== 'neutral' && `empty--${resolvedTone}`)} role={resolvedTone === 'critical' ? 'alert' : undefined}>
      <span className="empty__glyph" aria-hidden="true">
        <Icon name={icon} size={22} strokeWidth={2} />
      </span>
      <span className="empty__title">{title}</span>
      {body && <p className="empty__body">{body}</p>}
      {action && <div className="empty__actions">{action}</div>}
    </div>
  )
}

/* ------------------------------------------------------------------ *
 * Modal
 *
 * Auditoria de acessibilidade de 26/09/2026: sem retenção de foco, Tab
 * escapava do diálogo pro resto da página (confirmado ao vivo, uma tecla
 * Tab levava do modal "Personalizar" pro sino de notificações no
 * cabeçalho, com o modal ainda coberto a tela). Este componente é usado
 * em 9 arquivos -- a correção mora aqui, uma vez só.
 * ------------------------------------------------------------------ */
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Modais abertos, do mais antigo ao mais novo. Só o do topo responde a Esc
 * e prende o Tab: com o "Excluir" do rodapé abrindo um `ConfirmDeleteModal`
 * por cima, um Esc fechava os dois de uma vez.
 */
const modalStack: number[] = []
let modalSeq = 0

/** Ação primária do rodapé padrão do `Modal`. */
export type ModalPrimaryAction = {
  label: string
  onClick?: () => void
  /** `submit` para o botão enviar o `<form>` do corpo (passe `form`). */
  type?: 'button' | 'submit'
  /** id do `<form>` do corpo, quando o primário é `submit`. */
  form?: string
  loading?: boolean
  disabled?: boolean
}

/** "Excluir" do rodapé: sempre passa por `ConfirmDeleteModal`, nunca exclui direto. */
export type ModalDeleteAction = {
  /** Rótulo do botão no rodapé. Padrão: "Excluir". */
  label?: string
  /** Título da confirmação: "Excluir {nome}?". */
  confirmTitle: string
  /** A consequência real, ver `ConfirmDeleteModal`. */
  confirmBody: string
  /** Rótulo do botão de confirmação (ex.: "Excluir desejo"). */
  confirmLabel: string
  onConfirm: () => void
  pending?: boolean
}

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  primary,
  cancelLabel = 'Cancelar',
  deleteAction,
  wide,
}: {
  title: string
  /** Nome do item e contexto curto, sob o título (redesign, §5.2). */
  subtitle?: ReactNode
  onClose: () => void
  children: ReactNode
  /** Rodapé livre (legado). Quando há `primary` ou `deleteAction`, o rodapé padrão vem depois dele. */
  footer?: ReactNode
  /** Rodapé padrão: Cancelar (quiet) + esta ação à direita. */
  primary?: ModalPrimaryAction
  cancelLabel?: string
  /** Rodapé padrão: "Excluir" à esquerda, com confirmação. */
  deleteAction?: ModalDeleteAction
  wide?: boolean
}) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const subtitleId = useId()
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [stackId] = useState(() => ++modalSeq)

  useEffect(() => {
    modalStack.push(stackId)
    return () => {
      const at = modalStack.lastIndexOf(stackId)
      if (at >= 0) modalStack.splice(at, 1)
    }
  }, [stackId])

  // Foco entra no diálogo ao abrir (primeiro controle focável, ou o
  // próprio diálogo se não houver nenhum) e volta pra quem o abriu ao
  // fechar -- sem isto, um usuário de teclado/leitor de tela perde a
  // posição na página toda vez que fecha um modal.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    // O primeiro focável do CORPO, não o "Fechar" do cabeçalho: abrir um
    // formulário com o foco no X fazia o primeiro Tab/Enter fechar o modal.
    const dialog = dialogRef.current
    const first =
      Array.from(dialog?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []).find(
        (el) => !el.closest('.modal__head'),
      ) ?? dialog?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
    ;(first ?? dialog)?.focus()
    return () => previouslyFocused?.focus()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== stackId) return
      if (event.key === 'Escape') {
        onClose()
        return
      }
      if (event.key !== 'Tab') return
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? [],
      ).filter((el) => el.offsetParent !== null)
      if (focusable.length === 0) {
        event.preventDefault()
        return
      }
      const first = focusable[0]!
      const last = focusable[focusable.length - 1]!
      // Cicla dentro do diálogo em vez de deixar o Tab escapar pro resto
      // da página, que continua no DOM (e visível) atrás do overlay.
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      } else if (!dialogRef.current?.contains(document.activeElement)) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, stackId])

  const standardFooter = Boolean(primary || deleteAction)

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        /* `modal--sheet`: com ação primária, no celular (< 768 px) o modal vira
           tela cheia com Cancelar / título / Salvar no topo e Excluir no fim
           (handoff §5.1). Os botões do topo só aparecem nessa faixa (CSS). */
        className={cx('modal', wide && 'modal--wide', primary && 'modal--sheet')}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
      >
        <header className="row row--between modal__head">
          {primary && (
            <span className="modal__sheet-cancel">
              <Button variant="quiet" onClick={onClose}>
                {cancelLabel}
              </Button>
            </span>
          )}
          <div className="modal__titles">
            <h2 className="h2 modal__title" id={titleId}>
              {title}
            </h2>
            {subtitle && (
              <p className="modal__subtitle" id={subtitleId}>
                {subtitle}
              </p>
            )}
          </div>
          <span className="modal__close">
            <Button variant="quiet" icon="x" onClick={onClose} title="Fechar" />
          </span>
          {primary && (
            <span className="modal__sheet-primary">
              <PrimaryButton {...primary} />
            </span>
          )}
        </header>
        {children}
        {footer && <footer className="row row--between">{footer}</footer>}
        {standardFooter && (
          <footer className="modal__foot">
            {deleteAction && (
              <Button variant="danger" onClick={() => setConfirmingDelete(true)} disabled={deleteAction.pending}>
                {deleteAction.label ?? 'Excluir'}
              </Button>
            )}
            <div className="modal__foot-end">
              <Button variant="quiet" onClick={onClose}>
                {cancelLabel}
              </Button>
              {primary && (
                <PrimaryButton {...primary} />
              )}
            </div>
          </footer>
        )}
      </div>
      {/* Em portal: o `.modal` anima com `transform`, e um `position: fixed`
          dentro dele ficaria preso à caixa do modal em vez da tela. */}
      {confirmingDelete &&
        deleteAction &&
        createPortal(
          <ConfirmDeleteModal
            title={deleteAction.confirmTitle}
            body={deleteAction.confirmBody}
            confirmLabel={deleteAction.confirmLabel}
            pending={deleteAction.pending}
            onCancel={() => setConfirmingDelete(false)}
            onConfirm={deleteAction.onConfirm}
          />,
          document.body,
        )}
    </div>
  )
}

/** O `Button` não repassa `form`; o primário do modal precisa dele para enviar um `<form>` do corpo. */
function PrimaryButton({ label, onClick, type = 'button', form, loading, disabled }: ModalPrimaryAction) {
  return (
    <button
      type={type}
      form={form}
      className="btn btn--primary"
      onClick={onClick}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading && <Icon name="loader" size={15} className="spin" />}
      {label}
    </button>
  )
}

/* ------------------------------------------------------------------ *
 * Toasts
 * ------------------------------------------------------------------ */
/** Uma ação no aviso, como "Desfazer": clicar roda e dispensa. */
export type ToastAction = { label: string; run: () => void }
type Toast = { id: number; message: string; tone: 'info' | 'error'; action?: ToastAction }
const ToastContext = createContext<(message: string, tone?: 'info' | 'error', options?: { action?: ToastAction }) => void>(() => {})

export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  /**
   * Um temporizador por aviso (revisão de 07/10/2026): passar o mouse ou o
   * foco pausa todos, para dar tempo de ler, e o X dispensa na hora. Erro
   * fica mais tempo que sucesso (9s contra 5,2s): é o que a pessoa precisa
   * ler inteiro para agir.
   */
  const timers = useRef(new Map<number, { handle: number; remaining: number; startedAt: number }>())
  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id)
    if (timer) window.clearTimeout(timer.handle)
    timers.current.delete(id)
    setToasts((current) => current.filter((t) => t.id !== id))
  }, [])
  const schedule = useCallback(
    (id: number, ms: number) => {
      timers.current.set(id, { handle: window.setTimeout(() => dismiss(id), ms), remaining: ms, startedAt: Date.now() })
    },
    [dismiss],
  )
  const pause = useCallback(() => {
    for (const [id, timer] of timers.current) {
      window.clearTimeout(timer.handle)
      timers.current.set(id, { ...timer, handle: 0, remaining: Math.max(1500, timer.remaining - (Date.now() - timer.startedAt)) })
    }
  }, [])
  const resume = useCallback(() => {
    for (const [id, timer] of timers.current) if (!timer.handle) schedule(id, timer.remaining)
  }, [schedule])

  const push = useCallback(
    (message: string, tone: 'info' | 'error' = 'info', options?: { action?: ToastAction }) => {
      const id = Date.now() + Math.floor(performance.now() % 1000)
      setToasts((current) => [...current, { id, message, tone, action: options?.action }])
      // Com ação, fica mais um pouco: dá tempo de ler e decidir desfazer.
      schedule(id, tone === 'error' ? 9000 : options?.action ? 8000 : 5200)
    },
    [schedule],
  )

  const value = useMemo(() => push, [push])

  // Bridges `api.ts` (a plain module — can't call useToast()) so a failed
  // GET surfaces a toast even on a page that never wired its own onError.
  useEffect(() => subscribeToast(push), [push])

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Duas regiões vivas, não uma (auditoria de acessibilidade de
          26/09/2026): um erro que some em 5,2s merece "alert"/assertive,
          não o mesmo "status"/polite de um toast de sucesso, que pode ser
          adiado ou perdido se o leitor de tela estiver no meio de outra
          fala. Cada `<div>` fica sempre montado (mesmo vazio) -- é isso
          que garante que o AT já conhece a região antes do conteúdo
          aparecer nela. */}
      <div className="toasts" onMouseEnter={pause} onMouseLeave={resume} onFocus={pause} onBlur={resume}>
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
            className={cx('toast', toast.tone === 'error' && 'toast--error')}
          >
            <span className="toast__mark" aria-hidden="true">
              <Icon name={toast.tone === 'error' ? 'alert' : 'check'} size={12} strokeWidth={2.6} />
            </span>
            <span className="toast__text">{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                className="toast__action"
                onClick={() => {
                  toast.action!.run()
                  dismiss(toast.id)
                }}
              >
                {toast.action.label}
              </button>
            )}
            <button type="button" className="toast__close" aria-label="Dispensar aviso" onClick={() => dismiss(toast.id)}>
              <Icon name="x" size={13} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

/* ------------------------------------------------------------------ *
 * Ranked list — the table twin that sits beside every ring chart, so a
 * value is never reachable only through a tooltip or a colour.
 * ------------------------------------------------------------------ */
export function RankedList({
  items,
  emptyLabel = 'Nada no período',
}: {
  items: Array<{ key: string | number; name: string; color: string; amountCents: number; shareBps: number }>
  emptyLabel?: string
}) {
  if (items.length === 0) return <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>{emptyLabel}</p>
  return (
    <ul className="ranked">
      {items.map((item) => (
        <li key={item.key} className="ranked__item">
          <span className="swatch" style={{ background: item.color }} />
          <span className="truncate">{item.name}</span>
          <span className="ranked__share">{bps(item.shareBps)}</span>
          <span className="ranked__value">{money(item.amountCents)}</span>
        </li>
      ))}
    </ul>
  )
}

/* ------------------------------------------------------------------ *
 * Skeletons — carregamento espelhando o layout real (linhas de texto,
 * blocos pra gráfico/diagrama, pares label+valor pras estatísticas),
 * nunca um retângulo genérico solto na tela.
 * ------------------------------------------------------------------ */
type CardSpan = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12

export function SkeletonLines({ lines = 3, lastWidth = '55%' }: { lines?: number; lastWidth?: string }) {
  return (
    <div className="stack stack--tight" aria-busy="true">
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className="h-4 w-full" style={i === lines - 1 ? { width: lastWidth } : undefined} />
      ))}
    </div>
  )
}

export function SkeletonBlock({ height = 220 }: { height?: number }) {
  return <Skeleton className="skel--block w-full" style={{ height }} aria-busy="true" />
}

/**
 * Lista carregando (Etapa 12 › Carregando · Lançamentos): linhas com a forma
 * da linha real, ícone de 36 px, nome e detalhe, valor à direita.
 */
const SKELETON_LIST_WIDTHS = ['36%', '42%', '48%', '54%', '60%']
export function SkeletonList({ rows = 5, label = 'Carregando' }: { rows?: number; label?: string }) {
  return (
    <div className="skel-list" aria-busy="true" aria-label={label} role="status">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skel-list__row">
          <Skeleton className="skel-list__icon" />
          <div className="skel-list__text">
            <Skeleton className="skel-list__line" style={{ width: SKELETON_LIST_WIDTHS[i % SKELETON_LIST_WIDTHS.length] }} />
            <Skeleton className="skel-list__line skel-list__line--sub" />
          </div>
          <Skeleton className="skel-list__value" />
        </div>
      ))}
    </div>
  )
}

/** Cálculo pontual (Etapa 12 › Calculando): o único lugar com spinner. */
export function Calculating({ label }: { label: string }) {
  return (
    <div className="empty empty--calc" role="status">
      <Icon name="loader" size={24} className="spin" />
      <span className="empty__title">{label}</span>
    </div>
  )
}

export function SkeletonStats({ items = 3 }: { items?: number }) {
  return (
    <div className="row row--wrap" style={{ gap: 'var(--sp-5)' }} aria-busy="true">
      {Array.from({ length: items }).map((_, i) => (
        <div key={i} className="stack stack--tight" style={{ minWidth: 88 }}>
          <Skeleton className="h-3 w-14" />
          <Skeleton className="h-6 w-20" />
        </div>
      ))}
    </div>
  )
}

export function CardSkeleton({
  span,
  variant = 'lines',
  lines = 3,
  height = 220,
}: {
  span?: CardSpan
  variant?: 'lines' | 'stats' | 'block'
  lines?: number
  height?: number
}) {
  return (
    <Card span={span}>
      {variant === 'block' && <SkeletonBlock height={height} />}
      {variant === 'stats' && <SkeletonStats />}
      {variant === 'lines' && <SkeletonLines lines={lines} />}
    </Card>
  )
}

export function PageSkeleton({
  cards,
}: {
  cards: Array<{ span?: CardSpan; variant?: 'lines' | 'stats' | 'block'; lines?: number; height?: number }>
}) {
  return (
    <div className="bento">
      {cards.map((c, i) => (
        <CardSkeleton key={i} {...c} />
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ *
 * PendingScopeModal — decisions/0020: excluir uma parcela de dívida ou
 * fluxo de caixa pergunta o escopo (só esta / esta e as futuras / todas),
 * nunca decide sozinha. Um único componente, reaproveitado onde quer que
 * uma pendência vinculada a um template seja excluída (Lançamentos, o
 * card de pendência do Painel, pagamento de dívida) — nunca um segundo
 * modal parecido implementado à parte.
 * ------------------------------------------------------------------ */
export type PendingDeleteScope = 'only' | 'this_and_future' | 'all'

export function PendingScopeModal({
  onCancel,
  onConfirm,
  pending,
}: {
  onCancel: () => void
  onConfirm: (scope: PendingDeleteScope) => void
  pending?: boolean
}) {
  return (
    <Modal title="Excluir pendência recorrente" onClose={onCancel}>
      <div className="stack">
        <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
          Esta pendência faz parte de um template que se repete. O que você quer excluir?
        </p>
        <div className="stack stack--tight">
          <Button variant="ghost" onClick={() => onConfirm('only')} disabled={pending}>
            Apenas esta ocorrência
          </Button>
          <Button variant="ghost" onClick={() => onConfirm('this_and_future')} disabled={pending}>
            Esta e as futuras
          </Button>
          <Button variant="danger" onClick={() => onConfirm('all')} disabled={pending}>
            Todas as ocorrências (encerra o template)
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/* ------------------------------------------------------------------ *
 * ConfirmDeleteModal
 *
 * Revisão de UX copy de 26/09/2026: todo botão de excluir do app (conta,
 * cartão, dívida, TAG, meta, cotação, parceiro, perfil de importação...)
 * chamava a mutação de exclusão direto no clique, sem nenhuma pergunta no
 * meio -- o único ponto do produto onde uma ação destrutiva não pede
 * confirmação, o oposto do princípio "sugestão nunca é aplicação
 * automática" que já rege importação e conciliação. Um componente só,
 * reaproveitado em cada um desses botões, no mesmo espírito do
 * `PendingScopeModal` acima: título nomeia a ação e a entidade, corpo
 * descreve a consequência real, botão primário repete o rótulo da ação
 * (nunca "OK").
 * ------------------------------------------------------------------ */
export function ConfirmDeleteModal({
  title,
  body,
  confirmLabel,
  onCancel,
  onConfirm,
  pending,
}: {
  /** "Excluir {nome}?" -- sempre com o nome real da entidade, nunca só o tipo genérico. */
  title: string
  /** A consequência real: o que acontece com lançamentos/histórico vinculados, e se é reversível. */
  body: string
  /** Repete a ação, nunca "OK"/"Confirmar" (ex. "Excluir conta", "Excluir TAG"). */
  confirmLabel: string
  onCancel: () => void
  onConfirm: () => void
  pending?: boolean
}) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      footer={
        <>
          <Button variant="quiet" onClick={onCancel} disabled={pending}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={onConfirm} disabled={pending} loading={pending}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
        {body}
      </p>
    </Modal>
  )
}

/**
 * decisions/0029 — mesma pergunta de escopo de `PendingScopeModal`, agora
 * para EDITAR (não excluir) uma ocorrência vinculada a um template
 * (previsão recorrente ou dívida). "Esta e as futuras"/"Todas" também
 * atualizam o próprio template — um reajuste de salário só vale de fato se
 * os meses que ainda vão ser lançados também herdarem o valor novo.
 */
export function PendingEditScopeModal({
  onCancel,
  onConfirm,
  pending,
}: {
  onCancel: () => void
  onConfirm: (scope: PendingDeleteScope) => void
  pending?: boolean
}) {
  return (
    <Modal title="Editar pendência recorrente" onClose={onCancel}>
      <div className="stack">
        <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
          Esta pendência faz parte de um template que se repete. O que você quer alterar?
        </p>
        <div className="stack stack--tight">
          <Button variant="ghost" onClick={() => onConfirm('only')} disabled={pending}>
            Apenas esta ocorrência
          </Button>
          <Button variant="ghost" onClick={() => onConfirm('this_and_future')} disabled={pending}>
            Esta e as futuras
          </Button>
          <Button variant="primary" onClick={() => onConfirm('all')} disabled={pending}>
            Todas as ocorrências já lançadas
          </Button>
        </div>
        <p className="muted" style={{ fontSize: 'var(--text-2xs)' }}>
          "Esta e as futuras" e "Todas" também atualizam o modelo: os próximos meses ainda não
          lançados vão usar o novo valor quando forem gerados.
        </p>
      </div>
    </Modal>
  )
}
