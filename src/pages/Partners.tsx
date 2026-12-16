import { useId, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAccounts, useMeta } from '../lib/store'
import { periodBounds, todayIso } from '../lib/period'
import { bps, centsToInput, date as fmtDate, money, parseMoneyInput, signedPoints } from '../lib/format'
import {
  ActionMenu,
  Button,
  Card,
  ConfirmDeleteModal,
  EmptyState,
  Icon,
  Modal,
  Money,
  Pill,
  Select,
  SkeletonLines,
  TextInput,
  useToast,
  type AssumptionBag,
  type MeterState,
} from '../components/ui'
import { IvKpi } from './debt/EndividamentoParts'
import { CmFigure, CmHeroKpi } from './comercial/painel/PainelParts'
import {
  PartnerEvolutionChart,
  type PartnerEvolutionData,
} from '../components/charts/PartnerEvolutionChart'

/**
 * Receita de parceiros: comissões de plataformas (Wbuy, Hostinger,
 * Nuvemshop, Adobe) que ficam paradas na plataforma até bater um mínimo
 * de saque.
 *
 * O saldo mostrado aqui NÃO é dinheiro em conta, e a tela é feita para
 * não deixar dúvida sobre isso: o hero diz "acumulado nas plataformas", e
 * a receita só é reconhecida no saque, quando de fato entra numa conta
 * real (ver o cabeçalho de `server/src/services/partners.ts` e
 * `decisions/0037` para as três alternativas de modelagem consideradas).
 *
 * Por isso o card de Representatividade mede SAQUES contra a receita
 * total, não comissões: as duas pontas do % vêm do mesmo ledger, pela
 * mesma função (`totals()`), e comparar competência com caixa daria um
 * percentual que não fecha com nenhuma outra tela.
 */

type PlatformRow = {
  id: number
  name: string
  minWithdrawalCents: number
  notes: string | null
  active: boolean
  balanceCents: number
  earnedCents: number
  withdrawnCents: number
  commissionCount: number
  lastCommissionOn: string | null
  lastWithdrawalOn: string | null
  progressBps: number | null
  missingCents: number
  readyToWithdraw: boolean
}

type PartnerOverview = {
  range: { from: string; to: string }
  totalBalanceCents: number
  earnedInRangeCents: number
  withdrawnInRangeCents: number
  platforms: PlatformRow[]
  representativeness: {
    partnerIncomeCents: number
    totalIncomeCents: number
    shareBps: number | null
    previousPartnerIncomeCents: number
    previousTotalIncomeCents: number
    previousShareBps: number | null
    deltaPoints: number | null
    valueDeltaBps: number | null
  }
  assumptions: AssumptionBag
}

type CommissionRow = {
  id: number
  platformId: number
  platformName: string
  earnedOn: string
  amountCents: number
  notes: string | null
}

/**
 * Os três tons de badge do app, com as palavras desta tela.
 *
 * Este NÃO usa `targetProgressState`, e a diferença é o ponto: numa meta
 * de reserva, 87% do alvo vale 87% — progresso parcial é progresso, e por
 * isso ali 85% já lê verde ("No ritmo"). Um mínimo de saque é um LIMIAR,
 * não uma rampa: com R$ 43,71 de um mínimo de R$ 50,00 você não saca
 * nada, exatamente como com R$ 0,00. Reaproveitar o classificador de meta
 * aqui pintava "Quase no mínimo" de verde com um ícone de check, do lado
 * de um saldo que a plataforma não libera (medido na tela em 03/09/2026).
 *
 * Então o tom é binário no limiar, e o "quase" vive no RÓTULO e na linha
 * de "faltam R$ X" — nuance nas palavras, honestidade na cor.
 */
function withdrawalState(platform: PlatformRow): { state: MeterState; label: string } {
  if (platform.minWithdrawalCents === 0) {
    return platform.balanceCents > 0
      ? { state: 'met', label: 'Pronto para saque' }
      : { state: 'no_target', label: 'Sem mínimo' }
  }
  if (platform.balanceCents >= platform.minWithdrawalCents) {
    return { state: 'met', label: 'Pronto para saque' }
  }
  // O mesmo corte de 85% que o resto do app chama de "quase lá" (AT_RISK_AT
  // em services/goals.ts), mas aqui ele só troca a palavra, não o tom.
  const closeToMinimum = (platform.progressBps ?? 0) >= 8_500
  return { state: 'at_risk', label: closeToMinimum ? 'Quase no mínimo' : 'Abaixo do mínimo' }
}

