import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  addMonths,
  compareWishes,
  monthlyReserveCents,
  monthsUntil,
  wishLinkWindow,
  wishlistSummary,
  type WishCalcItem,
} from '../../shared/wishlist'

const wish = (over: Partial<WishCalcItem>): WishCalcItem => ({
  scope: 'pessoal',
  priority: 'media',
  status: 'wanted',
  estimatedCents: 10_000,
  targetMonth: null,
  boughtOn: null,
  paidCents: null,
  ...over,
})

describe('meses', () => {
  test('monthsUntil conta os dois meses e vira o ano', () => {
    assert.equal(monthsUntil('2026-12', '2026-12'), 1)
    assert.equal(monthsUntil('2026-12', '2027-02'), 3)
    assert.equal(monthsUntil('2026-12', '2026-10'), 0)
  })
  test('addMonths vira o ano nos dois sentidos', () => {
    assert.equal(addMonths('2026-12', 1), '2027-01')
    assert.equal(addMonths('2027-01', -1), '2026-12')
    assert.equal(addMonths('2026-05', 12), '2027-05')
  })
})

describe('reserva mensal', () => {
  test('divide a estimativa pelos meses até o alvo, arredondando para cima', () => {
    assert.equal(monthlyReserveCents({ estimatedCents: 100_000, targetMonth: '2027-02' }, '2026-12'), 33_334)
  })
  test('mês atual ou atrasado pede o valor inteiro', () => {
    assert.equal(monthlyReserveCents({ estimatedCents: 5_000, targetMonth: '2026-12' }, '2026-12'), 5_000)
    assert.equal(monthlyReserveCents({ estimatedCents: 5_000, targetMonth: '2026-09' }, '2026-12'), 5_000)
  })
  test('sem mês ou sem estimativa não tem reserva', () => {
    assert.equal(monthlyReserveCents({ estimatedCents: null, targetMonth: '2027-01' }, '2026-12'), null)
    assert.equal(monthlyReserveCents({ estimatedCents: 5_000, targetMonth: null }, '2026-12'), null)
  })
})

describe('ordem', () => {
  test('mês mais perto primeiro, sem mês no fim, prioridade no mesmo mês', () => {
    const list = [
      { name: 'C', targetMonth: null, priority: 'alta' as const },
      { name: 'B', targetMonth: '2027-01', priority: 'baixa' as const },
      { name: 'A', targetMonth: '2027-01', priority: 'alta' as const },
      { name: 'D', targetMonth: '2026-11', priority: 'baixa' as const },
    ]
    assert.deepEqual(list.sort(compareWishes).map((w) => w.name), ['D', 'A', 'B', 'C'])
  })
})

describe('resumo', () => {
  const options = { currentPeriod: '2026-12', year: '2026' }

  test('soma o que está em aberto por escopo e conta os sem estimativa', () => {
    const s = wishlistSummary(
      [wish({ estimatedCents: 30_000 }), wish({ scope: 'casa', estimatedCents: 50_000 }), wish({ estimatedCents: null })],
      options,
    )
    assert.equal(s.openCents, 80_000)
    assert.equal(s.openCount, 3)
    assert.equal(s.missingEstimate, 1)
    assert.deepEqual(s.openByScope, { pessoal: 30_000, casa: 50_000, pets: 0, bebe: 0, rafa: 0 })
  })

  test('próximos 3 meses incluem os atrasados e não os de depois', () => {
    const s = wishlistSummary(
      [
        wish({ targetMonth: '2026-10', estimatedCents: 1_000 }),
        wish({ targetMonth: '2026-12', estimatedCents: 2_000 }),
        wish({ targetMonth: '2027-02', estimatedCents: 4_000 }),
        wish({ targetMonth: '2027-03', estimatedCents: 8_000 }),
      ],
      options,
    )
    assert.equal(s.nextCents, 7_000)
    assert.equal(s.nextCount, 3)
    assert.equal(s.overdueCount, 1)
  })

  test('reserva mensal soma só os que têm mês e estimativa', () => {
    const s = wishlistSummary(
      [wish({ targetMonth: '2027-01', estimatedCents: 20_000 }), wish({ targetMonth: null, estimatedCents: 99_000 })],
      options,
    )
    assert.equal(s.monthlyReserveCents, 10_000)
  })

  test('comprados contam só no ano, com a economia contra a estimativa', () => {
    const s = wishlistSummary(
      [
        wish({ status: 'bought', boughtOn: '2026-03-10', paidCents: 9_000, estimatedCents: 10_000, scope: 'casa' }),
        wish({ status: 'bought', boughtOn: '2026-05-01', paidCents: 5_000, estimatedCents: null }),
        wish({ status: 'bought', boughtOn: '2025-12-30', paidCents: 70_000 }),
      ],
      options,
    )
    assert.equal(s.boughtYearCents, 14_000)
    assert.equal(s.boughtYearCount, 2)
    assert.deepEqual(s.boughtYearByScope, { pessoal: 5_000, casa: 9_000, pets: 0, bebe: 0, rafa: 0 })
    assert.equal(s.savedVsEstimateCents, 1_000)
    assert.equal(s.openCount, 0)
  })

  test('plano: atrasado, os meses a partir do atual (mesmo vazios) e sem data no fim', () => {
    const s = wishlistSummary(
      [
        wish({ targetMonth: '2026-08', estimatedCents: 1_000 }),
        wish({ targetMonth: '2027-01', estimatedCents: 2_000, scope: 'casa' }),
        wish({ targetMonth: null, estimatedCents: 3_000 }),
        wish({ targetMonth: '2028-01', estimatedCents: 4_000 }),
      ],
      { ...options, months: 3 },
    )
    assert.deepEqual(
      s.plan.map((b) => [b.key, b.cents.pessoal, b.cents.casa, b.count]),
      [
        ['atrasado', 1_000, 0, 1],
        ['2026-12', 0, 0, 0],
        ['2027-01', 0, 2_000, 1],
        ['2027-02', 0, 0, 0],
        ['sem-data', 3_000, 0, 1],
      ],
    )
  })
})

test('janela de vínculo: 3 dias antes a 7 depois', () => {
  assert.deepEqual(wishLinkWindow('2026-12-30'), { from: '2026-12-27', to: '2027-01-06' })
})
