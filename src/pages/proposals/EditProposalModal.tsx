import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { ConfirmDeleteModal, EmptyState, Modal, SkeletonLines, useToast, type ActionMenuItem } from '../../components/ui'
import { ApproveProposalModal } from './ApproveProposalModal'
import { ProposalFormFields, ProposalInvestmentCard, useProposalForm } from './ProposalFormFields'
import type { ProposalDetail } from './types'

function useDeleteProposal(onDone: () => void, onFail?: () => void) {
  const toast = useToast()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.del(`/pricing/proposals/${id}`),
    onSuccess: () => {
      toast('Orçamento excluído')
      queryClient.invalidateQueries()
      onDone()
    },
    onError: (error) => {
      onFail?.()
      toast(error instanceof Error ? error.message : 'falha ao excluir', 'error')
    },
  })
}

/**
 * Editar orçamento (redesign, handoff §5.2 e §8): modal de 720 px com os
 * mesmos campos e a mesma gravação da página de criação (`useProposalForm`).
 * O corpo rola por dentro e o rodapé fica fixo. A página `ProposalFormPage`
 * continua para criar.
 */
export function EditProposalModal({ proposalId, onClose, onDeleted }: { proposalId: number; onClose: () => void; onDeleted?: () => void }) {
  const pf = useProposalForm({ proposalId, onSaved: () => onClose() })
  const { form, detail, dirty, save, approving, setApproving } = pf
  const remove = useDeleteProposal(() => (onDeleted ?? onClose)())
  const p = detail.data

  const close = () => {
    if (dirty && !window.confirm('Fechar sem salvar? As alterações deste orçamento serão perdidas.')) return
    onClose()
  }

  // "Aprovado" escolhido no status: salva e segue direto para a aprovação.
  if (approving) {
    return (
      <ApproveProposalModal
        proposal={approving}
        onClose={() => {
          setApproving(null)
          onClose()
        }}
      />
    )
  }

  let body: ReactNode
  if (detail.isError) body = <EmptyState icon="alert" title="Orçamento não encontrado" body="Ele pode ter sido excluído." />
  else if (!form) body = <SkeletonLines lines={6} />
  else
    body = (
      <div className="stack stack--loose">
        <ProposalFormFields pf={{ ...pf, form }} />
        <ProposalInvestmentCard pf={{ ...pf, form }} />
      </div>
    )

  return (
    <Modal
      title="Editar orçamento"
      subtitle={p ? `${p.clientLabel} · ${p.numberLabel}` : undefined}
      onClose={close}
      primary={{ label: 'Salvar alterações', onClick: () => save.mutate(), loading: save.isPending, disabled: !form }}
      deleteAction={
        p
          ? {
              label: 'Excluir orçamento',
              confirmTitle: `Excluir o orçamento ${p.numberLabel}?`,
              confirmBody: p.receivables.some((r) => r.pending)
                ? 'As receitas ainda a receber deste orçamento também saem. Não pode ser desfeito.'
                : 'Não pode ser desfeito.',
              confirmLabel: 'Excluir orçamento',
              onConfirm: () => remove.mutate(p.id),
              pending: remove.isPending,
            }
          : undefined
      }
    >
      <div className="proposal-edit">{body}</div>
    </Modal>
  )
}

/**
 * O "⋯" de um orçamento numa lista (handoff §5.1): Editar orçamento (abre o
 * modal), Duplicar e Excluir. `modals` vai uma vez no fim da lista.
 */
export function useProposalRowActions() {
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState<number | null>(null)
  const [deleting, setDeleting] = useState<{ id: number; label: string } | null>(null)

  const duplicate = useMutation({
    mutationFn: (id: number) => api.post<ProposalDetail>(`/pricing/proposals/${id}/duplicate`),
    onSuccess: (copy) => {
      toast(`Cópia criada: ${copy.numberLabel}`)
      queryClient.invalidateQueries({ queryKey: ['proposals'] })
      navigate(`/comercial/orcamentos/${copy.id}`)
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao duplicar', 'error'),
  })
  const remove = useDeleteProposal(
    () => setDeleting(null),
    () => setDeleting(null),
  )

  const itemsFor = (id: number, label: string): ActionMenuItem[] => [
    { label: 'Editar orçamento', icon: 'pencil', onSelect: () => setEditing(id) },
    { label: 'Duplicar', icon: 'copy', onSelect: () => duplicate.mutate(id), disabled: duplicate.isPending },
    { label: 'Excluir', icon: 'trash', danger: true, onSelect: () => setDeleting({ id, label }) },
  ]

  const modals = (
    <>
      {editing !== null && <EditProposalModal proposalId={editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDeleteModal
          title={`Excluir o orçamento ${deleting.label}?`}
          body="Se houver receitas ainda a receber deste orçamento, elas também saem. Não pode ser desfeito."
          confirmLabel="Excluir orçamento"
          pending={remove.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={() => remove.mutate(deleting.id)}
        />
      )}
    </>
  )

  return { itemsFor, modals }
}
