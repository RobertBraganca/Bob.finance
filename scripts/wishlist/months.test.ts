import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  daysLeftInMonth,
  groupByStore,
  monthSections,
  planColumns,
  planSentences,
  readableShare,
  storeName,
  targetMonthOf,
  topStores,
  wishSuggestions,
  type MonthWish,
} from '../../src/pages/grocery/wishlist/wishMonths'

let nextId = 1
const wish = (over: Partial<MonthWish>): MonthWish => ({
  id: nextId++,
  name: `Desejo ${nextId}`,
  scope: 'casa',
  priority: 'media',
  estimatedCents: 10_000,
  targetMonth: '2026-12',
  url: null,
  ...over,
})
const ML = 'https://produto.mercadolivre.com.br/MLB-123'
const AMZ = 'https://www.amazon.com.br/dp/X'

describe('loja pelo link', () => {
  test('mapeia as lojas conhecidas pelo hostname, sem www', () => {
    assert.equal(storeName(ML), 'Mercado Livre')
    assert.equal(storeName(AMZ), 'Amazon')
    assert.equal(storeName('https://www.magazineluiza.com.br/x'), 'Magalu')
    assert.equal(storeName('https://magalu.com/x'), 'Magalu')
    assert.equal(storeName('https://www.madeiramadeira.com.br/p'), 'MadeiraMadeira')
    assert.equal(storeName('https://www.casasbahia.com.br/p'), 'Casas Bahia')
    assert.equal(storeName('https://shopee.com.br/p'), 'Shopee')
    assert.equal(storeName('https://www.telhanorte.com.br/p'), 'Telhanorte')
    assert.equal(storeName('https://www.leroymerlin.com.br/p'), 'Leroy Merlin')
  })
  test('loja desconhecida vira o domínio com inicial maiúscula; link sem esquema também', () => {
    assert.equal(storeName('https://www.tokstok.com.br/sofa'), 'Tokstok')
    assert.equal(storeName('loja.exemplo.com/item'), 'Exemplo')
  })
  test('sem link ou link ilegível dá null', () => {
    assert.equal(storeName(null), null)
    assert.equal(storeName('http://'), null)
  })
  test('agrupa por loja, sem link em "Sem loja", maior valor primeiro; top 3 + outras', () => {
    const list = [
      wish({ url: ML, estimatedCents: 5_000 }),
      wish({ url: ML, estimatedCents: 7_000 }),
      wish({ url: AMZ, estimatedCents: 20_000 }),
      wish({ url: null, estimatedCents: 1_000 }),
      wish({ url: 'https://shopee.com.br/a', estimatedCents: 500 }),
      wish({ url: 'https://tokstok.com.br/a', estimatedCents: 300 }),
    ]
    assert.deepEqual(
      groupByStore(list).map((g) => [g.store, g.cents, g.count]),
      [
        ['Amazon', 20_000, 1],
        ['Mercado Livre', 12_000, 2],
        ['Sem loja', 1_000, 1],
        ['Shopee', 500, 1],
        ['Tokstok', 300, 1],
      ],
    )
    const top = topStores(list)
    assert.equal(top.top.length, 3)
    assert.deepEqual(top.others, { stores: 2, cents: 800, count: 2 })
  })
})

