import type { Account } from '../../lib/store'
import { tintsFor } from '../../lib/bankColors'
import { ActionMenu, Icon, Money, Pill, type ActionMenuItem } from '../../components/ui'

/**
 * Contas em blocos (Figma, Etapa 7 › Seção · Contas): ícone na cor do banco,
 * selo de origem (Open Finance ou manual), saldo derivado dos lançamentos e
 * "negativo" quando o saldo fica abaixo de zero. O bloco inteiro abre
 * "Editar conta"; no web o "⋯" traz Conferir saldo e Excluir (handoff §5.1).
 */
export function AccountTiles({
  accounts,
  balanceOf,
  connected,
  kindLabel,
  onOpen,
  actionsFor,
}: {
  accounts: Account[]
  balanceOf: (account: Account) => number
  /** contas do app ligadas ao Meu Pluggy */
  connected: Set<number>
  kindLabel: (kind: string) => string
  onOpen: (account: Account) => void
  /** ausente no celular: lá o bloco só abre a edição */
  actionsFor?: (account: Account) => ActionMenuItem[]
}) {
  const tints = tintsFor(accounts)
  return (
    <ul className="cf-tiles" aria-label="Contas">
      {accounts.map((account) => {
        const cents = balanceOf(account)
        const tint = tints.get(account.id)
        return (
          <li key={account.id} className="cf-tile">
            <div className="cf-tile__head">
              <span
                className="cf-tile__icon"
                style={{ background: tint?.bg, color: tint?.ink === 'dark' ? '#09090b' : '#fff' }}
                aria-hidden="true"
              >
                <Icon name={account.kind === 'investment' ? 'trending' : 'bank'} size={16} />
              </span>
              <Pill>{connected.has(account.id) ? 'Open Finance' : 'manual'}</Pill>
              {actionsFor && (
                <span className="cf-tile__menu">
                  <ActionMenu itemName={account.name} items={actionsFor(account)} />
                </span>
              )}
            </div>
            <button type="button" className="cf-tile__open" onClick={() => onOpen(account)} aria-label={`Editar conta ${account.name}`}>
              <span className="cf-tile__name">{account.name}</span>
              <Money cents={cents} tone={cents < 0 ? 'down' : undefined} />
              <span className="cf-tile__meta">
                {account.institution} · {kindLabel(account.kind)}
              </span>
            </button>
            {cents < 0 && <Pill tone="critical">negativo</Pill>}
          </li>
        )
      })}
    </ul>
  )
}
