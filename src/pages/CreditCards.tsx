import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { telemetry } from '../lib/telemetry'
import { useAccounts } from '../lib/store'
import { bps, centsToInput, money, date as fmtDate, parseMoneyInput } from '../lib/format'
import {
  Button,
  Card,
  capUsageState,
  ConfirmDeleteModal,
  EmptyState,
  ListRow,
  LoadError,
  Meter,
  Modal,
  Money,
  Select,
  SkeletonLines,
  Slab,
  useToast,
} from '../components/ui'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '../components/ui/dialog'
import { Input } from '../components/ui/input'
import { PageHeader } from '../components/shell/Shell'
import { useIsMobile } from '../hooks/use-mobile'
import { InvoiceHistoryChart, type InvoiceHistoryPoint } from '../components/charts/InvoiceHistoryChart'
import { todayIso } from '../lib/period'
import { CardStack } from './cards/CardStack'
import { CardCalendar, CardKpis, NextBill } from './cards/CardsOverview'
import { Link } from 'react-router-dom'

export type CardRow = {
  id: number
  name: string
  institution: string | null
  accountId: number | null
  accountName: string | null
  creditLimitCents: number
  availableLimitCents: number
  usedCents: number
  usedBps: number
  closingDay: number
  dueDay: number
  nextClosingOn: string
  nextDueOn: string
  lastMeasuredOn: string | null
  /** 'pluggy' quando ligado ao Meu Pluggy (specs/card-summary-sync); senão medido à mão */
  source: 'pluggy' | 'manual'
  lastSyncedAt: string | null
  syncError: string | null
  balanceCents: number | null
  openBillCents: number | null
  minimumPaymentCents: number | null
  availableUnreported: boolean
  upcoming: Array<{ period: string; postedCents: number; projectedCents: number }>
  charges12mCents: number
  lastBills: Array<{ dueDate: string; totalCents: number; financeChargesCents: number }>
}

/** De onde vem o disponível: banco (com a data da última leitura) ou registro à mão. */
function SourceNote({ card }: { card: CardRow }) {
  const style = { display: 'block', fontSize: 'var(--text-2xs)' } as const
  if (card.source === 'manual') {
    return (
      <span className="muted" style={style}>
        medido à mão{card.lastMeasuredOn ? ` em ${fmtDate(card.lastMeasuredOn)}` : ''}
      </span>
    )
  }
  if (card.syncError) {
    return (
      <span className="neg" style={style} title={card.syncError}>
        Open Finance: falhou na última leitura
      </span>
    )
  }
  return (
    <span className="muted" style={style}>
      Open Finance{card.lastSyncedAt ? ` · lido em ${fmtDate(card.lastSyncedAt.slice(0, 10))}` : ' · ainda não lido'}
      {card.availableUnreported && ' · banco não informa o disponível, vale a última medição'}
    </span>
  )
}

