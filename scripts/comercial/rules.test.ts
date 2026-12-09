import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  addDaysIso,
  companyLifecycle,
  contractBilling,
  contractEndsOn,
  daysBetweenIso,
  dealAlerts,
  mergeTrail,
  stageFromProposalStatus,
  stageFromQuoteStatus,
  stageTimeline,
  type AlertDeal,
  type LifecycleWonDeal,
} from '../../shared/comercial'

/** Comercial (docs/specs/comercial/spec.md): só a regra pura, sem banco. */

const TODAY = '2026-12-08'

describe('datas', () => {
  test('addDaysIso atravessa mês e ano', () => {
    assert.equal(addDaysIso('2026-12-30', 3), '2027-01-02')
    assert.equal(addDaysIso('2026-03-01', -1), '2026-02-28')
  })
  test('daysBetweenIso conta dias inteiros', () => {
    assert.equal(daysBetweenIso('2026-11-08', TODAY), 30)
    assert.equal(daysBetweenIso(TODAY, TODAY), 0)
    assert.equal(daysBetweenIso(TODAY, '2026-12-01'), -7)
  })
})

describe('contractEndsOn', () => {
  test('último dia coberto pelo contrato', () => {
    assert.equal(contractEndsOn('2026-01-10', 12), '2027-01-09')
    assert.equal(contractEndsOn('2026-01-01', 1), '2026-01-31')
  })
  test('início no dia 31 num mês mais curto fica no último dia', () => {
    assert.equal(contractEndsOn('2026-01-31', 1), '2026-02-27')
  })
  test('sem prazo devolve null', () => {
    assert.equal(contractEndsOn('2026-01-10', null), null)
  })
})

const openDeal = (patch: Partial<AlertDeal> = {}): AlertDeal => ({
  stage: 'meeting',
  paused: false,
  kind: 'one_off',
  valueCents: 500000,
  nextStep: 'Mandar proposta',
  nextStepOn: '2026-12-10',
  contractStart: null,
  contractMonths: null,
  autoRenew: false,
  lastMovedAt: '2026-12-01T10:00:00.000Z',
  lastTouchOn: null,
  ...patch,
})

describe('dealAlerts', () => {
  test('negócio em dia não gera alerta', () => {
    assert.deepEqual(dealAlerts(openDeal(), TODAY), [])
  })
  test('sem próximo passo (vazio ou só espaços)', () => {
    assert.deepEqual(dealAlerts(openDeal({ nextStep: '  ', nextStepOn: null }), TODAY), ['no_next_step'])
  })
  test('próximo passo atrasado só quando a data é anterior a hoje', () => {
    assert.deepEqual(dealAlerts(openDeal({ nextStepOn: TODAY }), TODAY), [])
    assert.deepEqual(dealAlerts(openDeal({ nextStepOn: '2026-12-07' }), TODAY), ['overdue_step'])
  })
  test('sem valor: nulo ou zero', () => {
    assert.deepEqual(dealAlerts(openDeal({ valueCents: null }), TODAY), ['no_value'])
    assert.deepEqual(dealAlerts(openDeal({ valueCents: 0 }), TODAY), ['no_value'])
  })
  test('parado: mais de 30 dias, 30 exatos ainda não', () => {
    assert.deepEqual(dealAlerts(openDeal({ lastMovedAt: '2026-11-08T12:00:00.000Z' }), TODAY), [])
    assert.deepEqual(dealAlerts(openDeal({ lastMovedAt: '2026-11-07T12:00:00.000Z' }), TODAY), ['stale'])
  })
  test('um toque recente zera a contagem de parado', () => {
    assert.deepEqual(dealAlerts(openDeal({ lastMovedAt: '2026-10-01T12:00:00.000Z', lastTouchOn: '2026-12-01' }), TODAY), [])
  })
  test('vários alertas juntos, em ordem fixa', () => {
    const d = openDeal({ nextStep: null, nextStepOn: null, valueCents: null, lastMovedAt: '2026-09-01T00:00:00.000Z' })
    assert.deepEqual(dealAlerts(d, TODAY), ['no_next_step', 'stale', 'no_value'])
  })
  test('pausado não gera alerta', () => {
    assert.deepEqual(dealAlerts(openDeal({ paused: true, nextStep: null, valueCents: null }), TODAY), [])
  })
  test('perdido não gera alerta', () => {
    assert.deepEqual(dealAlerts(openDeal({ stage: 'lost', nextStep: null }), TODAY), [])
  })

  const wonRecurring = (patch: Partial<AlertDeal> = {}) =>
    openDeal({ stage: 'won', kind: 'recurring', nextStep: null, contractStart: '2026-01-01', contractMonths: 12, ...patch })

  test('contrato acaba em 30 dias (inclui hoje e o 30º dia)', () => {
    // termina em 2026-12-31: 23 dias
    assert.deepEqual(dealAlerts(wonRecurring(), TODAY), ['contract_ending'])
    // termina em 2027-01-07: 30 dias exatos
    assert.deepEqual(dealAlerts(wonRecurring({ contractStart: '2026-01-08' }), TODAY), ['contract_ending'])
    // termina em 2027-01-08: 31 dias
    assert.deepEqual(dealAlerts(wonRecurring({ contractStart: '2026-01-09' }), TODAY), [])
    // termina hoje
    assert.deepEqual(dealAlerts(wonRecurring({ contractStart: '2025-12-09' }), TODAY), ['contract_ending'])
  })
  test('contrato já acabado, sem prazo ou com renovação automática não alerta', () => {
    assert.deepEqual(dealAlerts(wonRecurring({ contractStart: '2025-12-01' }), TODAY), [])
    assert.deepEqual(dealAlerts(wonRecurring({ contractMonths: null }), TODAY), [])
    assert.deepEqual(dealAlerts(wonRecurring({ autoRenew: true }), TODAY), [])
  })
  test('ganho pontual não alerta', () => {
    assert.deepEqual(dealAlerts(openDeal({ stage: 'won', nextStep: null, valueCents: null }), TODAY), [])
  })
})

