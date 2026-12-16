import { useEffect, useId, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { telemetry } from '../lib/telemetry'
import { forwardBoundsFor, useAccounts, useCategoryIndex, useRange } from '../lib/store'
import { centsToInput, date as fmtDate, money, parseMoneyInput } from '../lib/format'
import {
  ActionMenu,
  Button,
  Card,
  CategorySelect,
  ConfirmDeleteModal,
  EmptyState,
  FilterSelect,
  Icon,
  LoadError,
  Modal,
  Money,
  PendingEditScopeModal,
  PendingScopeModal,
  Pill,
  Segmented,
  Select,
  TextInput,
  useToast,
  type PendingDeleteScope,
} from '../components/ui'
import { PageHeader, RangeFilter } from '../components/shell/Shell'
import { TransactionForm, type TransactionFormValue } from '../components/forms/TransactionForm'
import { todayIso } from '../lib/period'
import { categorizeMessage, useSaveAsRulePref, type CategorizeResult } from '../lib/autoRule'
import { useIsMobile } from '../hooks/use-mobile'
import {
  LedgerDayList,
  LedgerSummary,
  LedgerSummaryMobile,
  LedgerTable,
  LedgerTabs,
  PROVENANCE,
  type LedgerRow,
} from './transactions/LedgerParts'

/**
 * Substitui os antigos checkboxes "Entradas e saídas / Só entradas / Só
 * saídas". `null` é "Todas Transações" — mesma convenção de `value: null`
 * = sem filtro já usada pelo `FilterSelect` de conta (`RangeFilter`,
 * `Shell.tsx`), não um quarto valor de string à parte.
 */
type DirectionFilter = 'in' | 'out' | 'transfer'

type Row = LedgerRow

type InstallmentRow = {
  id: number
  description: string
  direction: 'in' | 'out'
  installmentAmountCents: number
  installmentCount: number
  installmentsRealized: number
  totalCents: number
  paidCents: number
  remainingCents: number
  finished: boolean
  categoryId: number | null
  categoryName: string | null
  accountId: number | null
  accountName: string | null
  dueDay: number
  startPeriod: string
  active: boolean
}

type ListResponse = {
  rows: Row[]
  total: number
  /** Quantos dos `total` ainda são pendentes (previsão, não extrato). */
  pendingCount?: number
  inflowCents: number
  outflowCents: number
  pendingInflowCents: number
  pendingOutflowCents: number
  limit: number
  offset: number
}

/**
 * `;` como delimitador (não `,`) porque o Excel em pt-BR já espera vírgula
 * como separador decimal — um CSV com `,` como delimitador e valor
 * monetário formatado (`R$ 1.234,56`) quebraria em colunas erradas.
 */
function csvField(value: string): string {
  // Uma descrição de lançamento vem de banco/CSV importado ou digitação
  // manual — nunca confiável o bastante para começar com =/+/-/@ sem
  // neutralizar. Excel/LibreOffice/Sheets tratam uma célula assim como
  // fórmula ao abrir o arquivo (CSV/formula injection); um apóstrofo na
  // frente força texto literal sem mudar o valor visível.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[";\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

function transactionsToCsv(rows: Row[]): string {
  const header = ['Data', 'Descrição', 'TAG', 'Conta', 'Direção', 'Valor', 'Origem', 'Pendente']
  const lines = rows.map((row) =>
    [
      fmtDate(row.postedOn),
      row.description,
      row.categoryName ?? row.rawCategory ?? '',
      row.accountName ?? '',
      row.direction === 'in' ? 'Entrada' : row.direction === 'out' ? 'Saída' : 'Transferência',
      money(row.amountCents),
      PROVENANCE[row.categorizedBy] ?? row.categorizedBy,
      row.pending ? 'Sim' : 'Não',
    ]
      .map(csvField)
      .join(';'),
  )
  // BOM no início: sem ele o Excel abre acento/"R$" como texto corrompido
  // ao detectar a codificação errada de um CSV puro UTF-8.
  return '﻿' + [header.join(';'), ...lines].join('\r\n')
}

function downloadCsv(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function TransactionsPage() {
  const toast = useToast()
  const queryClient = useQueryClient()
  const range = useRange()
  const accounts = useAccounts()
  const [params, setParams] = useSearchParams()

  /**
   * Parcelamentos era uma página própria (item 6 do backlog de
   * 07/09/2026); virou aba aqui na revisão de sidebar seguinte, mesmo
   * padrão de consolidação já usado em Categorias ("Visão por gasto") —
   * uma view leve o bastante para não justificar rota própria.
   */
  const [tab, setTab] = useState<'ledger' | 'installments'>('ledger')

  const [search, setSearch] = useState('')
  // A busca vai ao servidor 250ms depois da última tecla, não a cada letra
  // (revisão de 07/10/2026; mesmo atraso da busca de Orçamentos). O campo
  // continua mostrando o texto na hora.
  const [debouncedSearch, setDebouncedSearch] = useState('')
  useEffect(() => {
    const handle = window.setTimeout(() => setDebouncedSearch(search.trim()), 250)
    return () => window.clearTimeout(handle)
  }, [search])
  const [onlyUncategorized, setOnlyUncategorized] = useState(params.get('uncategorized') === '1')
  /** `?revisar=1`: só as entradas automáticas ainda não conferidas, de qualquer data (vem do Painel). */
  const [onlyNeedsReview, setOnlyNeedsReview] = useState(params.get('revisar') === '1')
  const [direction, setDirection] = useState<DirectionFilter | null>(null)
  const [parentCategoryId, setParentCategoryId] = useState<number | null>(() => {
    const raw = params.get('parentCategoryId')
    return raw ? Number(raw) : null
  })
  /**
   * `?grupo=<id|none>`: o "N transações" de um card do Orçamento
   * (decisions/0042). O nome vem junto (`grupoNome`) só para o selo do
   * filtro; quem decide o que entra é o servidor.
   */
  const [budgetGroup, setBudgetGroup] = useState<string | null>(() => params.get('grupo'))
  const budgetGroupName = params.get('grupoNome')
  /** Item 4 do backlog de 07/09/2026: filtro de categoria "de verdade" (escolhe, não só limpa) -- independente do badge de `parentCategoryId` acima, que continua vindo só de navegação por URL. */
  const [categoryId, setCategoryId] = useState<number | null>(null)
  const [sort, setSort] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc')
  const [includeHidden, setIncludeHidden] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [bulkOpen, setBulkOpen] = useState(false)
  const [editing, setEditing] = useState<Row | null>(null)
  const [page, setPage] = useState(0)

  const PAGE_SIZE = 100

  useEffect(() => {
    if (onlyUncategorized) params.set('uncategorized', '1')
    else params.delete('uncategorized')
    if (parentCategoryId !== null) params.set('parentCategoryId', String(parentCategoryId))
    else params.delete('parentCategoryId')
    if (onlyNeedsReview) params.set('revisar', '1')
    else params.delete('revisar')
    if (budgetGroup === null) {
      params.delete('grupo')
      params.delete('grupoNome')
    }
    setParams(params, { replace: true })
  }, [onlyUncategorized, parentCategoryId, onlyNeedsReview, budgetGroup])

  const { byId: categoriesById } = useCategoryIndex()
  const parentCategoryName = parentCategoryId !== null ? categoriesById.get(parentCategoryId)?.path ?? null : null

  // Every backward-looking preset (mtd/3m/6m/12m/ytd/max) caps `to` at
  // "now" — correct for confirmed history, but a pending forecast dated
  // later this month (or a recurring one materialized into next month)
  // fell outside every preset no matter which was picked, so it silently
  // never showed up in the list at all. `forwardBoundsFor`'s `to` is
  // always >= the backward one, so widening only ever reveals pending
  // rows further out — a manually-picked custom range is left exactly as
  // the user set it, same precedent as the dashboard's pending cards.
  const to = range.preset === 'custom' ? range.to : forwardBoundsFor(range.preset, range.anchor).to

  const query = useQuery({
    queryKey: [
      'transactions',
      range.from,
      to,
      range.accountId,
      debouncedSearch,
      onlyUncategorized,
      direction,
      parentCategoryId,
      categoryId,
      sort,
      includeHidden,
      onlyNeedsReview,
      budgetGroup,
      page,
    ],
    queryFn: () =>
      api.get<ListResponse>('/transactions', {
        // Conferir entradas automáticas não depende do período do topo: uma
        // sincronização pode trazer dias do mês anterior.
        from: onlyNeedsReview ? undefined : range.from,
        to: onlyNeedsReview ? undefined : to,
        accountId: range.accountId,
        search: debouncedSearch || undefined,
        uncategorized: onlyUncategorized ? true : undefined,
        needsReview: onlyNeedsReview ? true : undefined,
        budgetGroup: budgetGroup ?? undefined,
        direction: direction === 'transfer' ? undefined : direction,
        categoryKind: direction === 'transfer' ? 'transfer' : undefined,
        parentCategoryId: parentCategoryId ?? undefined,
        categoryId: categoryId ?? undefined,
        sort,
        includeHidden: includeHidden ? true : undefined,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      }),
    enabled: range.ready,
    placeholderData: (previous) => previous,
  })

  const [installmentStatus, setInstallmentStatus] = useState<'ongoing' | 'finished'>('ongoing')
  const [installmentIncludeInactive, setInstallmentIncludeInactive] = useState(false)
  const installments = useQuery({
    queryKey: ['installments', installmentIncludeInactive],
    queryFn: () =>
      api.get<{ installments: InstallmentRow[] }>('/cash-flow/installments', {
        includeInactive: installmentIncludeInactive,
      }),
    enabled: tab === 'installments',
  })

  /** Item 4 do backlog de 07/09/2026: um botão só, some com todo filtro de busca/categoria/ordenação -- nunca mexe no período (RangeFilter é outra coisa, já tem o próprio "Redefinir"). */
  const clearFilters = () => {
    setSearch('')
    setOnlyUncategorized(false)
    setOnlyNeedsReview(false)
    setDirection(null)
    setParentCategoryId(null)
    setBudgetGroup(null)
    setCategoryId(null)
    setSort('date_desc')
    setIncludeHidden(false)
    setPage(0)
  }
  const hasActiveFilters =
    search !== '' ||
    onlyUncategorized ||
    onlyNeedsReview ||
    direction !== null ||
    parentCategoryId !== null ||
    budgetGroup !== null ||
    categoryId !== null ||
    sort !== 'date_desc' ||
    includeHidden

  // Dar TAG cria regra para o mesmo estabelecimento por padrão
  // (decisions/0047); o checkbox "Criar regra ao dar TAG" desliga.
  const [saveAsRulePref, setSaveAsRulePref] = useSaveAsRulePref()
  const categorize = useMutation({
    mutationFn: (input: { ids: number[]; categoryId: number | null; saveAsRule: boolean }) =>
      api.post<CategorizeResult>('/transactions/categorize', input),
    onSuccess: (result) => {
      toast(categorizeMessage(result))
      setSelected(new Set())
      setBulkOpen(false)
      queryClient.invalidateQueries()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao categorizar', 'error'),
  })

  const setHidden = useMutation({
    mutationFn: (input: { ids: number[]; hidden: boolean }) =>
      api.post<{ updated: number }>('/transactions/hide', input),
    onSuccess: (result, variables) => {
      toast(`${result.updated} lançamento(s) ${variables.hidden ? 'ocultado(s)' : 'reexibido(s)'}`)
      setSelected(new Set())
      queryClient.invalidateQueries({ queryKey: ['transactions'] })
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao ocultar', 'error'),
  })

  const markReviewed = useMutation({
    mutationFn: (ids?: number[]) => api.post<{ updated: number }>('/transactions/mark-reviewed', ids ? { ids } : {}),
    onSuccess: (result) => {
      toast(`${result.updated} ${result.updated === 1 ? 'entrada conferida' : 'entradas conferidas'}`)
      setSelected(new Set())
      queryClient.invalidateQueries({ queryKey: ['transactions'] })
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao marcar', 'error'),
  })

  const rows = query.data?.rows ?? []

  // Se tudo que está selecionado já está oculto, o botão vira "Reexibir"
  // em vez de "Ocultar" — evita um segundo controle separado só pra isso.
  const selectionAllHidden =
    selected.size > 0 && rows.filter((row) => selected.has(row.id)).every((row) => row.hidden)

  // Exporta TODO o filtro atual, não só a página de 100 visível na tela —
  // chamadas com o mesmo filtro, não uma segunda fonte de dado. Em páginas
  // de EXPORT_PAGE_SIZE (o teto que a própria API aceita por chamada, ver
  // `limit: z.coerce.number()...max(2000)` em ledger/index.ts): pedir
  // `limit: total` de uma vez só falhava a validação (400) sempre que o
  // filtro tinha mais de 2000 lançamentos — daí o export "retornando erro"
  // em qualquer recorte maior que isso.
  const EXPORT_PAGE_SIZE = 2000
  const exportCsv = useMutation({
    mutationFn: async () => {
      const total = query.data?.total ?? 0
      if (total === 0) throw new Error('nada para exportar com este filtro')
      const rows: Row[] = []
      for (let offset = 0; offset < total; offset += EXPORT_PAGE_SIZE) {
        const page = await api.get<ListResponse>('/transactions', {
          from: range.from,
          to,
          accountId: range.accountId,
          search: search || undefined,
          uncategorized: onlyUncategorized ? true : undefined,
          direction: direction === 'transfer' ? undefined : direction,
          categoryKind: direction === 'transfer' ? 'transfer' : undefined,
          parentCategoryId: parentCategoryId ?? undefined,
          // Antes faltavam aqui (achado da auditoria de 07/09/2026): sem
          // eles, exportar com um filtro de categoria ativo baixava
          // lançamentos de TODAS as categorias (só o total de linhas
          // batia com a tela, o conteúdo não), e "Mostrar ocultos"
          // desligado ainda incluía ocultos no CSV.
          categoryId: categoryId ?? undefined,
          includeHidden: includeHidden ? true : undefined,
          sort,
          limit: EXPORT_PAGE_SIZE,
          offset,
        })
        rows.push(...page.rows)
        if (page.rows.length === 0) break
      }
      return rows
    },
    onSuccess: (allRows) => {
      downloadCsv(`lancamentos-${range.from}-a-${to}.csv`, transactionsToCsv(allRows))
      toast(`${allRows.length} lançamento(s) exportado(s)`)
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao exportar', 'error'),
  })

  const remove = useMutation({
    mutationFn: ({ ids, scope }: { ids: number[]; scope?: PendingDeleteScope }) =>
      api.post<{ removed: number }>('/transactions/delete', { ids, scope }),
    onSuccess: (result) => {
      toast(`${result.removed} lançamentos removidos`)
      setSelected(new Set())
      queryClient.invalidateQueries()
      setScopePrompt(null)
      setConfirmingIds(null)
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao excluir', 'error'),
  })
  // Pergunta o escopo só quando a seleção inclui uma pendência ainda
  // vinculada a um template (forecast/dívida) — uma seleção comum exclui
  // direto, sem modal extra (decisions/0020).
  const [scopePrompt, setScopePrompt] = useState<number[] | null>(null)
  // Uma seleção comum (sem vínculo de template) ainda passa por uma
  // confirmação — só não pergunta o ESCOPO (revisão de UX copy de
  // 26/09/2026: excluir sem perguntar nada era a única ação destrutiva do
  // app sem esse passo; decisions/0020 nunca pediu para pular isso, só
  // para não perguntar "esta/futuras/todas" quando não há template).
  const [confirmingIds, setConfirmingIds] = useState<number[] | null>(null)
  const requestDelete = (ids: number[]) => {
    const hasTemplateLink = rows.some((r) => ids.includes(r.id) && r.pending && (r.forecastId || r.debtId))
    if (hasTemplateLink) setScopePrompt(ids)
    else setConfirmingIds(ids)
  }


  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.id))
  const totalPages = Math.max(1, Math.ceil((query.data?.total ?? 0) / PAGE_SIZE))

  const toggle = (id: number) =>
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const selectedRows = useMemo(() => rows.filter((row) => selected.has(row.id)), [rows, selected])
  const [creating, setCreating] = useState(false)
  const [installmentModal, setInstallmentModal] = useState<InstallmentRow | 'new' | null>(null)

  const isMobile = useIsMobile()
  const total = query.data?.total ?? 0
  const pendingCount = query.data?.pendingCount ?? 0
  const shownFrom = total === 0 ? 0 : page * PAGE_SIZE + 1
  const shownTo = page * PAGE_SIZE + rows.length

  const rowActions = (row: Row) => [
    { label: 'Editar lançamento', icon: 'pencil' as const, onSelect: () => setEditing(row) },
    ...(row.categoryId === null && row.suggestion
      ? [
          {
            label: `Usar ${row.suggestion.categoryName}`,
            icon: 'tags' as const,
            disabled: categorize.isPending,
            onSelect: () => categorize.mutate({ ids: [row.id], categoryId: row.suggestion!.categoryId, saveAsRule: saveAsRulePref }),
          },
        ]
      : []),
    {
      label: row.hidden ? 'Reexibir na lista' : 'Ocultar da lista',
      icon: 'eyeOff' as const,
      disabled: setHidden.isPending,
      onSelect: () => setHidden.mutate({ ids: [row.id], hidden: !row.hidden }),
    },
    { label: 'Excluir lançamento', icon: 'trash' as const, danger: true, onSelect: () => requestDelete([row.id]) },
  ]

  const activeChips = (
    <>
      {onlyNeedsReview && (
        <span className="pill pill--info lc-chip">
          Entradas automáticas a conferir
          <button type="button" onClick={() => setOnlyNeedsReview(false)} aria-label="Remover filtro de entradas automáticas">
            <Icon name="x" size={12} />
          </button>
        </span>
      )}
      {parentCategoryId !== null && (
        <span className="pill pill--info lc-chip">
          {parentCategoryName ?? `TAG #${parentCategoryId}`}
          <button type="button" onClick={() => setParentCategoryId(null)} aria-label="Remover filtro de TAG">
            <Icon name="x" size={12} />
          </button>
        </span>
      )}
      {budgetGroup !== null && (
        <span className="pill pill--info lc-chip">
          {budgetGroup === 'none' ? 'Sem grupo no orçamento' : `Grupo: ${budgetGroupName ?? `#${budgetGroup}`}`}
          <button type="button" onClick={() => setBudgetGroup(null)} aria-label="Remover filtro de grupo do orçamento">
            <Icon name="x" size={12} />
          </button>
        </span>
      )}
    </>
  )

  return (
    <>
      <PageHeader
        title="Lançamentos"
        actions={
          tab === 'ledger' ? (
            <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
              Novo lançamento
            </Button>
          ) : (
            <Button variant="primary" icon="plus" onClick={() => setInstallmentModal('new')}>
              Novo parcelamento
            </Button>
          )
        }
      />

      <div className="page ac lc">
        {tab === 'installments' && (
          <>
            <div className="ac-context-row">
              <LedgerTabs value={tab} onChange={setTab} ledgerCount={null} />
              <label className="lc-check">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={installmentIncludeInactive}
                  onChange={(event) => setInstallmentIncludeInactive(event.target.checked)}
                />
                Mostrar ocultos
              </label>
            </div>
            <InstallmentsPanel
              rows={installments.data?.installments ?? []}
              isError={installments.isError}
              isLoading={installments.isLoading}
              onRetry={() => installments.refetch()}
              status={installmentStatus}
              onStatusChange={setInstallmentStatus}
              onEdit={setInstallmentModal}
            />
          </>
        )}

        {tab === 'ledger' && (
          <>
            {/* Contexto do Figma: período e conta, a frase do período e o Exportar CSV. */}
            <div className="ac-context-row lc-context">
              <RangeFilter />
              <p className="ac-context lc-hide-mobile">
                {query.data
                  ? `${total.toLocaleString('pt-BR')} ${total === 1 ? 'lançamento' : 'lançamentos'} no período${
                      pendingCount ? ` · ${pendingCount.toLocaleString('pt-BR')} ainda ${pendingCount === 1 ? 'pendente' : 'pendentes'}` : ''
                    }`
                  : ''}
              </p>
              <span className="grow lc-hide-mobile" />
              <span className="lc-hide-mobile">
                <Button
                  icon="download"
                  onClick={() => exportCsv.mutate()}
                  disabled={exportCsv.isPending || total === 0}
                  loading={exportCsv.isPending}
                  title="Exportar lançamentos do período e filtros atuais para CSV"
                >
                    Exportar CSV
                </Button>
              </span>
            </div>

            {isMobile ? <LedgerSummaryMobile totals={query.data} /> : <LedgerSummary totals={query.data} />}

            {isMobile && <LedgerTabs value={tab} onChange={setTab} ledgerCount={query.data ? total : null} />}

            <Card flush className="lc-list">
              {/* Barra de filtros: abas, busca, Tipo, TAG e ordem; embaixo, as opções. */}
              <div className="lc-filters">
                {!isMobile && <LedgerTabs value={tab} onChange={setTab} ledgerCount={query.data ? total : null} />}
                <label className="lc-search">
                  <Icon name="search" size={15} />
                  <span className="sr-only">Buscar lançamentos</span>
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value)
                      setPage(0)
                    }}
                    placeholder="Buscar por descrição, TAG ou valor"
                  />
                </label>
                <div className="lc-filters__selects">
                  <FilterSelect
                    icon="filter"
                    placeholder="Tipo: todos"
                    value={direction}
                    onChange={(value) => {
                      setDirection(value)
                      setPage(0)
                    }}
                    options={[
                      { value: 'in', label: 'Entradas' },
                      { value: 'out', label: 'Saídas' },
                      { value: 'transfer', label: 'Transferências' },
                    ]}
                  />
                  <div className="lc-filters__tag">
                    <CategorySelect
                      value={categoryId}
                      onChange={(value) => {
                        setCategoryId(value)
                        setPage(0)
                      }}
                      placeholder="TAG: todas"
                    />
                  </div>
                  <div className="lc-filters__sort">
                    <Select
                      value={sort}
                      onChange={(value) => {
                        setSort(value ?? 'date_desc')
                        setPage(0)
                      }}
                      options={[
                        { value: 'date_desc', label: 'Mais recentes' },
                        { value: 'date_asc', label: 'Mais antigos' },
                        { value: 'amount_desc', label: 'Maior valor' },
                        { value: 'amount_asc', label: 'Menor valor' },
                      ]}
                    />
                  </div>
                </div>
              </div>

              <div className="lc-options">
                <label className="lc-check">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={onlyUncategorized}
                    onChange={(event) => {
                      setOnlyUncategorized(event.target.checked)
                      setPage(0)
                    }}
                  />
                  Só sem TAG
                </label>
                <label className="lc-check">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={includeHidden}
                    onChange={(event) => {
                      setIncludeHidden(event.target.checked)
                      setPage(0)
                    }}
                  />
                  {isMobile ? 'Ocultos' : 'Mostrar ocultos'}
                </label>
                {!isMobile && (
                  <label
                    className="lc-check"
                    title="Ao escolher a TAG de um lançamento, cria uma regra para o mesmo estabelecimento e aplica nos outros sem TAG"
                  >
                    <input
                      type="checkbox"
                      className="checkbox"
                      checked={saveAsRulePref}
                      onChange={(event) => setSaveAsRulePref(event.target.checked)}
                    />
                    Criar regra ao dar TAG
                  </label>
                )}
                {activeChips}
                {hasActiveFilters && (
                  <Button variant="quiet" size="sm" icon="x" onClick={clearFilters}>
                    Limpar filtros
                  </Button>
                )}
                {onlyNeedsReview && total > 0 && (
                  <Button
                    size="sm"
                    icon="check"
                    onClick={() => markReviewed.mutate(selected.size > 0 ? [...selected] : undefined)}
                    loading={markReviewed.isPending}
                  >
                    {selected.size > 0 ? `Marcar ${selected.size} como conferidas` : 'Marcar todas como conferidas'}
                  </Button>
                )}
              </div>

              {/* Seleção em lote: aparece quando há linha marcada (só no web, onde há caixa de seleção). */}
              {!isMobile && selected.size > 0 && (
                <div className="lc-bulk" role="region" aria-label="Ações em lote">
                  <strong>
                    {selected.size} {selected.size === 1 ? 'selecionado' : 'selecionados'}
                  </strong>
                  <Button variant="quiet" size="sm" onClick={() => setSelected(new Set())}>
                    Limpar seleção
                  </Button>
                  <span className="grow" />
                  <Button variant="primary" size="sm" icon="tags" onClick={() => setBulkOpen(true)}>
                    Dar TAG
                  </Button>
                  <Button
                    size="sm"
                    icon="eyeOff"
                    disabled={setHidden.isPending}
                    onClick={() => setHidden.mutate({ ids: [...selected], hidden: !selectionAllHidden })}
                    title={selectionAllHidden ? 'Reexibir na lista' : 'Ocultar da lista, sem apagar nem mudar TAG'}
                  >
                    {selectionAllHidden ? 'Reexibir' : 'Ocultar'}
                  </Button>
                  <Button variant="danger" size="sm" icon="trash" onClick={() => requestDelete([...selected])}>
                    Excluir
                  </Button>
                </div>
              )}

              {isMobile && pendingCount > 0 && (
                <p className="lc-pending">
                  <i aria-hidden="true" />
                  {pendingCount.toLocaleString('pt-BR')} {pendingCount === 1 ? 'lançamento ainda pendente' : 'lançamentos ainda pendentes'}
                </p>
              )}

              {query.isError ? (
                <LoadError onRetry={() => query.refetch()} retrying={query.isFetching} />
              ) : query.isLoading ? (
                <EmptyState icon="loader" title="Carregando lançamentos" body="Buscando o período escolhido." />
              ) : rows.length === 0 ? (
                <EmptyState
                  icon="search"
                  title="Nenhum lançamento encontrado"
                  body="Ajuste o período, a conta ou os filtros, ou importe um extrato."
                />
              ) : isMobile ? (
                <LedgerDayList rows={rows} groupByDay={sort.startsWith('date')} onOpen={setEditing} />
              ) : (
                <LedgerTable
                  rows={rows}
                  selected={selected}
                  allSelected={allSelected}
                  onToggle={toggle}
                  onToggleAll={() => setSelected(allSelected ? new Set() : new Set(rows.map((row) => row.id)))}
                  onOpen={setEditing}
                  onCategorize={(row, value) =>
                    categorize.mutate({ ids: [row.id], categoryId: value, saveAsRule: value !== null && saveAsRulePref })
                  }
                  categorizing={categorize.isPending}
                  rowActions={rowActions}
                  quickAction={(row) => (
                    <Button
                      variant="quiet"
                      size="sm"
                      icon="eyeOff"
                      disabled={setHidden.isPending}
                      onClick={() => setHidden.mutate({ ids: [row.id], hidden: !row.hidden })}
                      title={row.hidden ? `Reexibir ${row.description}` : `Ocultar ${row.description}`}
                    />
                  )}
                />
              )}

              {rows.length > 0 && (
                <div className="lc-foot">
                  <span>
                    Mostrando {shownFrom === shownTo ? shownFrom : `${shownFrom} a ${shownTo}`} de {total.toLocaleString('pt-BR')}
                    {!isMobile && ' · selecione linhas para dar TAG, ocultar ou excluir em lote'}
                  </span>
                  {totalPages > 1 && (
                    <div className="row">
                      <Button size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                        Anterior
                      </Button>
                      <Button size="sm" disabled={page + 1 >= totalPages} onClick={() => setPage((p) => p + 1)}>
                        Próxima
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </Card>
          </>
        )}
      </div>

      {bulkOpen && (
        <BulkCategorizeModal
          rows={selectedRows}
          defaultSaveAsRule={saveAsRulePref}
          onClose={() => setBulkOpen(false)}
          onApply={(categoryId, saveAsRule) =>
            categorize.mutate({ ids: [...selected], categoryId, saveAsRule })
          }
          pending={categorize.isPending}
        />
      )}

      {editing && (
        <EditTransactionModal
          row={editing}
          onClose={() => setEditing(null)}
          deleting={remove.isPending}
          onDelete={() => {
            const target = editing
            setEditing(null)
            // Pendência ligada a template ainda pergunta o escopo (decisions/0020).
            if (target.pending && (target.forecastId || target.debtId)) setScopePrompt([target.id])
            else remove.mutate({ ids: [target.id] })
          }}
        />
      )}
      {creating && <NewTransactionModal onClose={() => setCreating(false)} />}
      {installmentModal !== null && (
        <InstallmentModal
          installment={installmentModal === 'new' ? null : installmentModal}
          onClose={() => setInstallmentModal(null)}
        />
      )}
      {scopePrompt && (
        <PendingScopeModal
          pending={remove.isPending}
          onCancel={() => setScopePrompt(null)}
          onConfirm={(scope: PendingDeleteScope) => remove.mutate({ ids: scopePrompt, scope })}
        />
      )}
      {confirmingIds && (
        <ConfirmDeleteModal
          title={confirmingIds.length === 1 ? 'Excluir este lançamento?' : `Excluir ${confirmingIds.length} lançamentos?`}
          body="Isso não pode ser desfeito."
          confirmLabel={confirmingIds.length === 1 ? 'Excluir lançamento' : 'Excluir lançamentos'}
          pending={remove.isPending}
          onCancel={() => setConfirmingIds(null)}
          onConfirm={() => remove.mutate({ ids: confirmingIds })}
        />
      )}
    </>
  )
}

/**
 * Aba "Parcelamentos" dentro de Lançamentos (revisão de sidebar de
 * 07/09/2026, consolidando a antiga página própria `/parcelamentos`).
 * Sem filtro de período/conta de propósito: uma compra parcelada é um
 * estado corrente (quanto já foi pago de um total fixo), não um recorte
 * de tempo — o mesmo motivo pelo qual a versão antiga nunca usou
 * `RangeFilter`.
 *
 * Layout da Etapa 10 do Figma ("Lançamentos · Parcelamentos"): quatro
 * números (em andamento, restante a receber, já recebido, a pagar) e a
 * lista com a barra de parcelas. Tudo somado de `/cash-flow/installments`.
 */
function InstallmentsPanel({
  rows,
  isError,
  isLoading,
  onRetry,
  status,
  onStatusChange,
  onEdit,
}: {
  rows: InstallmentRow[]
  isError: boolean
  isLoading: boolean
  onRetry: () => void
  status: 'ongoing' | 'finished'
  onStatusChange: (status: 'ongoing' | 'finished') => void
  onEdit: (row: InstallmentRow) => void
}) {
  const filtered = useMemo(
    () => rows.filter((row) => (status === 'ongoing' ? !row.finished : row.finished)),
    [rows, status],
  )
  const ongoing = rows.filter((row) => !row.finished)
  const finishedCount = rows.length - ongoing.length
  const ongoingIn = ongoing.filter((row) => row.direction === 'in')
  const ongoingOut = ongoing.filter((row) => row.direction === 'out')
  const sum = (list: InstallmentRow[], pick: (row: InstallmentRow) => number) => list.reduce((acc, row) => acc + pick(row), 0)
  const receivableCents = sum(ongoingIn, (row) => row.remainingCents)
  const payableCents = sum(ongoingOut, (row) => row.remainingCents)
  const receivedCents = sum(
    rows.filter((row) => row.direction === 'in'),
    (row) => row.paidCents,
  )
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const [deleting, setDeleting] = useState<InstallmentRow | null>(null)

  return (
    <>
      <div className="lc-inst-stats">
        <div className="lc-inst-stat">
          <span className="lc-inst-stat__label">Em andamento</span>
          <span className="ac-big-number">{isLoading ? '-' : ongoing.length}</span>
          <span className="lc-inst-stat__meta">
            {finishedCount === 0 ? 'nenhum finalizado ainda' : plural(finishedCount, 'finalizado', 'finalizados')}
          </span>
        </div>
        <div className="lc-inst-stat">
          <span className="lc-inst-stat__label">Restante a receber</span>
          <Money cents={receivableCents} className="ac-money-lg" tone={receivableCents > 0 ? 'up' : undefined} />
          <span className="lc-inst-stat__meta">em {plural(ongoingIn.length, 'parcelamento', 'parcelamentos')}</span>
        </div>
        <div className="lc-inst-stat">
          <span className="lc-inst-stat__label">Já recebido</span>
          <Money cents={receivedCents} className="ac-money-lg" />
          <span className="lc-inst-stat__meta">das parcelas pagas</span>
        </div>
        <div className="lc-inst-stat">
          <span className="lc-inst-stat__label">A pagar</span>
          <Money cents={payableCents} className="ac-money-lg" tone={payableCents > 0 ? 'down' : undefined} />
          <span className="lc-inst-stat__meta">
            {ongoingOut.length === 0 ? 'nenhuma compra parcelada aberta' : `em ${plural(ongoingOut.length, 'compra', 'compras')}`}
          </span>
        </div>
      </div>

      <Card
        flush
        className="lc-list"
        title="Parcelamentos"
        subtitle="Compras e recebíveis parcelados, do total à última parcela"
      >
        <div className="lc-inst-filter">
          <Segmented
            ariaLabel="Situação"
            value={status}
            onChange={(value) => onStatusChange(value as 'ongoing' | 'finished')}
            options={[
              { value: 'ongoing', label: `Em andamento · ${ongoing.length}` },
              { value: 'finished', label: `Finalizados · ${finishedCount}` },
            ]}
          />
        </div>
        {isError ? (
          <LoadError onRetry={onRetry} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="list"
            title={status === 'ongoing' ? 'Nenhum parcelamento em andamento' : 'Nenhum parcelamento finalizado'}
            body="Parcelamentos nascem de uma previsão de fluxo de caixa do tipo parcelado, criada em uma pendência do Painel."
          />
        ) : (
          <ul className="lc-inst-list">
            {filtered.map((row) => {
              const incoming = row.direction === 'in'
              const meta = [row.categoryName, row.accountName ?? 'sem conta'].filter(Boolean).join(' · ')
              return (
                <li key={row.id} className="lc-inst" data-inactive={!row.active || undefined}>
                  <span className={`lc-dir lc-dir--${incoming ? 'in' : 'out'}`} aria-hidden="true">
                    <Icon name="banknote" size={16} />
                  </span>
                  <span className="lc-inst__text">
                    <span className="lc-inst__title">
                      <button type="button" className="list-row__hit" onClick={() => onEdit(row)}>
                        <span className="truncate">{row.description}</span>
                      </button>
                      <Pill tone={incoming ? 'good' : 'critical'}>{incoming ? 'A receber' : 'A pagar'}</Pill>
                      {!row.active && <Pill>oculto</Pill>}
                    </span>
                    <span className="lc-inst__meta truncate">{meta}</span>
                  </span>
                  <span className="lc-inst__progress">
                    <span className="lc-inst__segs" aria-hidden="true">
                      {Array.from({ length: Math.min(row.installmentCount, 24) }, (_, i) => (
                        <i key={i} data-done={i < Math.round((row.installmentsRealized / Math.max(row.installmentCount, 1)) * Math.min(row.installmentCount, 24)) || undefined} />
                      ))}
                    </span>
                    <span className="lc-inst__meta">
                      {row.installmentsRealized} de {row.installmentCount} parcelas de {money(row.installmentAmountCents)}
                    </span>
                  </span>
                  <span className="lc-inst__num">
                    <span>Total</span>
                    <strong>{money(row.totalCents)}</strong>
                  </span>
                  <span className="lc-inst__num">
                    <span>{incoming ? 'Recebido' : 'Pago'}</span>
                    <strong className={incoming ? 'pos' : undefined}>{money(row.paidCents)}</strong>
                  </span>
                  <span className="lc-inst__num">
                    <span>Restante</span>
                    <strong>{money(row.remainingCents)}</strong>
                  </span>
                  <span className="lc-above">
                    <ActionMenu
                      itemName={row.description}
                      items={[
                        { label: 'Editar parcelamento', icon: 'pencil', onSelect: () => onEdit(row) },
                        { label: 'Excluir parcelamento', icon: 'trash', danger: true, onSelect: () => setDeleting(row) },
                      ]}
                    />
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
      {deleting && (
        <DeleteInstallmentModal
          installmentId={deleting.id}
          description={deleting.description}
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  )
}

function DeleteInstallmentModal({
  installmentId,
  description,
  onClose,
}: {
  installmentId: number
  description: string
  onClose: () => void
}) {
  const toast = useToast()
  const queryClient = useQueryClient()

  const remove = useMutation({
    mutationFn: () => api.del(`/cash-flow/forecasts/${installmentId}`),
    onSuccess: () => {
      toast(`${description} removido`)
      queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao excluir', 'error'),
  })

  return (
    <ConfirmDeleteModal
      title={`Excluir ${description}?`}
      body="Parcelas já pagas continuam no histórico. Isso não pode ser desfeito."
      confirmLabel="Excluir parcelamento"
      pending={remove.isPending}
      onCancel={onClose}
      onConfirm={() => remove.mutate()}
    />
  )
}

/**
 * Item 5 do backlog de 07/09/2026 ("faltam as opções de adição de
 * parcelamento com modal de registro, edição e exclusão"). Mesmas rotas de
 * previsão de fluxo de caixa (`POST/PATCH/DELETE /cash-flow/forecasts`)
 * que a Home já usa pra criar uma pendência parcelada (`PendingModal`,
 * Dashboard.tsx) — sempre `kind: 'installment'` aqui, sem o seletor de
 * tipo que aquele modal precisa (recorrente/parcelado/pontual), porque
 * esta tela É a de parcelamentos.
 *
 * `installmentsRealized` só é lido na CRIAÇÃO (ver comentário de
 * `listInstallments` em cashFlow.ts: nada no app avança esse número depois
 * — a contagem real vem das `transactions` confirmadas) — por isso o
 * campo só aparece quando `installment` é `null` (nova compra), nunca na
 * edição de uma já existente.
 */
function InstallmentModal({ installment, onClose }: { installment: InstallmentRow | null; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const accounts = useAccounts()

  const [description, setDescription] = useState(installment?.description ?? '')
  const [direction, setDirection] = useState<'in' | 'out'>(installment?.direction ?? 'out')
  const [amount, setAmount] = useState(centsToInput(installment?.installmentAmountCents ?? null))
  const [accountId, setAccountId] = useState<number | null>(installment?.accountId ?? null)
  const [categoryId, setCategoryId] = useState<number | null>(installment?.categoryId ?? null)
  const [installmentCount, setInstallmentCount] = useState(
    installment ? String(installment.installmentCount) : '3',
  )
  const [installmentsRealized, setInstallmentsRealized] = useState('0')
  const [paymentDate, setPaymentDate] = useState(() => {
    if (!installment) return todayIso()
    return `${installment.startPeriod}-${String(installment.dueDay).padStart(2, '0')}`
  })
  const [dueDay, setDueDay] = useState(String(installment?.dueDay ?? 10))

  const descriptionFieldId = useId()
  const amountFieldId = useId()
  const dueDayFieldId = useId()
  const paymentDateFieldId = useId()
  const accountFieldId = useId()
  const categoryFieldId = useId()
  const installmentCountFieldId = useId()
  const installmentsRealizedFieldId = useId()

  const save = useMutation({
    mutationFn: () => {
      const rawCents = parseMoneyInput(amount)
      if (rawCents === null || rawCents === 0) throw new Error('informe o valor')
      if (accountId === null) throw new Error('escolha a conta')
      const amountCents = direction === 'in' ? Math.abs(rawCents) : -Math.abs(rawCents)
      const count = Math.max(1, Math.round(Number(installmentCount)) || 1)
      if (installment) {
        return api.patch(`/cash-flow/forecasts/${installment.id}`, {
          description: description.trim(),
          amountCents,
          accountId,
          categoryId,
          dueDay: Math.min(31, Math.max(1, Math.round(Number(dueDay)) || 10)),
          installmentCount: count,
        })
      }
      return api.post('/cash-flow/forecasts', {
        description: description.trim(),
        kind: 'installment',
        amountCents,
        accountId,
        categoryId,
        startPeriod: paymentDate.slice(0, 7),
        dueDay: Number(paymentDate.slice(8, 10)),
        installmentCount: count,
        installmentsRealized: Math.max(0, Math.round(Number(installmentsRealized)) || 0),
      })
    },
    onSuccess: () => {
      toast(installment ? 'Parcelamento atualizado' : 'Parcelamento cadastrado')
      queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  return (
    <Modal
      title={installment ? `Editar ${installment.description}` : 'Novo parcelamento'}
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            icon="check"
            onClick={() => save.mutate()}
            disabled={!description.trim() || save.isPending}
          >
            Salvar
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: 1, minWidth: 200 }}>
            <label className="field__label" htmlFor={descriptionFieldId}>Descrição</label>
            <TextInput id={descriptionFieldId} value={description} onChange={setDescription} placeholder="ex. Notebook em 12x" />
          </div>
          <div className="field" style={{ minWidth: 170 }}>
            <label className="field__label">Direção</label>
            <Segmented
              ariaLabel="Direção"
              value={direction}
              onChange={setDirection}
              options={[
                { value: 'out', label: 'Saída (compra)' },
                { value: 'in', label: 'Entrada (a receber)' },
              ]}
            />
          </div>
        </div>

        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: 1, minWidth: 150 }}>
            <label className="field__label" htmlFor={amountFieldId}>Valor por parcela (R$)</label>
            <TextInput id={amountFieldId} value={amount} onChange={setAmount} placeholder="0,00" numeral />
          </div>
          {installment ? (
            <div className="field" style={{ flex: 1, minWidth: 150 }}>
              <label className="field__label" htmlFor={dueDayFieldId}>Dia de vencimento</label>
              <TextInput id={dueDayFieldId} value={dueDay} onChange={setDueDay} placeholder="ex. 10" numeral />
            </div>
          ) : (
            <div className="field" style={{ flex: 1, minWidth: 150 }}>
              <label className="field__label" htmlFor={paymentDateFieldId}>Data de pagamento</label>
              <TextInput id={paymentDateFieldId} value={paymentDate} onChange={setPaymentDate} type="date" />
              <span className="field__hint">O dia (não o mês) se repete nas próximas parcelas.</span>
            </div>
          )}
        </div>

        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: 1, minWidth: 170 }}>
            <label className="field__label" htmlFor={accountFieldId}>Conta</label>
            <Select
              id={accountFieldId}
              value={accountId}
              placeholder="Selecione"
              options={(accounts.data?.accounts ?? []).map((a) => ({ value: a.id, label: a.name }))}
              onChange={setAccountId}
            />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 170 }}>
            <label className="field__label" htmlFor={categoryFieldId}>TAG (opcional)</label>
            <CategorySelect
              id={categoryFieldId}
              value={categoryId}
              direction={direction === 'in' ? 'in' : 'out'}
              onChange={setCategoryId}
            />
          </div>
        </div>

        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: 1, minWidth: 150 }}>
            <label className="field__label" htmlFor={installmentCountFieldId}>Total de parcelas</label>
            <TextInput id={installmentCountFieldId} value={installmentCount} onChange={setInstallmentCount} placeholder="ex. 12" numeral />
          </div>
          {!installment && (
            <div className="field" style={{ flex: 1, minWidth: 150 }}>
              <label className="field__label" htmlFor={installmentsRealizedFieldId}>Parcelas já confirmadas/recebidas</label>
              <TextInput
                id={installmentsRealizedFieldId}
                value={installmentsRealized}
                onChange={setInstallmentsRealized}
                placeholder="ex. 1"
                numeral
              />
              <span className="field__hint">A pendência só materializa as parcelas futuras, a partir da próxima.</span>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}

/**
 * The one place a posting mistake gets fixed after the fact, instead of
 * delete-and-re-add. Amount, date, description and account go through
 * `PATCH /transactions/:id` (which recomputes direction and the dedupe
 * hash); category goes through the same `/transactions/categorize` every
 * other picker in the app uses, so a category change here also feeds the
 * learned-correction memory exactly like it would from the inline select.
 * Every mutation invalidates broadly on success — dashboard KPIs, category
 * totals, goal progress and proventos all read from `transactions`
 * directly, so there is nothing else to recompute by hand.
 */
function EditTransactionModal({
  row,
  onClose,
  onDelete,
  deleting,
}: {
  row: Row
  onClose: () => void
  onDelete: () => void
  deleting: boolean
}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  // decisions/0029: só pergunta escopo quando a edição de fato muda um
  // campo que o template governa (descrição/valor/conta) — mudar só a
  // data ou a categoria não tem o que propagar, segue direto.
  const [scopePrompt, setScopePrompt] = useState(false)
  const [creditCardId, setCreditCardId] = useState<number | null>(row.creditCardId)
  const [ignored, setIgnored] = useState(row.ignored)
  const [saveAsRulePref] = useSaveAsRulePref()
  const [saveAsRule, setSaveAsRule] = useState(saveAsRulePref)
  const creditCardFieldId = useId()
  const ignoredFieldId = useId()
  const saveAsRuleFieldId = useId()

  const cards = useQuery({
    queryKey: ['credit-cards'],
    queryFn: () => api.get<{ cards: Array<{ id: number; name: string }> }>('/credit-cards'),
  })

  const [value, setValue] = useState<TransactionFormValue>({
    description: row.description,
    postedOn: row.postedOn,
    direction: row.direction === 'in' ? 'in' : 'out',
    amount: centsToInput(Math.abs(row.amountCents)),
    accountId: row.accountId,
    categoryId: row.categoryId,
  })

  const save = useMutation({
    mutationFn: async (scope?: PendingDeleteScope) => {
      const rawCents = parseMoneyInput(value.amount)
      if (rawCents === null || rawCents === 0) throw new Error('informe o valor')
      const amountCents = value.direction === 'in' ? Math.abs(rawCents) : -Math.abs(rawCents)
      if (value.accountId === null) throw new Error('escolha a conta')

      await api.patch(`/transactions/${row.id}`, {
        postedOn: value.postedOn,
        description: value.description.trim(),
        amountCents,
        accountId: value.accountId,
        ...(ignored !== row.ignored ? { ignored } : {}),
        ...(scope ? { scope } : {}),
      })
      if (value.categoryId !== row.categoryId) {
        await api.post('/transactions/categorize', {
          ids: [row.id],
          categoryId: value.categoryId,
          saveAsRule: value.categoryId !== null && saveAsRule,
        })
      }
      if (creditCardId !== row.creditCardId) {
        await api.post('/transactions/credit-card', { ids: [row.id], creditCardId })
      }
    },
    onSuccess: async () => {
      toast('Lançamento atualizado')
      // Awaited: reabrir antes do refetch reidrataria do cache pré-edição.
      await queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  const requestSave = () => {
    const amountCents =
      value.direction === 'in'
        ? Math.abs(parseMoneyInput(value.amount) ?? 0)
        : -Math.abs(parseMoneyInput(value.amount) ?? 0)
    const changesTemplateField =
      value.description.trim() !== row.description || amountCents !== row.amountCents || value.accountId !== row.accountId
    const qualifiesForScope = row.pending && (row.forecastId !== null || row.debtId !== null)
    if (qualifiesForScope && changesTemplateField) setScopePrompt(true)
    else save.mutate(undefined)
  }

  return (
    <>
      <Modal
        title="Editar lançamento"
        subtitle={`${row.description} · ${fmtDate(row.postedOn)}${row.accountName ? ` · ${row.accountName}` : ''}`}
        onClose={onClose}
        primary={{ label: 'Salvar', onClick: requestSave, loading: save.isPending }}
        deleteAction={{
          confirmTitle: `Excluir ${row.description}?`,
          confirmBody: 'O lançamento sai da lista e de todos os totais. Isso não pode ser desfeito.',
          confirmLabel: 'Excluir lançamento',
          onConfirm: onDelete,
          pending: deleting,
        }}
      >
        <TransactionForm value={value} onChange={(patch) => setValue((current) => ({ ...current, ...patch }))} />
        {value.categoryId !== null && value.categoryId !== row.categoryId && (
          <div className="field" style={{ marginTop: 'var(--sp-3)' }}>
            <label className="row" htmlFor={saveAsRuleFieldId} style={{ gap: 'var(--sp-2)', fontSize: 'var(--text-sm)', fontWeight: 600 }}>
              <input
                id={saveAsRuleFieldId}
                type="checkbox"
                className="checkbox"
                checked={saveAsRule}
                onChange={(event) => setSaveAsRule(event.target.checked)}
              />
              Criar regra para este estabelecimento
            </label>
            <span className="field__hint">
              Os próximos lançamentos do mesmo estabelecimento, e os que já estão sem TAG, recebem esta TAG sozinhos.
            </span>
          </div>
        )}
        <div className="field" style={{ marginTop: 'var(--sp-3)' }}>
          <label className="field__label" htmlFor={creditCardFieldId}>Cartão de crédito</label>
          <Select
            id={creditCardFieldId}
            value={creditCardId}
            placeholder="Nenhum"
            options={(cards.data?.cards ?? []).map((c) => ({ value: c.id, label: c.name }))}
            onChange={setCreditCardId}
          />
          <span className="field__hint">
            Liga esta compra a um cartão, para ela entrar na fatura em Cartões. Nunca é ligado sozinho.
          </span>
        </div>
        <div className="field" style={{ marginTop: 'var(--sp-3)' }}>
          <label className="row" htmlFor={ignoredFieldId} style={{ gap: 'var(--sp-2)', fontSize: 'var(--text-sm)', fontWeight: 600 }}>
            <input
              id={ignoredFieldId}
              type="checkbox"
              className="checkbox"
              checked={ignored}
              onChange={(event) => setIgnored(event.target.checked)}
            />
            Ignorar transação
          </label>
          <span className="field__hint">
            Continua na lista, riscada, mas sai de todos os totais, gráficos, metas e do saldo da conta. Dá para desfazer
            desmarcando.
          </span>
        </div>
      </Modal>
      {scopePrompt && (
        <PendingEditScopeModal
          pending={save.isPending}
          onCancel={() => setScopePrompt(false)}
          onConfirm={(scope) => save.mutate(scope)}
        />
      )}
    </>
  )
}

/**
 * The only way to create a transaction by hand used to be Diário's
 * QuickAdd, which is expense-only and always dated today. This covers
 * income too and any date — e.g. logging a cash payment or an old
 * receipt that never came through a bank statement.
 */
function NewTransactionModal({ onClose }: { onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const accounts = useAccounts()

  const [value, setValue] = useState<TransactionFormValue>({
    description: '',
    postedOn: todayIso(),
    direction: 'out',
    amount: '',
    accountId: null,
    categoryId: null,
  })

  // The account <select> has no blank/placeholder option, so with
  // accountId still null the browser just shows its first option as if
  // chosen — this keeps the actual state in sync with what's visibly
  // selected the moment the accounts load, instead of letting "Salvar"
  // reject a form that looks fully filled in.
  useEffect(() => {
    if (value.accountId === null && accounts.data?.accounts.length) {
      setValue((current) => ({ ...current, accountId: accounts.data!.accounts[0]!.id }))
    }
  }, [value.accountId, accounts.data])

  const save = useMutation({
    mutationFn: () => {
      const rawCents = parseMoneyInput(value.amount)
      if (rawCents === null || rawCents === 0) throw new Error('informe o valor')
      if (value.accountId === null) throw new Error('escolha a conta')
      const amountCents = value.direction === 'in' ? Math.abs(rawCents) : -Math.abs(rawCents)

      return api.post('/transactions', {
        accountId: value.accountId,
        postedOn: value.postedOn,
        description: value.description.trim(),
        amountCents,
        categoryId: value.categoryId,
        source: 'manual',
      })
    },
    onSuccess: () => {
      telemetry.action('transactions', 'transaction_created_manual')
      toast('Lançamento criado')
      queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  return (
    <Modal
      title="Novo lançamento"
      subtitle="Entrada ou saída fora do extrato, com qualquer data"
      onClose={onClose}
      primary={{
        label: 'Salvar lançamento',
        onClick: () => save.mutate(),
        loading: save.isPending,
        disabled: !value.description.trim(),
      }}
    >
      <TransactionForm
        value={value}
        onChange={(patch) => setValue((current) => ({ ...current, ...patch }))}
        descriptionPlaceholder="ex. Pagamento em dinheiro"
      />
    </Modal>
  )
}

/**
 * Bulk re-categorization. "Salvar como regra" is separate from the automatic
 * learning: assigning a category always teaches the memory, and the rule is
 * what fires on everything matching from now on. Desde decisions/0047 vem
 * marcado por padrão (a preferência "Criar regra ao dar TAG") e cria uma
 * regra por estabelecimento da seleção.
 */
function BulkCategorizeModal({
  rows,
  onClose,
  onApply,
  pending,
  defaultSaveAsRule,
}: {
  rows: Row[]
  onClose: () => void
  onApply: (categoryId: number | null, saveAsRule: boolean) => void
  pending: boolean
  defaultSaveAsRule: boolean
}) {
  const [categoryId, setCategoryId] = useState<number | null>(null)
  const [saveAsRule, setSaveAsRule] = useState(defaultSaveAsRule)
  const categoryFieldId = useId()

  const distinct = useMemo(() => {
    const set = new Set(rows.map((row) => row.description.toLowerCase()))
    return set.size
  }, [rows])

  // Only meaningful (and only safe to filter by) when every selected row
  // agrees on direction — a mixed selection shows every category, same as
  // before this picker existed, rather than guess which side wins.
  const uniformDirection = useMemo(() => {
    const directions = new Set(rows.map((row) => (row.direction === 'in' ? 'in' : 'out')))
    return directions.size === 1 ? ([...directions][0] as 'in' | 'out') : undefined
  }, [rows])

  return (
    <Modal
      title={`Categorizar ${rows.length} lançamentos`}
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            icon="check"
            disabled={pending}
            onClick={() => onApply(categoryId, categoryId !== null && saveAsRule)}
          >
            Aplicar
          </Button>
        </>
      }
    >
      <div className="stack">
        <label className="field__label" htmlFor={categoryFieldId}>TAG</label>
        <CategorySelect
          id={categoryFieldId}
          value={categoryId}
          placeholder="Remover TAG"
          direction={uniformDirection}
          onChange={setCategoryId}
        />

        <label className="row" style={{ gap: 'var(--sp-3)', alignItems: 'flex-start' }}>
          <input
            type="checkbox"
            className="checkbox"
            checked={saveAsRule}
            disabled={categoryId === null}
            onChange={(event) => setSaveAsRule(event.target.checked)}
            style={{ marginTop: 3 }}
          />
          <span>
            <strong style={{ fontSize: 'var(--text-sm)' }}>Salvar como regra</strong>
            <br />
            <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
              Cria uma regra para o estabelecimento de cada lançamento selecionado, com precedência
              sobre as regras genéricas, e aplica nos outros sem TAG do mesmo estabelecimento.
            </span>
          </span>
        </label>

        <hr className="divider" />

        <div className="kv">
          <span className="kv__k">Lançamentos selecionados</span>
          <span className="kv__v">{rows.length}</span>
          <span className="kv__k">Descrições distintas</span>
          <span className="kv__v">{distinct}</span>
          <span className="kv__k">Soma</span>
          <span className="kv__v">{money(rows.reduce((sum, row) => sum + row.amountCents, 0))}</span>
        </div>

        <p className="chart__note">
          <Icon name="info" size={12} /> Toda atribuição manual alimenta a memória de correções.
          Depois de três confirmações do mesmo comerciante, a correção vira regra sozinha.
        </p>
      </div>
    </Modal>
  )
}