export function CreditCardsPage() {
  const [editing, setEditing] = useState<CardRow | 'new' | null>(null)
  const [snapshotFor, setSnapshotFor] = useState<CardRow | null>(null)
  const [deletingCard, setDeletingCard] = useState<CardRow | null>(null)
  const mobile = useIsMobile()
  // O cartão da frente da pilha é o mesmo da fatura logo abaixo.
  const [selectedId, setSelectedId] = useState<number | null>(null)

  const cards = useQuery({
    queryKey: ['credit-cards'],
    queryFn: () => api.get<{ cards: CardRow[] }>('/credit-cards'),
  })

  const data = cards.data?.cards ?? []
  const frontId = data.some((c) => c.id === selectedId) ? selectedId! : (data[0]?.id ?? null)

  const front = data.find((c) => c.id === frontId) ?? null

  return (
    <>
      <PageHeader title="Cartões" />

      <div className="page ac iv cf">
        <div className="ac-context-row">
          <p className="ac-context">Limite, ciclo de fatura e disponível: a base para cruzar com o que é gasto no crédito</p>
          <div className="pl-context-actions">
            <Button variant="primary" icon="plus" onClick={() => setEditing('new')}>
              Cadastrar cartão
            </Button>
          </div>
        </div>

        {cards.isError ? (
          <Card>
            <LoadError
              title="Falha ao carregar"
              body="Não foi possível carregar os cartões agora. Tente novamente em instantes."
              onRetry={() => cards.refetch()}
              retrying={cards.isFetching}
            />
          </Card>
        ) : !cards.data ? (
          <Card>
            <SkeletonLines lines={3} />
          </Card>
        ) : data.length === 0 ? (
          <Slab accent className="iv-hero">
            <div className="stack" style={{ maxWidth: '62ch' }}>
              <span className="stat__label">Nenhum cartão cadastrado</span>
              <h2 className="display" style={{ fontSize: 'var(--text-xl)' }}>
                Cadastre limite, fechamento e vencimento
              </h2>
              <p style={{ color: 'var(--on-slab-2)', fontSize: 'var(--text-base)' }}>
                Com o ciclo de cada cartão registrado, o app te avisa quando a fatura fecha e vence,
                e vira a base para cruzar gasto no crédito com o limite disponível.
              </p>
              <div className="row" style={{ marginTop: 'var(--sp-2)' }}>
                <Button variant="primary" icon="plus" onClick={() => setEditing('new')}>
                  Cadastrar primeiro cartão
                </Button>
              </div>
            </div>
          </Slab>
        ) : (
          <>
            <CardKpis cards={data} mobile={mobile} />

            <div className="ac-row ac-row--two">
              <Card title="Carteira" subtitle="Toque num cartão para trazê-lo para a frente">
                {frontId !== null && <CardStack cards={data} selectedId={frontId} onSelect={setSelectedId} />}
                {front && <NextBill card={front} />}
              </Card>
              <CardCalendar cards={data} mobile={mobile} />
            </div>

            {frontId !== null && <CardInvoiceCard cards={data} selectedId={frontId} onSelect={setSelectedId} />}

            <Card flush title="Cartões cadastrados" subtitle="Toque num cartão para editar limite, fechamento e vencimento">
              {/* Padrão de edição (handoff §5.1): a linha inteira abre "Editar cartão";
                  o "⋯" tem Editar, Registrar o limite de hoje e Excluir. No celular, "›". */}
              <ul className="list-rows" aria-label="Cartões cadastrados">
                {data.map((card) => (
                  <ListRow
                    key={card.id}
                    as="li"
                    variant={mobile ? 'mobile' : 'web'}
                    title={card.institution ? `${card.name} · ${card.institution}` : card.name}
                    itemName={card.name}
                    meta={
                      <>
                        fecha {fmtDate(card.nextClosingOn)} · vence {fmtDate(card.nextDueOn)}
                        {card.accountName ? ` · ${card.accountName}` : ''}
                        <SourceNote card={card} />
                      </>
                    }
                    value={money(card.availableLimitCents)}
                    valueMeta={
                      <>
                        de {money(card.creditLimitCents)} · {bps(Math.max(0, 10_000 - card.usedBps), 0)} livre
                        {card.openBillCents !== null && <span style={{ display: 'block' }}>fatura aberta {money(card.openBillCents)}</span>}
                      </>
                    }
                    openLabel={`Editar cartão ${card.name}`}
                    onOpen={() => setEditing(card)}
                    actions={
                      mobile
                        ? undefined
                        : [
                            { label: 'Editar cartão', icon: 'pencil', onSelect: () => setEditing(card) },
                            { label: 'Registrar o limite de hoje', icon: 'clock', onSelect: () => setSnapshotFor(card) },
                            { label: 'Excluir', icon: 'trash', danger: true, onSelect: () => setDeletingCard(card) },
                          ]
                    }
                  />
                ))}
              </ul>
            </Card>
          </>
        )}
      </div>

      {editing !== null && (
        <CardModal card={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
      {deletingCard && <DeleteCardConfirm card={deletingCard} onClose={() => setDeletingCard(null)} />}
      {snapshotFor && <SnapshotModal card={snapshotFor} onClose={() => setSnapshotFor(null)} />}
    </>
  )
}

const CARD_DELETE_BODY =
  'Lançamentos que já usam este cartão não são apagados nem perdem o histórico. Isso não pode ser desfeito.'

function useRemoveCard(card: CardRow | null, onDone: () => void) {
  const toast = useToast()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => api.del(`/credit-cards/${card!.id}`),
    onSuccess: () => {
      toast(`${card!.name} removido`)
      queryClient.invalidateQueries()
      onDone()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao excluir', 'error'),
  })
}

/** "Excluir" do "⋯" do cartão: a mesma confirmação do rodapé do CardModal. */
function DeleteCardConfirm({ card, onClose }: { card: CardRow; onClose: () => void }) {
  const remove = useRemoveCard(card, onClose)
  return (
    <ConfirmDeleteModal
      title={`Excluir ${card.name}?`}
      body={CARD_DELETE_BODY}
      confirmLabel="Excluir cartão"
      pending={remove.isPending}
      onCancel={onClose}
      onConfirm={() => remove.mutate()}
    />
  )
}

type InvoiceCycle = { closingOn: string; dueOn: string; amountCents: number; transactionCount: number }

/**
 * Fatura atual + histórico de ciclos fechados, um cartão por vez — item 7
 * do backlog de 07/09/2026. Sem sincronização bancária/Open Finance (este
 * app não tem isso, só importação de CSV): o atraso possível é de
 * IMPORTAÇÃO, não de sincronização ao vivo.
 */
function CardInvoiceCard({
  cards,
  selectedId,
  onSelect,
}: {
  cards: CardRow[]
  selectedId: number
  onSelect: (id: number) => void
}) {
  const selected = cards.find((c) => c.id === selectedId) ?? cards[0] ?? null

  const invoices = useQuery({
    queryKey: ['credit-card-invoices', selected?.id],
    queryFn: () => api.get<{ current: InvoiceCycle; history: InvoiceCycle[] }>(`/credit-cards/${selected!.id}/invoices`),
    enabled: selected !== null,
  })

  const historyPoints: InvoiceHistoryPoint[] = (invoices.data?.history ?? []).map((cycle) => ({
    closingOn: cycle.closingOn,
    amountCents: cycle.amountCents,
    transactionCount: cycle.transactionCount,
  }))

  const current = invoices.data?.current

  return (
    <Card title="Fatura por cartão" subtitle="Soma do que foi ligado a este cartão em Lançamentos, por ciclo de fatura">
      <div className="stack">
        <div className="lc-tabs cf-tabs" role="tablist" aria-label="Cartão da fatura">
          {cards.map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={c.id === selected?.id}
              className="lc-tabs__btn"
              onClick={() => onSelect(c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>
        {invoices.isError ? (
          <LoadError onRetry={() => invoices.refetch()} retrying={invoices.isFetching} />
        ) : !current ? (
          <SkeletonLines lines={2} />
        ) : (
          <>
            <div className="cf-facts">
              <div>
                <span>Fatura atual</span>
                <Money cents={current.amountCents} />
              </div>
              <div>
                <span>Fecha em</span>
                <strong>{fmtDate(current.closingOn)}</strong>
              </div>
              <div>
                <span>Vence em</span>
                <strong>{fmtDate(current.dueOn)}</strong>
              </div>
              <div>
                <span>Lançamentos</span>
                <strong>{current.transactionCount}</strong>
              </div>
            </div>
            {current.transactionCount === 0 && (
              <div className="cf-empty">
                <strong>Nenhum lançamento ligado a este cartão no ciclo atual</strong>
                <span>
                  O ciclo fecha em {fmtDate(current.closingOn)}. Ligue compras no crédito a este cartão em Lançamentos.
                </span>
                <Link to="/lancamentos" className="btn btn--ghost btn--sm">
                  Abrir Lançamentos
                </Link>
              </div>
            )}
            {historyPoints.length > 0 && <InvoiceHistoryChart points={historyPoints} surface="paper" />}
          </>
        )}
      </div>
    </Card>
  )
}

function CardModal({ card, onClose }: { card: CardRow | null; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const accounts = useAccounts()
  const [name, setName] = useState(card?.name ?? '')
  const [institution, setInstitution] = useState(card?.institution ?? '')
  const [accountId, setAccountId] = useState<number | null>(card?.accountId ?? null)
  const [creditLimit, setCreditLimit] = useState(centsToInput(card?.creditLimitCents ?? null))
  const [closingDay, setClosingDay] = useState(card ? String(card.closingDay) : '1')
  const [dueDay, setDueDay] = useState(card ? String(card.dueDay) : '10')

  const nameFieldId = useId()
  const linkedAccountFieldId = useId()
  const institutionFieldId = useId()
  const creditLimitFieldId = useId()
  const closingDayFieldId = useId()
  const dueDayFieldId = useId()

  const save = useMutation({
    mutationFn: () => {
      const creditLimitCents = parseMoneyInput(creditLimit)
      if (creditLimitCents === null) throw new Error('informe o limite')
      const body = {
        name: name.trim(),
        institution: institution.trim() || null,
        accountId,
        creditLimitCents: Math.abs(creditLimitCents),
        closingDay: Math.min(31, Math.max(1, Math.round(Number(closingDay)) || 1)),
        dueDay: Math.min(31, Math.max(1, Math.round(Number(dueDay)) || 10)),
      }
      return card ? api.patch(`/credit-cards/${card.id}`, body) : api.post('/credit-cards', body)
    },
    onSuccess: () => {
      if (!card) telemetry.action('credit-cards', 'card_created')
      toast(card ? 'Cartão atualizado' : 'Cartão cadastrado')
      queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  const remove = useRemoveCard(card, onClose)

  return (
    <Modal
      title={card ? 'Editar cartão' : 'Novo cartão'}
      subtitle={card ? [card.name, card.institution, `fecha dia ${card.closingDay}, vence dia ${card.dueDay}`].filter(Boolean).join(' · ') : undefined}
      onClose={onClose}
      primary={{ label: 'Salvar', onClick: () => save.mutate(), loading: save.isPending, disabled: !name.trim() }}
      deleteAction={
        card
          ? {
              label: 'Excluir cartão',
              confirmTitle: `Excluir ${card.name}?`,
              confirmBody: CARD_DELETE_BODY,
              confirmLabel: 'Excluir cartão',
              pending: remove.isPending,
              onConfirm: () => remove.mutate(),
            }
          : undefined
      }
    >
      <div className="stack">
        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: 1, minWidth: 200 }}>
            <label className="field__label" htmlFor={nameFieldId}>Nome do cartão</label>
            <Input id={nameFieldId} value={name} onChange={(e) => setName(e.target.value)} placeholder="ex. Nubank Ultravioleta" />
          </div>
          <div className="field" style={{ minWidth: 190 }}>
            <label className="field__label" htmlFor={linkedAccountFieldId}>Conta vinculada</label>
            <Select
              id={linkedAccountFieldId}
              value={accountId}
              placeholder="Nenhuma"
              options={(accounts.data?.accounts ?? []).map((a) => ({ value: a.id, label: a.name }))}
              onChange={setAccountId}
            />
          </div>
        </div>

        <div className="field">
          <label className="field__label" htmlFor={institutionFieldId}>Instituição</label>
          <Input id={institutionFieldId} value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="opcional" />
        </div>

        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: 1, minWidth: 150 }}>
            <label className="field__label" htmlFor={creditLimitFieldId}>Limite total (R$)</label>
            <Input
              id={creditLimitFieldId}
              value={creditLimit}
              onChange={(e) => setCreditLimit(e.target.value)}
              placeholder="0,00"
              className="text-right tabular-nums"
            />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 120 }}>
            <label className="field__label" htmlFor={closingDayFieldId}>Dia de fechamento</label>
            <Input
              id={closingDayFieldId}
              value={closingDay}
              onChange={(e) => setClosingDay(e.target.value)}
              placeholder="ex. 25"
              className="text-right tabular-nums"
            />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 120 }}>
            <label className="field__label" htmlFor={dueDayFieldId}>Dia de vencimento</label>
            <Input
              id={dueDayFieldId}
              value={dueDay}
              onChange={(e) => setDueDay(e.target.value)}
              placeholder="ex. 5"
              className="text-right tabular-nums"
            />
          </div>
        </div>
      </div>
    </Modal>
  )
}

function SnapshotModal({ card, onClose }: { card: CardRow; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [asOf, setAsOf] = useState(() => todayIso())
  const [available, setAvailable] = useState(centsToInput(card.availableLimitCents))

  const asOfFieldId = useId()
  const availableFieldId = useId()

  const save = useMutation({
    mutationFn: () => {
      const availableLimitCents = parseMoneyInput(available)
      if (availableLimitCents === null) throw new Error('informe o limite disponível')
      return api.post(`/credit-cards/${card.id}/snapshot`, {
        asOf,
        availableLimitCents: Math.abs(availableLimitCents),
      })
    },
    onSuccess: () => {
      toast('Limite disponível registrado')
      queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  const usedPreview = Math.max(0, card.creditLimitCents - (parseMoneyInput(available) ?? card.availableLimitCents))
  const usedBpsPreview =
    card.creditLimitCents > 0 ? Math.round((usedPreview / card.creditLimitCents) * 10_000) : 0

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[560px]">
        <DialogTitle>{`Limite disponível de ${card.name}`}</DialogTitle>
        <div className="stack">
          <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
            <div className="field" style={{ flex: 1, minWidth: 150 }}>
              <label className="field__label" htmlFor={asOfFieldId}>Data</label>
              <Input id={asOfFieldId} value={asOf} onChange={(e) => setAsOf(e.target.value)} type="date" />
            </div>
            <div className="field" style={{ flex: 1, minWidth: 150 }}>
              <label className="field__label" htmlFor={availableFieldId}>Limite disponível (R$)</label>
              <Input
                id={availableFieldId}
                value={available}
                onChange={(e) => setAvailable(e.target.value)}
                placeholder="0,00"
                className="text-right tabular-nums"
              />
              <span className="field__hint">De um limite total de {money(card.creditLimitCents)}.</span>
            </div>
          </div>
          <div className="row row--between">
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--on-slab-2)' }}>
              {(usedBpsPreview / 100).toFixed(0)}% usado · {money(usedPreview)} de {money(card.creditLimitCents)}
            </span>
          </div>
          <Meter label="Uso do limite do cartão" usedBps={usedBpsPreview} state={capUsageState(usedBpsPreview)} />
        </div>
        <DialogFooter>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" icon="check" onClick={() => save.mutate()} disabled={save.isPending} loading={save.isPending}>
            Registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
