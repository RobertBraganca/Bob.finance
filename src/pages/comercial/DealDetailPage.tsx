import { useEffect, useId, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ALERT_LABEL, DEAL_ORIGINS, ORIGIN_LABEL, STAGE_LABEL, isOpenStage, type DealOrigin } from '@shared/comercial'
import { PageHeader } from '../../components/shell/Shell'
import { Button, Card, ConfirmDeleteModal, EmptyState, Icon, Modal, Segmented, Select, SkeletonLines, TextInput, useToast } from '../../components/ui'
import { api } from '../../lib/api'
import { centsToInput, date as fmtDate, money, parseMoneyInput, period as fmtPeriod } from '../../lib/format'
import { todayIso } from '../../lib/period'
import { useAccounts } from '../../lib/store'
import { ApproveProposalModal } from '../proposals/ApproveProposalModal'
import type { ProposalDetail } from '../proposals/types'
import { ApproveQuoteModal, type Quote } from '../Pricing'
import { ClientPicker } from '../clients/ClientPicker'
import { DealStageControl, LongTextField, LoseDealModal } from './DealControls'
import { TrailCard } from './Trail'
import { comercialApi, useComercialMutation, useDealDetail } from './useComercial'
import type { Deal, DealDetail } from './types'

/**
 * Ficha do negócio (docs/specs/comercial, "UI"): estágio e ciclo, linha do
 * tempo, o que foi combinado, próximo passo, documentos, trilha e, no
 * recorrente, o contrato com as cobranças.
 */
