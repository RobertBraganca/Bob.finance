# Spec: Lista de desejos (Compras)

Status: implementado em 08/12/2026, branch `feat/compras-wishlist`.
`20261208150000_wishlist` aplicada em produção; falta a `20261208160000_wishlist_scopes`
e publicar a `ledger` de novo.

## Objetivo
Planejar as compras que não são de mercado, pessoais ou para a casa: anotar
o que se quer, quanto deve custar e em que mês, e ver no Painel de Compras
quanto cada mês vai pedir e quanto guardar por mês para cumprir as datas.

## Decisões (08/12/2026)
- **A seção Mercado virou Compras.** Menu "Compras", rota `/compras`;
  `/mercado` redireciona mantendo `?aba=`. Abas: Lista, No mercado, Desejos
  e Painel (era "Análise"; `?aba=analise` abre o Painel).
- **O desejo nunca cria lançamento**, como a compra de mercado. Ao marcar
  como comprado grava valor pago e data, e pode apontar para o lançamento real
  (`transaction_id`, único, `on delete set null`).
- **Destinatário (`scope`)**: `pessoal`, `casa`, `pets` (os gatos), `bebe`
  (a filha) e `rafa` (compras para a noiva); os três últimos entraram no
  mesmo dia, migração `20261208160000_wishlist_scopes.sql`. Filtro e
  formulário usam chips com rolagem; no gráfico do Painel, um quinto
  destinatário com valor dobra em "Outros" (paleta de quatro cores). Prioridade `alta`/`media`/`baixa`, mês-alvo
  opcional (`YYYY-MM`), preço estimado opcional, link e observação.
- **Resumo do Painel é conta pura no navegador** (`shared/wishlist.ts`)
  sobre `GET /wishlist`; sem rota de insights nem cache.
- Desistir de um desejo = excluir. "Não comprei" volta o comprado para a lista
  (apaga valor pago, data e vínculo).

## Modelo de dados
`wishlist_items` (migração `20261208150000_wishlist.sql`): `name`, `scope`,
`priority`, `estimated_cents`, `target_month`, `url`, `notes`, `status`
(`wanted`/`bought`), `bought_on`, `paid_cents`, `transaction_id`,
`created_at`/`updated_at`. Check: comprado exige `bought_on` e `paid_cents`.
RLS sem policy e `attach_data_version`.

## API (função `ledger`, espelho em `server/src/routes/wishlist.ts`)
| Rota | Método | O quê |
|---|---|---|
| `/wishlist` | GET | todos: em aberto na ordem de compra, depois comprados (mais recente primeiro) |
| `/wishlist` | POST | cria (`name`, `scope` obrigatórios) |
| `/wishlist/:id` | PATCH | edita; `paidCents`/`boughtOn` só em comprado (409) |
| `/wishlist/:id` | DELETE | exclui |
| `/wishlist/:id/buy` | POST | `{ paidCents?, boughtOn? }`; padrão estimativa e hoje; sem estimativa e sem valor → 422 |
| `/wishlist/:id/reopen` | POST | volta para a lista |
| `/wishlist/:id/link-candidates` | GET | saídas de 3 dias antes a 7 depois, sem outro desejo vinculado, valor mais perto do pago primeiro (até 20) |
| `/wishlist/:id/link` | POST/DELETE | `{ transactionId }`; lançamento já vinculado a outro desejo → 409 |

## Regras (shared/wishlist.ts)
- **Ordem em aberto:** mês-alvo mais perto (atrasados primeiro), sem mês no
  fim; no mesmo mês, prioridade; depois nome.
- **Reserva mensal** = `ceil(estimativa ÷ meses até o alvo)`, contando o mês
  atual; atrasado ou mês atual pede o valor inteiro. Sem mês ou sem preço,
  fica fora.
- **Próximos 3 meses** = em aberto com mês-alvo até o mês atual + 2, mais os
  atrasados.
- **Comprado no ano** = Σ valor pago dos comprados com `bought_on` no ano;
  economia = Σ(estimado − pago) dos que tinham estimativa.
- **Plano** = atrasado, os 6 meses a partir do atual (vazios também) e "sem
  data", com pessoal e casa separados.

## Painel
Bloco "Lista de desejos" entre os gráficos de mercado e "Preço por produto":
quatro KPIs (em aberto, próximos 3 meses, guardar por mês, comprado no ano
selecionado), gráfico de barras empilhadas do plano e as 5 próximas compras.

## Testes
`npm run test:wishlist`: 12 de conta pura e 5 de banco (transação que aplica a
migração e sempre desfaz).
