import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { invalidateInvestmentData } from '../lib/invalidate'
import { historyNote, type NetWorth } from '../lib/health'
import { todayIso } from '../lib/period'
import { useMeta } from '../lib/store'
import { centsToInput, date as fmtDate, money, parseMoneyInput, period as fmtPeriod } from '../lib/format'
import { DateRangePopover } from '../components/ui/DateRangePopover'
import { RANGE_PRESET_MONTHS, RANGE_PRESET_OPTIONS, type RangePreset } from '../lib/rangePresets'
import {
  Button,
  Card,
  EmptyState,
  FilterSelect,
  Icon,
  ListRow,
  Modal,
  TextInput,
  Slab,
  SkeletonLines,
  useToast,
  type AssumptionBag,
  LoadError,
} from '../components/ui'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '../components/ui/dialog'
import { Input } from '../components/ui/input'
import { PageHeader } from '../components/shell/Shell'
import { NetWorthHistoryChart, type NetWorthPoint } from '../components/charts/NetWorthHistoryChart'
import { CompositionRow, ExistsVsOwes, GrowthRow, PatrimonioHero } from './patrimonio/PatrimonioCards'

/**
 * Patrimônio: a tela que separa "de quanto eu disponho" (Financeiro) de
 * "quanto eu possuo" (Imobilizado). Existe porque o imobilizado não cabia
 * na tela de Investimentos — lá tudo é comparado contra uma política de
 * alocação, e um bem físico não se rebalanceia (ver `ILLIQUID_ASSET_CLASS`
 * em `services/investments.ts`, que o tira de `allocation()` no servidor).
 *
 * Toda leitura aqui é derivada, nada é guardado: `netWorth` recompõe saldo,
 * carteira e dívida a cada chamada, e a série histórica reconstitui os três
 * em cada mês (`decisions` de "derivar, nunca guardar").
 */

type IlliquidItem = {
  assetId: number
  name: string
  valueCents: number
  shareBps: number
  lastPricedOn: string | null
}

type IlliquidOverview = { totalCents: number; items: IlliquidItem[]; assumptions: AssumptionBag }

