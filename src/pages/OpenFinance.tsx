import { useId, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAccounts } from '../lib/store'
import { date as fmtDate, money } from '../lib/format'
import { Button, Card, ConfirmDeleteModal, EmptyState, LoadError, Icon, SkeletonList, ListRow, Modal, Pill, Select, TextInput, useToast } from '../components/ui'
import { useIsMobile } from '../hooks/use-mobile'

type Connection = {
  id: number
  accountId: number
  accountName: string
  providerItemId: string
  providerAccountLabel: string
  syncFrom: string
  lastSyncedAt: string | null
  lastSyncCount: number | null
  lastError: string | null
}

type PendingBatch = { id: number; accountId: number; filename: string; rowCount: number }

type Discovered = {
  providerAccountId: string
  label: string
  kind: 'checking' | 'credit_card'
  linkedAccountId: number | null
  /** cartão do app ligado a esta conta de cartão (specs/card-summary-sync) */
  linkedCreditCardId: number | null
}

type SyncResult = {
  /** lote que ficou para revisão, se algo ficou */
  batchId: number | null
  /** quantos ficaram para revisão */
  staged: number
  /** quantos entraram direto (decisions/0039) */
  autoImported: number
  /** parcelas de dívida/previsão baixadas sozinhas */
  linked: number
  alreadyKnown: number
  pendingSkipped: number
}

type SyncAllResult = {
  results: Array<{ connectionId: number; ok: boolean; autoImported?: number; inReview?: number; linked?: number; error?: string }>
}

/** "12 entraram direto, 2 para revisar, 1 parcela baixada" — ou "Nada novo". */
function syncSummary(autoImported: number, inReview: number, linked: number): string {
  if (autoImported === 0 && inReview === 0) return 'Nada novo desde a última sincronização'
  const parts = [
    autoImported > 0 ? `${autoImported} ${autoImported === 1 ? 'entrou direto' : 'entraram direto'}` : null,
    inReview > 0 ? `${inReview} para revisar` : null,
    linked > 0 ? `${linked} ${linked === 1 ? 'parcela baixada' : 'parcelas baixadas'}` : null,
  ].filter(Boolean)
  return parts.join(', ')
}

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/** "hoje, 08:12", "ontem, 21:40" ou "12/12, 09:03" (lista do celular). */
function syncWhen(iso: string): { text: string; recent: boolean } {
  const at = new Date(iso)
  const time = at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (at.toDateString() === today.toDateString()) return { text: `hoje, ${time}`, recent: true }
  if (at.toDateString() === yesterday.toDateString()) return { text: `ontem, ${time}`, recent: true }
  return { text: `${at.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}, ${time}`, recent: false }
}