export function DealDetailPage() {
  const { id: rawId } = useParams()
  const id = Number(rawId)
  const navigate = useNavigate()
  const detail = useDealDetail(Number.isFinite(id) ? id : null)
  const [losing, setLosing] = useState(false)
  const [winning, setWinning] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const d = detail.data
  const pause = useComercialMutation((paused: boolean) => comercialApi.setPaused(id, paused), { success: (_, p) => (p ? 'Negócio pausado' : 'Negócio retomado') })
  const reopen = useComercialMutation(() => comercialApi.reopen(id), {
    success: (r) => (r.keptTransactions > 0 ? `Reaberto. ${r.keptTransactions} receitas já lançadas continuam no extrato.` : 'Negócio reaberto em Negociação'),
  })
  const remove = useComercialMutation(() => comercialApi.deleteDeal(id), { success: 'Negócio excluído', onSuccess: () => navigate('/comercial/negocios') })

  if (detail.isError) {
    return (
      <>
        <PageHeader title="Negócio" />
        <div className="page">
          <Card>
            <EmptyState icon="search" title="Negócio não encontrado" action={<Button onClick={() => navigate('/comercial/negocios')}>Voltar ao funil</Button>} />
          </Card>
        </div>
      </>
    )
  }

  const deal = d?.deal
  const open = deal ? isOpenStage(deal.stage) : false
  return (
    <>
      <PageHeader
        title={deal?.title ?? 'Negócio'}
        subtitle={
          deal
            ? [d!.client?.name ?? 'Sem empresa', deal.valueCents ? `${money(deal.valueCents)}${deal.kind === 'recurring' ? '/mês' : ''}` : 'sem valor', `aberto em ${fmtDate(deal.openedOn)} · ciclo de ${d!.cycleDays} ${d!.cycleDays === 1 ? 'dia' : 'dias'}`].join(' · ')
            : undefined
        }
        actions={
          <div className="row row--wrap" style={{ gap: 'var(--sp-2)' }}>
            <Button variant="quiet" icon="arrowLeft" onClick={() => navigate('/comercial/negocios')}>
              Funil
            </Button>
            {deal && open && (
              <>
                <Button icon="clock" onClick={() => pause.mutate(!deal.paused)}>
                  {deal.paused ? 'Retomar' : 'Pausar'}
                </Button>
                <Button icon="x" onClick={() => setLosing(true)}>
                  Perder
                </Button>
                <Button variant="primary" icon="check" onClick={() => setWinning(true)}>
                  Ganhar
                </Button>
              </>
            )}
            {deal && !open && (
              <Button icon="refresh" onClick={() => reopen.mutate(undefined)} loading={reopen.isPending}>
                Reabrir
              </Button>
            )}
          </div>
        }
      />
      <div className="page stack stack--loose">
        {!d || !deal ? (
          <Card>
            <SkeletonLines lines={6} />
          </Card>
        ) : (
          <>
            <StageHeader detail={d} />
            <div className="detail-grid">
              <div className="stack stack--loose">
                <NextStepCard deal={deal} />
                <AgreementCard deal={deal} />
                {deal.kind === 'recurring' && <ContractCard detail={d} />}
                <DocumentsCard detail={d} />
                <TrailCard items={d.trail} target={{ dealId: deal.id, clientId: deal.clientId }} people={d.people} />
              </div>
              <div className="stack stack--loose">
                <Card title="Empresa">
                  {d.client ? (
                    <button type="button" className="link-button" onClick={() => navigate(`/comercial/empresas/${d.client!.id}`)}>
                      {d.client.name}
                    </button>
                  ) : (
                    <p className="muted" style={{ margin: 0 }}>
                      Sem empresa. Ligue a uma empresa em "O que foi combinado".
                    </p>
                  )}
                  {d.people.length > 0 && (
                    <ul className="plain-list" style={{ marginTop: 'var(--sp-3)' }}>
                      {d.people.map((p) => (
                        <li key={p.id}>
                          <button type="button" className="link-button" onClick={() => navigate(`/comercial/pessoas/${p.id}`)}>
                            {p.name}
                          </button>
                          {p.roleInDeals || p.role ? <span className="muted"> · {p.roleInDeals ?? p.role}</span> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
                <Card title="Receitas deste negócio" subtitle={d.revenue.length ? `${money(d.revenueReceivedCents)} recebidos` : undefined}>
                  {d.revenue.length === 0 ? (
                    <p className="muted" style={{ margin: 0 }}>
                      Nenhuma ainda. Ao ganhar, as receitas entram aqui e no extrato.
                    </p>
                  ) : (
                    <ul className="plain-list">
                      {d.revenue.slice(0, 8).map((r) => (
                        <li key={r.id} className="row row--between" style={{ gap: 'var(--sp-2)' }}>
                          <span>
                            {fmtDate(r.postedOn)} <span className="muted">{r.pending ? 'a receber' : 'recebida'}</span>
                          </span>
                          <strong className="tabular">{money(r.amountCents)}</strong>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
                <Button variant="quiet" icon="trash" onClick={() => setDeleting(true)}>
                  Excluir negócio
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
      {losing && deal && <LoseDealModal deal={deal} onClose={() => setLosing(false)} />}
      {winning && d && <WinDealModal detail={d} onClose={() => setWinning(false)} />}
      {deleting && deal && (
        <ConfirmDeleteModal
          title={`Excluir ${deal.title}?`}
          body="O negócio, a linha do tempo e os toques dele somem. Cotações, orçamentos e receitas continuam, só sem o negócio."
          confirmLabel="Excluir negócio"
          pending={remove.isPending}
          onCancel={() => setDeleting(false)}
          onConfirm={() => remove.mutate(undefined)}
        />
      )}
    </>
  )
}

function StageHeader({ detail: d }: { detail: DealDetail }) {
  const deal = d.deal
  return (
    <Card>
      <div className="stack">
        <div className="row row--wrap row--between" style={{ gap: 'var(--sp-2)' }}>
          <div className="row row--wrap" style={{ gap: 'var(--sp-2)', alignItems: 'center' }}>
            {deal.stage === 'won' ? (
              <span className="badge badge--good">
                <Icon name="check" size={11} strokeWidth={2.4} />
                Ganho em {fmtDate(deal.closedOn)}
              </span>
            ) : deal.stage === 'lost' ? (
              <span className="badge">
                <Icon name="x" size={11} strokeWidth={2.4} />
                Perdido em {fmtDate(deal.closedOn)}: {deal.lostReason}
              </span>
            ) : (
              <DealStageControl deal={deal} />
            )}
            {deal.paused && (
              <span className="badge">
                <Icon name="clock" size={11} strokeWidth={2.4} />
                Pausado
              </span>
            )}
            {d.alerts.map((a) => (
              <span key={a} className={`badge ${a === 'overdue_step' ? 'badge--critical' : 'badge--warning'}`}>
                <Icon name="alert" size={11} strokeWidth={2.4} />
                {ALERT_LABEL[a]}
              </span>
            ))}
          </div>
        </div>
        <ol className="stage-timeline" aria-label="Linha do tempo dos estágios">
          {d.timeline.map((s, i) => (
            <li key={`${s.stage}-${i}`} className={`stage-timeline__step${s.to == null ? ' is-current' : ''}`}>
              <span className="stage-timeline__label">{STAGE_LABEL[s.stage]}</span>
              <span className="muted tabular">{s.days === 0 ? 'mesmo dia' : `${s.days} ${s.days === 1 ? 'dia' : 'dias'}`}</span>
            </li>
          ))}
        </ol>
      </div>
    </Card>
  )
}

function NextStepCard({ deal }: { deal: Deal }) {
  const [step, setStep] = useState(deal.nextStep ?? '')
  const [on, setOn] = useState(deal.nextStepOn ?? '')
  const ids = { step: useId(), on: useId() }
  useEffect(() => {
    setStep(deal.nextStep ?? '')
    setOn(deal.nextStepOn ?? '')
  }, [deal.nextStep, deal.nextStepOn])
  const dirty = step !== (deal.nextStep ?? '') || on !== (deal.nextStepOn ?? '')
  const save = useComercialMutation(() => comercialApi.updateDeal(deal.id, { nextStep: step.trim() || null, nextStepOn: on || null }), { success: 'Próximo passo salvo' })
  const overdue = deal.nextStepOn != null && deal.nextStepOn < todayIso() && isOpenStage(deal.stage)
  return (
    <Card title="Próximo passo" subtitle={overdue ? 'Atrasado' : undefined}>
      <div className="row row--wrap" style={{ gap: 'var(--sp-3)', alignItems: 'flex-end' }}>
        <div className="field" style={{ flex: '2 1 220px' }}>
          <label className="field__label" htmlFor={ids.step}>
            O que fazer
          </label>
          <TextInput id={ids.step} value={step} onChange={setStep} placeholder="Ex.: Mandar a proposta revisada" />
        </div>
        <div className="field" style={{ flex: '1 1 140px' }}>
          <label className="field__label" htmlFor={ids.on}>
            Quando
          </label>
          <TextInput id={ids.on} value={on} onChange={setOn} type="date" />
        </div>
        <Button variant={dirty ? 'primary' : 'ghost'} icon="check" disabled={!dirty} onClick={() => save.mutate(undefined)} loading={save.isPending}>
          Salvar
        </Button>
      </div>
    </Card>
  )
}

function AgreementCard({ deal }: { deal: Deal }) {
  const [agreed, setAgreed] = useState(deal.agreedNote ?? '')
  const [value, setValue] = useState(deal.valueCents != null ? centsToInput(deal.valueCents) : '')
  const [origin, setOrigin] = useState<DealOrigin | null>(deal.origin)
  const [originNote, setOriginNote] = useState(deal.originNote ?? '')
  const [title, setTitle] = useState(deal.title)
  const [clientId, setClientId] = useState<number | null>(deal.clientId)
  const ids = { value: useId(), origin: useId(), note: useId(), title: useId(), client: useId() }
  useEffect(() => {
    setAgreed(deal.agreedNote ?? '')
    setValue(deal.valueCents != null ? centsToInput(deal.valueCents) : '')
    setOrigin(deal.origin)
    setOriginNote(deal.originNote ?? '')
    setTitle(deal.title)
    setClientId(deal.clientId)
  }, [deal])
  const valueCents = value.trim() ? parseMoneyInput(value) : null
  const dirty =
    agreed !== (deal.agreedNote ?? '') ||
    valueCents !== deal.valueCents ||
    origin !== deal.origin ||
    originNote !== (deal.originNote ?? '') ||
    title !== deal.title ||
    clientId !== deal.clientId
  const save = useComercialMutation(
    () =>
      comercialApi.updateDeal(deal.id, {
        title: title.trim(),
        clientId,
        agreedNote: agreed.trim() || null,
        valueCents,
        origin,
        originNote: originNote.trim() || null,
      }),
    { success: 'Negócio salvo' },
  )
  return (
    <Card title="O que foi combinado">
      <div className="stack">
        <div className="field">
          <label className="field__label" htmlFor={ids.title}>
            Título
          </label>
          <TextInput id={ids.title} value={title} onChange={setTitle} />
        </div>
        <div className="field">
          <label className="field__label" htmlFor={ids.client}>
            Empresa
          </label>
          <ClientPicker id={ids.client} value={clientId} onChange={(c) => setClientId(c?.id ?? null)} />
        </div>
        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: '1 1 160px' }}>
            <label className="field__label" htmlFor={ids.value}>
              {deal.kind === 'recurring' ? 'Valor por mês' : 'Valor'}
            </label>
            <TextInput id={ids.value} value={value} onChange={setValue} numeral placeholder="sem valor" />
          </div>
          <div className="field" style={{ flex: '1 1 160px' }}>
            <label className="field__label" htmlFor={ids.origin}>
              De onde veio
            </label>
            <Select id={ids.origin} value={origin} placeholder="Escolha" options={DEAL_ORIGINS.map((o) => ({ value: o, label: ORIGIN_LABEL[o] }))} onChange={setOrigin} />
          </div>
          <div className="field" style={{ flex: '1 1 160px' }}>
            <label className="field__label" htmlFor={ids.note}>
              Detalhe da origem
            </label>
            <TextInput id={ids.note} value={originNote} onChange={setOriginNote} />
          </div>
        </div>
        <LongTextField label="Prazo, forma de pagamento, observações" value={agreed} onChange={setAgreed} placeholder="O que ficou acertado com o cliente" />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant={dirty ? 'primary' : 'ghost'} icon="check" disabled={!dirty || !title.trim() || (value.trim() !== '' && valueCents == null)} onClick={() => save.mutate(undefined)} loading={save.isPending}>
            Salvar
          </Button>
        </div>
      </div>
    </Card>
  )
}

function ContractCard({ detail: d }: { detail: DealDetail }) {
  const deal = d.deal
  const [start, setStart] = useState(deal.contractStart ?? '')
  const [months, setMonths] = useState(deal.contractMonths ? String(deal.contractMonths) : '')
  const [autoRenew, setAutoRenew] = useState(deal.autoRenew)
  const [adjustment, setAdjustment] = useState(deal.adjustmentNote ?? '')
  const ids = { start: useId(), months: useId(), adj: useId() }
  const save = useComercialMutation(
    () =>
      comercialApi.updateDeal(deal.id, {
        contractStart: start || null,
        contractMonths: months.trim() ? Math.max(1, Math.floor(Number(months))) : null,
        autoRenew,
        adjustmentNote: adjustment.trim() || null,
      }),
    { success: 'Contrato salvo' },
  )
  const b = d.billing
  return (
    <Card title="Contrato" subtitle={b?.endsOn ? `Vai até ${fmtDate(b.endsOn)}` : deal.contractStart ? 'Sem prazo definido' : undefined}>
      <div className="stack">
        <div className="row row--wrap" style={{ gap: 'var(--sp-3)', alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: '1 1 140px' }}>
            <label className="field__label" htmlFor={ids.start}>
              Início
            </label>
            <TextInput id={ids.start} value={start} onChange={setStart} type="date" />
          </div>
          <div className="field" style={{ flex: '1 1 120px' }}>
            <label className="field__label" htmlFor={ids.months}>
              Meses <span className="muted">(vazio = sem prazo)</span>
            </label>
            <TextInput id={ids.months} value={months} onChange={setMonths} numeral />
          </div>
          <label className="row" style={{ gap: 'var(--sp-2)', cursor: 'pointer', flex: '1 1 160px', minHeight: 44 }}>
            <input type="checkbox" className="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} />
            <span style={{ fontSize: 'var(--text-sm)' }}>Renova sozinho</span>
          </label>
        </div>
        <div className="field">
          <label className="field__label" htmlFor={ids.adj}>
            Reajuste
          </label>
          <TextInput id={ids.adj} value={adjustment} onChange={setAdjustment} placeholder="Ex.: IPCA todo janeiro" />
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button icon="check" onClick={() => save.mutate(undefined)} loading={save.isPending}>
            Salvar contrato
          </Button>
        </div>
        {b ? (
          <>
            <div className="kpi-row kpi-row--3">
              <MiniStat label="Pago" value={money(b.paidCents)} />
              <MiniStat label="A receber" value={money(b.pendingCents)} />
              <MiniStat label="Falta faturar" value={money(b.toInvoiceCents)} />
            </div>
            <ol className="billing-months">
              {b.months.map((m) => (
                <li key={m.period} className={`billing-months__item is-${m.status}`}>
                  <span>{fmtPeriod(m.period)}</span>
                  <span className="badge">
                    <Icon name={m.status === 'paid' ? 'check' : m.status === 'missing' ? 'alert' : 'clock'} size={11} strokeWidth={2.4} />
                    {m.status === 'paid' ? 'Paga' : m.status === 'pending' ? 'A receber' : m.status === 'forecast' ? 'Prevista' : 'Não lançada'}
                  </span>
                  <span className="tabular">{m.amountCents ? money(m.amountCents) : ''}</span>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <p className="chart__note" style={{ margin: 0 }}>
            Com o início e o valor por mês preenchidos, as cobranças do contrato aparecem aqui.
          </p>
        )}
      </div>
    </Card>
  )
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="mini-stat">
      <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
        {label}
      </span>
      <strong className="tabular">{value}</strong>
    </div>
  )
}

const DOC_STATUS_LABEL: Record<string, string> = {
  draft: 'Rascunho',
  sent: 'Enviado',
  in_review: 'Em análise',
  needs_changes: 'Em ajuste',
  negotiating: 'Em negociação',
  paused: 'Pausado',
  approved: 'Aprovado',
  rejected: 'Recusado',
}

function DocumentsCard({ detail: d }: { detail: DealDetail }) {
  const navigate = useNavigate()
  const params = new URLSearchParams({ negocio: String(d.deal.id), ...(d.deal.clientId ? { cliente: String(d.deal.clientId) } : {}) })
  return (
    <Card
      flush
      title="Orçamentos e cotações"
      actions={
        <Button size="sm" icon="plus" onClick={() => navigate(`/comercial/orcamentos/novo?${params.toString()}`)}>
          Novo orçamento
        </Button>
      }
    >
      {d.documents.length === 0 ? (
        <div style={{ padding: 'var(--sp-4)' }}>
          <p className="muted" style={{ margin: 0 }}>
            Nenhum documento ainda. Um orçamento criado aqui já nasce ligado a este negócio.
          </p>
        </div>
      ) : (
        <ul className="plain-list plain-list--rows">
          {d.documents.map((doc) => (
            <li key={`${doc.kind}-${doc.id}`} className="row row--between" style={{ gap: 'var(--sp-2)' }}>
              {doc.kind === 'proposal' ? (
                <button type="button" className="link-button" onClick={() => navigate(`/comercial/orcamentos/${doc.id}`)}>
                  {doc.label}
                </button>
              ) : (
                <span>{doc.label}</span>
              )}
              <span className="row" style={{ gap: 'var(--sp-2)' }}>
                <span className="badge">{DOC_STATUS_LABEL[doc.status] ?? doc.status}</span>
                <strong className="tabular">{money(doc.valueCents)}</strong>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/**
 * Ganhar: aprova um documento do negócio (o fluxo de hoje, que gera as
 * receitas) ou, sem documento, lança direto: pontual vira receitas em
 * parcelas, recorrente vira uma previsão mensal.
 */
function WinDealModal({ detail: d, onClose }: { detail: DealDetail; onClose: () => void }) {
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
