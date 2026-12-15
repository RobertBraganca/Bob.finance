import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { cardAmountCents, classifyCardTxn, classifyCardTxns, importsCardTxn, vanishedCardRows } from '../../shared/cardLedger'

const t = (description: string, amount = 10, category: string | null = null, postedOn = '2026-12-07') => ({ description, amount, category, postedOn })

describe('classifyCardTxn', () => {
  test('compra comum fica para as regras', () => {
    assert.equal(classifyCardTxn(t('MP *LANCHESDARAY', 48, 'Eating out')), null)
    assert.equal(classifyCardTxn(t('Pagamento de pix', 30, 'Transfer - PIX')), null)
  })
  test('pagamento da fatura', () => {
    assert.equal(classifyCardTxn(t('Pagamento recebido', -400, 'Credit card payment')), 'payment')
    assert.equal(classifyCardTxn(t('PAGAMENTO ON LINE', -400, 'Shopping')), 'payment')
    assert.equal(classifyCardTxn(t('pgto fatura atraso', -50)), 'payment')
  })
  test('movimento interno da fatura é ajuste', () => {
    for (const d of ['Saldo em atraso', 'Crédito de atraso', 'Crédito de parcelamento', 'Crédito de rotativo', 'Renegociação de pendências', 'PARCELA NEGOC AMIGAVEL', 'AJUSTE A DEBITO', 'PARC SALDO TOT 6/12']) {
      assert.equal(classifyCardTxn(t(d)), 'adjustment', d)
    }
  })
  test('encargo de renegociação continua sendo encargo', () => {
    assert.equal(classifyCardTxn(t('IOF Complementar por renegociação')), 'charge')
    assert.equal(classifyCardTxn(t('Multa de atraso de renegociação de pendências')), 'charge')
    assert.equal(classifyCardTxn(t('Estorno de IOF Complementar por renegociação', -1)), 'charge')
  })
  test('juros, IOF, multa, estornos e descontos', () => {
    for (const d of ['Juros de atraso', 'IOF DIARIO ROTATIVO', 'MULTA POR ATRASO', 'JUROS DE MORA', 'ENCARGOS ROTATIVO', 'REV JUROS PROJETADOS', 'Desconto de antecipação']) {
      assert.equal(classifyCardTxn(t(d)), 'charge', d)
    }
  })
  test('tarifa e cashback', () => {
    assert.equal(classifyCardTxn(t('DEB DESP COBRANCA CARTAO', 9)), 'fee')
    assert.equal(classifyCardTxn(t('Anuidade 3/12', 9)), 'fee')
    assert.equal(classifyCardTxn(t('Cashback', -2, 'Cashback')), 'cashback')
  })
})

describe('classifyCardTxns', () => {
  test('encerramento de dívida que anula um encargo do mesmo dia vira encargo', () => {
    const kinds = classifyCardTxns([t('Juros de dívida encerrada', 2.41), t('Encerramento de dívida', -2.41), t('Encerramento de dívida', -50.38)])
    assert.deepEqual(kinds, ['charge', 'charge', 'adjustment'])
  })
  test('antecipação de um parcelamento de fatura é ajuste; a de uma compra continua compra', () => {
    const kinds = classifyCardTxns([
      { ...t('PARC SALDO TOT', 96), purchaseDate: '2025-10-25', totalInstallments: 12 },
      { ...t('ANTECIPACAO PARCELA', 148), purchaseDate: '2025-10-25T00:00:00Z', totalInstallments: 12 },
      { ...t('ANTECIPACAO PARCELA', 50), purchaseDate: '2026-01-10', totalInstallments: 4 },
    ])
    assert.deepEqual(kinds, ['adjustment', 'adjustment', null])
  })
  test('em outro dia não anula', () => {
    const kinds = classifyCardTxns([t('Juros de dívida encerrada', 2.41, null, '2026-12-06'), t('Encerramento de dívida', -2.41)])
    assert.deepEqual(kinds, ['charge', 'adjustment'])
  })
})

describe('valores e filtro', () => {
  test('gasto sai negativo, crédito positivo', () => {
    assert.equal(cardAmountCents(48), -4800)
    assert.equal(cardAmountCents(-400.73), 40073)
    assert.equal(cardAmountCents(0.1 + 0.2), -30)
  })
  test('entra confirmado ou em aberto, nunca com data futura', () => {
    assert.equal(importsCardTxn({ postedOn: '2026-12-14', status: 'PENDING' }, '2026-12-14'), true)
    assert.equal(importsCardTxn({ postedOn: '2026-12-01', status: 'POSTED' }, '2026-12-14'), true)
    assert.equal(importsCardTxn({ postedOn: '2026-12-26', status: 'PENDING' }, '2026-12-14'), false)
  })
  test('sumiu da Pluggy só conta nos últimos 60 dias', () => {
    const ledger = [
      { externalId: 'a', postedOn: '2026-12-10' },
      { externalId: 'b', postedOn: '2026-12-10' },
      { externalId: 'c', postedOn: '2026-09-01' },
      { externalId: null, postedOn: '2026-12-10' },
    ]
    assert.deepEqual(vanishedCardRows(ledger, new Set(['a']), '2026-12-14').map((r) => r.externalId), ['b'])
  })
})
