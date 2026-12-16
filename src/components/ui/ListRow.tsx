import type { ReactNode } from 'react'
import { ActionMenu, type ActionMenuItem } from './ActionMenu'

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ')

/**
 * Linha de lista clicável do redesign (handoff §5 e §7): a linha inteira
 * abre o item (em geral, a edição).
 *
 * Como a linha inteira vira alvo sem aninhar botões: o título é um
 * `<button>` de verdade, e o `::after` dele se estica sobre a linha toda
 * (`.list-row__hit`). Enter/Espaço vêm de graça do botão nativo, o leitor
 * de tela ouve um botão só, e a ação principal e o "⋯" ficam por cima
 * (z-index), na ordem de Tab depois da linha, sem disparar a abertura.
 *
 * Variantes:
 * - `web`: ação principal (ex.: "Comprei") + "⋯" sempre visível à direita.
 * - `card`: "Editar" escrito e sublinhado sob o valor, para card estreito.
 * - `mobile`: "›" no fim; a edição abre em tela cheia (quem chama decide).
 */
export function ListRow({
  title,
  meta,
  value,
  valueMeta,
  thumb,
  primaryAction,
  actions,
  itemName,
  openLabel,
  onOpen,
  variant = 'web',
  as: Tag = 'div',
  className,
}: {
  title: ReactNode
  /** Linha de baixo, à esquerda ("13/12/2026 · 27%"). */
  meta?: ReactNode
  /** Valor à direita (use `<Money>` ou `money()`). */
  value?: ReactNode
  /** Submetadado sob o valor (mobile: "vence 20/12"). */
  valueMeta?: ReactNode
  /** Miniatura ou ícone à esquerda (ex.: foto do desejo, 52 px). */
  thumb?: ReactNode
  /** A ação principal do item, um nó pronto (ex.: `<Button size="sm">Comprei</Button>`). */
  primaryAction?: ReactNode
  /** Itens do menu "⋯". `danger` vai sempre por último. */
  actions?: ActionMenuItem[]
  /** Nome do item para os rótulos acessíveis. Padrão: `title`, quando é texto. */
  itemName?: string
  /** Nome acessível do botão da linha. Padrão: o próprio título; na variante `card`, "Editar {nome}". */
  openLabel?: string
  onOpen: () => void
  variant?: 'web' | 'card' | 'mobile'
  /** `li` quando a linha está dentro de um `<ul>`. */
  as?: 'div' | 'li'
  className?: string
}) {
  const name = itemName ?? (typeof title === 'string' ? title : 'item')
  const label = openLabel ?? (variant === 'card' ? `Editar ${name}` : undefined)
  const hasEnd = Boolean(primaryAction || (actions && actions.length > 0))

  return (
    <Tag className={cx('list-row', `list-row--${variant}`, className)}>
      {thumb && <span className="list-row__thumb">{thumb}</span>}
      <span className="list-row__text">
        <button type="button" className="list-row__hit" onClick={onOpen} aria-label={label}>
          <span className="list-row__title truncate">{title}</span>
        </button>
        {meta && <span className="list-row__meta truncate">{meta}</span>}
      </span>
      {(value !== undefined || valueMeta || variant === 'card') && (
        <span className="list-row__value-block">
          {value !== undefined && <span className="list-row__value">{value}</span>}
          {valueMeta && <span className="list-row__meta">{valueMeta}</span>}
          {variant === 'card' && (
            <span className="list-row__edit" aria-hidden="true">
              Editar
            </span>
          )}
        </span>
      )}
      {hasEnd && (
        <span className="list-row__end">
          {/* Fica acima do `::after` da linha (z-index): o clique aqui nunca chega ao botão da linha. */}
          {primaryAction && <span className="list-row__primary">{primaryAction}</span>}
          {actions && actions.length > 0 && <ActionMenu itemName={name} items={actions} />}
        </span>
      )}
      {variant === 'mobile' && (
        <span className="list-row__chevron" aria-hidden="true">
          ›
        </span>
      )}
    </Tag>
  )
}