export function PatrimonioPage() {
  const meta = useMeta()
  const [adding, setAdding] = useState(false)
  const [revaluing, setRevaluing] = useState<IlliquidItem | null>(null)

  const netWorth = useQuery({
    queryKey: ['patrimonio-net-worth'],
    queryFn: () => api.get<NetWorth>('/financial-health/net-worth'),
    enabled: meta.isSuccess,
  })

  // Seletor de período da Evolução (12/11/2026), o mesmo de Investimentos.
  const [rangePreset, setRangePreset] = useState<RangePreset>('12m')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState(todayIso)
  const historyParams =
    rangePreset === 'since_start'
      ? { from: 'start' }
      : rangePreset === 'custom'
        ? { from: (customFrom || customTo).slice(0, 7), to: customTo.slice(0, 7) }
        : { months: RANGE_PRESET_MONTHS[rangePreset] ?? 12 }
  const history = useQuery({
    queryKey: ['patrimonio-net-worth-history', historyParams],
    queryFn: () => api.get<{ history: NetWorthPoint[] }>('/financial-health/net-worth-history', historyParams),
    enabled: meta.isSuccess,
    // Troca de período: o gráfico anterior fica, esmaecido, até o novo chegar.
    placeholderData: (previous) => previous,
  })
  const historyPoints = history.data?.history ?? []
  const historyWindow =
    historyPoints.length > 0
      ? `${fmtPeriod(historyPoints[0]!.period)} a ${fmtPeriod(historyPoints.at(-1)!.period)}`
      : ''

  const illiquid = useQuery({
    queryKey: ['patrimonio-illiquid'],
    queryFn: () => api.get<IlliquidOverview>('/investments/illiquid'),
    enabled: meta.isSuccess,
  })

  const nw = netWorth.data

  const illiquidItems = illiquid.data?.items ?? []
  const company = nw?.company ?? null

  return (
    <>
      <PageHeader title="Patrimônio" />

      <div className="page ac">
        <p className="ac-context">O que você tem e o que deve. A empresa fica à parte.</p>
        {netWorth.isError && !nw && (
          <Card>
            <LoadError onRetry={() => netWorth.refetch()} retrying={netWorth.isFetching} />
          </Card>
        )}

        {/* Linha 1 do Figma: o card escuro (4) e a evolução (8). */}
        <div className="ac-row ac-row--lead">
          <Slab accent className="ac-hero-slab" title="Patrimônio pessoal hoje" assumptions={nw?.assumptions}>
            <PatrimonioHero nw={nw} />
          </Slab>

          <Card
            title="Evolução do patrimônio"
            subtitle={`Patrimônio pessoal${historyWindow ? `, ${historyWindow}` : ''}. ${historyNote(history.data?.history) || 'Reconstruído com os lançamentos e saldos registrados.'} Um bem entra na data de aquisição.`}
          >
            <div className="row row--wrap" style={{ gap: 'var(--sp-2)', marginTop: 'calc(-1 * var(--sp-2))' }}>
              <FilterSelect icon="calendar" value={rangePreset} options={RANGE_PRESET_OPTIONS} onChange={(value) => setRangePreset(value ?? '12m')} />
              {rangePreset === 'custom' && (
                <DateRangePopover
                  icon="calendar"
                  label={customFrom && customTo ? `${fmtPeriod(customFrom.slice(0, 7))} a ${fmtPeriod(customTo.slice(0, 7))}` : 'Escolher datas'}
                  from={customFrom || customTo}
                  to={customTo}
                  onApply={(from, to) => {
                    setCustomFrom(from)
                    setCustomTo(to)
                  }}
                />
              )}
            </div>
            {history.isError ? (
              <LoadError onRetry={() => history.refetch()} retrying={history.isFetching} />
            ) : !history.data ? (
              <SkeletonLines lines={4} />
            ) : (
              <div
                className="stack"
                aria-busy={history.isFetching || undefined}
                style={{ opacity: history.isFetching ? 0.72 : 1, transition: 'opacity 120ms' }}
              >
                <GrowthRow points={history.data.history} />
                <NetWorthHistoryChart points={history.data.history} surface="paper" />
              </div>
            )}
          </Card>
        </div>

        {/* Linha 2 do Figma: Composição, Imobilizado e Empresa, lado a lado. */}
        <div className={company ? 'ac-row ac-row--three' : 'ac-row ac-row--two'}>
          <Card title="Composição" subtitle="De onde vem cada parte do patrimônio" assumptions={nw?.assumptions}>
            {!nw ? (
              <SkeletonLines lines={4} />
            ) : (
              <>
                <div className="ac-rows">
                  <CompositionRow icon="wallet" label="Saldo das contas pessoais" value={money(nw.balanceCents)} />
                  <CompositionRow icon="trending" label="Investimentos negociáveis" value={money(nw.financialCents - nw.balanceCents)} />
                  <CompositionRow icon="landmark" label="Imobilizado" value={money(nw.illiquidCents)} />
                  <CompositionRow icon="alert" label="Dívidas e acordos" value={`- ${money(nw.debtBreakdown.debtsCents)}`} negative />
                  <CompositionRow icon="wallet" label="Cartões pessoais (limite usado)" value={`- ${money(nw.debtBreakdown.cardsCents)}`} negative />
                </div>
                <p className="chart__note" style={{ margin: 0 }}>
                  Financeiro e Imobilizado somam o que existe; dívidas e cartões são subtraídos no patrimônio ao lado. Um bem imobilizado conta como
                  patrimônio, mas não paga uma conta.
                </p>
                <ExistsVsOwes nw={nw} />
              </>
            )}
          </Card>

          <Card title="Imobilizado" assumptions={illiquid.data?.assumptions} subtitle="Bens que entram no patrimônio mas não se rebalanceiam: imóvel, veículo, joia">
            {illiquid.isError ? (
              <LoadError onRetry={() => illiquid.refetch()} retrying={illiquid.isFetching} />
            ) : !illiquid.data ? (
              <SkeletonLines lines={4} />
            ) : illiquidItems.length === 0 ? (
              <EmptyState
                icon="sparkle"
                title="Nenhum bem cadastrado"
                body="Cadastre imóveis, veículos ou outros bens para que entrem no seu patrimônio líquido."
                action={
                  <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>
                    Adicionar bem
                  </Button>
                }
              />
            ) : (
              <>
                {/* Variante `card` do padrão de edição (handoff §5.1): a linha
                    inteira abre a edição e "Editar" vem escrito sob o valor. */}
                <div className="list-rows" style={{ padding: 0 }}>
                  {illiquidItems.map((item) => {
                    const total = illiquid.data.totalCents
                    const share = total > 0 ? Math.round((item.valueCents / total) * 100) : 0
                    const when = item.lastPricedOn ? fmtDate(item.lastPricedOn) : 'sem reavaliação'
                    return (
                      <ListRow
                        key={item.assetId}
                        variant="card"
                        thumb={
                          <span className="icon-chip">
                            <Icon name="landmark" size={16} />
                          </span>
                        }
                        title={item.name}
                        meta={`${when} · ${item.valueCents > 0 ? `${share}%` : 'sem valor'}`}
                        value={money(item.valueCents)}
                        openLabel={`Editar ${item.name}, ${share}% do imobilizado`}
                        onOpen={() => setRevaluing(item)}
                      />
                    )
                  })}
                </div>
                <div className="ac-full-btn">
                  <Button icon="plus" onClick={() => setAdding(true)}>
                    Adicionar bem
                  </Button>
                </div>
              </>
            )}
          </Card>

          {company && (
            <Card
              title={`Empresa${company.accountName ? ` (${company.accountName})` : ''}`}
              subtitle="Fora do patrimônio pessoal: o dinheiro da PJ tem DAS, contas e colchão antes de ser seu"
            >
              <div className="ac-rows">
                <CompositionRow icon="bank" label="Saldo da conta PJ" value={money(company.balanceCents)} />
                {company.cardsCents > 0 && (
                  <CompositionRow icon="wallet" label="Cartão da empresa (limite usado)" value={`- ${money(company.cardsCents)}`} negative />
                )}
                <CompositionRow
                  icon="trending"
                  label="Retirável hoje (Minha empresa)"
                  value={company.withdrawableCents === null ? '-' : money(company.withdrawableCents)}
                />
              </div>
            </Card>
          )}
        </div>
      </div>

      {adding && <AddAssetModal onClose={() => setAdding(false)} />}
      {revaluing && <RevalueModal item={revaluing} onClose={() => setRevaluing(null)} />}
    </>
  )
}

