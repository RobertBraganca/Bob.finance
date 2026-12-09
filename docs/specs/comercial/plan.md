# Plano: Comercial (fase 1)

Spec: [spec.md](spec.md). Branch: `feat/comercial`, criada a partir da `main` depois do merge do PR #49, na mesma worktree.

Convenções que valem para todas as etapas (conferidas no código em 08/12/2026):
- O código de servidor tem **dois espelhos**: `server/src/**` (Node/tsx, Fastify local e testes) e `supabase/functions/_shared/**` (Deno, imports terminando em `.ts`). Toda mudança de serviço vai para os dois.
- A conta pura mora em `shared/comercial.ts`. `server/src/core/comercial.ts` só reexporta, e `_shared/core/comercial.ts` é uma cópia idêntica (padrão de `shared/deals.ts` e `shared/grocery.ts`).
- Testes usam `node:test` via `tsx --test --test-concurrency=1 scripts/comercial/*.test.ts`. A parte pura roda sempre; a parte de banco só com `.env`, numa transação que sempre desfaz (padrão de `scripts/grocery`).
- Nos serviços da Edge, as leituras são feitas em sequência, nunca com `Promise.all`.
- Toda tabela nova chama `select attach_data_version('…')` na migração.
- As rotas comerciais ficam na Edge `pricing` (onde já estão clientes, negócios e documentos) e no Fastify em `server/src/routes/clients.ts`.
- O deploy das funções é feito pelo usuário. Migração em produção, só com a confirmação dele.

## Etapa 1: Migração do schema (sem dados)
1. Ler as versões recentes de `supabase_migrations.schema_migrations` (só leitura) e escolher um timestamp livre posterior.
2. Criar `supabase/migrations/<ts>_comercial.sql`:
   - estágio (`contact`, `meeting`, `proposal_sent`, `negotiation`, `won`, `lost`), tipo (`one_off`, `recurring`), origem, tipo de toque e ciclo manual (`lead`, `qualified`) em texto com check, como `wishlist_items` (uma opção nova é uma linha, sem `alter type`);
   - tabelas `deals`, `deal_stage_history`, `touches` e `people`, como no spec, com o check "pelo menos um alvo" em `touches`;
   - colunas `clients.lifecycle_manual`, `service_proposals.deal_id`, `project_quotes.deal_id`, `cash_flow_forecasts.source_deal_id` e `transactions.source_deal_id`, todas com FK `on delete set null`;
   - índices nas FKs e em `deals(stage, paused)`, triggers `set_updated_at`, RLS habilitada sem policy, `attach_data_version` nas quatro tabelas novas.
3. Adicionar as tabelas e colunas ao Drizzle em `server/src/db/schema.ts` e em `_shared/db/schema.ts`.
4. Testar a migração numa cópia do banco (schema + dados), depois aplicar em produção **com a confirmação do usuário**. Por ser só aditiva, o app atual continua funcionando.
5. Rodar `npm.cmd run typecheck`.

Pronto quando: as tabelas existem em produção e o typecheck passa.

## Etapa 2: Conta pura (TDD)
1. Escrever primeiro `scripts/comercial/rules.test.ts`, cobrindo:
   - `dealAlerts`: hoje, 30 dias exatos, pausado, despausado, toque zerando a contagem, contrato sem prazo e com renovação automática;
   - `companyLifecycle`: 12 meses exatos, recorrente vigente e vencido, manual sem histórico;
   - `stageFromQuoteStatus` e `stageFromProposalStatus`, incluindo pausado;
   - `contractBilling`: sem prazo, mês parcial, pago, pendente, previsto, quanto falta faturar;
   - `contractEndsOn`, `daysInStage` e `stageTimeline` a partir do histórico;
   - `mergeTrail`: ordenação e desempate de toques e eventos.
2. Implementar `shared/comercial.ts` até os testes passarem, com o reexport e a cópia `_shared`.
3. Adicionar o script `test:comercial` ao `package.json`.

Pronto quando: os testes puros passam.