const won = (patch: Partial<LifecycleWonDeal> = {}): LifecycleWonDeal => ({
  closedOn: '2026-06-01',
  kind: 'one_off',
  contractStart: null,
  contractMonths: null,
  autoRenew: false,
  ...patch,
})

describe('companyLifecycle', () => {
  test('sem histórico vale o manual', () => {
    assert.equal(companyLifecycle({ manual: 'lead', wonDeals: [], revenueDates: [], today: TODAY }), 'lead')
    assert.equal(companyLifecycle({ manual: 'qualified', wonDeals: [], revenueDates: [], today: TODAY }), 'qualified')
  })
  test('negócio ganho nos últimos 12 meses: cliente, o manual não importa', () => {
    assert.equal(companyLifecycle({ manual: 'lead', wonDeals: [won()], revenueDates: [], today: TODAY }), 'client')
  })
  test('12 meses exatos ainda é cliente; um dia antes é antigo', () => {
    assert.equal(companyLifecycle({ manual: 'lead', wonDeals: [won({ closedOn: '2025-12-08' })], revenueDates: [], today: TODAY }), 'client')
    assert.equal(companyLifecycle({ manual: 'lead', wonDeals: [won({ closedOn: '2025-12-07' })], revenueDates: [], today: TODAY }), 'former')
  })
  test('só receita ligada também conta', () => {
    assert.equal(companyLifecycle({ manual: 'lead', wonDeals: [], revenueDates: ['2026-11-20'], today: TODAY }), 'client')
    assert.equal(companyLifecycle({ manual: 'lead', wonDeals: [], revenueDates: ['2024-03-01'], today: TODAY }), 'former')
  })
  test('recorrente com contrato vigente: cliente recorrente', () => {
    const r = won({ kind: 'recurring', closedOn: '2026-01-01', contractStart: '2026-01-01', contractMonths: 12 })
    assert.equal(companyLifecycle({ manual: 'lead', wonDeals: [r], revenueDates: [], today: TODAY }), 'recurring_client')
  })
  test('recorrente sem prazo ou com renovação automática continua vigente', () => {
    const noTerm = won({ kind: 'recurring', closedOn: '2024-01-01', contractStart: '2024-01-01', contractMonths: null })
    const renew = won({ kind: 'recurring', closedOn: '2024-01-01', contractStart: '2024-01-01', contractMonths: 6, autoRenew: true })
    assert.equal(companyLifecycle({ manual: 'lead', wonDeals: [noTerm], revenueDates: [], today: TODAY }), 'recurring_client')
    assert.equal(companyLifecycle({ manual: 'lead', wonDeals: [renew], revenueDates: [], today: TODAY }), 'recurring_client')
  })
  test('recorrente com contrato vencido cai para cliente ou antigo', () => {
    const ended = won({ kind: 'recurring', closedOn: '2026-01-01', contractStart: '2026-01-01', contractMonths: 6 })
    assert.equal(companyLifecycle({ manual: 'lead', wonDeals: [ended], revenueDates: [], today: TODAY }), 'client')
    const old = won({ kind: 'recurring', closedOn: '2023-01-01', contractStart: '2023-01-01', contractMonths: 6 })
    assert.equal(companyLifecycle({ manual: 'lead', wonDeals: [old], revenueDates: [], today: TODAY }), 'former')
  })
  test('recorrente que ainda não começou não é vigente', () => {
    const future = won({ kind: 'recurring', closedOn: '2026-12-01', contractStart: '2027-01-01', contractMonths: 12 })
    assert.equal(companyLifecycle({ manual: 'lead', wonDeals: [future], revenueDates: [], today: TODAY }), 'client')
  })
})