/**
 * Um bem imobilizado precisa de DUAS chamadas para existir com valor:
 * o ativo em si e um aporte de quantidade 1 que carrega o valor. Isso não
 * é um detalhe desta tela, é como `positions()` deriva valor de mercado
 * (quantidade × cotação, ambas vindas de trades) — sem o trade, o bem
 * apareceria valendo zero.
 */
function AddAssetModal({ onClose }: { onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const meta = useMeta()
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  // Data de aquisição: o degrau do bem no gráfico cai no mês certo (specs/personal-picture).
  const today = meta.data?.today ?? todayIso()
  const [acquiredOn, setAcquiredOn] = useState(today)
  const nameFieldId = useId()
  const valueFieldId = useId()
  const dateFieldId = useId()

  const create = useMutation({
    mutationFn: async () => {
      const valueCents = Math.abs(parseMoneyInput(value) ?? 0)
      const asset = await api.post<{ id: number }>('/investments/assets', {
        name: name.trim(),
        assetClass: 'illiquid',
      })
      await api.post('/investments/trades', {
        assetId: asset.id,
        kind: 'buy',
        tradedOn: acquiredOn || today,
        quantity: 1,
        unitPriceCents: valueCents,
      })
    },
    onSuccess: () => {
      toast(`${name.trim()} adicionado ao patrimônio`)
      invalidateInvestmentData(queryClient)
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao adicionar', 'error'),
  })

  const canSave = name.trim().length > 0 && (parseMoneyInput(value) ?? 0) > 0

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogTitle>Adicionar bem ao patrimônio</DialogTitle>
        <div className="stack stack--loose">
          <div className="field">
            <label className="field__label" htmlFor={nameFieldId}>Nome do bem</label>
            <Input
              id={nameFieldId}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Apartamento, carro, aliança..."
            />
          </div>
          <div className="field">
            <label className="field__label" htmlFor={valueFieldId}>Valor estimado</label>
            <Input
              id={valueFieldId}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="0,00"
              className="text-right tabular-nums"
            />
            <span className="field__hint">
              Bem físico não tem cotação de mercado: este valor é o que você informa, e fica assim
              até você reavaliar. Se o bem tem financiamento, cadastre a dívida em Endividamento.
            </span>
          </div>
          <div className="field">
            <label className="field__label" htmlFor={dateFieldId}>Data de aquisição</label>
            <Input id={dateFieldId} type="date" value={acquiredOn} max={today} onChange={(e) => setAcquiredOn(e.target.value)} />
            <span className="field__hint">O bem entra no patrimônio a partir desta data, também no gráfico de evolução.</span>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" disabled={!canSave || create.isPending} onClick={() => create.mutate()}>
            Adicionar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Reavaliar grava uma cotação nova, nunca edita a anterior — o histórico de valor do bem fica inteiro. */
function RevalueModal({ item, onClose }: { item: IlliquidItem; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const meta = useMeta()
  const [value, setValue] = useState(() => centsToInput(item.valueCents))
  const valueFieldId = useId()

  const save = useMutation({
    mutationFn: () =>
      api.post(`/investments/assets/${item.assetId}/valuation`, {
        unitPriceCents: Math.abs(parseMoneyInput(value) ?? 0),
        asOf: meta.data?.today ?? todayIso(),
      }),
    onSuccess: () => {
      toast(`Valor de ${item.name} atualizado`)
      invalidateInvestmentData(queryClient)
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao atualizar', 'error'),
  })

  return (
    <Modal
      title="Editar bem"
      subtitle={`${item.name} · ${money(item.valueCents)}${item.lastPricedOn ? ` em ${fmtDate(item.lastPricedOn)}` : ''}`}
      onClose={onClose}
      primary={{
        label: 'Salvar',
        onClick: () => save.mutate(),
        loading: save.isPending,
        disabled: (parseMoneyInput(value) ?? 0) <= 0,
      }}
    >
      <div className="stack stack--loose">
        <div className="field">
          <label className="field__label" htmlFor={valueFieldId}>Valor atual (R$)</label>
          <TextInput id={valueFieldId} value={value} onChange={setValue} placeholder="0,00" numeral />
          <span className="field__hint">
            O valor anterior fica no histórico do bem, esta reavaliação não apaga nada.
          </span>
        </div>
      </div>
    </Modal>
  )
}