/** "novembro" a partir de "2026-11". */
function monthName(period: string): string {
  const [y, m] = period.split('-').map(Number)
  return new Date(y ?? 2000, (m ?? 1) - 1, 15).toLocaleDateString('pt-BR', { month: 'long' })
}

function previousPeriod(period: string): string {
  const [y, m] = period.split('-').map(Number)
  const d = new Date(y ?? 2000, (m ?? 1) - 2, 15)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** "a, b e c" */
function joinPt(items: string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`
}

/**
 * Aba Parceiros de Comercial (docs/specs/tarefas-comercial-contador, fase 2),
 * no layout da Etapa 6 do Figma: linha de números com o acumulado no card
 * escuro, plataformas ao lado da representatividade e a evolução embaixo. O
 * mês e o botão de cadastrar plataforma ficam no contexto de Comercial.
 */
export function PartnersTab({
  period,
  adding,
  onAdd,
  onCloseAdding,
}: {
  period: string
  adding: boolean
  onAdd: () => void
  onCloseAdding: () => void
}) {
  const meta = useMeta()
  const [editing, setEditing] = useState<PlatformRow | null>(null)
  const [addingCommission, setAddingCommission] = useState<PlatformRow | null>(null)
  const [withdrawing, setWithdrawing] = useState<PlatformRow | null>(null)
  const [history, setHistory] = useState<PlatformRow | null>(null)

  const range = useMemo(() => periodBounds(period), [period])

  const overview = useQuery({
    queryKey: ['partners', range.from, range.to],
    queryFn: () => api.get<PartnerOverview>('/partners', range),
    enabled: meta.isSuccess,
  })

  const evolution = useQuery({
    queryKey: ['partners-evolution'],
    queryFn: () => api.get<PartnerEvolutionData & { assumptions: AssumptionBag }>('/partners/evolution', { months: 12 }),
    enabled: meta.isSuccess,
  })

  const data = overview.data
  const platforms = data?.platforms ?? []
  const rep = data?.representativeness
  const ready = platforms.filter((p) => p.readyToWithdraw && p.balanceCents > 0)
  const readyCents = ready.reduce((sum, p) => sum + p.balanceCents, 0)
  const below = platforms.filter((p) => p.minWithdrawalCents > 0 && p.balanceCents < p.minWithdrawalCents)
  const nearest = [...below].sort((x, y) => x.missingCents - y.missingCents).slice(0, 2)
  const byBalance = [...platforms].filter((p) => p.balanceCents > 0).sort((x, y) => y.balanceCents - x.balanceCents)
  const topBalance = byBalance.slice(0, 2)
  const restBalance = platforms.filter((p) => !topBalance.includes(p))
  const restCents = restBalance.reduce((sum, p) => sum + p.balanceCents, 0)
  const total = data?.totalBalanceCents ?? 0
  const prevMonth = monthName(previousPeriod(period))
  // Se o que já pode ser sacado entrar neste mês: entra nas duas pontas (é receita do mês também).
  const projectedBps =
    rep && readyCents > 0 && rep.totalIncomeCents + readyCents > 0
      ? Math.round(((rep.partnerIncomeCents + readyCents) / (rep.totalIncomeCents + readyCents)) * 10_000)
      : null

  return (
    <>
      <div className="ac cm-partners">
        <div className="ac-row ac-row--four ac-row--stats">
          <CmHeroKpi
            label="Acumulado nas plataformas"
            value={data ? <Money cents={data.totalBalanceCents} size="hero" /> : <SkeletonLines lines={1} />}
            meta={data && platforms.length > 0 ? <Pill>{`${ready.length} de ${platforms.length} ${ready.length === 1 ? 'pronta' : 'prontas'} para saque`}</Pill> : undefined}
            foot={data ? (platforms.length === 0 ? 'nenhuma plataforma cadastrada' : 'comissões lançadas menos saques já feitos') : undefined}
          />
          <IvKpi
            label="Pronto para saque"
            value={data ? <Money cents={readyCents} size="hero" /> : '-'}
            meta={ready.length > 0 ? <Pill tone="good">pode sacar</Pill> : undefined}
            foot={
              ready.length > 0
                ? `${joinPt(ready.map((p) => p.name))}, acima do mínimo${ready.length === 1 && ready[0]!.minWithdrawalCents > 0 ? ` de ${money(ready[0]!.minWithdrawalCents)}` : ''}`
                : 'nenhuma plataforma no mínimo de saque'
            }
          />
          <IvKpi label="Sacado no mês" value={rep ? <Money cents={rep.partnerIncomeCents} size="hero" /> : '-'} foot="entrou em conta, conta como receita" />
          <IvKpi
            label="Comissões lançadas no mês"
            value={data ? <Money cents={data.earnedInRangeCents} size="hero" /> : '-'}
            foot="competência, ainda não é receita"
          />
        </div>

        <div className="ac-row ac-row--wide">
          <Card
            title="Plataformas"
            subtitle="Saldo de cada parceiro contra o mínimo de saque"
            actions={below.length > 0 ? <Pill tone="warning">{`${below.length} abaixo do mínimo`}</Pill> : undefined}
          >
            {overview.isLoading ? (
              <SkeletonLines lines={6} />
            ) : platforms.length === 0 ? (
              <EmptyState
                icon="layers"
                title="Nenhuma plataforma cadastrada"
                body="Cadastre Wbuy, Hostinger, Nuvemshop ou qualquer parceiro que pague comissão para acompanhar o saldo e o mínimo de saque."
                action={
                  <Button variant="primary" size="sm" icon="plus" onClick={onAdd}>
                    Cadastrar plataforma
                  </Button>
                }
              />
            ) : (
              <ul className="cm-platforms">
                {platforms.map((platform) => (
                  <PlatformLine
                    key={platform.id}
                    platform={platform}
                    onCommission={() => setAddingCommission(platform)}
                    onWithdraw={() => setWithdrawing(platform)}
                    onEdit={() => setEditing(platform)}
                    onHistory={() => setHistory(platform)}
                  />
                ))}
              </ul>
            )}
          </Card>

          <Card title="Representatividade" subtitle="Quanto da receita do mês veio de parceiros" assumptions={data?.assumptions}>
            {!rep ? (
              <SkeletonLines lines={4} />
            ) : (
              <div className="cm-rep">
                <div className="cm-rep__share">
                  <p className="cm-rep__big">
                    <CmFigure tone={rep.shareBps === null ? 'muted' : undefined}>{rep.shareBps === null ? 'sem receita' : bps(rep.shareBps)}</CmFigure>
                    <span>da receita do mês</span>
                  </p>
                  {rep.deltaPoints !== null && (
                    <Pill tone={rep.deltaPoints > 0 ? 'good' : rep.deltaPoints < 0 ? 'critical' : 'neutral'}>
                      {`${signedPoints(rep.deltaPoints)} vs. ${prevMonth}${rep.previousShareBps !== null ? ` (${bps(rep.previousShareBps)})` : ''}`}
                    </Pill>
                  )}
                </div>
                <div className="cm-kvs">
                  <KeyLine label="Receita total do mês" value={money(rep.totalIncomeCents)} />
                  <KeyLine label="Sacado no mês" value={money(rep.partnerIncomeCents)} hint="entrou em conta" />
                  <KeyLine label="Comissões lançadas" value={money(data.earnedInRangeCents)} hint="competência" />
                </div>
                {projectedBps !== null && (
                  <div className="ac-block">
                    <span className="ac-eyebrow">Se o saque pronto entrar</span>
                    <span className="ac-kv">
                      <span>Parceiros na receita do mês</span>
                      <strong className="tabular">{bps(projectedBps)}</strong>
                    </span>
                    <span className="iv-bar cm-rep__bar" role="img" aria-label={`${bps(projectedBps)} da receita do mês`}>
                      <span style={{ width: `${Math.min(100, projectedBps / 100)}%` }} />
                    </span>
                    <span className="cm-rep__hint">
                      {money(readyCents)} {ready.length === 1 ? `da ${ready[0]!.name}` : 'das plataformas prontas'} somados aos {money(rep.totalIncomeCents)} de receita.
                    </span>
                  </div>
                )}
                {nearest.length > 0 && (
                  <div className="ac-block">
                    <span className="ac-eyebrow">Perto do mínimo de saque</span>
                    {nearest.map((p) => (
                      <span key={p.id} className="ac-kv">
                        <span>{p.name}</span>
                        <span className="tabular">faltam {money(p.missingCents)}</span>
                      </span>
                    ))}
                  </div>
                )}
                {total > 0 && (
                  <div className="ac-block">
                    <span className="ac-eyebrow">Acumulado por plataforma</span>
                    {topBalance.map((p, i) => (
                      <span key={p.id} className="ac-kv">
                        <span>{p.name}</span>
                        <strong className={`tabular${i === 0 ? ' cm-accent' : ''}`}>
                          {money(p.balanceCents)} · {bps(Math.round((p.balanceCents / total) * 10_000))}
                        </strong>
                      </span>
                    ))}
                    {restBalance.length > 0 && (
                      <span className="ac-kv">
                        <span>{restBalance.length === 1 ? restBalance[0]!.name : `Outras ${restBalance.length}`}</span>
                        <span className="tabular">{money(restCents)}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>

        <Card title="Evolução" subtitle="Saldo acumulado por plataforma, últimos 12 meses" assumptions={evolution.data?.assumptions}>
          <PartnerEvolutionChart data={{ points: evolution.data?.points ?? [], platforms: evolution.data?.platforms ?? [] }} surface="paper" />
        </Card>
      </div>

      {adding && <PlatformModal onClose={onCloseAdding} />}
      {editing && <PlatformModal platform={editing} onClose={() => setEditing(null)} />}
      {addingCommission && <CommissionModal platform={addingCommission} onClose={() => setAddingCommission(null)} />}
      {withdrawing && <WithdrawModal platform={withdrawing} onClose={() => setWithdrawing(null)} />}
      {history && <HistoryModal platform={history} onClose={() => setHistory(null)} />}
    </>
  )
}

function KeyLine({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="cm-kv">
      <span className="cm-kv__label">
        <span>{label}</span>
        {hint && <span className="cm-kv__hint">{hint}</span>}
      </span>
      <strong className="tabular">{value}</strong>
    </div>
  )
}

/**
 * Uma plataforma: nome com o selo, barra até o mínimo e a linha de apoio à
 * esquerda; saldo, Comissão, Sacar e o "⋯" (comissões lançadas, editar) à
 * direita. No celular o bloco da direita desce inteiro para baixo da barra.
 */
function PlatformLine({
  platform,
  onCommission,
  onWithdraw,
  onEdit,
  onHistory,
}: {
  platform: PlatformRow
  onCommission: () => void
  onWithdraw: () => void
  onEdit: () => void
  onHistory: () => void
}) {
  const { state, label } = withdrawalState(platform)
  const hasMinimum = platform.minWithdrawalCents > 0
  const tone = state === 'met' ? 'good' : state === 'at_risk' ? 'warning' : 'neutral'

  return (
    <li className="cm-platform">
      <span className="cm-platform__main">
        <span className="cm-platform__name">
          <strong className="truncate">{platform.name}</strong>
          <Pill tone={tone}>{label.toLowerCase()}</Pill>
        </span>
        {/* Sem mínimo não existe progresso a desenhar: uma barra cheia ou
            vazia aqui afirmaria um alvo que ninguém configurou. */}
        {hasMinimum && (
          <span className={`cm-bar cm-bar--${tone}`} role="img" aria-label={`Progresso até o mínimo: ${bps(platform.progressBps ?? 0, 0)}`}>
            <span style={{ width: `${Math.min(100, (platform.progressBps ?? 0) / 100)}%` }} />
          </span>
        )}
        <span className="cm-platform__meta">
          {hasMinimum ? (platform.missingCents > 0 ? `faltam ${money(platform.missingCents)}` : 'mínimo atingido') : 'sem mínimo de saque'}
          {platform.lastCommissionOn && ` · última comissão em ${fmtDate(platform.lastCommissionOn)}`}
          {platform.withdrawnCents > 0 && ` · ${money(platform.withdrawnCents)} já sacados`}
        </span>
      </span>
      <span className="cm-platform__end">
        <span className="cm-platform__value">
          <strong className={`tabular${platform.readyToWithdraw ? ' cm-good' : ''}`}>{money(platform.balanceCents)}</strong>
          {hasMinimum && <span>de {money(platform.minWithdrawalCents)}</span>}
        </span>
        <span className="cm-platform__actions">
          <Button size="sm" onClick={onCommission} title="Registrar comissão">
            Comissão
          </Button>
          <Button
            size="sm"
            variant={platform.readyToWithdraw ? 'primary' : 'quiet'}
            onClick={onWithdraw}
            disabled={platform.balanceCents <= 0}
            title={platform.balanceCents <= 0 ? 'sem saldo acumulado para sacar' : 'Registrar saque para uma conta'}
          >
            Sacar
          </Button>
          <ActionMenu
            itemName={platform.name}
            items={[
              { label: 'Editar plataforma', icon: 'pencil', onSelect: onEdit },
              { label: 'Comissões lançadas', icon: 'list', onSelect: onHistory },
            ]}
          />
        </span>
      </span>
    </li>
  )
}

/* ------------------------------------------------------------------ *
 * Modais
 * ------------------------------------------------------------------ */
function PlatformModal({ platform, onClose }: { platform?: PlatformRow; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [name, setName] = useState(platform?.name ?? '')
  const [minimum, setMinimum] = useState(centsToInput(platform?.minWithdrawalCents ?? 0))
  const [notes, setNotes] = useState(platform?.notes ?? '')
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const nameFieldId = useId()
  const minimumFieldId = useId()
  const notesFieldId = useId()

  const save = useMutation({
    mutationFn: () => {
      const trimmed = name.trim()
      if (!trimmed) throw new Error('informe o nome da plataforma')
      const minWithdrawalCents = parseMoneyInput(minimum) ?? 0
      if (minWithdrawalCents < 0) throw new Error('o mínimo de saque não pode ser negativo')
      const body = { name: trimmed, minWithdrawalCents, notes: notes.trim() || null }
      return platform
        ? api.patch(`/partners/platforms/${platform.id}`, body)
        : api.post('/partners/platforms', body)
    },
    onSuccess: () => {
      toast(platform ? 'Plataforma atualizada' : 'Plataforma cadastrada')
      queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  const remove = useMutation({
    mutationFn: () => api.del<{ removed: number; keptTransactions: number }>(`/partners/platforms/${platform!.id}`),
    onSuccess: (result) => {
      toast(
        result.keptTransactions > 0
          ? `Plataforma removida. ${result.keptTransactions} saque(s) continuam em Lançamentos.`
          : 'Plataforma removida',
      )
      queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao remover', 'error'),
  })

  if (confirmingDelete) {
    return (
      <ConfirmDeleteModal
        title={`Excluir ${platform!.name}?`}
        body="Isso não pode ser desfeito."
        confirmLabel="Excluir plataforma"
        pending={remove.isPending}
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={() => remove.mutate()}
      />
    )
  }

  return (
    <Modal
      title={platform ? `Editar ${platform.name}` : 'Cadastrar plataforma'}
      onClose={onClose}
      footer={
        <>
          {platform && (
            <Button
              variant="danger"
              icon="trash"
              onClick={() => setConfirmingDelete(true)}
              disabled={remove.isPending}
            >
              Remover
            </Button>
          )}
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" icon="check" onClick={() => save.mutate()} disabled={save.isPending} loading={save.isPending}>
            Salvar
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="field">
          <label className="field__label" htmlFor={nameFieldId}>Nome</label>
          <TextInput id={nameFieldId} value={name} onChange={setName} placeholder="ex. Wbuy" />
        </div>

        <div className="field">
          <label className="field__label" htmlFor={minimumFieldId}>Mínimo de saque (R$)</label>
          <TextInput id={minimumFieldId} value={minimum} onChange={setMinimum} placeholder="0,00" numeral />
          <span className="field__hint">
            Zero significa sem mínimo. Pode ser alterado a qualquer momento.
          </span>
        </div>

        <div className="field">
          <label className="field__label" htmlFor={notesFieldId}>Notas (opcional)</label>
          <TextInput id={notesFieldId} value={notes} onChange={setNotes} placeholder="ex. paga todo dia 15" />
        </div>

        {platform && platform.withdrawnCents > 0 && (
          <p className="chart__note">
            Remover a plataforma apaga as comissões lançadas nela, mas mantém os saques já
            registrados em Lançamentos: aquele dinheiro entrou na conta de verdade.
          </p>
        )}
      </div>
    </Modal>
  )
}

function CommissionModal({ platform, onClose }: { platform: PlatformRow; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [earnedOn, setEarnedOn] = useState(() => todayIso())
  const [amount, setAmount] = useState('')
  const [notes, setNotes] = useState('')
  const earnedOnFieldId = useId()
  const amountFieldId = useId()
  const notesFieldId = useId()

  const save = useMutation({
    mutationFn: () => {
      const amountCents = parseMoneyInput(amount)
      if (amountCents === null || amountCents <= 0) throw new Error('informe o valor da comissão')
      return api.post('/partners/commissions', {
        platformId: platform.id,
        earnedOn,
        amountCents: Math.abs(amountCents),
        notes: notes.trim() || null,
      })
    },
    onSuccess: () => {
      toast('Comissão registrada')
      queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  return (
    <Modal
      title={`Registrar comissão de ${platform.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" icon="check" onClick={() => save.mutate()} disabled={save.isPending} loading={save.isPending}>
            Registrar
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: 1, minWidth: 150 }}>
            <label className="field__label" htmlFor={earnedOnFieldId}>Data</label>
            <TextInput id={earnedOnFieldId} value={earnedOn} onChange={setEarnedOn} type="date" />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 150 }}>
            <label className="field__label" htmlFor={amountFieldId}>Valor (R$)</label>
            <TextInput id={amountFieldId} value={amount} onChange={setAmount} placeholder="0,00" numeral />
          </div>
        </div>

        <div className="field">
          <label className="field__label" htmlFor={notesFieldId}>Notas (opcional)</label>
          <TextInput id={notesFieldId} value={notes} onChange={setNotes} placeholder="ex. comissão de outubro" />
        </div>

        <p className="chart__note">
          Soma no saldo acumulado da plataforma. Não entra em Lançamentos nem na receita do mês:
          esse dinheiro só passa a existir em conta quando for sacado.
        </p>
      </div>
    </Modal>
  )
}