describe('mês alvo e seções', () => {
  test('o mês atual quando tem desejo; senão o próximo que tem', () => {
    assert.deepEqual(targetMonthOf([wish({ targetMonth: '2026-12' })], '2026-12'), { month: '2026-12', isCurrent: true })
    assert.deepEqual(targetMonthOf([wish({ targetMonth: '2027-03' }), wish({ targetMonth: '2027-02' }), wish({ targetMonth: '2026-10' })], '2026-12'), {
      month: '2027-02',
      isCurrent: false,
    })
    assert.deepEqual(targetMonthOf([wish({ targetMonth: null })], '2026-12'), { month: '2026-12', isCurrent: true })
  })
  test('atrasados, alvo, seguinte, mais pra frente e sem data', () => {
    const list = [
      wish({ targetMonth: '2026-10' }),
      wish({ targetMonth: '2026-12' }),
      wish({ targetMonth: '2027-01' }),
      wish({ targetMonth: '2027-02' }),
      wish({ targetMonth: '2027-05' }),
      wish({ targetMonth: null }),
    ]
    const secs = monthSections(list, '2026-12', '2026-12')
    assert.deepEqual(
      secs.map((s) => [s.key, s.items.length]),
      [
        ['atrasados', 1],
        ['alvo', 1],
        ['seguinte', 1],
        ['depois', 2],
        ['sem-data', 1],
      ],
    )
    assert.equal(secs[1]!.title, 'Dezembro de 2026')
    assert.equal(secs[3]!.title, 'Mais pra frente')
  })
  test('dias até o fim do mês', () => {
    assert.equal(daysLeftInMonth('2026-12-16'), 15)
    assert.equal(daysLeftInMonth('2026-02-28'), 0)
    assert.equal(daysLeftInMonth('2028-02-01'), 28)
  })
})

describe('plano por mês', () => {
  test('atrasado, meses vazios do intervalo e sem data', () => {
    const list = [wish({ targetMonth: '2026-11', estimatedCents: 1 }), wish({ targetMonth: '2027-02', estimatedCents: 5 }), wish({ targetMonth: null, estimatedCents: 7 })]
    const cols = planColumns(list, '2026-12')
    assert.deepEqual(
      cols.map((c) => [c.key, c.cents, c.count]),
      [
        ['atrasado', 1, 1],
        ['2026-12', 0, 0],
        ['2027-01', 0, 0],
        ['2027-02', 5, 1],
        ['sem-data', 7, 1],
      ],
    )
  })
  test('frases: o mês seguinte que pede mais e os meses livres', () => {
    const list = [wish({ targetMonth: '2026-12', estimatedCents: 10_000 }), wish({ targetMonth: '2027-01', estimatedCents: 30_000 }), wish({ targetMonth: '2027-04' })]
    const s = planSentences(planColumns(list, '2026-12'), '2026-12')
    assert.equal(s.length, 2)
    assert.match(s[0]!, /^Janeiro pede R\$\s300,00, mais que dezembro\.$/u)
    assert.equal(s[1], 'Fevereiro e março estão livres para remarcar.')
  })
})

describe('sugestões', () => {
  test('fração legível', () => {
    assert.equal(readableShare(1, 3), 'um terço')
    assert.equal(readableShare(50, 100), 'metade')
    assert.equal(readableShare(41, 100), '41%')
  })
  test('carrinho, loja dominante e atrasados, no máximo 3', () => {
    const list = [
      wish({ targetMonth: '2026-10', url: ML, estimatedCents: 1_000 }),
      wish({ targetMonth: '2026-11', url: ML, estimatedCents: 2_000 }),
      wish({ targetMonth: '2026-12', url: ML, estimatedCents: 3_000 }),
      wish({ targetMonth: '2026-12', url: AMZ, estimatedCents: 50_000 }),
      wish({ targetMonth: '2026-12', url: AMZ, estimatedCents: 40_000 }),
      wish({ targetMonth: '2026-12', url: null, estimatedCents: 5_000 }),
    ]
    const s = wishSuggestions(list, '2026-12', '2026-12')
    assert.deepEqual(
      s.map((x) => x.kind),
      ['carrinho', 'loja', 'atrasados'],
    )
    assert.equal(s[0]!.title, 'Feche um carrinho no Mercado Livre')
    assert.match(s[0]!.body, /^3 desejos até dezembro, os 2 atrasados inclusive: R\$\s60,00 num pedido só\.$/u)
    assert.equal(s[1]!.title, 'Os 2 maiores do mês são da Amazon')
    assert.equal(s[2]!.title, '2 desejos atrasados')
    assert.match(s[2]!.body, /para out\/26 e nov\/26\.$/)
  })
  test('nada se aplica: sem sugestões', () => {
    const list = [wish({ targetMonth: '2026-12', url: null }), wish({ targetMonth: '2027-01', url: ML })]
    assert.deepEqual(wishSuggestions(list, '2026-12', '2026-12'), [])
  })
})
