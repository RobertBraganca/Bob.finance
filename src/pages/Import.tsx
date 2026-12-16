import { useId, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { api, fileToBase64 } from '../lib/api'
import { telemetry } from '../lib/telemetry'
import { useAccounts } from '../lib/store'
import { date as fmtDate, money } from '../lib/format'
import {
  Button,
  Card,
  CategorySelect,
  ConfirmDeleteModal,
  EmptyState,
  Icon,
  LoadError,
  Modal,
  Pill,
  Segmented,
  Select,
  SkeletonLines,
  useToast,
} from '../components/ui'
import { PageHeader } from '../components/shell/Shell'

type Detection = {
  filename: string
  profileId: number | null
  profileName: string | null
  score: number
  matched: string[]
  missing: string[]
  headers: string[]
  delimiter: string
  detectedEncoding: string
  encodingMismatch: boolean
  headerRow: number
  suggestedSkipRows: number
  suggestedAccountId: number | null
}

type StagedRow = {
  id: number
  rowIndex: number
  postedOn: string | null
  description: string
  amountCents: number | null
  rawCategory: string | null
  duplicateOf: 'none' | 'in_batch' | 'in_ledger'
  duplicateTxnId: number | null
  possibleManualMatchId: number | null
  replaceManualMatch: boolean
  manualMatchDescription: string | null
  manualMatchPostedOn: string | null
  suggestedCategoryId: number | null
  suggestionSource: string
  suggestionDetail: string | null
  categoryId: number | null
  include: boolean
  parseError: string | null
  rawLine: string | null
  /** parcela pendente que esta linha paga (só quando há exatamente uma candidata) */
  pendingMatchId: number | null
  pendingMatchCount: number
  pendingMatchLabel: string | null
  /** sugestão de quitação: só quita se o usuário marcar `settlePayoff` */
  possiblePayoffDebtId: number | null
  possiblePayoffDebtName: string | null
  settlePayoff: boolean
}

type BatchView = {
  batch: { id: number; filename: string; profileName: string | null; accountId: number; status: string }
  rows: StagedRow[]
  summary: { total: number; includable: number; duplicates: number; errors: number; uncategorized: number }
}

type QueueItem = {
  key: string
  filename: string
  base64: string
  detection: Detection | null
  profileId: number | null
  accountId: number | null
  error: string | null
}

export function ImportPage() {
  const toast = useToast()
  const queryClient = useQueryClient()
  const accounts = useAccounts()
  const inputRef = useRef<HTMLInputElement>(null)

  const [queue, setQueue] = useState<QueueItem[]>([])
  const [dragging, setDragging] = useState(false)
  // `?lote=ID` abre a revisão de um lote direto: é para onde a sincronização
  // de Open Finance (Contas e bancos) manda depois de criar o lote.
  const [searchParams, setSearchParams] = useSearchParams()
  const [activeBatchId, setActiveBatchIdState] = useState<number | null>(() => {
    const fromUrl = Number(searchParams.get('lote'))
    return Number.isInteger(fromUrl) && fromUrl > 0 ? fromUrl : null
  })
  const setActiveBatchId = (id: number | null) => {
    setActiveBatchIdState(id)
    if (id === null && searchParams.has('lote')) {
      const next = new URLSearchParams(searchParams)
      next.delete('lote')
      setSearchParams(next, { replace: true })
    }
  }
  const queueFieldIdBase = useId()

  const profiles = useQuery({
    queryKey: ['profiles'],
    queryFn: () => api.get<{ profiles: Array<{ id: number; name: string; institution: string }> }>('/profiles'),
  })

  const batches = useQuery({
    queryKey: ['imports'],
    queryFn: () =>
      api.get<{
        batches: Array<{
          id: number
          filename: string
          status: string
          rowCount: number
          duplicateCount: number
          errorCount: number
          committedCount: number
          createdAt: string
          accountId: number
          profileName: string | null
        }>
      }>('/imports'),
  })

  async function addFiles(files: FileList | File[]) {
    const incoming = Array.from(files).filter((file) => /\.(csv|txt)$/i.test(file.name))
    if (incoming.length === 0) {
      toast('Selecione arquivos .csv', 'error')
      return
    }

    for (const file of incoming) {
      const key = `${file.name}-${file.size}-${queue.length}-${file.lastModified}`
      try {
        const base64 = await fileToBase64(file)
        const detection = await api.post<Detection>('/imports/detect', {
          filename: file.name,
          contentBase64: base64,
        })
        setQueue((current) => [
          ...current,
          {
            key,
            filename: file.name,
            base64,
            detection,
            profileId: detection.profileId,
            accountId: detection.suggestedAccountId,
            error: null,
          },
        ])
      } catch (error) {
        setQueue((current) => [
          ...current,
          {
            key,
            filename: file.name,
            base64: '',
            detection: null,
            profileId: null,
            accountId: null,
            error: error instanceof Error ? error.message : 'falha ao ler o arquivo',
          },
        ])
      }
    }
  }

  const stage = useMutation({
    mutationFn: async (item: QueueItem) => {
      if (!item.profileId || !item.accountId) throw new Error('escolha o banco e a conta')
      return api.post<{ batchId: number; parsedCount: number; duplicateCount: number; errorCount: number; ignoredCount: number }>(
        '/imports/stage',
        {
          filename: item.filename,
          contentBase64: item.base64,
          profileId: item.profileId,
          accountId: item.accountId,
        },
      )
    },
    onSuccess: (result, item) => {
      setQueue((current) => current.filter((q) => q.key !== item.key))
      setActiveBatchId(result.batchId)
      queryClient.invalidateQueries({ queryKey: ['imports'] })
      toast(
        `${item.filename}: ${result.parsedCount} linhas lidas, ${result.duplicateCount} duplicatas, ${result.ignoredCount} ignoradas`,
      )
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao processar', 'error'),
  })

  const accountOptions = (accounts.data?.accounts ?? []).map((account) => ({
    value: account.id,
    label: `${account.name} · ${account.institution}`,
  }))
  const profileOptions = (profiles.data?.profiles ?? []).map((profile) => ({
    value: profile.id,
    label: profile.name,
  }))

  const accountNames = new Map((accounts.data?.accounts ?? []).map((account) => [account.id, account.name]))
  const history = batches.data?.batches ?? []
  const awaitingReview = history.filter((batch) => batch.status === 'staged').length

  return (
    <>
      <PageHeader title="Importar extratos" />

      <div className="page ac">
        <div className="ac-context-row">
          <p className="ac-context">Lê o extrato, marca o que já existe e só grava depois da sua revisão.</p>
          <span className="grow" />
          <Button icon="refresh" onClick={() => batches.refetch()} loading={batches.isFetching}>
            Atualizar
          </Button>
        </div>

        {/* Linha 1 do Figma: Enviar extratos (8) e Como funciona (4). */}
        <div className="im-send">
          <Card title="Enviar extratos" subtitle="Pode mandar vários arquivos e de bancos diferentes de uma vez.">
            <div
              className="im-drop"
              data-over={dragging}
              onDragOver={(event) => {
                event.preventDefault()
                setDragging(true)
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault()
                setDragging(false)
                void addFiles(event.dataTransfer.files)
              }}
            >
              <span className="im-drop__icon" aria-hidden="true">
                <Icon name="upload" size={20} />
              </span>
              <strong>Arraste os arquivos CSV para cá</strong>
              <p>ou escolha no computador. Nada é gravado antes da revisão.</p>
              <Button variant="primary" onClick={() => inputRef.current?.click()}>
                Escolher arquivos
              </Button>
              <input
                ref={inputRef}
                type="file"
                accept=".csv,text/csv"
                multiple
                className="sr-only"
                tabIndex={-1}
                onChange={(event) => {
                  if (event.target.files) void addFiles(event.target.files)
                  event.target.value = ''
                }}
              />
            </div>

            {queue.length > 0 && (
              <div className="im-queue" aria-label="Arquivos lidos">
                {queue.map((item) => {
                  const profileFieldId = `${queueFieldIdBase}-${item.key}-profile`
                  const accountFieldId = `${queueFieldIdBase}-${item.key}-account`
                  return (
                    <div key={item.key} className="im-queue__item">
                      <div className="im-queue__head">
                        <span className="row">
                          <Icon name="file" size={15} />
                          <strong>{item.filename}</strong>
                        </span>
                        {item.detection && (
                          <Pill tone={item.detection.profileId ? 'good' : 'warning'} icon={item.detection.profileId ? 'check' : 'alert'}>
                            {item.detection.profileId
                              ? `${item.detection.profileName} · ${Math.round(item.detection.score * 100)}% do cabeçalho`
                              : 'Banco não reconhecido'}
                          </Pill>
                        )}
                      </div>

                      {item.error ? (
                        <p className="field__error">{item.error}</p>
                      ) : (
                        <>
                          <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
                            <div className="field" style={{ minWidth: 220, flex: 1 }}>
                              <label className="field__label" htmlFor={profileFieldId}>
                                Perfil do banco
                              </label>
                              <Select
                                id={profileFieldId}
                                value={item.profileId}
                                placeholder="Escolha o banco"
                                options={profileOptions}
                                onChange={(value) =>
                                  setQueue((current) => current.map((q) => (q.key === item.key ? { ...q, profileId: value } : q)))
                                }
                              />
                            </div>
                            <div className="field" style={{ minWidth: 220, flex: 1 }}>
                              <label className="field__label" htmlFor={accountFieldId}>
                                Conta de destino
                              </label>
                              <Select
                                id={accountFieldId}
                                value={item.accountId}
                                placeholder="Escolha a conta"
                                options={accountOptions}
                                onChange={(value) =>
                                  setQueue((current) => current.map((q) => (q.key === item.key ? { ...q, accountId: value } : q)))
                                }
                              />
                            </div>
                          </div>

                          {item.detection?.encodingMismatch && (
                            <p className="field__hint">
                              O arquivo parece estar em {item.detection.detectedEncoding}, diferente do que o perfil declara. A leitura usa o
                              perfil; se acentos saírem errados, ajuste a codificação em Contas e bancos.
                            </p>
                          )}

                          {item.detection && !item.detection.profileId && (
                            <p className="field__hint">Cabeçalho lido: {item.detection.headers.join(' · ') || '(vazio)'}</p>
                          )}

                          {item.detection && item.detection.suggestedSkipRows > 0 && (
                            <p className="field__hint">
                              O cabeçalho está na linha {item.detection.headerRow + 1}, as {item.detection.suggestedSkipRows} linhas de
                              preâmbulo antes dele são puladas pelo perfil.
                            </p>
                          )}

                          <div className="row">
                            <Button
                              variant="primary"
                              size="sm"
                              icon="check"
                              disabled={!item.profileId || !item.accountId || stage.isPending}
                              onClick={() => stage.mutate(item)}
                            >
                              Processar e revisar
                            </Button>
                            <Button variant="quiet" size="sm" onClick={() => setQueue((current) => current.filter((q) => q.key !== item.key))}>
                              Remover
                            </Button>
                          </div>
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </Card>

          <Card title="Como funciona">
            <ol className="im-steps">
              {[
                ['Reconhece o banco', 'Compara o cabeçalho do arquivo com o formato de cada banco cadastrado.'],
                ['Padroniza', 'Datas, valores e sinais (débito/crédito) no mesmo formato.'],
                ['Marca repetidos', 'Conta + data + valor + descrição. O que já existe não entra de novo.'],
                ['Você revisa', 'Ajusta TAGs na tabela e escolhe o que gravar.'],
              ].map(([title, body], index) => (
                <li key={title}>
                  <span className="im-steps__n">{index + 1}</span>
                  <span>
                    <strong>{title}</strong>
                    {body}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        {/* Importações anteriores: tabela no web, lista no celular. */}
        <Card
          flush
          className="im-history"
          title="Importações anteriores"
          subtitle={
            history.length > 0
              ? `últimos ${history.length} envios${awaitingReview ? ` · ${awaitingReview} ${awaitingReview === 1 ? 'aguardando revisão' : 'aguardando revisão'}` : ''}`
              : undefined
          }
        >
          {batches.isError ? (
            <LoadError onRetry={() => batches.refetch()} retrying={batches.isFetching} />
          ) : batches.isLoading ? (
            <div style={{ padding: 'var(--sp-5)' }}>
              <SkeletonLines lines={4} />
            </div>
          ) : history.length === 0 ? (
            <EmptyState icon="clock" title="Nenhuma importação ainda" body="Os extratos enviados aparecem aqui, com o que entrou e o que ficou de fora." />
          ) : (
            <div role="table" aria-label="Importações anteriores" style={{ marginTop: 'var(--sp-4)' }}>
              <div role="row" className="im-tr im-tr--head">
                <span role="columnheader">Origem</span>
                <span role="columnheader">Status</span>
                <span role="columnheader" className="im-num">
                  Linhas
                </span>
                <span role="columnheader" className="im-num">
                  Repetidas
                </span>
                <span role="columnheader" className="im-num">
                  Erros
                </span>
                <span role="columnheader" className="im-num">
                  Gravadas
                </span>
                <span role="columnheader">
                  <span className="sr-only">Ação</span>
                </span>
              </div>
              {history.map((batch) => {
                const staged = batch.status === 'staged'
                const described = describeBatch(batch.filename)
                const title = described?.title ?? batch.filename
                const origin =
                  described?.meta ??
                  [batch.profileName ?? accountNames.get(batch.accountId) ?? null, `enviado em ${fmtDate(batch.createdAt.slice(0, 10))}`]
                    .filter(Boolean)
                    .join(' · ')
                return (
                  <div key={batch.id} role="row" className="im-tr" data-staged={staged || undefined}>
                    <span role="cell" className="im-origin">
                      <span className="im-origin__icon" aria-hidden="true">
                        <Icon name="bank" size={16} />
                      </span>
                      <span className="im-origin__text">
                        {staged ? (
                          <button type="button" className="list-row__hit im-origin__title" onClick={() => setActiveBatchId(batch.id)}>
                            <span className="truncate" style={{ display: 'block' }}>
                              {title}
                            </span>
                          </button>
                        ) : (
                          <span className="im-origin__title truncate">{title}</span>
                        )}
                        <span className="im-origin__meta truncate">
                          {origin}
                          <span className="im-mobile-meta">
                            {' · '}
                            {staged ? 'aguardando revisão' : `${batch.committedCount} de ${batch.rowCount} gravadas`}
                          </span>
                        </span>
                      </span>
                    </span>
                    <span role="cell" className="im-status">
                      <BatchStatus status={batch.status} />
                    </span>
                    <span role="cell" className="im-num">
                      {batch.rowCount}
                    </span>
                    <span role="cell" className="im-num">
                      {batch.duplicateCount}
                    </span>
                    <span role="cell" className="im-num">
                      {batch.errorCount}
                    </span>
                    <span role="cell" className="im-num im-num--strong">
                      {batch.committedCount}
                    </span>
                    <span role="cell" className="im-action lc-above">
                      {staged ? (
                        <Button size="sm" variant="primary" onClick={() => setActiveBatchId(batch.id)}>
                          Revisar
                        </Button>
                      ) : batch.status === 'committed' ? (
                        <RevertButton batchId={batch.id} filename={batch.filename} />
                      ) : null}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      </div>

      {activeBatchId !== null && <ReviewModal batchId={activeBatchId} onClose={() => setActiveBatchId(null)} />}
    </>
  )
}

/**
 * Lote do Open Finance: o nome vem como "Open Finance · Nubank PF · conta
 * corrente · final 1198 · 11/12 a 11/12 · entrada direta" (montado na
 * sincronização). Separa a conta (título) do período (metadado), como no
 * Figma. Arquivo CSV comum fica com o nome do arquivo.
 */
function describeBatch(filename: string): { title: string; meta: string } | null {
  const match = /^Open Finance · (.+?) · (\d{2}\/\d{2}) a (\d{2}\/\d{2})(?: · .*)?$/.exec(filename)
  if (!match) return null
  const [, account, from, to] = match
  return {
    title: account!.replace(' · final ', ' final '),
    meta: `Open Finance · movimentos de ${from === to ? from : `${from} a ${to}`}`,
  }
}

function BatchStatus({ status }: { status: string }) {
  if (status === 'committed') return <Pill tone="good">Importado</Pill>
  if (status === 'staged') return <Pill tone="warning">Aguardando revisão</Pill>
  return <Pill>Descartado</Pill>
}

function RevertButton({ batchId, filename }: { batchId: number; filename: string }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const revert = useMutation({
    mutationFn: () => api.post<{ removed: number }>(`/imports/${batchId}/revert`),
    onSuccess: (result) => {
      toast(`${result.removed} lançamentos removidos do ledger`)
      queryClient.invalidateQueries()
      setConfirming(false)
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao desfazer', 'error'),
  })
  return (
    <>
      <Button variant="quiet" size="sm" disabled={revert.isPending} onClick={() => setConfirming(true)} title={`Desfazer a importação de ${filename}`}>
        Desfazer
      </Button>
      {confirming && (
        <ConfirmDeleteModal
          title="Desfazer esta importação?"
          body="Os lançamentos que este lote gravou no ledger serão removidos. Isso não pode ser desfeito."
          confirmLabel="Desfazer importação"
          pending={revert.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={() => revert.mutate()}
        />
      )}
    </>
  )
}

/* ------------------------------------------------------------------ *
 * Review screen — the gate between a parsed file and the ledger.
 * ------------------------------------------------------------------ */
function ReviewModal({ batchId, onClose }: { batchId: number; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState<'all' | 'problems' | 'uncategorized'>('all')

  const batch = useQuery({
    queryKey: ['imports', batchId],
    queryFn: () => api.get<BatchView>(`/imports/${batchId}`),
  })

  const patch = useMutation({
    mutationFn: (
      patches: Array<{
        id: number
        categoryId?: number | null
        include?: boolean
        replaceManualMatch?: boolean
        settlePayoff?: boolean
      }>,
    ) => api.patch<BatchView>(`/imports/${batchId}/rows`, { patches }),
    onSuccess: (data) => queryClient.setQueryData(['imports', batchId], data),
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  const commit = useMutation({
    mutationFn: () =>
      api.post<{ committed: number; skipped: number; linked?: number; paidOff?: number }>(`/imports/${batchId}/commit`),
    onSuccess: (result) => {
      telemetry.action('import', 'csv_committed', { committed: result.committed, skipped: result.skipped })
      const extras = [
        result.linked ? `${result.linked} ${result.linked === 1 ? 'parcela baixada' : 'parcelas baixadas'}` : null,
        result.paidOff ? `${result.paidOff} ${result.paidOff === 1 ? 'dívida quitada' : 'dívidas quitadas'}` : null,
      ].filter(Boolean)
      toast(`${result.committed} lançamentos gravados, ${result.skipped} ignorados${extras.length ? ` · ${extras.join(' · ')}` : ''}`)
      queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao gravar', 'error'),
  })

  const discard = useMutation({
    mutationFn: () => api.post(`/imports/${batchId}/discard`),
    onSuccess: () => {
      toast('Lote descartado')
      queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao descartar', 'error'),
  })

  const rows = batch.data?.rows ?? []
  const visible = useMemo(() => {
    if (filter === 'problems') return rows.filter((r) => r.parseError !== null || r.duplicateOf !== 'none')
    if (filter === 'uncategorized') return rows.filter((r) => r.categoryId === null && r.parseError === null)
    return rows
  }, [rows, filter])

  const summary = batch.data?.summary
  const includable = summary?.includable ?? 0

  return (
    <Modal
      wide
      title="Revisar importação"
      subtitle={batch.data ? `${batch.data.batch.filename}${batch.data.batch.profileName ? ` · ${batch.data.batch.profileName}` : ''}` : undefined}
      onClose={onClose}
      primary={{
        label: `Gravar ${includable} ${includable === 1 ? 'lançamento' : 'lançamentos'}`,
        onClick: () => commit.mutate(),
        loading: commit.isPending,
        // Lote já gravado ou descartado (aberto por ?lote=) não grava de novo.
        disabled: includable === 0 || (batch.data !== undefined && batch.data.batch.status !== 'staged'),
      }}
      deleteAction={{
        label: 'Descartar lote',
        confirmTitle: 'Descartar este lote de importação?',
        confirmBody: 'As linhas revisadas nesta tela são perdidas. Nada foi gravado no ledger ainda.',
        confirmLabel: 'Descartar lote',
        onConfirm: () => discard.mutate(),
        pending: discard.isPending,
      }}
    >
      {batch.isError ? (
        <LoadError onRetry={() => batch.refetch()} retrying={batch.isFetching} />
      ) : !batch.data || !summary ? (
        <SkeletonLines lines={5} />
      ) : (
        <>
          <div className="im-review-stats">
            <div className="im-review-stat">
              <span>Linhas lidas</span>
              <strong>{summary.total}</strong>
            </div>
            <div className="im-review-stat">
              <span>Vão entrar</span>
              <strong>{summary.includable}</strong>
            </div>
            <div className="im-review-stat">
              <span>Repetidas</span>
              <strong>{summary.duplicates}</strong>
            </div>
            <div className="im-review-stat">
              <span>Sem TAG</span>
              <strong>{summary.uncategorized}</strong>
            </div>
          </div>

          <div className="im-review-bar">
            <Segmented
              ariaLabel="Filtrar linhas"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `Todas · ${rows.length}` },
                { value: 'problems', label: `Atenção · ${summary.duplicates + summary.errors}` },
                { value: 'uncategorized', label: `Sem TAG · ${summary.uncategorized}` },
              ]}
            />
            <div className="row">
              <Button
                size="sm"
                onClick={() => patch.mutate(visible.filter((r) => r.parseError === null).map((r) => ({ id: r.id, include: true })))}
              >
                Marcar visíveis
              </Button>
              <Button
                size="sm"
                onClick={() => patch.mutate(rows.filter((r) => r.duplicateOf !== 'none').map((r) => ({ id: r.id, include: false })))}
              >
                Desmarcar repetidas
              </Button>
            </div>
          </div>

          <div className="table-wrap im-review-table">
            <table className="table table--stack-mobile">
              <thead>
                <tr>
                  <th scope="col" style={{ width: 40 }}>
                    <span className="sr-only">Incluir</span>
                  </th>
                  <th scope="col" style={{ width: 96 }}>
                    Data
                  </th>
                  <th scope="col">Descrição</th>
                  <th scope="col" className="table__num" style={{ width: 116 }}>
                    Valor
                  </th>
                  <th scope="col" style={{ width: 210 }}>
                    TAG
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={row.id}
                    className={row.parseError ? 'table__row--error' : row.duplicateOf !== 'none' ? 'table__row--dup' : undefined}
                  >
                    <td data-label="__lead">
                      <input
                        type="checkbox"
                        className="checkbox"
                        checked={row.include}
                        disabled={row.parseError !== null}
                        onChange={(event) => patch.mutate([{ id: row.id, include: event.target.checked }])}
                        aria-label={`Incluir linha ${row.rowIndex}`}
                      />
                    </td>
                    <td className="tabular" data-label="Data">
                      {row.postedOn ? fmtDate(row.postedOn) : '-'}
                    </td>
                    <td style={{ maxWidth: 300 }} data-label="Descrição">
                      <div className="truncate" title={row.description}>
                        {row.description || <span className="muted">(vazio)</span>}
                      </div>
                      {row.parseError && (
                        <div className="field__error">
                          linha {row.rowIndex}: {row.parseError}
                        </div>
                      )}
                      {row.duplicateOf !== 'none' && (
                        <div className="field__hint">{row.duplicateOf === 'in_ledger' ? 'já existe no ledger' : 'repetida dentro deste arquivo'}</div>
                      )}
                      {row.possibleManualMatchId !== null && (
                        <div className="field__hint" style={{ color: 'var(--status-warning)' }}>
                          <label className="row" style={{ gap: 'var(--sp-1)', alignItems: 'center' }}>
                            <input
                              type="checkbox"
                              className="checkbox"
                              checked={row.replaceManualMatch}
                              onChange={(event) => patch.mutate([{ id: row.id, replaceManualMatch: event.target.checked }])}
                            />
                            <span>
                              possível mesmo evento de "{row.manualMatchDescription}"
                              {row.manualMatchPostedOn ? `, ${fmtDate(row.manualMatchPostedOn)}` : ''}; marcar pra substituir o lançamento
                              manual
                            </span>
                          </label>
                        </div>
                      )}
                      {/* Parcela e quitação (decisions/0039): com uma parcela
                          candidata só, a ligação é automática ao gravar; com
                          mais de uma, ou numa quitação, quem decide é você. */}
                      {row.pendingMatchCount === 1 && row.pendingMatchLabel && (
                        <div className="field__hint" style={{ color: 'var(--delta-up)' }}>
                          ao gravar, baixa a parcela "{row.pendingMatchLabel}"
                        </div>
                      )}
                      {row.pendingMatchCount > 1 && (
                        <div className="field__hint" style={{ color: 'var(--status-warning)' }}>
                          pode pagar {row.pendingMatchCount} parcelas pendentes de mesmo valor; depois de gravar, escolha qual em Pendências e
                          sugestões, no Painel
                        </div>
                      )}
                      {row.possiblePayoffDebtId !== null && (
                        <div className="field__hint" style={{ color: 'var(--status-warning)' }}>
                          <label className="row" style={{ gap: 'var(--sp-1)', alignItems: 'center' }}>
                            <input
                              type="checkbox"
                              className="checkbox"
                              checked={row.settlePayoff}
                              onChange={(event) => patch.mutate([{ id: row.id, settlePayoff: event.target.checked }])}
                            />
                            <span>o valor é o saldo devedor de "{row.possiblePayoffDebtName}"; marcar para registrar como quitação</span>
                          </label>
                        </div>
                      )}
                      {row.suggestionDetail && row.categoryId === row.suggestedCategoryId && (
                        <div className="field__hint">{row.suggestionDetail}</div>
                      )}
                    </td>
                    <td className={`table__num ${row.amountCents !== null && row.amountCents < 0 ? 'neg' : 'pos'}`} data-label="Valor">
                      {row.amountCents === null ? '-' : money(row.amountCents)}
                    </td>
                    <td data-label="TAG">
                      <CategorySelect
                        bare
                        value={row.categoryId}
                        direction={row.amountCents === null ? undefined : row.amountCents < 0 ? 'out' : 'in'}
                        onChange={(value) => patch.mutate([{ id: row.id, categoryId: value }])}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="im-review-note">
            Linhas com erro de leitura nunca são gravadas, mas ficam visíveis aqui para você ver exatamente o que o banco exportou fora do
            padrão.
          </p>
        </>
      )}
    </Modal>
  )
}