## Etapa 3: Migração dos dados (script, testado na cópia)
1. Criar `scripts/comercial/migrate-deals.ts`, idempotente (pula documento com `deal_id`), que:
   - agrupa cotação e orçamento do mesmo trabalho (via `service_proposal_items.source_quote_id`);
   - cria um negócio por grupo, com o estágio do documento mais avançado, `opened_on` e `closed_on` como no spec, o valor do documento e a empresa;
   - grava uma linha de histórico inicial (e a de fechamento, se for o caso);
   - preenche `deal_id` nos documentos e `source_deal_id` nas previsões e transações já ligadas aos documentos;
   - copia `client_contacts` para `people`, juntando duplicatas por empresa, nome normalizado e e-mail.
2. Criar `scripts/comercial/migrate-deals.test.ts`, que roda o script contra a cópia e confere:
   - todo documento tem `deal_id`;
   - não há negócio sem documento de origem;
   - pessoas = contatos menos duplicatas;
   - previsões ligadas;
   - uma segunda execução não muda nada.
3. Rodar em produção só **com confirmação**, na ordem da etapa 9.

Pronto quando: o teste contra a cópia passa e o relatório de contagens bate.

## Etapa 4: Serviços
1. Escrever testes de banco em `scripts/comercial/service.test.ts` (transação que desfaz). Devem verificar:
   - criar um negócio grava o histórico;
   - mover entre estágios abertos funciona;
   - perder sem motivo dá erro;
   - pausar e despausar grava no histórico;
   - ganhar com cotação cria receitas com `source_deal_id`;
   - ganhar recorrente cria uma previsão com `source_deal_id`;
   - ganhar sem documento cria as receitas pelos valores informados;
   - reabrir mantém as receitas e devolve a contagem;
   - excluir solta os documentos;
   - um toque sem alvo dá erro;
   - a Base devolve o ciclo de vida certo e o recorte "sem empresa".
2. Criar `server/src/services/comercial.ts` com `ComercialError`, que as rotas convertem em 409 ou 422:
   - CRUD de negócios, `setStage`, `setPaused`, `win` (reaproveita `approveQuote` e `approveProposal`, que passam a aceitar e propagar um `dealId`), `reopen`, `dealDetail` (histórico, documentos, trilha, receitas, cobranças);
   - toques, pessoas, `listCompanies` (recortes) e `listPeople`;
   - `companyDetail`, que estende a ficha atual de `clients.ts` com trilha e pessoas.
3. `createProposal` e `createQuote` passam a aceitar `dealId`. Documento criado sem negócio cria um negócio automaticamente com o estágio mapeado, para nenhum documento ficar solto.
4. Remover `server/src/services/deals.ts` (a lista virtual). O `dealsAnalytics` do Painel é reescrito em `comercial.ts` sobre a nova tabela.
5. Fazer o espelho Deno em `_shared/services/comercial.ts`, com os ajustes em `pricing.ts`, `proposals.ts` e `clients.ts`.

Pronto quando: os testes de banco passam localmente.

## Etapa 5: Rotas
1. Fastify, em `server/src/routes/clients.ts`: as rotas do spec com Zod. Sair `/deals/summary`, `/deals/:kind/:id/stage` e `/clients/:id/contacts…`.
2. Edge `pricing/index.ts`: as mesmas rotas, com `ComercialError` no tratador de erro.
3. `src/lib/api.ts`: conferir que `/deals`, `/touches`, `/people` e `/base` caem na função `pricing`, ajustando a tabela de prefixos.
4. Fazer um smoke test pelo Fastify local e rodar `deno check` em `pricing`.

Pronto quando: as rotas respondem localmente e o `deno check` passa (fora os 5 erros antigos de `_shared/csv/*`).

## Etapa 6: Front, estrutura e navegação
1. Criar a pasta `src/pages/comercial/` com `ComercialLayout.tsx` (abas Painel · Negócios · Base · Serviços · Parceiros · Parâmetros), `types.ts` e `useComercial.ts` (hooks do TanStack Query: negócios, ficha, toques, base, pessoas, mutações com invalidação).
2. Dividir `src/pages/Pricing.tsx` (1.376 linhas): a calculadora e os parâmetros vão para `comercial/ParametersTab.tsx`, e o que sobrar de painel vai para `comercial/PanelTab.tsx`. `PricingDashboard`, `ServicesTab` e a aba de parceiros são reaproveitados.
3. Em `App.tsx`, rotas `/comercial/*`, redirecionamentos de `/precificacao…` (incluindo os de documento e cliente), títulos e `FEATURE_BY_PATH`. Em `Shell.tsx`, o item "Comercial" no lugar de "Precificação".
4. Atualizar os links internos que apontam para `/precificacao` (`ClientDetailPage`, `ClientsTab`, `DealsTab`, `PricingDashboard`, `ProposalDetailPage`, `ProposalFormPage`).