function WithdrawModal({ platform, onClose }: { platform: PlatformRow; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const accounts = useAccounts()
  const [accountId, setAccountId] = useState<number | null>(null)
  const [postedOn, setPostedOn] = useState(() => todayIso())
  const [amount, setAmount] = useState(() => centsToInput(platform.balanceCents))
  const [notes, setNotes] = useState('')
  const accountFieldId = useId()
  const postedOnFieldId = useId()
  const amountFieldId = useId()
  const notesFieldId = useId()

  const options = useMemo(
    () =>
      (accounts.data?.accounts ?? []).map((account) => ({
        value: account.id,
        label: `${account.name} (${account.institution})`,
      })),
    [accounts.data],
  )

  const requested = parseMoneyInput(amount)
  const exceeds = requested !== null && requested > platform.balanceCents

  const save = useMutation({
    mutationFn: () => {
      if (accountId === null) throw new Error('escolha a conta de destino')
      if (requested === null || requested <= 0) throw new Error('informe o valor do saque')
      return api.post(`/partners/platforms/${platform.id}/withdraw`, {
        accountId,
        amountCents: Math.abs(requested),
        postedOn,
        notes: notes.trim() || null,
      })
    },
    onSuccess: () => {
      toast('Saque registrado e lançado na conta de destino')
      queryClient.invalidateQueries()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar', 'error'),
  })

  return (
    <Modal
      title={`Registrar saque de ${platform.name}`}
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
            disabled={save.isPending || exceeds}
          >
            Registrar saque
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="field">
          <label className="field__label" htmlFor={accountFieldId}>Conta de destino</label>
          <Select
            id={accountFieldId}
            value={accountId}
            options={options}
            onChange={setAccountId}
            placeholder="Escolha a conta"
          />
          <span className="field__hint">
            As mesmas contas já cadastradas no app. Para um aporte direto, escolha a conta da
            corretora.
          </span>
        </div>

        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: 1, minWidth: 150 }}>
            <label className="field__label" htmlFor={postedOnFieldId}>Data</label>
            <TextInput id={postedOnFieldId} value={postedOn} onChange={setPostedOn} type="date" />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 150 }}>
            <label className="field__label" htmlFor={amountFieldId}>Valor (R$)</label>
            <TextInput id={amountFieldId} value={amount} onChange={setAmount} placeholder="0,00" numeral />
            {exceeds ? (
              <span className="field__error">
                acima do acumulado de {money(platform.balanceCents)}
              </span>
            ) : (
              <span className="field__hint">acumulado: {money(platform.balanceCents)}</span>
            )}
          </div>
        </div>

        {platform.minWithdrawalCents > 0 && !platform.readyToWithdraw && (
          <p className="chart__note">
            <Icon name="alert" size={12} /> O acumulado ainda está abaixo do mínimo de{' '}
            {money(platform.minWithdrawalCents)} desta plataforma. O saque continua permitido: o
            mínimo é regra do parceiro, e quem sabe se ele foi liberado é você.
          </p>
        )}

        <div className="field">
          <label className="field__label" htmlFor={notesFieldId}>Notas (opcional)</label>
          <TextInput id={notesFieldId} value={notes} onChange={setNotes} placeholder="ex. saque solicitado dia 10" />
        </div>

        <p className="chart__note">
          Gera uma entrada normal em Lançamentos, na conta escolhida, categorizada como Comissões.
          É neste momento que a comissão passa a contar como receita do mês.
        </p>
      </div>
    </Modal>
  )
}

