import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Icon, type IconName } from './Icon'

export type ActionMenuItem = {
  label: string
  onSelect: () => void
  icon?: IconName
  disabled?: boolean
  /** Ação destrutiva ("Excluir"): vai sempre para o fim, separada, em vermelho. */
  danger?: boolean
}

/**
 * O "⋯" do redesign (handoff §5.1 e §7): menu de ações de um item de lista.
 *
 * - Botão de 32 px, sempre visível; em `pointer: coarse` a área de toque
 *   cresce para 44 px sem mudar o desenho.
 * - `aria-haspopup="menu"` + `aria-expanded`; o nome é "Mais ações para {nome}".
 * - Abre com o foco no primeiro item; setas, Home e End navegam; Esc fecha
 *   e devolve o foco ao botão; Tab ou clique fora fecham.
 * - Itens `danger` vão sempre por último, depois de um separador.
 * - O painel vai em portal, `fixed`, ancorado no canto do botão: uma
 *   tabela ou modal com `overflow` não corta o menu.
 * - Os cliques não sobem para a linha (`ListRow`), que abriria a edição.
 */
export function ActionMenu({ itemName, items }: { itemName: string; items: ActionMenuItem[] }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; right: number; openUp: boolean } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  const regular = items.filter((i) => !i.danger)
  const danger = items.filter((i) => i.danger)

  const close = (returnFocus: boolean) => {
    setOpen(false)
    if (returnFocus) buttonRef.current?.focus()
  }

  const enabledItems = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') ?? [])

  useLayoutEffect(() => {
    if (!open) return
    const GAP = 4
    const update = () => {
      const rect = buttonRef.current?.getBoundingClientRect()
      if (!rect) return
      const height = menuRef.current?.offsetHeight ?? 0
      const openUp = rect.bottom + GAP + height > window.innerHeight && rect.top > height + GAP
      setPos({
        top: openUp ? rect.top - GAP - height : rect.bottom + GAP,
        right: Math.max(8, window.innerWidth - rect.right),
        openUp,
      })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    // Um quadro depois: no primeiro render o painel ainda está escondido
    // (visibility) até a posição ser medida, e foco em elemento escondido falha.
    const frame = requestAnimationFrame(() => enabledItems()[0]?.focus())
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('mousedown', onDown)
    }
  }, [open])

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Não deixa o Esc chegar ao `Modal` por baixo (ele ouve no `window`).
    event.stopPropagation()
    const list = enabledItems()
    const at = list.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'Escape') {
      event.preventDefault()
      close(true)
    } else if (event.key === 'Tab') {
      close(false)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      list[at < 0 || at === list.length - 1 ? 0 : at + 1]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      list[at <= 0 ? list.length - 1 : at - 1]?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      list[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      list[list.length - 1]?.focus()
    }
  }

  const renderItem = (item: ActionMenuItem) => (
    <button
      key={item.label}
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={['action-menu__item', item.danger && 'action-menu__item--danger'].filter(Boolean).join(' ')}
      disabled={item.disabled}
      onClick={(event) => {
        event.stopPropagation()
        close(true)
        item.onSelect()
      }}
    >
      {item.icon && <Icon name={item.icon} size={14} />}
      {item.label}
    </button>
  )

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="action-menu__btn"
        aria-label={`Mais ações para ${itemName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(event) => {
          event.stopPropagation()
          setOpen((v) => !v)
        }}
        onKeyDown={(event) => {
          // Enter/Espaço no botão não podem virar "abrir a linha".
          event.stopPropagation()
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        <Icon name="dots" size={16} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={`Ações para ${itemName}`}
            className="action-menu"
            data-open-up={pos?.openUp || undefined}
            style={{
              position: 'fixed',
              top: pos?.top ?? 0,
              right: pos?.right ?? 0,
              visibility: pos ? 'visible' : 'hidden',
            }}
            onKeyDown={onMenuKeyDown}
            onClick={(event) => event.stopPropagation()}
          >
            {regular.map(renderItem)}
            {regular.length > 0 && danger.length > 0 && <div role="separator" className="action-menu__sep" />}
            {danger.map(renderItem)}
          </div>,
          document.body,
        )}
    </>
  )
}
