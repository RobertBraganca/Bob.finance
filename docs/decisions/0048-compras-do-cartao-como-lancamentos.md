# 0048. Compras do cartão como lançamentos, numa conta de cartão fora dos saldos

Status: aceita (14/12/2026; implementada em `specs/open-finance-sync`, seção "Compras do cartão")

## Contexto
A revisão do Open Finance de 14/12/2026 mostrou ~690 compras de cartão em
12 meses na Pluggy, em quatro cartões, e nenhuma no app: pela decisão 0044
só o resumo do cartão era sincronizado. Como o pagamento da fatura é
transferência (`specs/credit-cards`), tudo o que passa pelo cartão ficava
fora de Orçamento, DRE e gráficos de gasto. O usuário pediu as compras no
sistema, com os 12 meses que a Pluggy guarda.

## Decisão
1. **Uma conta do app por cartão** (`kind = 'credit_card'`), ligada à mesma
   conta de cartão da Pluggy do resumo por uma conexão bancária comum: a
   sincronização, a categorização e a entrada direta (0039) são as mesmas
   das contas correntes.
2. **A compra é a despesa; o pagamento da fatura continua transferência**
   dos dois lados. O gasto conta uma vez.
3. **Movimentos internos da fatura** (saldo levado, renegociação,
   parcelamento da fatura) são transferência ("Ajuste de fatura"); juros,
   IOF e multas são despesa financeira.
4. **Conta de cartão fora dos saldos**: a dívida do cartão continua vindo do
   resumo; somar o "saldo" da conta do cartão contaria a dívida duas vezes.
5. **Em aberto entra**: a compra pendente na fatura já é gasto; o que o
   banco muda ou cancela é alinhado a cada sincronização.
6. **Cartão pago pela PJ é gasto da empresa**.

## Alternativas consideradas
- **Lançar as compras na conta corrente que paga a fatura**: mistura o
  extrato do banco com o do cartão e quebra o saldo conferido.
- **Despesa no cartão e pagamento da fatura excluído dos totais por regra**:
  o pagamento já é transferência, então nada a excluir; a conta própria é
  o que separa o saldo.
- **Só confirmados**: o mês corrente ficaria sem o cartão até a fatura fechar.

## Consequências
- Os meses desde nov/2025 passam a mostrar o gasto real no cartão.
- A conta de cartão aparece nos seletores de conta (filtro de lançamentos,
  lançamento manual), mas não na lista de saldos.
- Publicar `ledger` e `insights`.
