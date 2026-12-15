/**
 * Compras do cartão como lançamentos do app (decisions/0048). Puro: decide
 * se um lançamento da conta de cartão da Pluggy entra, com que valor e que
 * TAG ele já recebe pronta.
 *
 * Sinal: na Pluggy, no cartão, positivo é gasto (compra, juros) e negativo
 * é crédito (pagamento, estorno). No app, a conta do cartão segue o resto
 * do razão: gasto é negativo.
 *
 * O pagamento da fatura já é transferência do lado da conta corrente
 * (specs/credit-cards); do lado do cartão ele também é transferência, e a
 * compra passa a ser a despesa. Assim o gasto conta uma vez só.
 */

export type CardLedgerInput = {
  /** data de lançamento (YYYY-MM-DD, fuso de São Paulo) */
  postedOn: string
  status: 'POSTED' | 'PENDING'
  /** valor como veio da Pluggy (positivo = gasto) */
  amount: number
  description: string
  category?: string | null
  /** data da compra original (parcelas); YYYY-MM-DD ou ISO */
  purchaseDate?: string | null
  totalInstallments?: number | null
}

/**
 * O que a TAG pronta representa:
 * - `payment`: pagamento da fatura (transferência, o outro lado da conta corrente);
 * - `adjustment`: movimento interno da fatura (saldo levado, renegociação,
 *   crédito de parcelamento): nem gasto nem receita;
 * - `charge`: juros, IOF, multa e os estornos deles;
 * - `fee`: tarifa e anuidade;
 * - `cashback`.
 * `null`: compra comum, categorizada pelas regras e pela memória.
 */
export type CardLedgerKind = 'payment' | 'adjustment' | 'charge' | 'fee' | 'cashback'

const ADJUSTMENT =
  /saldo em (atraso|rotativo)|rotativo saldo financiado|cr[eé]dito de (atraso|parcelamento|rotativo)|^renegocia[cç][aã]o de pend|encerramento de d[ií]vida|negoc amigavel|valor pst|pg ent pst|ajuste a (credito|debito)|parc saldo tot|limite convertido em saldo|saldo adicionado na sua conta/i
const PAYMENT = /pagamento (recebido|de fatura|on ?line|efetuado)|pgto fatura/i
const FEE = /tarifa|anuidade|desp cobranca/i
const CHARGE = /juros|iof|multa|mora\b|encargo|rotativo|amortizacao de juros|desconto de antecipa|desconto \(nu/i
const CASHBACK = /cashback/i

export function classifyCardTxn(t: Pick<CardLedgerInput, 'description' | 'category'>): CardLedgerKind | null {
  const d = t.description.trim()
  // Ajuste antes de encargo: "Crédito de rotativo" é o saldo levado, não juros.
  if (ADJUSTMENT.test(d)) return 'adjustment'
  if (t.category === 'Credit card payment' || PAYMENT.test(d)) return 'payment'
  if (FEE.test(d)) return 'fee'
  if (CHARGE.test(d)) return 'charge'
  if (t.category === 'Cashback' || CASHBACK.test(d)) return 'cashback'
  return null
}

/**
 * Classifica a lista inteira de uma vez. Além de `classifyCardTxn`:
 * - um crédito de ajuste ("Encerramento de dívida") com o mesmo valor e no
 *   mesmo dia de um encargo é o banco anulando aquele encargo, então vira
 *   encargo também e os dois se cancelam na TAG de juros (mesma regra do
 *   resumo do cartão, `summarizeCard`);
 * - uma parcela da mesma compra (data da compra e total de parcelas) de um
 *   parcelamento de fatura é ajuste também: "ANTECIPACAO PARCELA 12/12" de
 *   um "PARC SALDO TOT 6/12" adianta o saldo levado, não uma compra.
 */
export function classifyCardTxns(
  list: Array<Pick<CardLedgerInput, 'postedOn' | 'amount' | 'description' | 'category' | 'purchaseDate' | 'totalInstallments'>>,
): Array<CardLedgerKind | null> {
  const kinds = list.map(classifyCardTxn)
  const purchaseKey = (t: (typeof list)[number]) =>
    t.purchaseDate && (t.totalInstallments ?? 0) > 1 ? `${t.purchaseDate.slice(0, 10)}|${t.totalInstallments}` : null
  const financed = new Set(list.filter((_, i) => kinds[i] === 'adjustment').map(purchaseKey).filter((k): k is string => k !== null))
  list.forEach((t, i) => {
    const k = purchaseKey(t)
    if (kinds[i] === null && k !== null && financed.has(k)) kinds[i] = 'adjustment'
  })
  const charges = new Map<string, number>()
  list.forEach((t, i) => {
    if (kinds[i] === 'charge' && t.amount > 0) {
      const k = `${t.postedOn}|${Math.round(t.amount * 100)}`
      charges.set(k, (charges.get(k) ?? 0) + 1)
    }
  })
  list.forEach((t, i) => {
    if (kinds[i] !== 'adjustment' || t.amount >= 0) return
    const k = `${t.postedOn}|${Math.round(-t.amount * 100)}`
    const n = charges.get(k) ?? 0
    if (n === 0) return
    charges.set(k, n - 1)
    kinds[i] = 'charge'
  })
  return kinds
}

/** Valor no app (centavos): o gasto do cartão sai negativo, o crédito positivo. */
export const cardAmountCents = (amount: number): number => -Math.round(amount * 100)

/**
 * Entra no app: confirmado ou ainda em aberto na fatura (a compra de hoje é
 * gasto de hoje, mesmo antes de a fatura fechar), nunca com data futura
 * (parcela que a Pluggy já lista para o mês que vem entra quando chegar o
 * dia dela).
 */
export const importsCardTxn = (t: Pick<CardLedgerInput, 'postedOn' | 'status'>, today: string): boolean =>
  (t.status === 'POSTED' || t.status === 'PENDING') && t.postedOn <= today

/**
 * Em aberto que sumiu da Pluggy: o banco troca ou cancela a compra pendente
 * (pré-autorização de posto, compra estornada antes de fechar). Só olha os
 * últimos `windowDays` dias: depois disso, sumir é a Pluggy deixando de
 * guardar o histórico, não o banco desfazendo a compra.
 */
export function vanishedCardRows<T extends { externalId: string | null; postedOn: string }>(
  ledger: T[],
  fetchedIds: Set<string>,
  today: string,
  windowDays = 60,
): T[] {
  const start = new Date(`${today}T00:00:00Z`)
  start.setUTCDate(start.getUTCDate() - windowDays)
  const floor = start.toISOString().slice(0, 10)
  return ledger.filter((r) => r.externalId !== null && r.postedOn >= floor && !fetchedIds.has(r.externalId))
}