function HistoryModal({ platform, onClose }: { platform: PlatformRow; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [confirmingId, setConfirmingId] = useState<number | null>(null)

  const commissions = useQuery({
    queryKey: ['partner-commissions', platform.id],
    queryFn: () => api.get<{ commissions: CommissionRow[] }>('/partners/commissions', { platformId: platform.id }),
  })

  const remove = useMutation({
    mutationFn: (id: number) => api.del<{ removed: number }>(`/partners/commissions/${id}`),
    onSuccess: () => {
      toast('Comissão removida')
      queryClient.invalidateQueries()
      setConfirmingId(null)
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao excluir', 'error'),
  })

  const rows = commissions.data?.commissions ?? []
  const confirmingRow = rows.find((row) => row.id === confirmingId) ?? null

  return (
    <Modal
      title={`Comissões de ${platform.name}`}
      onClose={onClose}
      footer={
        <Button variant="quiet" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      {commissions.isLoading ? (
        <SkeletonLines lines={4} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="list"
          title="Nenhuma comissão lançada"
          body="Registre a primeira comissão para o saldo desta plataforma começar a acumular."
        />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Data</th>
                <th scope="col" style={{ textAlign: 'right' }}>Valor</th>
                <th scope="col">Notas</th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="tabular">{fmtDate(row.earnedOn)}</td>
                  <td className="tabular" style={{ textAlign: 'right' }}>
                    {money(row.amountCents)}
                  </td>
                  <td className="muted truncate">{row.notes ?? ''}</td>
                  <td style={{ textAlign: 'right' }}>
                    <Button
                      size="sm"
                      icon="trash"
                      title="Excluir comissão"
                      onClick={() => setConfirmingId(row.id)}
                      disabled={remove.isPending}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {confirmingRow && (
        <ConfirmDeleteModal
          title={`Excluir comissão de ${money(confirmingRow.amountCents)} de ${fmtDate(confirmingRow.earnedOn)}?`}
          body="Isso não pode ser desfeito."
          confirmLabel="Excluir comissão"
          pending={remove.isPending}
          onCancel={() => setConfirmingId(null)}
          onConfirm={() => remove.mutate(confirmingRow.id)}
        />
      )}
    </Modal>
  )
}
