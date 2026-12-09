import { useId, useState } from 'react'
import { Button, Modal, Segmented, Select, TextInput, useToast } from '../../components/ui'
import { api } from '../../lib/api'
import { centsToInput, money, parseMoneyInput } from '../../lib/format'
import { todayIso } from '../../lib/period'
import { useAccounts } from '../../lib/store'
import { ApproveProposalModal } from '../proposals/ApproveProposalModal'
import type { ProposalDetail } from '../proposals/types'
import { ApproveQuoteModal, type Quote } from '../Pricing'
import { comercialApi, useComercialMutation } from './useComercial'
import type { DealDetail } from './types'

/**
 * Ganhar: aprova um documento do negócio (o fluxo de hoje, que gera as
 * receitas) ou, sem documento, lança direto: pontual vira receitas em
 * parcelas, recorrente vira uma previsão mensal.
 */
export function WinDealModal({ detail: d, onClose }: { detail: DealDetail; onClose: () => void }) {
  const toast = useToast()
  const accounts = useAccounts()
  const pending = d.documents.filter((doc) => doc.status !== 'approved' && doc.status !== 'rejected')
  const [mode, setMode] = useState<'doc' | 'direct'>(pending.length ? 'doc' : 'direct')
  const [approvingProposal, setApprovingProposal] = useState<ProposalDetail | null>(null)
  const [approvingQuote, setApprovingQuote] = useState<Quote | null>(null)
  const recurring = d.deal.kind === 'recurring'
  const [value, setValue] = useState(d.deal.valueCents ? centsToInput(d.deal.valueCents) : '')
  const [accountId, setAccountId] = useState<number | null>(null)
  const [firstDueOn, setFirstDueOn] = useState(todayIso)
  const [installments, setInstallments] = useState('1')
  const [firstReceived, setFirstReceived] = useState(false)
  const [dueDay, setDueDay] = useState('5')
  const [startPeriod, setStartPeriod] = useState(todayIso().slice(0, 7))
  const ids = { value: useId(), account: useId(), date: useId(), inst: useId(), day: useId(), start: useId() }
  const valueCents = parseMoneyInput(value)
  const accountOptions = (accounts.data?.accounts ?? []).filter((a) => a.kind !== 'investment').map((a) => ({ value: a.id, label: a.name }))

  const win = useComercialMutation(
    () =>
      comercialApi.win(
        d.deal.id,
        recurring
          ? { via: 'recurring', monthlyCents: valueCents, accountId, dueDay: Math.min(31, Math.max(1, Number(dueDay) || 1)), startPeriod }
          : {
              via: 'direct',
              valueCents,
              approve: { accountId, firstDueOn, installments: Math.max(1, Math.floor(Number(installments) || 1)), firstAlreadyReceived: firstReceived },
            },
      ),
    { success: recurring ? 'Negócio ganho: a previsão mensal entrou no fluxo de caixa' : 'Negócio ganho: as receitas entraram no extrato', everything: true, onSuccess: onClose },
  )

  const openDoc = async (doc: DealDetail['documents'][number]) => {
    try {
      if (doc.kind === 'proposal') setApprovingProposal(await api.get<ProposalDetail>(`/pricing/proposals/${doc.id}`))
      else setApprovingQuote(await api.get<Quote>(`/pricing/quotes/${doc.id}`))
    } catch (error) {
      toast(error instanceof Error ? error.message : 'falha ao abrir o documento', 'error')
    }
  }

  if (approvingProposal) return <ApproveProposalModal proposal={approvingProposal} onClose={onClose} />
  if (approvingQuote) return <ApproveQuoteModal quote={approvingQuote} onClose={onClose} />

  return (
    <Modal
      title={`Ganhar ${d.deal.title}`}
      onClose={onClose}
      footer={
        mode === 'direct' ? (
          <>
            <Button variant="quiet" onClick={onClose}>
              Cancelar
            </Button>
            <Button variant="primary" icon="check" onClick={() => win.mutate(undefined)} disabled={!accountId || !valueCents} loading={win.isPending}>
              {recurring ? 'Ganhar e prever as mensalidades' : 'Ganhar e gerar receitas'}
            </Button>
          </>
        ) : (
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
        )
      }
    >
      <div className="stack">
        {pending.length > 0 && (
          <Segmented
            ariaLabel="Como ganhar"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'doc', label: 'Aprovar um documento' },
              { value: 'direct', label: 'Sem documento' },
            ]}
          />
        )}
        {mode === 'doc' ? (
          <ul className="plain-list plain-list--rows">
            {pending.map((doc) => (
              <li key={`${doc.kind}-${doc.id}`} className="row row--between" style={{ gap: 'var(--sp-2)' }}>
                <span>
                  {doc.label} <strong className="tabular">{money(doc.valueCents)}</strong>
                </span>
                <Button size="sm" variant="primary" icon="check" onClick={() => void openDoc(doc)}>
                  Aprovar
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <>
            <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
              <div className="field" style={{ flex: '1 1 160px' }}>
                <label className="field__label" htmlFor={ids.value}>
                  {recurring ? 'Valor por mês' : 'Valor fechado'}
                </label>
                <TextInput id={ids.value} value={value} onChange={setValue} numeral placeholder="R$ 0,00" />
              </div>
              <div className="field" style={{ flex: '1 1 180px' }}>
                <label className="field__label" htmlFor={ids.account}>
                  Conta que recebe
                </label>
                <Select id={ids.account} value={accountId} placeholder="Selecione" options={accountOptions} onChange={setAccountId} />
              </div>
            </div>
            {recurring ? (
              <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
                <div className="field" style={{ flex: '1 1 140px' }}>
                  <label className="field__label" htmlFor={ids.start}>
                    Primeiro mês
                  </label>
                  <TextInput id={ids.start} value={startPeriod} onChange={setStartPeriod} type="month" />
                </div>
                <div className="field" style={{ flex: '1 1 120px' }}>
                  <label className="field__label" htmlFor={ids.day}>
                    Dia do pagamento
                  </label>
                  <TextInput id={ids.day} value={dueDay} onChange={setDueDay} numeral />
                </div>
              </div>
            ) : (
              <>
                <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
                  <div className="field" style={{ flex: '1 1 160px' }}>
                    <label className="field__label" htmlFor={ids.date}>
                      Primeiro vencimento
                    </label>
                    <TextInput id={ids.date} value={firstDueOn} onChange={setFirstDueOn} type="date" />
                  </div>
                  <div className="field" style={{ flex: '1 1 120px' }}>
                    <label className="field__label" htmlFor={ids.inst}>
                      Parcelas
                    </label>
                    <TextInput id={ids.inst} value={installments} onChange={setInstallments} numeral />
                  </div>
                </div>
                <label className="row" style={{ gap: 'var(--sp-2)', cursor: 'pointer' }}>
                  <input type="checkbox" className="checkbox" checked={firstReceived} onChange={(e) => setFirstReceived(e.target.checked)} />
                  <span style={{ fontSize: 'var(--text-sm)' }}>A primeira parcela já foi recebida</span>
                </label>
              </>
            )}
            <p className="chart__note" style={{ margin: 0 }}>
              {recurring
                ? 'Cria uma previsão mensal ligada ao negócio: cada mês vira uma receita a receber no fluxo de caixa, e as cobranças aparecem no bloco do contrato.'
                : 'Cria um orçamento de um item com este valor, já aprovado, e as receitas a receber em parcelas, como na aprovação de orçamento.'}
            </p>
          </>
        )}
      </div>
    </Modal>
  )
}
