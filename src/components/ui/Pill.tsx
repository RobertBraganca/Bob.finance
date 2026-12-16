import type { ReactNode } from 'react'
import { Icon, type IconName } from './Icon'

export type PillTone = 'good' | 'critical' | 'warning' | 'info' | 'neutral'

/**
 * Selo de status do redesign (handoff §4): fundo = cor do tom a 14%, texto
 * no passo de texto da mesma cor (a cor cheia dava 3,1 a 3,8:1 sobre o
 * próprio fundo tingido; ver `scripts/check-contrast.mjs`). O neutro usa o
 * `--ink-3` como tom, nunca um cinza claro. Sempre com texto: status nunca
 * vai só na cor.
 *
 * Convive com o `.badge`/`StatusBadge` antigo, que tem borda e tons fixos;
 * as telas migram para o `Pill` bloco a bloco.
 */
export function Pill({
  tone = 'neutral',
  icon,
  children,
  className,
}: {
  tone?: PillTone
  icon?: IconName
  children: ReactNode
  className?: string
}) {
  return (
    <span className={['pill', `pill--${tone}`, className].filter(Boolean).join(' ')}>
      {icon && <Icon name={icon} size={11} strokeWidth={2.4} />}
      {children}
    </span>
  )
}