describe('mapeamento de status para estágio', () => {
  test('cotação', () => {
    assert.deepEqual(stageFromQuoteStatus('draft'), { stage: 'contact', paused: false })
    assert.deepEqual(stageFromQuoteStatus('sent'), { stage: 'proposal_sent', paused: false })
    assert.deepEqual(stageFromQuoteStatus('in_review'), { stage: 'negotiation', paused: false })
    assert.deepEqual(stageFromQuoteStatus('needs_changes'), { stage: 'negotiation', paused: false })
    assert.deepEqual(stageFromQuoteStatus('paused'), { stage: 'negotiation', paused: true })
    assert.deepEqual(stageFromQuoteStatus('approved'), { stage: 'won', paused: false })
    assert.deepEqual(stageFromQuoteStatus('rejected'), { stage: 'lost', paused: false })
  })
  test('orçamento', () => {
    assert.deepEqual(stageFromProposalStatus('draft'), { stage: 'contact', paused: false })
    assert.deepEqual(stageFromProposalStatus('sent'), { stage: 'proposal_sent', paused: false })
    assert.deepEqual(stageFromProposalStatus('negotiating'), { stage: 'negotiation', paused: false })
    assert.deepEqual(stageFromProposalStatus('paused'), { stage: 'negotiation', paused: true })
    assert.deepEqual(stageFromProposalStatus('approved'), { stage: 'won', paused: false })
    assert.deepEqual(stageFromProposalStatus('rejected'), { stage: 'lost', paused: false })
  })
})

describe('stageTimeline', () => {
  test('um trecho por estágio, o último vai até hoje', () => {
    const t = stageTimeline(
      [
        { fromStage: null, toStage: 'contact', paused: false, changedAt: '2026-11-01T10:00:00.000Z' },
        { fromStage: 'contact', toStage: 'meeting', paused: false, changedAt: '2026-11-05T09:00:00.000Z' },
        { fromStage: 'meeting', toStage: 'proposal_sent', paused: false, changedAt: '2026-11-20T09:00:00.000Z' },
      ],
      TODAY,
    )
    assert.deepEqual(t, [
      { stage: 'contact', from: '2026-11-01', to: '2026-11-05', days: 4 },
      { stage: 'meeting', from: '2026-11-05', to: '2026-11-20', days: 15 },
      { stage: 'proposal_sent', from: '2026-11-20', to: null, days: 18 },
    ])
  })
  test('pausar e despausar não abre trecho novo', () => {
    const t = stageTimeline(
      [
        { fromStage: null, toStage: 'contact', paused: false, changedAt: '2026-11-01T10:00:00.000Z' },
        { fromStage: 'contact', toStage: 'contact', paused: true, changedAt: '2026-11-03T10:00:00.000Z' },
        { fromStage: 'contact', toStage: 'contact', paused: false, changedAt: '2026-11-06T10:00:00.000Z' },
      ],
      TODAY,
    )
    assert.deepEqual(t, [{ stage: 'contact', from: '2026-11-01', to: null, days: 37 }])
  })
  test('desfecho fecha a linha no dia do desfecho', () => {
    const t = stageTimeline(
      [
        { fromStage: null, toStage: 'contact', paused: false, changedAt: '2026-11-01T10:00:00.000Z' },
        { fromStage: 'contact', toStage: 'won', paused: false, changedAt: '2026-11-10T10:00:00.000Z' },
      ],
      TODAY,
    )
    assert.deepEqual(t, [
      { stage: 'contact', from: '2026-11-01', to: '2026-11-10', days: 9 },
      { stage: 'won', from: '2026-11-10', to: '2026-11-10', days: 0 },
    ])
  })
  test('histórico vazio devolve lista vazia', () => {
    assert.deepEqual(stageTimeline([], TODAY), [])
  })
})