Pronto quando: a navegação inteira abre sem quebrar, com as telas antigas no lugar novo.

## Etapa 7: Front, telas novas
1. **Funil** (`comercial/DealsBoard.tsx`, `DealCard.tsx`, `DealAlerts.tsx`, `NewDealModal.tsx`, `ClosedDealsList.tsx`): colunas, alertas que filtram, seletor de estágio (o `DealStageSelect` atual é adaptado aos novos estágios), Funil · Lista e chips no celular.
2. **Ficha do negócio** (`DealDetailPage.tsx`, `StageTimeline.tsx`, `ContractBlock.tsx`, `TouchComposer.tsx`, `TrailList.tsx`):
   - edição em linha do próximo passo e do que foi combinado;
   - documentos com "nova cotação" e "novo orçamento" já ligados;
   - ganhar com `ApproveProposalModal` e o modal de aprovação da cotação, mais um modo "sem documento";
   - perder com motivo, pausar, reabrir com aviso, excluir.
3. **Base** (`BasePage.tsx`): abas Empresas · Pessoas, recortes, busca, tabela no desktop e cards no celular.
4. **Fichas**: `CompanyDetailPage.tsx`, que evolui do `ClientDetailPage` com trilha, pessoas e ciclo de vida (o seletor Lead/Qualificado só aparece sem histórico), e `PersonDetailPage.tsx`.
5. Remover do front os contatos antigos (`ClientFormModal` passa a gerir pessoas) e o `DealsTab` virtual.
6. Rodar `npm.cmd run typecheck` e `npm.cmd run build`.

Pronto quando: o typecheck e o build passam.

## Etapa 8: Verificação no navegador
1. Subir só o Vite na worktree, numa porta livre, com o Fastify local nesta branch (porta 3001, se a outra sessão não estiver usando; se estiver, combinar antes).
2. Contra os dados migrados na cópia ou com registros `[teste]` apagados depois, verificar a 1280px e a 375px:
   - criar um negócio, mover, registrar um toque, ver o alerta sumir, pausar, perder, ganhar (com documento e sem), reabrir;
   - fichas da empresa e da pessoa, a Base e os recortes;
   - os redirecionamentos de `/precificacao`;
   - o console sem erros.
3. Tirar prints do funil, da ficha e da Base para o PR.

Pronto quando: todos os fluxos funcionam nas duas larguras.

## Etapa 9: Entrega
1. Atualizar o spec (status e desvios, se houver) e o `estudo.md` de clientes e negócios, com a nota de que a lista virtual foi substituída.
2. Fazer os commits por etapa, dar push e abrir o PR.
3. Ordem de produção, com o usuário:
   1. a migração do schema (etapa 1) já está aplicada;
   2. **antes do merge**, rodar o script de dados (etapa 3) **com confirmação**. O app publicado ignora as colunas e tabelas novas, então nada muda para ele;
   3. merge, e logo em seguida o usuário roda `npm.cmd run deploy:fn -- pricing`, porque o front novo depende das rotas novas;
   4. rodar o script de dados de novo, para pegar documentos criados entre o passo 2 e o 3.

## Riscos
- **`Pricing.tsx` é grande e mistura calculadora, documentos e painel.** Para conter isso, a divisão é feita na etapa 6 sem mudar comportamento, e só depois as telas novas entram.
- **A aprovação já grava no extrato.** `win` só envolve o fluxo atual e passa o `dealId`; não reescreve parcelas nem previsão.
- **Documento criado depois da migração e antes do deploy** fica sem negócio. Para isso o script é idempotente e pode rodar de novo depois do deploy.
- **Escopo grande para um PR só.** Se passar do razoável, abrimos dois PRs: o primeiro com as etapas 1 a 5 (backend e migração) e o segundo com as etapas 6 a 9 (front).
