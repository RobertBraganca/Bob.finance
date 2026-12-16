import { money } from '../../lib/format'

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ')

/**
 * Separa o texto de `money()` em "R$ ", parte inteira e ",00". O `Intl`
 * põe um espaço não separável depois do símbolo e o sinal antes dele
 * ("-R$ 1.234,56"); o que não casar (moeda sem centavos, formato novo)
 * cai inteiro na parte grande, sem quebrar o número.
 */
function splitMoney(text: string): { lead: string; major: string; minor: string } {
  const match = /^(-?\s*R\$\s*)(.*?)(,\d+)?$/u.exec(text)
  if (!match) return { lead: '', major: text, minor: '' }
  return { lead: match[1] ?? '', major: match[2] ?? '', minor: match[3] ?? '' }
}

/**
 * Valor em reais com tamanhos mistos (redesign, handoff §2.2): o "R$ " e os
 * centavos saem menores que a parte inteira, em Barlow Condensed com
 * algarismos tabulares. O texto vem sempre de `money()`, então o mesmo
 * número continua igual ao do resto do app.
 *
 * - `kpi`: 18/22 px (valor de card de KPI).
 * - `hero`: 28/40 px (o número que abre a tela).
 *
 * O leitor de tela ouve o valor inteiro de uma vez ("R$ 1.234,56"), não
 * três pedaços soltos.
 */
export function Money({
  cents,
  size = 'kpi',
  tone,
  className,
}: {
  cents: number
  size?: 'kpi' | 'hero'
  /** Cor do valor: `up` (--delta-up) ou `down` (--delta-down). Sem tom, herda. */
  tone?: 'up' | 'down'
  className?: string
}) {
  const text = money(cents)
  const { lead, major, minor } = splitMoney(text)
  return (
    <span className={cx('money', `money--${size}`, tone && `money--${tone}`, className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {lead && <span className="money__minor">{lead}</span>}
        <span className="money__major">{major}</span>
        {minor && <span className="money__minor">{minor}</span>}
      </span>
    </span>
  )
}