describe('contractBilling', () => {
  test('contrato com prazo: pago, a receber, previsto e faltando', () => {
    const b = contractBilling({
      start: '2026-09-15',
      months: 6,
      monthlyCents: 100000,
      today: TODAY,
      entries: [
        { period: '2026-09', status: 'paid', amountCents: 100000 },
        { period: '2026-10', status: 'paid', amountCents: 100000 },
        { period: '2026-11', status: 'pending', amountCents: 100000 },
        { period: '2026-12', status: 'forecast', amountCents: 100000 },
      ],
    })
    assert.deepEqual(
      b.months.map((m) => [m.period, m.status]),
      [
        ['2026-09', 'paid'],
        ['2026-10', 'paid'],
        ['2026-11', 'pending'],
        ['2026-12', 'forecast'],
        ['2027-01', 'missing'],
        ['2027-02', 'missing'],
      ],
    )
    assert.equal(b.paidCents, 200000)
    assert.equal(b.pendingCents, 100000)
    // dez (previsto, não lançado) + jan + fev
    assert.equal(b.toInvoiceCents, 300000)
    assert.equal(b.endsOn, '2027-03-14')
  })
  test('mês com pagamento parcial conta a diferença como a faturar', () => {
    const b = contractBilling({
      start: '2026-12-01',
      months: 1,
      monthlyCents: 100000,
      today: TODAY,
      entries: [{ period: '2026-12', status: 'paid', amountCents: 40000 }],
    })
    assert.equal(b.months[0]!.status, 'paid')
    assert.equal(b.toInvoiceCents, 60000)
  })
  test('pago vence pendente vence previsto no mesmo mês', () => {
    const b = contractBilling({
      start: '2026-12-01',
      months: 1,
      monthlyCents: 100000,
      today: TODAY,
      entries: [
        { period: '2026-12', status: 'forecast', amountCents: 100000 },
        { period: '2026-12', status: 'pending', amountCents: 50000 },
        { period: '2026-12', status: 'paid', amountCents: 50000 },
      ],
    })
    assert.equal(b.months[0]!.status, 'paid')
    assert.equal(b.months[0]!.amountCents, 100000)
    assert.equal(b.toInvoiceCents, 0)
  })
  test('sem prazo vai até dois meses depois de hoje', () => {
    const b = contractBilling({ start: '2026-11-10', months: null, monthlyCents: 100000, today: TODAY, entries: [] })
    assert.deepEqual(
      b.months.map((m) => m.period),
      ['2026-11', '2026-12', '2027-01', '2027-02'],
    )
    assert.equal(b.endsOn, null)
  })
  test('meses passados sem nada são atrasados, não "a faturar" no futuro', () => {
    const b = contractBilling({ start: '2026-10-01', months: 3, monthlyCents: 100000, today: TODAY, entries: [] })
    assert.deepEqual(
      b.months.map((m) => m.status),
      ['missing', 'missing', 'missing'],
    )
    assert.equal(b.toInvoiceCents, 300000)
  })
})

describe('mergeTrail', () => {
  test('mais recente primeiro; no mesmo dia, pelo horário', () => {
    const t = mergeTrail([
      { key: 'a', date: '2026-12-01', at: '2026-12-01T09:00:00.000Z' },
      { key: 'b', date: '2026-12-05', at: null },
      { key: 'c', date: '2026-12-01', at: '2026-12-01T15:00:00.000Z' },
      { key: 'd', date: '2026-12-05', at: '2026-12-05T08:00:00.000Z' },
    ])
    assert.deepEqual(
      t.map((x) => x.key),
      ['d', 'b', 'c', 'a'],
    )
  })
})
