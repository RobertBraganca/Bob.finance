import { useEffect, useId, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ALERT_LABEL, DEAL_ORIGINS, OPEN_STAGES, ORIGIN_LABEL, STAGE_LABEL, isOpenStage, type DealOrigin, type DealStageV2 } from '@shared/comercial'
import { PageHeader } from '../../components/shell/Shell'
import { Button, Card, ConfirmDeleteModal, EmptyState, ListRow as UiListRow, Modal, Select, SkeletonLines, TextInput } from '../../components/ui'
import { useProposalRowActions } from '../proposals/EditProposalModal'
import { centsToInput, date as fmtDate, money, parseMoneyInput, periodLong } from '../../lib/format'
import { ClientPicker } from '../clients/ClientPicker'
import { LongTextField, LoseDealModal } from './DealControls'
import { TrailCard } from './Trail'
import { comercialApi, useComercialMutation, useDealDetail } from './useComercial'
import { WinDealModal } from './WinDealModal'
import { Callout, ChoiceCard, KvRow, ListRow, MoreLink, Panel, Tag } from './ui'
import type { Deal, DealDetail } from './types'

/**
 * Ficha do negócio (docs/specs/comercial; desenhos "30 · Registro do negócio"
 * e "31 · Negócio recorrente" do BERA.OS): cabeçalho com valor e etapas,
 * o combinado e a origem à esquerda, o que acontece agora no meio, empresa,
 * pessoas e receitas à direita.
 */
