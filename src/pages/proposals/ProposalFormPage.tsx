import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useClientOptions } from '../clients/ClientPicker'
import { Button, Card, EmptyState, SkeletonLines } from '../../components/ui'
import { PageHeader } from '../../components/shell/Shell'
import { ApproveProposalModal } from './ApproveProposalModal'
import { EMPTY_PROPOSAL_FORM, ProposalFormFields, ProposalInvestmentCard, useProposalForm } from './ProposalFormFields'

/**
 * Novo orçamento (decisions/0040, specs/service-proposals). Uma página com
 * endereço próprio, não um modal: dá para voltar, recarregar e mandar o link.
 * A edição do dia a dia abre o `EditProposalModal` (redesign, handoff §5.2);
 * `/comercial/orcamentos/:id/editar` continua respondendo aqui, para links
 * antigos. No computador, o card de investimento acompanha a rolagem.
 */
export function ProposalFormPage() {
  const { id } = useParams()
  const proposalId = id ? Number(id) : null
  const navigate = useNavigate()

  // "Novo orçamento" a partir da ficha do cliente (`?cliente=12`): já vem com ele.
  const [params] = useSearchParams()
  const presetClientId = proposalId === null ? Number(params.get('cliente')) || null : null
  // e a partir da ficha do negócio (`?negocio=7`, docs/specs/comercial): já nasce ligado a ele
  const presetDealId = proposalId === null ? Number(params.get('negocio')) || null : null

  const pf = useProposalForm({ proposalId, presetDealId, onSaved: (saved) => navigate(`/comercial/orcamentos/${saved.id}`, { replace: true }) })
  const { form, detail, dirty, save, approving, setApproving, reset } = pf

  const clientOptions = useClientOptions()
  const [presetApplied, setPresetApplied] = useState(false)
  useEffect(() => {
    if (presetApplied || presetClientId === null || !clientOptions.data) return
    setPresetApplied(true)
    const client = clientOptions.data.clients.find((c) => c.id === presetClientId)
    if (!client) return
    reset({ ...EMPTY_PROPOSAL_FORM, clientId: client.id, clientLabel: client.name })
  }, [presetApplied, presetClientId, clientOptions.data, reset])

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const cancel = () => {
    if (dirty && !window.confirm('Sair sem salvar? As alterações deste orçamento serão perdidas.')) return
    navigate(
      proposalId !== null
        ? `/comercial/orcamentos/${proposalId}`
        : presetDealId !== null
          ? `/comercial/negocios/${presetDealId}`
          : presetClientId !== null
            ? `/comercial/empresas/${presetClientId}`
            : '/comercial/negocios',
    )
  }

  const title = proposalId === null ? 'Novo orçamento' : detail.data ? `Editar ${detail.data.numberLabel}` : 'Editar orçamento'

  if (proposalId !== null && detail.isError) {
    return (
      <>
        <PageHeader title="Orçamento" />
        <div className="page">
          <Card>
            <EmptyState icon="alert" title="Orçamento não encontrado" body="Ele pode ter sido excluído." />
          </Card>
        </div>
      </>
    )
  }

  return (
    <>
      <PageHeader
        title={title}
        subtitle={form?.clientLabel ? form.clientLabel : 'Cliente, serviços, desconto e condições'}
        actions={
          <div className="row" style={{ gap: 'var(--sp-2)' }}>
            <Button variant="quiet" icon="arrowLeft" onClick={cancel}>
              Voltar
            </Button>
            <Button variant="primary" icon="check" onClick={() => save.mutate()} loading={save.isPending} disabled={!form}>
              Salvar
            </Button>
          </div>
        }
      />
      <div className="page">
        {!form ? (
          <Card>
            <SkeletonLines lines={6} />
          </Card>
        ) : (
          <div className="proposal-form">
            <div className="stack stack--loose" style={{ minWidth: 0 }}>
              <ProposalFormFields pf={{ ...pf, form }} />
            </div>

            <aside className="proposal-form__aside">
              <ProposalInvestmentCard pf={{ ...pf, form }} />
              <div className="row" style={{ gap: 'var(--sp-2)', justifyContent: 'flex-end', marginTop: 'var(--sp-4)' }}>
                <Button variant="quiet" onClick={cancel}>
                  Cancelar
                </Button>
                <Button variant="primary" icon="check" onClick={() => save.mutate()} loading={save.isPending}>
                  Salvar
                </Button>
              </div>
            </aside>
          </div>
        )}
      </div>

      {approving && (
        <ApproveProposalModal
          proposal={approving}
          onClose={() => {
            setApproving(null)
            navigate(`/comercial/orcamentos/${approving.id}`, { replace: true })
          }}
        />
      )}
    </>
  )
}
