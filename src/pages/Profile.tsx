import { useEffect, useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { bps } from '../lib/format'
import { useUserProfile, type AccountType, type UserProfile } from '../lib/store'
import { Button, Card, Icon, LoadError, Pill, SkeletonLines, TextInput, useToast } from '../components/ui'
import { PageHeader } from '../components/shell/Shell'
import { Link } from 'react-router-dom'
import type { BudgetSettings } from './budget/types'

const ACCOUNT_TYPES: Array<{ value: AccountType; label: string; hint: string }> = [
  { value: 'personal', label: 'Pessoal', hint: 'Finanças da casa' },
  { value: 'freelancer', label: 'Freelancer', hint: 'Casa e empresa juntas' },
]

/** A mesma saudação da Visão geral, para a prévia do nome. */
function greeting(name: string): string {
  const hour = new Date().getHours()
  const word = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'
  return name ? `${word}, ${name}` : word
}

export function ProfilePage() {
  const profile = useUserProfile()
  const queryClient = useQueryClient()
  const toast = useToast()
  const nameFieldId = useId()
  const typeLabelId = useId()

  const [displayName, setDisplayName] = useState('')
  const [accountType, setAccountType] = useState<AccountType>('freelancer')

  // Preenche o formulário assim que o perfil carrega — só uma vez por
  // resposta nova, pra não sobrescrever o que o usuário já está digitando
  // se a query revalidar em segundo plano.
  useEffect(() => {
    if (!profile.data) return
    setDisplayName(profile.data.profile.displayName ?? '')
    setAccountType(profile.data.profile.accountType)
  }, [profile.data])

  const save = useMutation({
    mutationFn: () =>
      api.put<{ profile: UserProfile }>('/profile', {
        displayName: displayName.trim().length > 0 ? displayName.trim() : null,
        accountType,
      }),
    onSuccess: () => {
      toast('Perfil salvo')
      queryClient.invalidateQueries({ queryKey: ['profile'] })
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  const savedType = profile.data?.profile.accountType

  return (
    <>
      <PageHeader title="Perfil" />
      <div className="page ac iv cf">
        <div className="ac-context-row">
          <p className="ac-context">Nome de exibição e tipo de uso do app</p>
          <div className="pl-context-actions">
            <Button variant="primary" icon="check" onClick={() => save.mutate()} disabled={save.isPending} loading={save.isPending}>
              Salvar
            </Button>
          </div>
        </div>

        <div className="ac-row ac-row--wide">
          <Card title="Como te chamamos" subtitle="Aparece na saudação da Visão geral">
            <div className="stack">
              <div className="field">
                <label className="field__label" htmlFor={nameFieldId}>
                  Nome
                </label>
                <TextInput id={nameFieldId} value={displayName} onChange={setDisplayName} placeholder="Seu nome" />
                <span className="field__hint">Em branco, a saudação não usa nome nenhum.</span>
              </div>
              <div className="cf-preview" aria-live="polite">
                <span className="ac-eyebrow">Prévia</span>
                <span className="cf-preview__text">{greeting(displayName.trim())}</span>
              </div>
            </div>
          </Card>

          <Card title="Tipo de uso" subtitle="Decide quais telas aparecem no menu">
            <div className="stack">
              <div className="cf-choices" role="radiogroup" aria-labelledby={typeLabelId}>
                <span id={typeLabelId} className="sr-only">
                  Tipo de uso
                </span>
                {ACCOUNT_TYPES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={accountType === option.value}
                    className="cf-choice"
                    onClick={() => setAccountType(option.value)}
                  >
                    <span className="cf-choice__radio" aria-hidden="true" />
                    <span className="cf-choice__text">
                      <strong>{option.label}</strong>
                      <span>{option.hint}</span>
                    </span>
                    {savedType === option.value && <Pill>atual</Pill>}
                  </button>
                ))}
              </div>
              {accountType === 'personal' && (
                <p className="chart__note">
                  <Icon name="info" size={12} /> Precificação e Receita de parceiros saem do menu lateral.
                </p>
              )}
              <span className="field__hint">No futuro, cada tipo vira um plano de assinatura próprio.</span>
            </div>
          </Card>
        </div>

        <BudgetTargets />
      </div>
    </>
  )
}

/**
 * Os % do orçamento por grupo, só para ler: quem edita é Orçamento › Ajustar.
 * Vem do plano em vigor (`/budget/settings`); sem plano, fica só o atalho.
 */
function BudgetTargets() {
  const settings = useQuery({ queryKey: ['budget-settings'], queryFn: () => api.get<BudgetSettings>('/budget/settings') })
  const groups = settings.data?.groups ?? []
  const parts = (settings.data?.plan?.allocations ?? [])
    .map((a) => ({ ...a, group: groups.find((g) => g.id === a.groupId) }))
    .filter((a) => a.group && !a.group.archived && a.targetBps > 0)
    .sort((a, b) => a.group!.sortOrder - b.group!.sortOrder)

  return (
    <Card
      title="Metas financeiras"
      subtitle="Quanto da renda vai para cada grupo do orçamento"
      actions={
        <Link to="/metas/ajustar" className="btn btn--ghost btn--sm">
          Ajustar orçamento
        </Link>
      }
    >
      {settings.isError ? (
        <LoadError onRetry={() => settings.refetch()} retrying={settings.isFetching} />
      ) : !settings.data ? (
        <SkeletonLines lines={2} />
      ) : parts.length === 0 ? (
        <p className="iv-note">Nenhum percentual definido ainda. Em Ajustar orçamento você divide a renda entre os grupos.</p>
      ) : (
        <div className="stack">
          <div className="cf-split" role="img" aria-label={parts.map((p) => `${p.group!.name} ${bps(p.targetBps, 0)}`).join(', ')}>
            {parts.map((p) => (
              <span key={p.groupId} style={{ flexGrow: p.targetBps, background: p.group!.color }} />
            ))}
          </div>
          <ul className="cf-legend">
            {parts.map((p) => (
              <li key={p.groupId}>
                <span className="iv-dot" style={{ background: p.group!.color }} />
                {p.group!.name}
                <strong>{bps(p.targetBps, 0)}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}