/** "Inter", "Inter e Nubank", "Inter, Nubank e PicPay". */
const joinNames = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`)

/** Selo da última sincronização no celular: verde se foi hoje ou ontem, vermelho com erro. */
function SyncPill({ iso, error }: { iso: string | null; error: boolean }) {
  if (!iso) return <Pill tone={error ? 'critical' : 'neutral'}>nunca</Pill>
  const when = syncWhen(iso)
  return <Pill tone={error ? 'critical' : when.recent ? 'good' : 'neutral'}>{when.text}</Pill>
}

/**
 * Open Finance via Meu Pluggy (decisions/0038). Sincronizar só monta um lote
 * na fila de revisão de Importar; o ledger muda quando você confirma lá,
 * exatamente como num CSV.
 */
export function OpenFinanceCard() {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [connecting, setConnecting] = useState(false)
  const [removing, setRemoving] = useState<Connection | null>(null)
  const [syncingId, setSyncingId] = useState<number | null>(null)
  /** celular: a linha abre os detalhes, com Sincronizar e Desconectar */
  const [detailId, setDetailId] = useState<number | null>(null)
  const mobile = useIsMobile()
  const navigate = useNavigate()

  const data = useQuery({
    queryKey: ['bank-connections'],
    queryFn: () => api.get<{ connections: Connection[]; pendingBatches: PendingBatch[] }>('/bank-connections'),
  })

  const sync = useMutation({
    mutationFn: (id: number) => api.post<SyncResult>(`/bank-connections/${id}/sync`),
    onMutate: (id) => setSyncingId(id),
    onSettled: () => {
      setSyncingId(null)
      queryClient.invalidateQueries({ queryKey: ['bank-connections'] })
      queryClient.invalidateQueries({ queryKey: ['imports'] })
    },
    onSuccess: (result) => {
      toast(syncSummary(result.autoImported, result.staged, result.linked))
      // O que entrou direto já está no ledger: tudo que lê lançamentos muda.
      if (result.autoImported > 0) queryClient.invalidateQueries()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao sincronizar', 'error'),
  })

  const syncAll = useMutation({
    mutationFn: () => api.post<SyncAllResult>('/bank-connections/sync-all'),
    onSettled: () => queryClient.invalidateQueries(),
    onSuccess: ({ results }) => {
      const sum = (key: 'autoImported' | 'inReview' | 'linked') => results.reduce((total, r) => total + (r[key] ?? 0), 0)
      const failed = results.filter((r) => !r.ok).length
      toast(
        `${syncSummary(sum('autoImported'), sum('inReview'), sum('linked'))}${failed > 0 ? ` · ${failed} ${failed === 1 ? 'conta falhou' : 'contas falharam'}` : ''}`,
        failed > 0 ? 'error' : undefined,
      )
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao sincronizar', 'error'),
  })

  const remove = useMutation({
    mutationFn: (id: number) => api.del(`/bank-connections/${id}`),
    onSuccess: () => {
      setRemoving(null)
      setDetailId(null)
      toast('Conta desconectada; ela volta a receber só CSV')
      queryClient.invalidateQueries({ queryKey: ['bank-connections'] })
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao desconectar', 'error'),
  })

  const connections = data.data?.connections ?? []
  const pending = data.data?.pendingBatches ?? []
  const detail = connections.find((c) => c.id === detailId) ?? null

  return (
    <Card
      span={12}
      flush
      title="Open Finance"
      subtitle="Pelo Meu Pluggy, sincronizado todo dia. O que não tem dúvida entra direto; duplicados, parecidos com lançamentos manuais e quitações esperam a sua revisão em Importar."
      actions={
        <div className="row row--wrap" style={{ gap: 'var(--sp-2)' }}>
          {connections.length > 1 && (
            <Button icon="refresh" onClick={() => syncAll.mutate()} loading={syncAll.isPending} disabled={sync.isPending}>
              Sincronizar todas
            </Button>
          )}
          <Button icon="plus" onClick={() => setConnecting(true)}>
            Conectar conta
          </Button>
        </div>
      }
    >
      {pending.length > 0 && (
        <section className="of-queue" aria-label="Fila de revisão">
          <header className="of-queue__head">
            <strong>
              {pending.reduce((sum, b) => sum + b.rowCount, 0)}{' '}
              {pending.reduce((sum, b) => sum + b.rowCount, 0) === 1 ? 'lançamento para revisar' : 'lançamentos para revisar'}
            </strong>
            <Link to="/importar" className="of-queue__all">
              Revisar tudo
            </Link>
          </header>
          {mobile ? (
            <ul className="list-rows of-review" aria-label="Lotes esperando revisão">
              {pending.map((batch) => {
                // "Open Finance · {conta} · {dd/mm} a {dd/mm}": a conta é o título e o
                // período vai para a meta, para o corte da linha nunca comer as datas.
                const name = batch.filename.replace(/^Open Finance · /, '')
                const cut = name.lastIndexOf(' · ')
                const account = cut > 0 ? name.slice(0, cut) : name
                const period = cut > 0 ? name.slice(cut + 3) : null
                return (
                  <ListRow
                    key={batch.id}
                    as="li"
                    variant="mobile"
                    title={account}
                    meta={period ?? 'esperando revisão'}
                    value={<span className="of-review__count">{batch.rowCount}</span>}
                    openLabel={`Revisar ${batch.rowCount} ${batch.rowCount === 1 ? 'lançamento' : 'lançamentos'} de ${batch.filename}`}
                    onOpen={() => navigate(`/importar?lote=${batch.id}`)}
                  />
                )
              })}
            </ul>
          ) : (
            <ul className="of-queue__rows">
              {pending.map((batch) => (
                <li key={batch.id}>
                  <Pill tone="warning">{batch.rowCount} esperando</Pill>
                  <span className="of-queue__name">{batch.filename.replace(/^Open Finance · /, '')}</span>
                  <Link to={`/importar?lote=${batch.id}`} className="of-queue__link" aria-label={`Revisar ${batch.filename}`}>
                    Revisar
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Etapa 12 › Open Finance · reconectar: o banco pediu um novo consentimento e a sincronização parou. */}
      {connections.some((c) => c.lastError) && (
        <div className="of-stopped" role="alert">
          <Icon name="alert" size={16} strokeWidth={2.2} />
          <span className="of-stopped__text">
            <strong>
              {joinNames(connections.filter((c) => c.lastError).map((c) => c.accountName))}{' '}
              {connections.filter((c) => c.lastError).length === 1 ? 'parou de sincronizar' : 'pararam de sincronizar'}
            </strong>
            <span>Reconecte no Meu Pluggy e toque em Sincronizar. Os lançamentos que já entraram continuam aqui; nada se perde.</span>
          </span>
        </div>
      )}
      {connections.length > 0 && <p className="ac-eyebrow of-eyebrow">Contas conectadas</p>}
      {data.isError ? (
        <LoadError title="Falha ao carregar" body="Não foi possível carregar as conexões agora. Tente novamente em instantes." onRetry={() => data.refetch()} retrying={data.isFetching} />
      ) : !data.data ? (
        <SkeletonList rows={3} label="Carregando conexões" />
      ) : connections.length === 0 ? (
        <EmptyState
          icon="bank"
          title="Nenhuma conta conectada"
          body="Conecte seus bancos no Meu Pluggy, ligue a aplicação no painel da Pluggy e cole aqui o ID de cada conexão."
        />
      ) : mobile ? (
        <ul className="list-rows" aria-label="Contas conectadas">
          {connections.map((c) => (
            <ListRow
              key={c.id}
              as="li"
              variant="mobile"
              title={c.accountName}
              meta={c.lastError ? <span className="neg">{c.lastError}</span> : c.providerAccountLabel}
              value={<SyncPill iso={c.lastSyncedAt} error={Boolean(c.lastError)} />}
              valueMeta={c.lastSyncedAt ? `${c.lastSyncCount ?? 0} ${c.lastSyncCount === 1 ? 'novo' : 'novos'}` : undefined}
              openLabel={`Abrir a conexão de ${c.accountName}`}
              onOpen={() => setDetailId(c.id)}
            />
          ))}
        </ul>
      ) : (
        <div className="table-wrap">
          <table className="table table--stack-mobile">
            <thead>
              <tr>
                <th scope="col">Conta no app</th>
                <th scope="col">Conta no banco</th>
                <th scope="col">Lê desde</th>
                <th scope="col">Última sincronização</th>
                <th scope="col" style={{ width: 150 }} />
              </tr>
            </thead>
            <tbody>
              {connections.map((c) => (
                <tr key={c.id} className={c.lastError ? 'of-row--error' : undefined}>
                  <td data-label="Conta no app">
                    <strong>{c.accountName}</strong>
                  </td>
                  <td data-label="Conta no banco" className="muted">
                    {c.providerAccountLabel}
                  </td>
                  <td data-label="Lê desde" className="tabular">
                    {fmtDate(c.syncFrom)}
                  </td>
                  <td data-label="Última sincronização">
                    {c.lastSyncedAt ? (
                      <span>
                        {dateTime(c.lastSyncedAt)}
                        <span className="muted">
                          {' '}
                          · {c.lastSyncCount ?? 0} {c.lastSyncCount === 1 ? 'novo' : 'novos'}
                        </span>
                      </span>
                    ) : (
                      <span className="muted">nunca</span>
                    )}
                    {c.lastError && (
                      <span className="neg" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>
                        {c.lastError}
                      </span>
                    )}
                  </td>
                  <td data-label="__trail">
                    <span className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                      <Button
                        variant={c.lastError ? 'primary' : 'ghost'}
                        size="sm"
                        icon="refresh"
                        onClick={() => sync.mutate(c.id)}
                        disabled={sync.isPending || syncAll.isPending}
                        loading={syncingId === c.id}
                      >
                        Sincronizar
                      </Button>
                      <Button variant="quiet" size="sm" icon="trash" title="Desconectar" onClick={() => setRemoving(c)} />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <CardConnections />

      {connecting && <ConnectModal onClose={() => setConnecting(false)} />}
      {detail && (
        <Modal
          title={detail.accountName}
          subtitle={detail.providerAccountLabel}
          onClose={() => setDetailId(null)}
          cancelLabel="Fechar"
          primary={{
            label: 'Sincronizar',
            onClick: () => sync.mutate(detail.id),
            loading: syncingId === detail.id,
            disabled: sync.isPending || syncAll.isPending,
          }}
          deleteAction={{
            label: 'Desconectar',
            confirmTitle: `Desconectar ${detail.providerAccountLabel}?`,
            confirmBody: `${detail.accountName} para de sincronizar e volta a receber só CSV. Os lançamentos que já entraram ficam no ledger, e a conexão no Meu Pluggy não é apagada.`,
            confirmLabel: 'Desconectar',
            onConfirm: () => remove.mutate(detail.id),
            pending: remove.isPending,
          }}
        >
          <div className="kv">
            <span className="kv__k">Lê desde</span>
            <span className="kv__v">{fmtDate(detail.syncFrom)}</span>
            <span className="kv__k">Última sincronização</span>
            <span className="kv__v">{detail.lastSyncedAt ? dateTime(detail.lastSyncedAt) : 'nunca'}</span>
            {detail.lastSyncedAt && (
              <>
                <span className="kv__k">Novos na última</span>
                <span className="kv__v">{detail.lastSyncCount ?? 0}</span>
              </>
            )}
          </div>
          {detail.lastError && (
            <p className="neg" style={{ fontSize: 'var(--text-sm)' }}>
              {detail.lastError}
            </p>
          )}
        </Modal>
      )}
      {removing && (
        <ConfirmDeleteModal
          title={`Desconectar ${removing.providerAccountLabel}?`}
          body={`${removing.accountName} para de sincronizar e volta a receber só CSV. Os lançamentos que já entraram ficam no ledger, e a conexão no Meu Pluggy não é apagada.`}
          confirmLabel="Desconectar"
          pending={remove.isPending}
          onCancel={() => setRemoving(null)}
          onConfirm={() => remove.mutate(removing.id)}
        />
      )}
    </Card>
  )
}

function ConnectModal({ onClose }: { onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const accounts = useAccounts()
  const itemFieldId = useId()
  const [itemId, setItemId] = useState('')
  const [found, setFound] = useState<Discovered[] | null>(null)
  const [choice, setChoice] = useState<Record<string, number | null>>({})

  const appAccounts = (accounts.data?.accounts ?? []).filter((a) => a.kind !== 'investment')
  const cards = useQuery({ queryKey: ['credit-cards'], queryFn: () => api.get<{ cards: Array<{ id: number; name: string }> }>('/credit-cards') })
  const [cardChoice, setCardChoice] = useState<Record<string, number | null>>({})
  const cardName = (id: number) => cards.data?.cards.find((c) => c.id === id)?.name ?? `cartão ${id}`
  const linkCard = useMutation({
    mutationFn: (input: { providerAccountId: string; creditCardId: number }) =>
      api.post('/card-connections', { providerItemId: itemId.trim(), ...input }),
    onSuccess: (_result, input) => {
      toast(`Ligado ao cartão ${cardName(input.creditCardId)}; sincronize para trazer o resumo`)
      setFound((prev) =>
        prev?.map((f) => (f.providerAccountId === input.providerAccountId ? { ...f, linkedCreditCardId: input.creditCardId } : f)) ?? null,
      )
      queryClient.invalidateQueries({ queryKey: ['card-connections'] })
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao ligar o cartão', 'error'),
  })
  const nameOf = (id: number) => accounts.data?.accounts.find((a) => a.id === id)?.name ?? `conta ${id}`

  const discover = useMutation({
    mutationFn: () =>
      api.get<{ accounts: Discovered[] }>('/bank-connections/discover', { itemId: itemId.trim() }),
    onSuccess: (result) => setFound(result.accounts),
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao buscar', 'error'),
  })

  const link = useMutation({
    mutationFn: (input: { providerAccountId: string; accountId: number }) =>
      api.post('/bank-connections', { providerItemId: itemId.trim(), ...input }),
    onSuccess: (_result, input) => {
      toast(`Ligada a ${nameOf(input.accountId)}`)
      setFound((prev) =>
        prev?.map((f) => (f.providerAccountId === input.providerAccountId ? { ...f, linkedAccountId: input.accountId } : f)) ??
        null,
      )
      queryClient.invalidateQueries({ queryKey: ['bank-connections'] })
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao ligar', 'error'),
  })

  const validId = /^[0-9a-f-]{36}$/i.test(itemId.trim())

  return (
    <Modal
      title="Conectar conta do Meu Pluggy"
      onClose={onClose}
      footer={
        <>
          <span />
          <Button variant="quiet" onClick={onClose}>
            Fechar
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="field">
          <label className="field__label" htmlFor={itemFieldId}>
            ID da conexão
          </label>
          <div className="row" style={{ gap: 'var(--sp-2)' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <TextInput
                id={itemFieldId}
                value={itemId}
                onChange={(v) => {
                  setItemId(v)
                  setFound(null)
                }}
                placeholder="00000000-0000-0000-0000-000000000000"
              />
            </div>
            <Button onClick={() => discover.mutate()} disabled={!validId} loading={discover.isPending} icon="search">
              Buscar contas
            </Button>
          </div>
          <p className="field__hint">Fica no painel da Pluggy, na aplicação de demonstração: um ID por banco conectado.</p>
        </div>

        {found && found.length === 0 && <p className="muted">Essa conexão não tem contas.</p>}

        {found?.map((f) => (
          <div key={f.providerAccountId} className="row row--between row--wrap" style={{ gap: 'var(--sp-2) var(--sp-3)' }}>
            <span style={{ minWidth: 0 }}>
              <strong style={{ fontSize: 'var(--text-sm)' }}>{f.label}</strong>
            </span>
            {f.kind === 'credit_card' ? (
              f.linkedCreditCardId !== null ? (
                <span className="badge badge--good">
                  <Icon name="check" size={11} strokeWidth={2.4} />
                  ligado ao cartão {cardName(f.linkedCreditCardId)}
                </span>
              ) : (
                <span className="row" style={{ gap: 'var(--sp-2)' }}>
                  <div style={{ minWidth: 160 }}>
                    <Select
                      value={cardChoice[f.providerAccountId] ?? null}
                      placeholder="Cartão do app"
                      options={(cards.data?.cards ?? []).map((c) => ({ value: c.id, label: c.name }))}
                      onChange={(creditCardId) => setCardChoice((prev) => ({ ...prev, [f.providerAccountId]: creditCardId }))}
                    />
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!cardChoice[f.providerAccountId]}
                    loading={linkCard.isPending && linkCard.variables?.providerAccountId === f.providerAccountId}
                    onClick={() => linkCard.mutate({ providerAccountId: f.providerAccountId, creditCardId: cardChoice[f.providerAccountId]! })}
                  >
                    Ligar
                  </Button>
                </span>
              )
            ) : f.linkedAccountId !== null ? (
              <span className="badge badge--good">
                <Icon name="check" size={11} strokeWidth={2.4} />
                ligada a {nameOf(f.linkedAccountId)}
              </span>
            ) : (
              <span className="row" style={{ gap: 'var(--sp-2)' }}>
                <div style={{ minWidth: 160 }}>
                  <Select
                    value={choice[f.providerAccountId] ?? null}
                    placeholder="Conta do app"
                    options={appAccounts.map((a) => ({ value: a.id, label: a.name }))}
                    onChange={(accountId) => setChoice((prev) => ({ ...prev, [f.providerAccountId]: accountId }))}
                  />
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!choice[f.providerAccountId]}
                  loading={link.isPending && link.variables?.providerAccountId === f.providerAccountId}
                  onClick={() => link.mutate({ providerAccountId: f.providerAccountId, accountId: choice[f.providerAccountId]! })}
                >
                  Ligar
                </Button>
              </span>
            )}
          </div>
        ))}
      </div>
    </Modal>
  )
}

type CardConnection = {
  id: number
  creditCardId: number
  cardName: string
  providerAccountLabel: string
  balanceCents: number | null
  availableCents: number | null
  lastSyncedAt: string | null
  lastError: string | null
  /** conta do app que recebe as compras (decisions/0048); nula = só o resumo */
  purchasesAccountId: number | null
}

/**
 * Cartões ligados ao Meu Pluggy (specs/card-summary-sync, decisions/0044):
 * o resumo (limite, saldo, faturas e parcelas) e, quando ligado, as compras
 * como lançamentos de uma conta "Cartão <nome>" (decisions/0048).
 */
function CardConnections() {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [removing, setRemoving] = useState<CardConnection | null>(null)
  const [detailId, setDetailId] = useState<number | null>(null)
  const mobile = useIsMobile()
  const data = useQuery({ queryKey: ['card-connections'], queryFn: () => api.get<{ connections: CardConnection[] }>('/card-connections') })
  const sync = useMutation({
    mutationFn: (id: number) => api.post<{ bills: number; months: number }>(`/card-connections/${id}/sync`),
    onSuccess: (r) => {
      toast(`Resumo do cartão atualizado: ${r.bills} faturas, ${r.months} meses`)
      queryClient.invalidateQueries({ queryKey: ['card-connections'] })
      queryClient.invalidateQueries({ queryKey: ['credit-cards'] })
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao sincronizar o cartão', 'error'),
  })
  const importPurchases = useMutation({
    mutationFn: (id: number) =>
      api.post<{ sync: { autoImported: number; staged: number } }>(`/card-connections/${id}/purchases`),
    onSuccess: (r) => {
      toast(`Compras do cartão importadas: ${r.sync.autoImported} lançamentos${r.sync.staged ? `, ${r.sync.staged} para revisar` : ''}`)
      queryClient.invalidateQueries()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao importar as compras', 'error'),
  })
  const remove = useMutation({
    mutationFn: (id: number) => api.del(`/card-connections/${id}`),
    onSuccess: () => {
      setRemoving(null)
      setDetailId(null)
      toast('Cartão desconectado; ele volta a ser medido à mão')
      queryClient.invalidateQueries({ queryKey: ['card-connections'] })
      queryClient.invalidateQueries({ queryKey: ['credit-cards'] })
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao desconectar', 'error'),
  })
  const rows = data.data?.connections ?? []
  const detail = rows.find((c) => c.id === detailId) ?? null
  if (rows.length === 0) return null
  return (
    <div className="stack stack--tight" style={{ padding: 'var(--sp-2) 0 0' }}>
      <p className="ac-eyebrow of-eyebrow">Cartões (só o resumo)</p>
      <p className="muted" style={{ padding: '0 var(--sp-6)', fontSize: 'var(--text-xs)', margin: 0 }}>
        O resumo traz limite, faturas e parcelas. Com as compras importadas, cada compra vira um lançamento da conta do cartão
        (fora dos saldos) e o pagamento da fatura continua como transferência, então o gasto conta uma vez só.
      </p>
      {mobile ? (
        <ul className="list-rows" aria-label="Cartões conectados">
          {rows.map((c) => (
            <ListRow
              key={c.id}
              as="li"
              variant="mobile"
              title={c.cardName}
              meta={c.lastError ? <span className="neg">{c.lastError}</span> : c.providerAccountLabel}
              value={c.balanceCents === null ? '-' : money(c.balanceCents)}
              valueMeta={<SyncPill iso={c.lastSyncedAt} error={Boolean(c.lastError)} />}
              openLabel={`Abrir a conexão do cartão ${c.cardName}`}
              onOpen={() => setDetailId(c.id)}
            />
          ))}
        </ul>
      ) : (
      <div className="table-wrap">
        <table className="table table--stack-mobile">
          <thead>
            <tr>
              <th scope="col">Cartão no app</th>
              <th scope="col">Cartão no banco</th>
              <th scope="col" className="table__num">Saldo da fatura</th>
              <th scope="col">Compras</th>
              <th scope="col">Última sincronização</th>
              <th scope="col" style={{ width: 150 }} />
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id}>
                <td data-label="Cartão no app">
                  <strong>{c.cardName}</strong>
                </td>
                <td data-label="Cartão no banco" className="muted">
                  {c.providerAccountLabel}
                </td>
                <td data-label="Saldo da fatura" className="table__num">
                  {c.balanceCents === null ? '-' : money(c.balanceCents)}
                </td>
                <td data-label="Compras">
                  {c.purchasesAccountId !== null ? (
                    <span className="pos">importadas</span>
                  ) : (
                    <Button
                      size="sm"
                      variant="quiet"
                      icon="download"
                      onClick={() => importPurchases.mutate(c.id)}
                      loading={importPurchases.isPending && importPurchases.variables === c.id}
                    >
                      Importar compras
                    </Button>
                  )}
                </td>
                <td data-label="Última sincronização">
                  {c.lastSyncedAt ? dateTime(c.lastSyncedAt) : <span className="muted">nunca</span>}
                  {c.lastError && (
                    <span className="neg" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>
                      {c.lastError}
                    </span>
                  )}
                </td>
                <td data-label="__trail">
                  <span className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                    <Button size="sm" icon="refresh" onClick={() => sync.mutate(c.id)} loading={sync.isPending && sync.variables === c.id}>
                      Sincronizar
                    </Button>
                    <Button variant="quiet" size="sm" icon="trash" title="Desconectar" onClick={() => setRemoving(c)} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
      {detail && (
        <Modal
          title={detail.cardName}
          subtitle={detail.providerAccountLabel}
          onClose={() => setDetailId(null)}
          cancelLabel="Fechar"
          primary={{
            label: 'Sincronizar',
            onClick: () => sync.mutate(detail.id),
            loading: sync.isPending && sync.variables === detail.id,
          }}
          deleteAction={{
            label: 'Desconectar',
            confirmTitle: `Desconectar ${detail.providerAccountLabel}?`,
            confirmBody: `${detail.cardName} para de sincronizar e volta a ser medido à mão. O resumo guardado é apagado${
              detail.purchasesAccountId !== null ? ' e as compras param de ser importadas (as que já entraram ficam)' : ''
            }; a conexão no Meu Pluggy não.`,
            confirmLabel: 'Desconectar',
            onConfirm: () => remove.mutate(detail.id),
            pending: remove.isPending,
          }}
        >
          <div className="kv">
            <span className="kv__k">Saldo da fatura</span>
            <span className="kv__v">{detail.balanceCents === null ? '-' : money(detail.balanceCents)}</span>
            <span className="kv__k">Última sincronização</span>
            <span className="kv__v">{detail.lastSyncedAt ? dateTime(detail.lastSyncedAt) : 'nunca'}</span>
            <span className="kv__k">Compras</span>
            <span className="kv__v">{detail.purchasesAccountId !== null ? 'importadas' : 'só o resumo'}</span>
          </div>
          {detail.lastError && (
            <p className="neg" style={{ fontSize: 'var(--text-sm)' }}>
              {detail.lastError}
            </p>
          )}
          {detail.purchasesAccountId === null && (
            <Button
              icon="download"
              onClick={() => importPurchases.mutate(detail.id)}
              loading={importPurchases.isPending && importPurchases.variables === detail.id}
            >
              Importar compras
            </Button>
          )}
        </Modal>
      )}
      {removing && (
        <ConfirmDeleteModal
          title={`Desconectar ${removing.providerAccountLabel}?`}
          body={`${removing.cardName} para de sincronizar e volta a ser medido à mão. O resumo guardado é apagado${
            removing.purchasesAccountId !== null ? ' e as compras param de ser importadas (as que já entraram ficam)' : ''
          }; a conexão no Meu Pluggy não.`}
          confirmLabel="Desconectar"
          pending={remove.isPending}
          onCancel={() => setRemoving(null)}
          onConfirm={() => remove.mutate(removing.id)}
        />
      )}
    </div>
  )
}