export function DealDetailPage() {
  const { id: rawId } = useParams()
  const id = Number(rawId)
  const navigate = useNavigate()
  const detail = useDealDetail(Number.isFinite(id) ? id : null)
  const [losing, setLosing] = useState(false)
  const [winning, setWinning] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [editing, setEditing] = useState<'deal' | 'contract' | null>(null)

  const d = detail.data
  const pause = useComercialMutation((paused: boolean) => comercialApi.setPaused(id, paused), {
    success: (_, p) => (p ? 'Negócio foi para a geladeira' : 'Negócio saiu da geladeira'),
  })
  const reopen = useComercialMutation(() => comercialApi.reopen(id), {
    success: (r) => (r.keptTransactions > 0 ? `Reaberto. ${r.keptTransactions} receitas já lançadas continuam no extrato.` : 'Negócio reaberto em Negociação'),
  })
  const remove = useComercialMutation(() => comercialApi.deleteDeal(id), { success: 'Negócio excluído', onSuccess: () => navigate('/comercial/negocios') })
  const setKind = useComercialMutation((kind: 'one_off' | 'recurring') => comercialApi.updateDeal(id, { kind }), { success: 'Tipo do negócio salvo' })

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
  const recurring = deal?.kind === 'recurring'

  return (
    <>
      <PageHeader title="Comercial" />
      <div className="page stack stack--loose">
        <nav className="cx-crumbs" aria-label="Caminho">
          <button type="button" onClick={() => navigate('/comercial/base')}>
            Clientes
          </button>
          <span aria-hidden>/</span>
          <button type="button" onClick={() => navigate('/comercial/negocios')}>
            Negócios
          </button>
          <span aria-hidden>/</span>
          <span aria-current="page">{deal?.title ?? '…'}</span>
        </nav>

        {!d || !deal ? (
          <Card>
            <SkeletonLines lines={6} />
          </Card>
        ) : (
          <>
            <Hero
              detail={d}
              actions={
                open ? (
                  <>
                    <Button variant="primary" icon="check" onClick={() => setWinning(true)}>
                      Ganhar
                    </Button>
                    <Button icon="x" onClick={() => setLosing(true)}>
                      Perder
                    </Button>
                    <Button icon="clock" onClick={() => pause.mutate(!deal.paused)} loading={pause.isPending}>
                      {deal.paused ? 'Tirar da geladeira' : 'Geladeira'}
                    </Button>
                  </>
                ) : (
                  <Button icon="refresh" onClick={() => reopen.mutate(undefined)} loading={reopen.isPending}>
                    Reabrir
                  </Button>
                )
              }
            />

            <div className="cx-grid">
              <div className="cx-grid__col">
                <Panel label="Tipo de cliente">
                  <div className="cx-choices">
                    <ChoiceCard
                      checked={!recurring}
                      title="Pontual"
                      sub="projeto com início, entrega e fim"
                      onClick={open && recurring ? () => setKind.mutate('one_off') : undefined}
                    />
                    <ChoiceCard
                      checked={recurring}
                      title="Recorrente"
                      sub="fee mensal com cobrança prevista"
                      onClick={open && !recurring ? () => setKind.mutate('recurring') : undefined}
                    />
                  </div>
                  {recurring ? (
                    <ContractRows deal={deal} detail={d} onEdit={() => setEditing('contract')} />
                  ) : (
                    <p className="cx-note">Recorrente vira uma previsão mensal no fluxo de caixa quando você ganha o negócio.</p>
                  )}
                </Panel>

                <Panel label="O que foi combinado" action={<MoreLink onClick={() => setEditing('deal')}>editar</MoreLink>}>
                  <div className="cx-kvs">
                    <KvRow
                      label={recurring ? 'Valor por mês' : deal.stage === 'won' ? 'Valor fechado' : 'Valor'}
                      value={deal.valueCents ? <span className="tabular">{money(deal.valueCents)}</span> : <span className="cx-warn">sem valor</span>}
                      tag={<Tag>{d.documents.length ? 'documento' : 'informado'}</Tag>}
                    />
                    <KvRow label="Empresa" value={d.client?.name ?? <span className="muted">sem empresa</span>} />
                    <KvRow label="Prazo, pagamento e observações" value={deal.agreedNote ? <span className="cx-pre">{deal.agreedNote}</span> : <span className="muted">nada anotado</span>} />
                  </div>
                </Panel>

                <Panel label="De onde veio" action={<MoreLink onClick={() => setEditing('deal')}>editar</MoreLink>}>
                  {deal.origin || deal.originNote ? (
                    <div className="stack stack--tight">
                      {deal.originNote && <p className="cx-text">{deal.originNote}</p>}
                      <span className="row" style={{ gap: 'var(--sp-2)' }}>
                        {deal.origin && <Tag tone="dark">{ORIGIN_LABEL[deal.origin]}</Tag>}
                        <span className="cx-row__sub">aberto em {fmtDate(deal.openedOn)}</span>
                      </span>
                    </div>
                  ) : (
                    <p className="cx-note">Sem origem anotada. Saber de onde vêm os negócios mostra no Painel o que mais traz venda.</p>
                  )}
                </Panel>
              </div>

              <div className="cx-grid__col">
                {open && <NextStepPanel deal={deal} />}
                {recurring && <BillingPanel detail={d} />}
                {recurring ? (
                  <Callout label="O que o sistema faz sozinho">
                    Ao ganhar, cada mês do contrato vira uma receita prevista no fluxo de caixa. Quando o pagamento cai no extrato, a cobrança do mês é baixada sozinha, e o que faltar
                    aparece aqui como não lançado.
                  </Callout>
                ) : deal.stage === 'won' ? (
                  <Callout
                    label="Este negócio virou receita"
                    actions={
                      <Button variant="slab" onClick={() => navigate('/lancamentos')}>
                        ver no extrato
                      </Button>
                    }
                  >
                    {money(d.revenueReceivedCents)} já entraram
                    {d.revenue.some((r) => r.pending)
                      ? ` e ${money(d.revenue.filter((r) => r.pending).reduce((t, r) => t + r.amountCents, 0))} estão a receber`
                      : ''}
                    . As parcelas são baixadas sozinhas quando o pagamento aparece no extrato.
                  </Callout>
                ) : null}
                <DocumentsPanel detail={d} />
                <TrailCard items={d.trail} target={{ dealId: deal.id, clientId: deal.clientId }} people={d.people} />
              </div>

              <div className="cx-grid__col">
                <Panel label="Empresa" count={d.client ? 1 : 0}>
                  {d.client ? (
                    <>
                      <ListRow title={d.client.name} sub={d.people.length ? `${d.people.length} ${d.people.length === 1 ? 'pessoa' : 'pessoas'}` : 'nenhuma pessoa cadastrada'} />
                      <MoreLink onClick={() => navigate(`/comercial/empresas/${d.client!.id}`)}>abrir empresa</MoreLink>
                    </>
                  ) : (
                    <>
                      <p className="cx-note">Sem empresa ligada.</p>
                      <MoreLink onClick={() => setEditing('deal')}>ligar a uma empresa</MoreLink>
                    </>
                  )}
                </Panel>
                {d.people.length > 0 && (
                  <Panel label="Pessoas" count={d.people.length}>
                    {d.people.map((p) => (
                      <ListRow
                        key={p.id}
                        title={p.name}
                        sub={[p.role, p.roleInDeals].filter(Boolean).join(' · ') || undefined}
                        onClick={() => navigate(`/comercial/pessoas/${p.id}`)}
                      />
                    ))}
                  </Panel>
                )}
                <Panel label="Receitas" count={d.revenue.length}>
                  {d.revenue.length === 0 ? (
                    <p className="cx-note">Nenhuma ainda. Ao ganhar, as receitas entram aqui e no extrato.</p>
                  ) : (
                    d.revenue.slice(0, 6).map((r) => (
                      <ListRow
                        key={r.id}
                        title={<span className="tabular">{money(r.amountCents)}</span>}
                        sub={`${fmtDate(r.postedOn)} · ${r.pending ? 'a receber' : 'recebida'}`}
                        right={<Tag tone={r.pending ? undefined : 'good'}>{r.pending ? 'a receber' : 'paga'}</Tag>}
                      />
                    ))
                  )}
                </Panel>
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
      {editing === 'deal' && deal && <EditDealModal deal={deal} onClose={() => setEditing(null)} />}
      {editing === 'contract' && deal && <ContractModal deal={deal} onClose={() => setEditing(null)} />}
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

function statusTag(deal: Deal) {
  if (deal.stage === 'won') return <Tag tone="good">{deal.kind === 'recurring' ? 'Contrato ativo' : 'Ganho'}</Tag>
  if (deal.stage === 'lost') return <Tag>Perdido</Tag>
  if (deal.paused) return <Tag>Geladeira</Tag>
  return <Tag tone="dark">{STAGE_LABEL[deal.stage]}</Tag>
}

function Hero({ detail: d, actions }: { detail: DealDetail; actions: ReactNode }) {
  const deal = d.deal
  const recurring = deal.kind === 'recurring'
  const approved = d.documents.find((doc) => doc.status === 'approved')
  const months = deal.contractMonths
  const meta = [
    d.client?.name ?? 'Sem empresa',
    `aberto em ${fmtDate(deal.openedOn)}`,
    deal.stage === 'won' ? `ganho em ${fmtDate(deal.closedOn)}` : deal.stage === 'lost' ? `perdido em ${fmtDate(deal.closedOn)}` : null,
    `ciclo de ${d.cycleDays} ${d.cycleDays === 1 ? 'dia' : 'dias'}`,
  ].filter(Boolean)
  // Dias em cada etapa, lidos da linha do tempo (a última passagem vale).
  const daysIn = new Map(d.timeline.map((s) => [s.stage, s.days]))
  const current = deal.stage
  const reached = new Set(d.timeline.map((s) => s.stage))
  const finalStage: DealStageV2 = deal.stage === 'lost' ? 'lost' : 'won'

  return (
    <section className="cx-hero">
      <div className="cx-hero__top">
        <div className="cx-hero__id">
          <h1 className="cx-hero__title">
            {deal.title} {statusTag(deal)}
            {recurring && <Tag>Recorrente</Tag>}
          </h1>
          <p className="cx-hero__meta">{meta.join(' · ')}</p>
          {d.alerts.length > 0 && (
            <div className="row row--wrap" style={{ gap: 'var(--sp-1)' }}>
              {d.alerts.map((a) => (
                <Tag key={a} tone={a === 'overdue_step' || a === 'no_next_step' ? 'critical' : 'warning'}>
                  {ALERT_LABEL[a]}
                </Tag>
              ))}
            </div>
          )}
        </div>
        <div className="cx-hero__value">
          <strong className="tabular">
            {deal.valueCents ? money(deal.valueCents) : 'sem valor'}
            {recurring && deal.valueCents ? <span> por mês</span> : null}
          </strong>
          <span>
            {recurring && deal.valueCents && months
              ? `${money(deal.valueCents * months)} no contrato de ${months} meses`
              : approved
                ? `${approved.label.split(':')[0]} aprovado`
                : deal.valueCents
                  ? 'valor informado'
                  : 'informe o valor em "O que foi combinado"'}
          </span>
        </div>
      </div>
      <ol className="cx-steps" aria-label="Etapas do negócio">
        {([...OPEN_STAGES, finalStage] as DealStageV2[]).map((stage) => {
          const isCurrent = stage === current
          const done = reached.has(stage) && !isCurrent
          const label = stage === 'won' ? 'Ganho' : stage === 'lost' ? 'Perdido' : STAGE_LABEL[stage]
          const days = daysIn.get(stage)
          return (
            <li key={stage} className={`cx-step${isCurrent ? ' is-current' : ''}${done ? ' is-done' : ''}${stage === 'lost' ? ' is-lost' : ''}`} aria-current={isCurrent ? 'step' : undefined}>
              <span className="cx-step__label">{label}</span>
              <span className="cx-step__sub tabular">
                {stage === 'won' || stage === 'lost' ? (isCurrent ? fmtDate(deal.closedOn).slice(0, 5) : '') : days != null ? `${days}d` : ''}
              </span>
            </li>
          )
        })}
      </ol>
      <div className="cx-hero__actions">{actions}</div>
    </section>
  )
}

function ContractRows({ deal, detail: d, onEdit }: { deal: Deal; detail: DealDetail; onEdit: () => void }) {
  return (
    <>
      <div className="cx-kvs">
        <KvRow label="Início" value={deal.contractStart ? fmtDate(deal.contractStart) : <span className="muted">não definido</span>} />
        <KvRow
          label="Duração"
          value={deal.contractMonths ? `${deal.contractMonths} meses${deal.autoRenew ? ', renova sozinho' : ''}` : deal.autoRenew ? 'sem prazo, renova sozinho' : 'sem prazo definido'}
        />
        {d.billing?.endsOn && <KvRow label="Termina em" value={fmtDate(d.billing.endsOn)} />}
        <KvRow label="Reajuste" value={deal.adjustmentNote ?? <span className="muted">não combinado</span>} />
      </div>
      <MoreLink onClick={onEdit}>editar contrato</MoreLink>
    </>
  )
}

function NextStepPanel({ deal }: { deal: Deal }) {
  const [step, setStep] = useState(deal.nextStep ?? '')
  const [on, setOn] = useState(deal.nextStepOn ?? '')
  const ids = { step: useId(), on: useId() }
  useEffect(() => {
    setStep(deal.nextStep ?? '')
    setOn(deal.nextStepOn ?? '')
  }, [deal.nextStep, deal.nextStepOn])
  const dirty = step !== (deal.nextStep ?? '') || on !== (deal.nextStepOn ?? '')
  const save = useComercialMutation(() => comercialApi.updateDeal(deal.id, { nextStep: step.trim() || null, nextStepOn: on || null }), { success: 'Próximo passo salvo' })
  return (
    <Panel label="Próximo passo" className={!deal.nextStep ? 'cx-panel--alert' : ''}>
      <div className="cx-step-form">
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
    </Panel>
  )
}

const BILLING_TAG: Record<string, { label: string; tone?: 'good' | 'warning' | 'dark' }> = {
  paid: { label: 'Pago', tone: 'good' },
  pending: { label: 'A receber', tone: 'dark' },
  forecast: { label: 'Prevista' },
  missing: { label: 'Não lançada', tone: 'warning' },
}

function BillingPanel({ detail: d }: { detail: DealDetail }) {
  const b = d.billing
  if (!b) {
    return (
      <Panel label="Cobranças previstas">
        <p className="cx-note">Com o início do contrato e o valor por mês preenchidos, as cobranças aparecem aqui, mês a mês.</p>
      </Panel>
    )
  }
  const paid = b.months.filter((m) => m.status === 'paid').length
  const left = b.months.filter((m) => m.status !== 'paid').length
  return (
    <Panel label="Cobranças previstas" action={<span className="cx-panel__count">{`${paid} de ${b.months.length} pagas`}</span>}>
      {b.months.map((m) => (
        <ListRow
          key={m.period}
          title={periodLong(m.period)}
          sub={m.status === 'missing' ? 'nenhuma receita lançada para este mês' : undefined}
          right={
            <span className="row" style={{ gap: 'var(--sp-3)' }}>
              <span className="tabular">{money(m.amountCents || d.deal.valueCents || 0)}</span>
              <Tag tone={BILLING_TAG[m.status]!.tone}>{BILLING_TAG[m.status]!.label}</Tag>
            </span>
          }
        />
      ))}
      <div className="cx-panel__foot">
        <span>
          {left === 1 ? 'Resta 1 cobrança' : `Restam ${left} cobranças`} · {money(b.toInvoiceCents)} a faturar
        </span>
      </div>
    </Panel>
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

function DocumentsPanel({ detail: d }: { detail: DealDetail }) {
  const proposalActions = useProposalRowActions()
  const navigate = useNavigate()
  const params = new URLSearchParams({ negocio: String(d.deal.id), ...(d.deal.clientId ? { cliente: String(d.deal.clientId) } : {}) })
  return (
    <Panel label="Orçamentos e cotações" action={<MoreLink onClick={() => navigate(`/comercial/orcamentos/novo?${params.toString()}`)}>+ novo orçamento</MoreLink>}>
      {d.documents.length === 0 ? (
        <p className="cx-note">Nenhum documento ainda. Um orçamento criado aqui já nasce ligado a este negócio.</p>
      ) : (
        d.documents.map((doc) => {
          const right = (
            <span className="row" style={{ gap: 'var(--sp-3)' }}>
              <span className="tabular">{money(doc.valueCents)}</span>
              <Tag tone={doc.status === 'approved' ? 'good' : undefined}>{DOC_STATUS_LABEL[doc.status] ?? doc.status}</Tag>
            </span>
          )
          const sub = `${doc.kind === 'proposal' ? 'Orçamento' : 'Cotação'} · criado em ${fmtDate(doc.createdAt.slice(0, 10))}`
          // Orçamento: a linha abre o detalhe e o "⋯" edita no modal (handoff §5.1).
          return doc.kind === 'proposal' ? (
            <UiListRow
              key={`${doc.kind}-${doc.id}`}
              title={doc.label}
              meta={sub}
              value={<span className="tabular">{money(doc.valueCents)}</span>}
              valueMeta={<Tag tone={doc.status === 'approved' ? 'good' : undefined}>{DOC_STATUS_LABEL[doc.status] ?? doc.status}</Tag>}
              actions={proposalActions.itemsFor(doc.id, doc.label)}
              onOpen={() => navigate(`/comercial/orcamentos/${doc.id}`)}
            />
          ) : (
            <ListRow key={`${doc.kind}-${doc.id}`} title={doc.label} sub={sub} right={right} />
          )
        })
      )}
      {proposalActions.modals}
    </Panel>
  )
}

function EditDealModal({ deal, onClose }: { deal: Deal; onClose: () => void }) {
  const [title, setTitle] = useState(deal.title)
  const [clientId, setClientId] = useState<number | null>(deal.clientId)
  const [value, setValue] = useState(deal.valueCents != null ? centsToInput(deal.valueCents) : '')
  const [origin, setOrigin] = useState<DealOrigin | null>(deal.origin)
  const [originNote, setOriginNote] = useState(deal.originNote ?? '')
  const [agreed, setAgreed] = useState(deal.agreedNote ?? '')
  const ids = { title: useId(), client: useId(), value: useId(), origin: useId(), note: useId() }
  const valueCents = value.trim() ? parseMoneyInput(value) : null
  const save = useComercialMutation(
    () =>
      comercialApi.updateDeal(deal.id, {
        title: title.trim(),
        clientId,
        valueCents,
        origin,
        originNote: originNote.trim() || null,
        agreedNote: agreed.trim() || null,
      }),
    { success: 'Negócio salvo', onSuccess: onClose },
  )
  return (
    <Modal
      title="O que foi combinado"
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            icon="check"
            onClick={() => save.mutate(undefined)}
            disabled={!title.trim() || (value.trim() !== '' && valueCents == null)}
            loading={save.isPending}
          >
            Salvar
          </Button>
        </>
      }
    >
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
        </div>
        <div className="field">
          <label className="field__label" htmlFor={ids.note}>
            Detalhe da origem <span className="muted">(quem indicou, qual campanha…)</span>
          </label>
          <TextInput id={ids.note} value={originNote} onChange={setOriginNote} />
        </div>
        <LongTextField label="Prazo, forma de pagamento, observações" value={agreed} onChange={setAgreed} placeholder="O que ficou acertado com o cliente" />
      </div>
    </Modal>
  )
}

function ContractModal({ deal, onClose }: { deal: Deal; onClose: () => void }) {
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
    { success: 'Contrato salvo', onSuccess: onClose },
  )
  return (
    <Modal
      title="Contrato"
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" icon="check" onClick={() => save.mutate(undefined)} loading={save.isPending}>
            Salvar contrato
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: '1 1 160px' }}>
            <label className="field__label" htmlFor={ids.start}>
              Início
            </label>
            <TextInput id={ids.start} value={start} onChange={setStart} type="date" />
          </div>
          <div className="field" style={{ flex: '1 1 140px' }}>
            <label className="field__label" htmlFor={ids.months}>
              Meses <span className="muted">(vazio = sem prazo)</span>
            </label>
            <TextInput id={ids.months} value={months} onChange={setMonths} numeral />
          </div>
        </div>
        <label className="row" style={{ gap: 'var(--sp-2)', cursor: 'pointer', minHeight: 44 }}>
          <input type="checkbox" className="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} />
          <span style={{ fontSize: 'var(--text-sm)' }}>Renova sozinho no fim do prazo</span>
        </label>
        <div className="field">
          <label className="field__label" htmlFor={ids.adj}>
            Reajuste
          </label>
          <TextInput id={ids.adj} value={adjustment} onChange={setAdjustment} placeholder="Ex.: IPCA na renovação" />
        </div>
      </div>
    </Modal>
  )
}
