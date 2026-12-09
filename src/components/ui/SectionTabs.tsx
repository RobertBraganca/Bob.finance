import { useEffect, useRef, useState } from 'react'

export type SectionTabsProps<T extends string> = {
  value: T
  options: ReadonlyArray<{ value: T; label: string }>
  onChange: (value: T) => void
  ariaLabel: string
}

/**
 * Menu de seções de uma página, em abas com sublinhado vermelho. Vive no fim
 * do cabeçalho (`PageHeader tabs`), encostado no fio dele, igual em todas as
 * telas.
 *
 * Sempre uma linha só. No celular rola de lado, com a borda esmaecida
 * avisando que tem mais, e a aba ativa entra na tela sozinha. Antes as
 * seções eram um `Segmented` que quebrava em duas linhas desiguais (4 + 2 no
 * Comercial) e estourava a largura da página; a pílula ativa ainda parecia
 * mais um botão do que "onde estou".
 */
export function SectionTabs<T extends string>({ value, options, onChange, ariaLabel }: SectionTabsProps<T>) {
  const listRef = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: false, end: false })
  const measure = () => {
    const el = listRef.current
    if (!el) return
    setEdges({ start: el.scrollLeft > 4, end: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 })
  }
  useEffect(() => {
    const el = listRef.current
    const active = el?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (el && active && el.scrollWidth > el.clientWidth) {
      el.scrollTo({ left: active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2, behavior: 'smooth' })
    }
    measure()
  }, [value])
  useEffect(() => {
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  // Setas trocam de aba, como num tablist de verdade.
  const onKeyDown = (event: React.KeyboardEvent) => {
    const i = options.findIndex((o) => o.value === value)
    const next = event.key === 'ArrowRight' ? i + 1 : event.key === 'ArrowLeft' ? i - 1 : null
    const target = next === null ? undefined : options[next]
    if (!target) return
    event.preventDefault()
    onChange(target.value)
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
  }

  return (
    <div className={`sectabs${edges.start ? ' has-start' : ''}${edges.end ? ' has-end' : ''}`}>
      <div ref={listRef} className="sectabs__list" role="tablist" aria-label={ariaLabel} onScroll={measure} onKeyDown={onKeyDown}>
        {options.map((o) => {
          const active = o.value === value
          return (
            <button
              key={o.value}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              className={`sectabs__tab${active ? ' is-active' : ''}`}
              onClick={() => onChange(o.value)}
            >
              {o.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
