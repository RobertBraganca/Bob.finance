# Memória de revisão do projeto

Lida e atualizada por `docs/PROJECT_REVIEWER.md` a cada sessão de revisão.
Condensada, não um log — edite em vez de só adicionar. Última atualização:
2026-08-29 (avaliação de um documento externo de feedback de usuário +
correção dos bugs confirmados + duas features novas — ver seção de
recomendações abaixo).

## Trabalho concorrente em outra sessão (observado, não desta sessão)

Em 28/08/2026, durante esta mesma janela, outra sessão (outro chat/agente,
não este) executou `decisions/0031` — migração de toda a camada de UI para
shadcn/ui + Tailwind + Tabler Icons, página por página, faseada. Progresso
ao fim desta janela (parece parada, sem commit novo há um tempo, mas pode
retomar a qualquer momento): Fase 0/1 (base + primitivos), Fase 2
(Sidebar), Fase 3 (Skeleton), Fase 4 (Resizable no Painel — commitada e
depois revertida), Fase 5 com 7 páginas commitadas (`Categories.tsx`,
`CreditCards.tsx`, `Daily.tsx`, `FinancialEngine.tsx`, `FinancialHealth.tsx`
+ `SimulatorModal`, `Goals.tsx`, `Import.tsx`). **Se uma próxima revisão
encontrar `src/components/ui/*` ou qualquer página muito diferente do que
este documento descreve, comece por `decisions/0031` e o histórico de
commits recentes, não assuma que é dado desatualizado.**

**Achado de auditoria (28/08/2026, revisão de acompanhamento)**: as páginas
"migradas" da Fase 5 na verdade só trocaram `Modal`→`Dialog`, inputs e (em
Categories/Import) `Tabs` para os primitivos reais do shadcn — `Card`,
`Button`, `Slab`, `StatTile` etc. continuam vindo do barrel antigo
(`components/ui/index.tsx`, CSS `.card`/`.card__head` legado) em TODAS as
páginas checadas. Consequência: `components/ui/card.tsx`, `badge.tsx`,
`select.tsx`, `popover.tsx` (instalados na Fase 1) estão sem nenhum import
em `src/` — código morto desde então. Não é bug (nenhuma página mistura
Modal-antigo com Dialog-novo, por exemplo — a divisão é limpa por
primitivo), mas é uma lacuna real entre "commitada como migrada" e
"realmente terminada": a Fase 6 (desligar `base.css`/`components.css`,
ligar o Preflight do Tailwind) não pode acontecer com segurança enquanto
Card/Button nunca migraram de fato. Vale avisar quem retomar o trabalho.

Consequência prática confirmada nesta sessão: pedir uma mudança que toque
várias páginas ao mesmo tempo que essa migração está ativa é arriscado — em
um momento desta janela `src/pages/Import.tsx` ficou com um erro de sintaxe
(tag JSX não fechada) por estar no meio de uma edição da outra sessão,
quebrando o servidor de dev para qualquer rota até ela terminar de salvar.
Nenhuma ação foi tomada sobre isso (não é problema desta sessão) — só
registrado como prova de que o cuidado de não tocar página em migração é
real, não hipotético. Ao planejar a próxima rodada de mudanças de UI,
**checar `git log --oneline | grep shadcn` e `git status` antes de tocar
qualquer arquivo em `src/pages/` ou `src/components/`**, não assumir que o
estado descrito aqui ainda reflete o momento atual.

## Estado arquitetural atual

- **Dado**: Postgres via Supabase (projeto `ubgsgzlvugjbzyzbufel`, "BOB.FINANÇA"),
  não mais SQLite local. Migração completa em 3 fases (`decisions/0026`):
  schema (32 tabelas, 25 enums, 8 triggers, 89 índices, RLS ligada em todas
  sem policy), dado (8.500+ lançamentos reais, contagem/soma verificada),
  client (`server/src/db/client.ts` em `postgres-js`, 227 pontos convertidos
  para `async`/`await`). SQLite local (`data/finance.db`) só existe como
  backup pré-corte, não é mais lido pelo app.
- **Serving**: Supabase Edge Functions (Hono/Deno), não mais só Fastify.
  Fastify (`server/src/routes/*`, `server/src/services/*`) só roda em
  localhost/dev — nunca foi hospedado em produção. Rotas portadas para
  `supabase/functions/<nome>/index.ts` com lógica duplicada (não
  compartilhada por referência) em `supabase/functions/_shared/`:
  - `pricing` (prova de conceito) — 15 rotas, verificadas ao vivo.
  - `insights` (~70 rotas: dashboard, analytics, goals, debts, credit-cards,
    financial-health, financial-engine, investments, cash-flow) — verificadas
    ao vivo, GET completo + 5 pontos de fan-out concorrente corrigidos para
    sequencial (ver dívida técnica abaixo).
  - `ledger` (accounts, profiles, imports, categories, rules, transactions) —
    GETs verificados ao vivo; fluxo de upload/commit de CSV NÃO exercitado ao
    vivo ainda.
  - **Não portado**: `backups.ts`, `simulate.ts` — únicos dois arquivos de
    rota restantes. Enquanto isso, essas duas áreas são inacessíveis a partir
    do frontend publicado (só funcionam contra o servidor Fastify local).
  - `src/lib/api.ts` roteia por prefixo: `/pricing` → function `pricing`,
    `LEDGER_PREFIXES` (`/accounts`, `/profiles`, `/imports`, `/categories`,
    `/rules`, `/transactions`) → function `ledger`, resto → `insights`
    (fallback) quando `VITE_SUPABASE_URL` está configurado; senão cai no
    proxy `/api` do Vite (dev local).
- **Frontend**: React 19 + Vite, publicado no Vercel. `docs/architecture.md`
  e `README.md` ainda descrevem a arquitetura pré-migração (SQLite,
  "sem nuvem") — **documentação sabidamente desatualizada**, registrado como
  consequência aberta em `decisions/0026`.
- Modelo de dados, camadas e padrões estruturais recorrentes (derivação em
  vez de saldo guardado, materialização idempotente, sugestão nunca
  automática, `kind` separa contabilidade de rótulo, perfil de banco é dado)
  — ver `docs/architecture.md`, ainda válidos independente da migração de
  storage/serving.

## Dívida técnica conhecida

| Item | Status | Onde |
|---|---|---|
| **`npm run verify` está quebrado, não só desatualizado** — `client.ts` não lê mais `FINANCE_DB`, `seed()` é `async` mas chamado sem `await` em `verify.ts:65`, ~30 chamadas síncronas `.all()/.get()/.run()` continuam no arquivo, `verify-backup.ts` importa `better-sqlite3` direto | **Aberta, severidade alta** — a rede de segurança de 546 checks não roda como está, e se rodasse à força bateria contra o Supabase real, não um banco descartável | `scripts/verify.ts`, `scripts/verify-backup.ts`, excluídos do `tsconfig` |
| **`backups`/`simulate` estão quebrados em produção, não só "não portados"** — `src/lib/api.ts` roteia qualquer caminho não reconhecido para a function `insights`, que não registra essas rotas; `Settings.tsx` (`BackupsCard`) engole o erro/404 e mostra "Nenhum backup ainda" em vez de erro | **Aberta, severidade alta** — confirmado por 3 agentes independentes (código, frontend, regra de negócio) | `src/lib/api.ts`, `src/pages/Settings.tsx:278-312`, `src/components/ui/SimulatorModal.tsx`, ausência de `supabase/functions/{backups,simulate}` |
| `createSnapshot`/`restoreSnapshot` (Fase 4) são stubs que falham sempre, em qualquer caminho | Aberta, sem dono/prazo | `server/src/db/backup.ts:92-167` |
| Fase 5 (corte oficial do SQLite) | Bloqueada pela Fase 4 | `decisions/0026` |
| `README.md`/`docs/architecture.md`/`docs/PRD.md` continuam descrevendo SQLite/Fastify como arquitetura atual — confirmado via `git log`: nenhum dos três foi tocado desde o commit inicial, apesar de 6 commits grandes terem trocado essa camada inteira | Aberta, sabida (consequência já prevista em `decisions/0026`) | — |
| ~~Fan-out concorrente (`Promise.all`) trava sob pooler de transação sem erro/timeout~~ | **Causa achada (11/11/2026)**: pipelining do `postgres-js` (até 100 consultas por conexão ocupada) perde consultas no pooler de transação. `max_pipeline: 0` no client do Edge; 15 de 15 rodadas concorrentes responderam. Ver a seção de 11/11 (performance) | `supabase/functions/_shared/db/client.ts` |
| `ledger.ts` monta SQL direto na rota (accounts, perfis de importador) em vez de delegar a um `services/`, duplicado nas duas árvores | Nova, média severidade | `server/src/routes/ledger.ts:18-130`, `supabase/functions/ledger/index.ts:37-134` |
| Regex de data/período (`\d{4}-\d{2}(-\d{2})?`) duplicado inline em 30+ pontos em vez de um schema Zod compartilhado em `core/` | Nova, média severidade | `insights.ts`, `ledger.ts`, `pricing.ts`, `simulate.ts` |
| ~~`skipped_occurrences_uq` e `target_alloc_uq` tinham o mesmo defeito que `txn_forecast_occurrence_uq`~~ | **Resolvida (28/08/2026)** — migração `20260828233823`: cada uma virou dois índices únicos parciais (`skipped_occurrences_forecast_uq`/`skipped_occurrences_debt_uq`; `target_alloc_goal_uq`/`target_alloc_global_uq`). Testado ao vivo contra o banco real dentro de uma transação com `ROLLBACK` (`insert` duplicado de propósito) — a constraint disparou (`23505 duplicate key`), confirmado sem resíduo depois. `setTargetAllocation`'s concorrência sob `READ COMMITTED` (delete-then-insert, não upsert) segue como risco teórico separado, não coberto por este fix — index agora impede o dado duplicado de existir, mas não torna a operação atômica sob duas chamadas simultâneas. | `server/src/db/schema.ts`, `supabase/functions/_shared/db/schema.ts`, `supabase/migrations/20260828233823_fix_null_defeated_unique_indexes.sql` |
| Migração shadcn/ui "Fase 5": páginas commitadas como migradas só trocaram Modal→Dialog/inputs/Tabs — Card/Button/Slab continuam no barrel antigo, 4 primitivos instalados na Fase 1 (`card.tsx`, `badge.tsx`, `select.tsx`, `popover.tsx`) são código morto sem nenhum import | Nova, não é bug (nenhuma mistura old/new numa mesma página), mas bloqueia a Fase 6 (desligar CSS legado) até ser corrigida | `src/pages/{Categories,CreditCards,FinancialHealth}.tsx`, `src/components/ui/{card,badge,select,popover}.tsx` |
| ~~`transactions.forecast_id`/`debt_id` sem unique constraint em `(forecast_id, occurrence_period)`~~ | **Resolvida (28/08/2026)** — índices únicos parciais `txn_forecast_occurrence_uq`/`txn_debt_occurrence_uq` criados (migração `20260828163633`), `materialize()`/`materializeDebtInstallments()` (nas duas árvores) usam `onConflictDoNothing` como guarda real; checagem em memória (`existing`/`existingPeriods`) mantida só como filtro barato. Zero linhas violando a constraint antes de criar (checado ao vivo). | `server/src/db/schema.ts`, `supabase/functions/_shared/db/schema.ts`, `services/cashFlow.ts`, `services/debt.ts` (ambas as árvores), `supabase/migrations/20260828163633_source_quote_link_and_occurrence_unique_indexes.sql` |
| ~~`projectQuotes` aprovado sem link (`sourceQuoteId`) na transação gerada~~ | **Resolvida (28/08/2026)** — coluna nullable `transactions.source_quote_id` (FK `on delete set null`) adicionada, `approveQuote` (ambas as árvores) já grava o vínculo via `createTransaction`. | `schema.ts`, `services/transactions.ts` (`ManualEntry.sourceQuoteId`), `services/pricing.ts:approveQuote` (ambas as árvores) |
| Promoção automática de regra de categorização (3 confirmações) contradiz o texto literal do PRD §4 ("nada se aplica sozinho") mesmo sendo uma exceção documentada no spec de import-and-categorization — PRD e spec discordam entre si | Nova | `docs/PRD.md` §4 vs `docs/specs/import-and-categorization/spec.md:58`, `services/categorization.ts:84-157` |
| Nenhum log de auditoria (antes/depois) em escritas financeiras consequentes — `deletePayment` apaga sem rastro, `updateTransaction`/`updateDebt` só atualizam `updatedAt` | Nova | `services/debt.ts:611`, `services/transactions.ts:312`, `services/debt.ts:536` |
| Sem rastreamento de taxa de correção/aceitação de sugestão de categorização — zero sinal se a auto-categorização está funcionando | Nova (insumo para produto, não bug) | — |
| `_shared/` é cópia verbatim de `server/src/services/*`, não compartilhada por referência — risco de divergência silenciosa | Risco aceito (constraint do Deno); **auditado nesta sessão: 12 services continuam byte-idênticos, só `financialHealth`/`goals`/`financialEngine` divergem, e de forma deliberada/documentada (sequencial vs `Promise.all`)** | `supabase/functions/_shared/` vs `server/src/services/` |
| `simulator.ts` (Simulador de decisões, ADR 0016) não existe em nenhuma Edge Function — feature ausente da produção, não só divergente | Nova, mesma raiz do item de `backups`/`simulate` acima | `supabase/functions/` (ausente) |

## Operacional: `supabase db push`/`migration list`/`migration repair` não conectam neste ambiente

Esta sessão (e, pelo padrão encontrado, sessões anteriores também — a
migração `20260828113852_add_usage_events` já estava nesse mesmo estado)
não conseguem abrir a conexão Postgres direta que `db push`/`migration
list`/`migration repair` exigem (`LegacyDbConnectError` mesmo com
`SUPABASE_DB_PASSWORD` correto lido do `.env` sem interferência do shell)
— provavelmente a rede deste ambiente só permite saída HTTPS, não TCP
direto na porta do pooler. `supabase db query --linked` (via API de
management, HTTPS) funciona normalmente para leitura E para aplicar DDL.
**Padrão a seguir**: aplicar a migração com `supabase db query --linked
--file <arquivo.sql>`, depois registrar manualmente em
`supabase_migrations.schema_migrations` (`insert ... on conflict (version)
do nothing`, mesmas colunas `version`/`name`/`statements`) para que um
`db push` futuro, rodado de algum lugar com conectividade direta, não
tente reaplicar e falhe com "já existe". Antes de qualquer `create unique
index`, checar por linhas que já violariam a constraint com uma query de
`group by ... having count(*) > 1` — criar direto sem checar arrisca falhar
contra dado real.

## Segurança — estado registrado (não repetir a investigação do zero na próxima revisão)

- **Resolvida (29/08/2026, `decisions/0033`)**: ~~sem autenticação
  nenhuma~~ — `pricing`, `insights`, `ledger` agora exigem uma sessão
  Supabase Auth válida (`_shared/auth.ts`, `requireAdmin`), checada contra
  o servidor de Auth (não só decodificação local), e o `user.id` precisa
  bater com `ADMIN_USER_ID` fixo no código. Frontend ganhou tela de login
  (`src/pages/Login.tsx`, `src/lib/auth.tsx`) e `App.tsx` não renderiza
  nada do app sem sessão. Verificado ao vivo contra o projeto real: as três
  funções devolvem 401 sem `Authorization` e com token inválido — **o
  caminho de sucesso (login de verdade) não foi testado nesta sessão**, só
  o usuário tem a senha.
- RLS continua ligada em todas as tabelas mas sem policy nenhuma, e
  continua contornada (conexão direta via `postgres-js`, não via
  PostgREST) — a proteção real agora é o middleware acima, não RLS. Não
  mudou, só deixou de ser a única linha de defesa.
- Cadastro público de conta na API do Supabase Auth continua tecnicamente
  possível (a plataforma permite por padrão; o app só não expõe tela para
  isso) — não é brecha de acesso a dado (`requireAdmin` rejeita qualquer
  UID que não seja o admin), só ruído. Desligar "Allow new users to
  sign up" no painel (Authentication → Providers → Email) fecha isso,
  deliberadamente não automatizado — ver `decisions/0033`, "Consequências".
- **Fastify (`server/src/routes/*`) não ganhou este middleware** — nunca
  teve rota exposta em produção, continua sem.
- Upload de CSV na Edge Function não tem limite de tamanho de corpo (Fastify
  tinha 25MB via `bodyLimit`, o lado Hono não tem equivalente) — risco de
  custo/DoS, correção simples.
- Sem rate limiting em lugar nenhum — gap confirmado, não misterioso.
- Segredos limpos: nada hardcoded, `.env` fora do git, nomeação `APPDB_*`
  já contorna o corte de prefixo `SUPABASE_` da plataforma.
- Não verificado nesta rodada (sem acesso): CVEs de dependências via
  `npm audit`/rede; configuração de Deployment Protection no painel da
  Vercel (poderia ser um controle de acesso real complementar).

## Recomendações anteriores e resultado

**29/08/2026 — avaliação de um documento externo de feedback (usuário
testou o app por ~10h e escreveu um PDF de observações)**. Cada ponto foi
verificado contra o código antes de agir — vários já estavam implementados
(cores consistentes de Meter, reajuste de saldo, status de precificação),
um era mal-entendido (granularidade diária do gráfico), um era esclarecido
sem ser bug (divergência do preset "Máximo"). Dos confirmados como reais:

- **Escopo de edição de dívida no Painel (adotada, implementada)**:
  `listPending` (`services/cashFlow.ts`, as duas árvores) nunca devolvia
  `debtId` — só `forecastId` — então o modal de editar/excluir pendência no
  Painel (`Dashboard.tsx`) nunca perguntava o escopo (`only`/
  `this_and_future`/`all`) para uma parcela de dívida, só para forecast.
  Mesmo bug em dois pontos (editar e excluir). A mesma tela em Lançamentos
  já funcionava certo. Corrigido nos dois pontos; `debt.ts`'s
  `MATERIALIZE_HORIZON_MONTHS` também corrigido de 6 para 24, defasado
  desde `decisions/0028` (que só atualizou `cashFlow.ts`).
- **Sobra de aporte não alocada, ramo "fecha todo gap" (adotada,
  implementada)**: `decisions/0022` já tinha corrigido a redistribuição em
  rodadas para o ramo "aporte não fecha todo gap"; o ramo do peso-alvo
  (`decisions/0019`, quando fecha e sobra) fazia uma única passada, sem
  repasse — mesmo defeito, nunca corrigido ali. Aplicado o mesmo algoritmo
  de rodadas. Reproduz exatamente a queixa do usuário (R$38 mil de aporte,
  ~R$8 mil parado).
- **BRAPI para fundos/cripto/Tesouro**: usuário confirmou que não vale a
  pena agora (exige plano pago da BRAPI) — não implementado, mantido como
  limitação deliberada (`decisions/0006`), não dívida técnica.
- **Impacto do aporte na meta, aba Aportar (nova feature, implementada)**:
  pedido do usuário — ao informar um valor de aporte, mostrar por meta
  ativa quanto isso adianta a conclusão e quanto cobre do gap de hoje.
  Reusa `goalProjection` com um `extraContributionCents` opcional (nunca
  uma segunda fórmula), novo campo `contributionShareOfGapBps`. Ver
  `docs/specs/investments/spec.md`, seção "Impacto do aporte na meta".
  Verificado ao vivo: meta "Consolidar 5k em reserva" com aporte de R$2.000
  mostrou "alcança em set/26, em vez de out/26" e "cobre 62% do que falta".
- **Valor fechado vs. recomendado na aprovação de cotação (nova feature,
  implementada)**: pedido do usuário — aprovar pode registrar um valor
  diferente do recomendado (negociação). `projectQuotes.actualPriceCents`
  (nullable, backfilado para cotações já aprovadas = o recomendado, já que
  foi o que de fato virou lançamento na época). `approveQuote` aceita
  `actualPriceCents` opcional; sem ele, comportamento idêntico a antes.
  Coluna "Fechado por" na tabela de histórico. Verificado ao vivo: modal
  pré-preenche com o recomendado, editável.
- **Formulário de pagamento de dívida (`DebtPaymentModal`) — não
  "corrigido"**: na investigação, esse modal não é o mesmo tipo de entrada
  que o formulário compartilhado (`TransactionForm`) — registra um evento
  em `debtPayments` (parcela paga/novo uso), não necessariamente um
  lançamento em `transactions`. Forçar categoria/conta nele sem também
  fazê-lo criar um lançamento real seria adicionar campos que não
  significam nada ali. Decisão: não mexer sem antes decidir com o usuário
  se `debtPayments` deveria sempre gerar um lançamento real (mudança maior,
  risco de duplicar contagem com a reconciliação que já existe) — deixado
  em aberto, não implementado.
- **Login via Supabase (sem Auth completo) + usuário admin**: pedido pelo
  usuário, ainda não iniciado — escopo exato (proteger rotas já, ou só
  preparar a tela?) foi levado de volta para o usuário antes de mexer,
  dado o tamanho do raio de impacto (toda a postura de segurança hoje
  registrada como "sem autenticação, RLS decorativo" assume isso).

Primeira revisão completa, 2026-08-28 (ver relatório entregue ao usuário na
sessão). Ações já executadas na mesma sessão, como resultado direto da
revisão:

- **Backup e recuperação pausado (adotada)**: `decisions/0032` — `<BackupsCard
  />`/`RestoreModal` removidos de `src/pages/Settings.tsx` (typecheck limpo
  depois), spec marcado "em pausa". Backend (`server/src/routes/backups.ts`,
  `server/src/db/backup.ts`) deixado dormente, não apagado — reversível via
  git quando a Fase 4 do `decisions/0026` for retomada.
- **Open Finance como evolução futura (adotada, sem código)**:
  `docs/specs/open-finance-sync/spec.md` escrito com status "proposto —
  não iniciado", desenhando conexão via agregador terceiro (Pluggy/Belvo/
  Quanto, categoria de solução, não escolha feita) alimentando o pipeline
  de staging já existente (mesma revisão/dedupe/categorização do CSV, sem
  fluxo paralelo). Adiado só por custo recorrente do agregador, registrado
  como motivo explícito, não limitação técnica.
- **`sourceQuoteId` + índices únicos de ocorrência (adotada, implementada)**:
  ver linhas "Resolvida" na tabela de dívida técnica acima — migração
  `20260828163633` aplicada no banco real via `supabase db query --linked`
  (ver nota operacional acima sobre por que não via `db push`), código
  ajustado nas duas árvores, typecheck limpo, specs de
  `project-pricing`/`cash-flow-reconciliation` atualizados no mesmo
  commit lógico.
- **Polimento de UX (adotado, implementado, 28/08/2026)**:
  - `CreditCards.tsx` (`SnapshotModal`) — `Meter` de uso de limite ganhou
    texto/percentual ao lado (era o único `Meter` do app sem isso).
  - `DateRangePopover.tsx`/`PeriodPickerPopover.tsx` — extraído
    `usePopoverDismiss` (outside-click + Escape) e `DateRangeFields` (par
    De/Até + Cancelar/Aplicar), que os dois arquivos duplicavam quase byte
    a byte. Import via `PeriodPickerPopover` → `DateRangePopover`.
  - `Transactions.tsx` — botão "Exportar CSV" (todo o filtro atual, não só
    a página de 100 visível — uma segunda chamada com `limit = total`),
    `;` como delimitador + BOM UTF-8 (Excel pt-BR). Primeira área com
    exportação; DRE/outras podem seguir o mesmo padrão depois.
  - Typecheck limpo (`tsc` server e frontend) depois de cada mudança.
  - `csvField` corrigido para neutralizar CSV/formula injection (prefixo
    `'` em valor iniciando com `=/+/-/@`) — achado na revisão de
    acompanhamento (abaixo), corrigido na hora por ser bug em código desta
    própria sessão, não um item para decidir depois.
- **Índices únicos de `skipped_occurrences`/`target_allocations` corrigidos
  (adotado, implementado, 28/08/2026)**: ver linha "Resolvida" na tabela de
  dívida técnica acima — mesmo padrão do fix de `transactions`, testado ao
  vivo com `BEGIN`/insert duplicado/`ROLLBACK` contra o banco real antes de
  considerar concluído. Specs de `cash-flow-reconciliation` e `investments`
  atualizados.
- **Preço premium na Precificação (adotado, implementado, 28/08/2026)**:
  avaliado a partir do BOB.OS (`calculadora-freelas`, `layer3.ts`) —
  `premiumPriceCents = recommendedPriceCents × 1,3`, terceiro ponto de
  ancoragem, nunca um preço que `approveQuote` aceita (aprovação continua
  sempre no recomendado). Migração `20260828231005` aplicada no banco real
  (coluna aditiva, backfill determinístico a partir do recomendado já
  congelado, depois `not null`), `services/pricing.ts` e
  `_shared/services/pricing.ts` mantidos idênticos (`diff` conferido),
  `Pricing.tsx` mostra o valor em todos os pontos onde mínimo/recomendado
  já apareciam (simulação, salvar cotação, histórico, edição). Verificado
  ao vivo: R$ 572,11 × 1,3 = R$ 743,74 na tabela de histórico real.
  `docs/specs/project-pricing/spec.md` atualizado.
- **Rollout de `isError` nos `EmptyState` movidos por query (adotado,
  implementado, 28/08/2026)**: com a migração shadcn/ui parada e sem
  arquivo em edição no momento, o fix per-página que antes estava adiado
  foi executado — 24 sites de `<EmptyState>` corrigidos em 12 arquivos
  (`Dashboard.tsx` 3, `Debt.tsx` 2, `Investments.tsx` 4, `Pricing.tsx` 1,
  `FinancialHealth.tsx` 4, `FinancialEngine.tsx` 3, `Categories.tsx` 2,
  `Goals.tsx` 1, `Daily.tsx` 1, `Transactions.tsx` 1, `Import.tsx` 1,
  `Settings.tsx` 1) — cada um mapeado à `useQuery` real que alimenta
  aquele estado vazio, mostrando "Falha ao carregar" em vez do texto de
  vazio genérico quando `isError`. `Dre.tsx` e `CreditCards.tsx` não
  tiveram nada a corrigir (o primeiro só alcança o `EmptyState` depois de
  `isSuccess`, o segundo não usa `EmptyState` nesse ponto). Alguns
  `EmptyState` foram deliberadamente pulados por não serem dirigidos por
  query (filtro local, mutation) — cada arquivo tem a lista completa no
  histórico desta sessão. Typecheck limpo, `git diff --stat` conferido
  arquivo a arquivo. **Ainda não corrigido**: estados presos em
  `SkeletonLines`/loading infinito quando a query que os alimenta falha
  (achado várias vezes pelos próprios agentes como fora do escopo desta
  rodada — ex. `FinancialHealth.tsx` `score`, `Investments.tsx`
  `CriteriaModal`, `Dre.tsx` inteiro) — mesmo problema, componente
  diferente (`SkeletonLines` em vez de `EmptyState`), boa próxima fatia.
- **Erro global de GET vira toast (adotado, implementado, 28/08/2026)**:
  em vez do rollout página a página (arriscado enquanto `decisions/0031`
  reescreve página por página), o ponto único `request()` em
  `src/lib/api.ts` agora emite um toast de erro para toda falha de GET
  (`!init?.method` distingue GET de mutation) via um bus module-level
  (`src/lib/toastBus.ts`, `emitToast`/`subscribeToast` — `api.ts` não é
  componente React, não pode chamar `useToast()` direto). `ToastProvider`
  (`components/ui/index.tsx`) assina o bus uma vez. Cooldown de 4s evita
  empilhar um toast por query quando várias falham juntas (ex. backend
  inteiro fora). Mutations mantêm seu próprio `onError` — não duplicado.
  Verificado ao vivo (toast aparece, segundo toast imediato é suprimido,
  zero arquivo de página tocado nesta etapa). Complementado depois pelo
  rollout de `isError` por `EmptyState` (linha acima) — os dois juntos
  cobrem o achado original quase por completo; falta só o `SkeletonLines`
  preso em loading infinito citado acima.
- **Ainda deliberadamente NÃO feito** (depende da Sidebar, que
  `decisions/0031` ainda está reescrevendo — checar commits "Fase N" antes
  de assumir que terminou): undo pós-exclusão; busca/comando global e
  badge de vencimento na navegação.
- Recomendações de código ainda pendentes (não implementadas nesta sessão,
  aguardando priorização do usuário):
  - Consertar `scripts/verify.ts`/`verify-backup.ts` (env var errada, `await`
    faltando, API síncrona obsoleta) antes de confiar na suíte de novo.
  - Decidir/registrar em ADR a contradição entre PRD §4 e o spec de
    import-and-categorization sobre a promoção automática de regra.
- Testar ao vivo sob o pooler de transação os 6 services de `_shared/` que
  ainda usam `Promise.all` (`analytics`, `creditCards`, `criteria`, `debt`,
  `dre`, `investments`) antes de assumir que só as 5 rotas já corrigidas
  esgotam o risco.

## Regras de negócio em vigor (baseline)

Ver `docs/PRD.md` seção 4 ("Princípios de produto") como fonte de verdade:
fonte única de verdade (`transactions`), derivar nunca guardar, staging antes
de commit em toda importação, sugestão nunca é aplicação automática, dinheiro
sempre inteiro em centavos, pt-BR sem travessão, "evidenciar nunca prescrever"
(toda métrica derivada é Observação/Projeção/Simulação, nunca Recomendação).
Padrões estruturais recorrentes em `docs/architecture.md` (ver seção
"Padrões que se repetem entre áreas"). ADRs individuais em `docs/decisions/`
são a fonte de verdade para qualquer decisão pontual — checar lá antes de
assumir que uma escolha ainda vale.

## Padrões recorrentes de bug (observar em revisões futuras)

Todos encontrados durante a migração Supabase (`decisions/0026`), portanto
concentrados em código novo (`supabase/functions/`, `server/src/db/client.ts`)
— mas o padrão em si pode reaparecer em qualquer código async novo:

- **Promise não esperada dentro de objeto literal ou teste de verdade**
  (`return { settings: pricing.getSettings() }` sem `await`, ou
  `if (!quote)` onde `quote` é uma Promise) — TypeScript não acusa. Apareceu
  4+ vezes em `pricing.ts`/`simulate.ts` antes de ser auditado
  sistematicamente. Vale grep por `return {.*:.*\(` sem `await` em qualquer
  handler async novo.
- **`bigint`/`numeric` do Postgres voltam como `string`** em queries SQL cru
  (`db.execute(sql\`...\`)`) — colunas tipadas do Drizzle já corrigem, SQL cru
  não. Corrigido com parser de tipo nos OIDs 20/1700, mas qualquer query SQL
  cru nova precisa desse parser já estar registrado na conexão que ela usa
  (client Node e client Deno são conexões separadas).
- **Ordem de avaliação de import ESM**: código que lê `process.env`/
  `Deno.env` no nível de módulo de um arquivo importado roda antes do
  arquivo que carrega `.env` executar, se a ordem de import não garantir
  isso.
- **Limite de conexão do pooler**: fan-out concorrente (`Promise.all`) pode
  estourar o teto de conexões do pooler (session: 15 clientes; transação:
  trava sem erro em vez de rejeitar) — ver linha de dívida técnica acima.

## Rodada de correções — teste manual pós-login (29/08/2026)

Feedback do usuário testando o app já com login real em produção:

- **Toast falso de "não autenticado" no primeiro carregamento**: `api.ts`
  disparava `emitToast` em QUALQUER 401, mesmo quando era só a corrida
  normal de largada entre `AuthProvider` terminar `getSession()` e a
  primeira leva de queries do Painel disparar sem token ainda — o
  `retry: 1` do QueryClient já resolvia sozinho ~1s depois, mas o toast já
  tinha assustado o usuário por um erro que na prática nunca ficou sem
  dado. Corrigido: só alarma um 401 que chegou com token de verdade
  (sessão morta), não um sem token nenhum. Ver `src/lib/api.ts`.
- **Exportar CSV falhava acima de 2000 lançamentos**: `Transactions.tsx`
  pedia `limit: total` numa chamada só; o schema do endpoint
  (`ledger/index.ts`, `.max(2000)`) rejeitava qualquer filtro com mais
  linhas que isso — o que é rotina neste ledger de ~8 mil lançamentos reais
  ao exportar um período largo. Corrigido: exportação agora pagina em
  blocos de 2000.
- **Dropdown cortado + tabela sempre com scroll interno**: `.table-wrap`
  tinha `max-height: 620px; overflow: auto` fixo em TODA tabela do app,
  independente de quantas linhas ela realmente tem — além de gerar barra
  de rolagem redundante numa tabela curta, qualquer `Select`/dropdown
  aberto perto do fim de uma linha era cortado por esse overflow (um
  `position: absolute` é sempre clipado pelo ancestral mais próximo com
  overflow non-visible, mesmo posicionado relativo a outro ancestral mais
  interno). Corrigido em duas frentes: `.table-wrap` só rola no eixo X por
  padrão agora (telas com lista realmente longa — Daily, Import — optam
  por um teto vertical via `style` inline, não dependem mais do default);
  e o painel do `DropdownSelect` (`Dropdown.tsx`) passou a ser portado via
  `createPortal` pra `document.body`, posicionado em `fixed` a partir do
  retângulo real do anchor (recalculado em scroll/resize) — nunca mais
  clipado por overflow de nenhum ancestral (tabela ou modal). z-index do
  painel subiu pra 90 (acima de `.overlay` 60 e `.toasts` 80) porque, uma
  vez portado pra body, ele compete no stacking context da raiz, não mais
  dentro do modal que o contém.
- **Cores de categoria expandidas de 4 para 6**: `Categories.tsx` PALETTE
  e `CategoryRing.tsx` MAX_SEGMENTS foram de 4 para 6 — 2 hues novas
  (anil `#1c93b0`, âmbar `#a8721f`) validadas com o script do skill de
  dataviz (`validate_palette.js`) contra os dois surfaces do app
  (`#ffffff`/`#080808`), mantendo vermelho/amarelo reservados para status.
  As 4 cores originais (identidade BOB.OS) ficaram como estavam.
- **"Sobra em aportes" (unallocatedCents > 0) — investigado, não é bug**:
  revisão do código (`investments.ts`, `suggestContribution`) confirma que
  a redistribuição em rodadas (corrigida em 29/08/2026, ver seção anterior
  "Padrões recorrentes de bug" / `decisions/0022`/`0019`) já cobre os dois
  ramos (fecha todo gap e sobra vs. não fecha todo gap) — `unallocatedCents`
  só fica positivo quando NENHUMA classe elegível consegue absorver mais:
  ou toda classe com meta definida já está no alvo, ou os ativos restantes
  não têm nota de resistência respondida. A mensagem que a tela mostra já
  é exatamente essa explicação. Se o usuário via R$ 7.285,21 sem destino,
  o caminho é o próprio usuário: definir meta pra mais uma classe, ou
  responder critérios de mais ativos — não uma correção de código aqui.
- **Travessão em texto de usuário**: regra "pt-BR sem travessão" (linha
  339 acima) valia só na intenção — vários textos de UI (títulos, toasts,
  hints) acumularam "—" ao longo das sessões. Varredura feita em `src/`
  (comentários de código, deliberadamente, NÃO foram tocados — são
  documentação pra dev, não "texto do projeto" do ponto de vista do
  usuário).

## Otimização de performance (29/08/2026) — code splitting + N+1

Usuário pediu formas de acelerar carregamento inicial, troca de tela,
cálculo e busca. Dois pontos concretos, achados por medição (não palpite):
build de produção com um bundle JS único (`vite build`) e leitura de
código em `investments.ts`.

- **Code splitting por rota** (`src/App.tsx`): as 14 telas eram import
  estático — um bundle único de 1.428 KB (402 KB gzip) carregava inteiro
  mesmo pra quem só abre o Painel. Cada página virou `lazy(() =>
  import(...).then(m => ({default: m.XPage})))` (export nomeado, não
  default — por isso o `.then`), com um `<Suspense>` genérico
  (`RouteFallback`, reusa `PageSkeleton` já existente) em volta de
  `<Routes>`. `LoginPage` continua import estático de propósito: é a
  única coisa que precisa carregar antes de saber se existe sessão.
  Resultado medido: entry chunk caiu pra 699 KB (210 KB gzip) — quase
  metade — e cada tela (mais o Recharts que ela usa, via `frame.tsx`,
  ~316 KB/95 KB gzip, compartilhado entre telas com gráfico) só baixa na
  primeira visita, ficando em cache do navegador depois. Ainda dá pra
  cortar mais separando vendor (React/Recharts) do código do app via
  `build.rollupOptions.output.manualChunks` — não feito, é refinamento
  de cache de longo prazo, não o ganho principal.
- **N+1 em `suggestContribution`** (`investments.ts`, espelhado em
  `server/src/services/` e `supabase/functions/_shared/services/`):
  a função chamava `positions()` (JOIN+GROUP BY sobre TODOS os trades da
  carteira, mais uma busca de notas) uma vez pro total (resultado
  descartado) e MAIS UMA VEZ por classe de ativo dentro do
  `assetAllocationWithinClass`, dentro de um `Promise.all` — N classes =
  N+1 leituras idênticas da carteira inteira. `assetAllocationWithinClass`
  ganhou um 3º parâmetro opcional `preloaded?: {allRows, classTargetBps}`
  (callers standalone — rota de UI, `scripts/verify.ts` — continuam se
  virando sozinhos sem passar nada) e passou a reusar a nota já anexada
  em cada `Position` em vez de reconsultar `notesForAssets` da fatia da
  classe. `suggestContribution` agora busca `positions()` uma única vez e
  repassa pra cada classe do `Promise.all`. Não mexido: `reserveStatus()`
  também chama `positions()` internamente e é usada standalone em 6+
  lugares (rotas, `financialHealth.ts`, `financialEngine.ts`) — juntar
  isso é um refactor à parte, maior que o N+1 pontual pedido aqui.

## Termômetro mensal (29/08/2026) — avisos dispensáveis na Visão geral

Usuário pediu avisos temporários tipo "você está gastando mais que o
previsto", cor verde/amarelo/vermelho, usando o componente `Alert` do
shadcn/ui (não `AlertDialog` — é modal, cansaria num app pra abrir todo
dia). Achado ao investigar: a lógica pesada (estado on_track/at_risk/
exceeded, `paceCents`, tetos por categoria) **já existia inteira** em
`goals.ts` desde `specs/monthly-goals` — não foi feature do zero, foi
vitrine de dado já calculado. Ver `specs/monthly-goals` ("Termômetro
mensal") para o detalhe completo: novo endpoint `/home/banners`, novo
componente `src/components/ui/alert.tsx` (3 variantes extras — good/
warning/critical — coloridas via `color-mix()` contra os tokens
`--status-*`, adaptando sozinho a claro/escuro), dispensa por
localStorage (só do dia, não "para sempre"). Distinto do "Modo mês"
existente (`specs/dashboard`) — aquele é um card fixo sempre visível,
isto são avisos específicos e temporários.

**Divergência deliberada Node vs. Deno**: `homeBanners()` roda
`Promise.all` no server (`server/src/services/goals.ts`), mas
sequencial no Deno (`supabase/functions/_shared/services/goals.ts`) —
mesmo achado já documentado acima ("Promise.all sob o pooler de
transação da Edge Function pode travar sem erro"), aplicado
preventivamente aqui porque esta rota roda a cada carregamento do
Painel (mais frequente que `goals-history`, que já tinha essa correção).

## Estudo de viabilidade de 14+1 candidatas (29/08/2026) e primeira leva implementada (30/08/2026)

Usuário pediu um estudo de viabilidade formal (`docs/PROJECT_REVIEWER.md`
como papel) de 15 ideias candidatas, sem implementar — depois pediu pra
seguir com implementação na ordem do ranking sugerido. Achados que valem
lembrar (a análise completa de cada candidata, incluindo as ainda não
implementadas, não está condensada aqui — está no histórico da conversa,
condensar se algum dia virar spec):

- **Achado recorrente mais valioso**: várias candidatas pediam mecanismo
  mais caro do que o necessário porque assumiam que "histórico" =
  "snapshot persistido". Pelo menos 3 vezes (`healthScoreHistory`,
  recordes do motor financeiro, patrimônio histórico) o mecanismo certo já
  existe e é grátis: reusar a função de UM período, sem alterá-la, num
  loop sequencial sobre vários períodos (mesmo padrão de
  `goalHistory`/`homeBanners`) — nunca persistir nada. Antes de propor uma
  tabela nova pra "ver evolução de X", checar se X já é derivável do
  histórico de `transactions` para qualquer data passada.
- **[1] Sequência do Diário, [3] Histórico do Health Score, [6] Simulador
  no Painel, [12] Ativo ilíquido/imobilizado, [15] Sugestão de match
  manual×CSV** — implementados. Todos Baixo custo confirmado na prática,
  nenhum precisou de decisão de princípio nova.
- **[2] Loop de revisão de pendências** — investigado, **já estava
  100% resolvido**: `ReconciliationCard` (Dashboard.tsx) já é visível por
  padrão, já lista cada pendência com confirmar/descartar, e já
  `return null` quando zerado. Não construído — seria trabalho
  redundante. A metade da candidata sobre regras aprendidas (promoção
  automática em 3 hits, sem ação de "confirmar cedo") ficou fora de
  escopo por ambiguidade não resolvida, não por já estar pronta.
- **Bloqueio de infra, não de código**: a CLI do Supabase perdeu
  autenticação no meio da sessão (token expirado após muitas horas) —
  bloqueou migração/deploy até o usuário rodar `supabase login`
  manualmente. Nenhum dado foi perdido; só pausou a aplicação de
  migrações já escritas e testadas. Vale lembrar em sessões longas: se
  `supabase db query`/`projects list` devolver 401 sem motivo aparente,
  é isso, não um bug de código.
- **`illiquid` como novo valor de enum** (`asset_class_kind`) confirmou
  que `asset_valuations` nunca distinguiu cotação BRAPI de valor manual —
  qualquer classe fora de `stocks`/`fii` já era 100% manual desde sempre;
  a "nova classe" foi só um valor de enum + label + ícone, não um
  mecanismo novo.
- **`possibleManualMatchId`/`replaceManualMatch`** (`staged_transactions`)
  é o primeiro mecanismo de sugestão desta sessão que, ao ser confirmado
  pelo usuário, EXCLUI uma transação existente (o lançamento manual) como
  parte do commit — precedente novo a lembrar se outra sugestão de
  "substituir" aparecer: o padrão é sinalizar no staging, nunca aplicar
  sozinho, e só agir no commit explícito.

### Segunda leva (30/08/2026): [5] e [10]

- **[5] Recordes do motor financeiro** — implementado
  (`financialEngineRecords()`), mesmo padrão de loop sequencial dos itens
  anteriores pro "maior disponível"; "dias desde o último saldo negativo"
  usa uma window function SQL (soma corrida do saldo de abertura + delta
  diário), não um loop em código.
- **[10] Retrofit de `investmentGoals` → vocabulário `GoalState`** —
  implementado, mas **não** como planejado no estudo original. A ideia era
  reusar `targetState()` (goals.ts) direto; investigando de novo na hora
  de implementar, ficou claro que `targetState()` mede "atual vs. 85% do
  alvo final" sem noção de tempo restante — errado pra uma meta de anos
  (ficaria "at_risk" quase sempre, mesmo no ritmo certo). Reescrito como
  uma classificação NOVA e PRÓPRIA pra este domínio (`goalProjection`'s
  `state`), que usa a trajetória projetada real (`onTrack`/`reachedMonth`
  já existentes) e só EXPRESSA o resultado no mesmo union type
  `GoalState`/`MeterState` pra badge/cor consistente — nunca a fórmula de
  `targetState()`. Lição: "unificar vocabulário de estado entre domínios"
  e "unificar a fórmula entre domínios" são coisas diferentes; a segunda
  pode ser um erro mesmo quando a primeira é uma boa ideia. Corrigiu de
  quebra uma inconsistência real que já existia (Meter mostrava "no
  ritmo" verde pra meta sem data-alvo, badge ao lado já mostrava "sem
  meta" — agora os dois usam o mesmo `state`).
- O motor genérico de milestones completo (unificação AND/OR entre
  `monthlyGoals`/`investmentGoals`/`targetAllocations`) continua não
  implementado — o achado acima é mais um motivo pra tratar essa versão
  ampla com cautela extra: se até um retrofit de DOIS sistemas já
  escondia uma incompatibilidade de fórmula, um motor genérico de TRÊS
  provavelmente esconde mais.

### Terceira leva (31/08/2026): [8]

- **[8] Patrimônio líquido histórico** — implementado
  (`financialHealth.ts#netWorthHistory`, `GET
  /financial-health/net-worth-history`). O ponto em aberto do estudo original
  ("`positions()` suporta corte de data?") foi resolvido estendendo
  `investments.positions(asOfDate?)` e `analytics.accountBalances(asOfDate?)`
  com um parâmetro opcional (fragmento SQL condicional no join/subquery de
  cotação; omitido, comportamento idêntico a antes) — mesmo espírito de
  não criar uma segunda função paralela "posições no passado", igual ao
  precedente de `possibleManualMatchId` do item [15]. Lado da dívida reusa
  `debt.debtTrend()` direto (já é histórico de verdade), com forward-fill até
  a data de corte de cada mês. Mesmo padrão sequencial (nunca `Promise.all`)
  das demais séries desta leva. UI: `NetWorthHistoryChart`, card "Evolução do
  patrimônio líquido" logo abaixo de "Patrimônio consolidado" em
  `FinancialHealth.tsx`.

### Quarta leva (31/08/2026): [7]

- **[7] Checklist de fechamento mensal** — implementado
  (`monthlyClosing.ts#closingChecklist`, `GET/POST
  /financial-health/closing-checklist`). O estudo original apontou que não
  existe precedente de "revisado" em nenhuma área do app — decisão tomada
  na hora de implementar (sem novo round de perguntas, autorização já dada
  para prosseguir com #7 e #8): dividir os itens em DERIVADOS (nunca
  guardados — categorização, conciliação, Diário, cada um recomputado do
  período pedido) e UM item MANUAL ("DRE do mês revisada"), que é o único
  julgamento humano real e o único que persiste algo
  (`monthly_closing_reviews`, existência de linha por período = revisado,
  mesmo padrão de `skipped_occurrences`: chave em `period`, sem FK,
  `on conflict do nothing` no insert). UI: card "Checklist de fechamento
  mensal" em `FinancialHealth.tsx`, logo após "Composição do score" —
  cada item derivado mostra um detalhe textual (`"3 sem categoria"` etc.),
  o item manual vira um botão "Marcar como revisada"/"Desmarcar revisão".
  Precisou de uma tabela nova (única desta leva de #7/#8) — migração
  `20260831000000_add_monthly_closing_reviews.sql`, aplicada e registrada
  em `schema_migrations` do jeito manual já documentado nesta sessão
  (`supabase db push` não conecta neste ambiente).

## ADRs de desbloqueio — Monte Carlo, Decumulação, Dívida×Patrimônio + exercício do motor genérico (01/09/2026)

Três dos quatro itens que ficaram bloqueados por princípio no estudo de
viabilidade original (29/08/2026) agora têm ADR redigido, seguindo o
formato dos ADRs existentes (`decisions/0003`, `0010`, `0016` usados como
referência de estrutura):

- **[9] Monte Carlo** → `decisions/0034-monte-carlo-e-simulacao-com-piso-minimo-de-dados.md`.
  Classificação travada em Simulação (nunca Projeção), piso de 24 meses de
  retorno mensal por CLASSE de ativo antes de rodar (abaixo disso, "dado
  insuficiente para simular esta classe" em vez de rodar mesmo assim).
  Desbloqueado de PRINCÍPIO, mas continua bloqueado de DADO: nenhuma classe
  do produto atinge 24 meses hoje (histórico real de cotação começa em
  28/08/2026, dia da migração pra Supabase) — não é trabalho pendente, é
  espera natural pelo uso contínuo do app.
- **[13] Decumulação/aposentadoria** → `decisions/0035-decumulacao-e-extensao-do-simulador-de-decisoes.md`.
  Extensão direta do `decisions/0016` (Simulador de decisões), não um
  princípio novo: nunca calcula "quanto retirar", só mostra a consequência
  de um valor de retirada que o usuário propõe, reusando o núcleo de
  composição de `goalProjection` com o sinal do fluxo invertido. Desbloqueado
  para virar spec (terceiro tipo de hipótese em
  `specs/decision-simulator`, ao lado dos dois já travados pelo 0016).
- **[14] Dívida × patrimônio** → `decisions/0036-divida-e-patrimonio-lado-a-lado-sem-hierarquia.md`.
  Dois números lado a lado (juros da dívida vs. retorno da carteira), sem
  hierarquia visual nem frase que implique "priorize A sobre B" — tabela de
  frase proibida/permitida incluída no ADR. Resolve por extensão o framing
  emocional do "Termômetro de Prosperidade" (Efeito do Progresso Dotado) de
  uma avaliação anterior: fica formalmente FORA do produto, não adiado — é
  uma feature diferente (engajamento emocional), não uma versão mais simples
  da comparação neutra que entra. Desbloqueado para virar spec.
- **[10] Motor genérico completo** — não recebeu ADR, recebeu exercício de
  design primeiro: `design-exercises/motor-generico-de-metas.md`. Tabela
  comparativa com dado real dos três domínios (`monthlyGoals`,
  `investmentGoals`, `targetAllocations`) mostrou que cada um tem uma forma
  diferente de "alvo" (absoluto-pra-cima, absoluto-pra-baixo,
  relativo-ao-todo), pelo menos três fórmulas diferentes de "no ritmo" (e
  uma quarta ausência total de fórmula em `targetAllocations`), dimensão de
  tempo obrigatória/opcional/inexistente, e ausência de meta tratada como
  estado explícito ou omissão silenciosa dependendo do domínio. Conclusão:
  **não vale a pena generalizar a fórmula além do retrofit pontual já
  feito** — resultado válido do exercício, não uma falha dele. Só o
  vocabulário de saída (`GoalState`/`MeterState`) continua valendo unificar,
  e isso já foi feito para dois dos três domínios. Fica registrada como
  possível extensão pequena (não decidida): dar a `targetAllocations` um
  badge de estado próprio por faixas de `driftBps`, nunca compartilhando
  fórmula com os outros dois.

## Decumulação implementada + achado: Simulador não tinha Edge Function (01/09/2026)

Com o ADR 0035 pronto, implementado como terceiro tipo de hipótese do
Simulador (`POST /simulate/decumulation`, `simulator.ts#simulateDecumulation`).
Núcleo de composição extraído de `goalProjection` para uma função própria
exportada (`investments.ts#compoundStep`), reusada por ambos com o sinal do
fluxo invertido na retirada — nenhuma segunda fórmula de juros compostos.
UI: `SimulatorModal.tsx` ganhou a aba "Decumulação", trocando a tabela de
deltas (antes/depois) pelas outras duas por um gráfico de área da série
projetada, com o mês de esgotamento marcado por uma `ReferenceLine`.

**Achado ao implementar**: `services/simulator.ts` e `routes/simulate.ts`
nunca tinham sido portados para uma Edge Function (`src/lib/api.ts` já
documentava isso: "routes not yet ported... simulate") — ou seja, o
Simulador inteiro (os dois tipos já existentes, gasto único e quitação de
dívida, construídos antes nesta mesma sessão) só funcionava no Fastify
local, retornando 404 em qualquer build implantado com
`VITE_SUPABASE_URL` configurado. Corrigido junto: `simulator.ts` espelhado
para `supabase/functions/_shared/services/simulator.ts`, e as três rotas
`/simulate/*` adicionadas à Edge Function `insights` (que já é o fallback
de `functionFor()` para qualquer rota sem prefixo próprio, então nenhuma
mudança de roteamento foi necessária no frontend além de atualizar o
comentário em `api.ts`).

## Visualização dedicada para ativos imobilizados (01/09/2026)

`IlliquidAssetsCard` (`src/pages/Investments.tsx`), pedido com referência
visual em prints de apps de patrimônio externos. Detalhes em
`specs/investments`. Nota de processo: o destaque visual inicial (só os
tokens de `.slab--accent`, fundo/borda) ficou quase imperceptível ao lado
de um card comum quando checado visualmente lado a lado (renderização
estática do CSS já compilado, sem precisar de login) — a correção foi
somar uma faixa lateral de 3px na cor da marca (`var(--brand)`), que já é
a cor de ação primária do app em outros lugares, não uma cor de status.
Vale lembrar disso da próxima vez que uma tarefa pedir "destaque": os
tokens de accent existentes no design system são sutis de propósito
(pensados pra web, não pra essa comparação lado a lado específica) e podem
precisar de reforço quando o pedido é para um elemento se diferenciar de
vizinhos parecidos, não só ganhar uma variação sutil de tom.

## Rodada de correções após reprovação do usuário (01/09/2026)

Usuário reprovou a leva anterior: "não gostei dos novos gráficos, não
fizeram nenhum sentido e só estão ocupando espaço", o card de imobilizado
"ficou bem distante do que eu imagino", decumulação "não apareceu para
visualização", e pediu revisão ampla de design/responsividade citando
"cards com espaços vazios desnecessários, desalinhamentos em excesso".

- **Revertido** o commit dos dois gráficos (heatmap do Diário e anéis de
  alocação). Lição: os dois foram construídos a partir de uma referência
  visual solta, sem uma PERGUNTA que eles respondessem melhor que o que já
  existia na tela. Um gráfico que duplica a leitura do vizinho é espaço
  ocupado, não informação — reproduzir a referência não basta.
- **Imobilizado saiu da política de alocação** (`ILLIQUID_ASSET_CLASS`,
  `investments.ts`): não entra mais em `allocation()` nem na lista de
  classes de "Meus ativos". Isto era um BUG real visível num print do
  usuário — um único bem de R$3.150 aparecia como "64,1% da carteira, meta
  1,0%, desvio +63,1 p.p.", número sem ação possível (vender nunca é
  sugerido, `decisions/0011`). Também saiu da base da decumulação em
  `simulator.ts`, que sacava do patrimônio total e inflava a duração.
- **Tela nova `/patrimonio`** (`pages/Patrimonio.tsx`): patrimônio líquido
  dividido em Financeiro x Imobilizado (`netWorth` ganhou `financialCents`
  e `illiquidCents`), evolução, e a lista de bens em `.asset-row` com
  cadastro e reavaliação. Endpoint novo `GET /investments/illiquid`.
- **Tela nova `/aposentadoria`** (`pages/Aposentadoria.tsx`): decumulação
  deixou de ser só uma aba escondida no modal do Simulador. Reusa o mesmo
  `POST /simulate/decumulation` e o gráfico virou componente compartilhado
  (`charts/DecumulationChart`). Margem de segurança é retirada anual x
  retorno esperado lado a lado, padrão de `decisions/0036`, nunca um
  veredito — e `decisions/0035` continua valendo, o sistema não calcula
  "quanto você pode retirar".

### Auditoria de layout: a causa raiz era uma linha de CSS

`.bento` não tinha `align-items`, então o grid usava `stretch` e todo card
curto esticava até a altura do vizinho mais alto, com o conteúdo no topo e
o vazio embaixo. **Não era um card mal montado, era o default em toda linha
do app** — o print do "Health Score 33%" com meia tela vazia era isso.
`align-items: start` resolve globalmente. Corrigidos junto:

- `.col-2` não tinha regra no tier tablet (768-1279) e virava largura
  inteira; o Modo mês do Painel quebrava nessa faixa.
- `.ranked__item` declarava 5 colunas mas `RankedList` passa 4 — o gap da
  track fantasma desalinhava toda linha em 12px. Agora 4, com o modificador
  `--toggle` (CategoryRing) pedindo a 5ª para o chevron, que passou a ter
  vaga reservada mesmo quando a linha não expande.
- `.ranked__item--child` tinha grid e recuo próprios e nunca alinhava com o
  pai; o recuo virou espaço dentro da primeira track.
- Somas de span que deixavam buraco: Daily (`8+3=11`, depois `3+3+3=9`),
  layout PADRÃO do Painel (`credit-cards` span 8 sozinho), FinancialEngine
  (último card span 6 sozinho), Modo mês (5 tiles × col-2 = 10 de 12).
- `FinancialEngine` tinha a única tabela do app sem wrapper de scroll.

Verificação: as mudanças de grid foram MEDIDAS no navegador (bordas direitas
via `getBoundingClientRect`), não conferidas de olho — pai e filhos do
ranking alinham em 498px, participações em 390px.

### Modal de orçamento em Precificação (feito na sequência)

`project_quotes` ganhou `installments` e `payment_terms` (migração
`20260901120000`). Encaixaram na categoria que o serviço já tinha para
`clientLabel`: campo COMERCIAL, fora de `CALCULATION_FIELDS`, logo não
recomputa preço e segue editável depois da aprovação — o `decisions/0021`
só trava o que mudaria o valor já lançado no ledger. O modal de edição
virou revisão do orçamento (números congelados no topo, depois cliente e
condições, depois os campos de cálculo); numa cotação aprovada o
"Recalcular" some e o patch manda só o comercial. Valor da parcela é
derivado na leitura, nunca gravado.
- Itens menores da auditoria não corrigidos: `.stat__label` sem altura
  mínima (valores de KPI em baselines diferentes quando o rótulo quebra em
  2 linhas), título/subtítulo de card sem truncate, duas famílias de modal
  com paddings e breakpoints diferentes (`.modal` vs `DialogContent`, que
  usa o `sm:` 640px do Tailwind, breakpoint que não existe no design
  system), 12-15 colunas em tabelas de Investimentos/Pricing.


## Bento: masonry e duas colunas (01/09/2026)

Duas mudanças no mesmo dia, na mesma reclamação ("cards com espaços vazios",
depois "a ideia do bento é os cards se ajustarem ao conteúdo e ao espaço").

**Masonry** (`src/components/ui/Bento.tsx`). Nem `stretch` nem
`align-items: start` resolvem: o primeiro deixa o vazio DENTRO do card
curto, o segundo deixa o vazio na PÁGINA embaixo dele. Como
`grid-template-rows: masonry` ainda não é confiável em produção, o
componente mede cada filho (ResizeObserver nos filhos e no grid,
MutationObserver para filhos que entram/saem) e escreve
`grid-row: span <altura + gap>` sobre `grid-auto-rows: 1px`.

Armadilha achada na verificação: a primeira versão usava `margin-bottom`
para o respiro vertical, e **margem não conta para a área do grid** — medido
no navegador, os cards empilhados ficavam com 0px entre si. O gap tem que
entrar no próprio span, lido do `column-gap` para não virar um segundo
número solto no JS.

**Duas colunas** (`base.css`). 12 colunas com spans de 3 a 12 davam
combinações demais para sempre fecharem, e no masonry um card largo não
encaixa ao lado de um curto. Agora: uma coluna no telefone, duas de 768px
pra cima, e os `col-*` existentes são MAPEADOS (até 6 = metade, acima de 6 =
inteira) em vez de reescrever centenas de `span={N}` nas páginas. O tipo
`BentoSpan` mantém os valores intermediários porque layouts salvos em
`localStorage` ainda os contêm; `normalizeSpan` traduz na leitura e o
dropdown de tamanho do Painel virou "Metade"/"Inteira".

Nota de método: as duas verificações que pegaram bug real aqui foram
MEDIÇÃO (bordas via `getBoundingClientRect`) e leitura do CSS COMPILADO, não
screenshot. Um detalhe que custou tempo: o minificador reescreve
`@media (min-width:768px)` como `@media (width>=768px)`, então procurar pela
forma original no bundle dá falso negativo.


## Revisão de design contra referências externas (01/09/2026)

Usuário trouxe 7 dashboards de referência e um conjunto de regras objetivas
(raio, espaçamento, hierarquia tipográfica, uso de cor), pedindo revisão sem
mexer em cor de marca, fonte ou logo. Aplicados os cinco de maior impacto,
todos em token/CSS:

1. Raio de card 8px -> 16px. Token novo `--r-card`, em vez de mexer em
   `--r-lg`, que também veste cabeçalho de grupo e outros blocos internos.
2. Título de card 14px -> 20px. Estava do mesmo tamanho do corpo: a
   hierarquia dentro do card era plana.
3. Botões viraram pill (`--r-pill`), padding lateral 14 -> 16px. Efeito de
   segunda ordem: botão só de ícone virava cápsula oval, então ganhou
   `.btn--icon` (largura = altura). E precisou de `flex: none` — sem isso
   ele encolhia como item flex e ficava com 17px medidos, menor que o alvo
   de toque mínimo.
4. Número de KPI 28 -> 36px (e o `--lg` 36 -> 48px), com `clamp` porque o
   mesmo tile aparece em card de meia largura e no telefone.
5. **Card de destaque voltou a ser escuro no modo claro.** Entre 25/08 e
   01/09 `--slab-accent-bg` era `--surface-muted`, indistinguível de um card
   comum — medido lado a lado, não dava pra dizer qual era o destaque. Preto
   já está na paleta (pílula ativa da navegação), e dois dos três estilos de
   referência do usuário pedem exatamente "1 card escuro de contraste por
   tela". `.slab--accent` redefine `--on-slab-*`, `--ink-*`, os overlays de
   controle e `--line` dentro do próprio card, então os filhos se adaptam
   sem saber que estão num accent.

Contraste conferido com composição de alpha: o texto mais fraco (branco a
50% sobre #080808) dá 5.32:1, acima do mínimo AA. **Cuidado com medição de
contraste que ignora alpha** — a primeira versão do meu script reportava
20:1 para todos os textos, inclusive os translúcidos.

**Correção de um achado errado da minha própria revisão**: eu havia
reportado "Investimentos tem 5 cards de destaque na mesma tela". Era
contagem de grep, não de render — os 5 estão em ramos mutuamente exclusivos
(estado vazio x populado, abas diferentes). Todas as páginas já renderizam
exatamente 1 accent. Vale a lição: contar ocorrências no código não é contar
o que aparece na tela.

Fica pendente da revisão (média/baixa prioridade): chip de fundo nos ícones,
quebrar o card de 3 KPI do Painel em 3, gauge no Health Score e no limite de
cartão, sparkline nos KPI de série, header de tabela alinhado com a coluna
numérica, separação de linhas por espaçamento em vez de borda, `Assumptions`
compactado em ⓘ, status de cotação como pill.


## Revisão de design: itens de média e baixa prioridade (01/09/2026)

Feitos, todos verificados por medição no navegador:

- **Alinhamento de tabela**: 29 `<th style={{textAlign:'right'}}>` viraram
  `.table__num` (que traz `nowrap` e `tabular-nums` junto, não só o
  alinhamento) e 12 células centrais viraram `.table__center`, classe que
  não existia — o centro vinha inline célula a célula. Medido: header e
  célula terminam no mesmo pixel nas 4 colunas.
- **Separação de linha**: padding 9 -> 12px, borda de `--line` para
  `--hairline` (4x mais fraca). A grade sobre tabelas de 10+ colunas some
  sem perder a linha de leitura.
- **Chip de ícone** (`.icon-chip`): ícone de conteúdo ganha fundo suave.
  Aplicado no cabeçalho de classe de ativo, na sequência do Diário e nos
  bens do Patrimônio. Ícone de botão e de navegação ficam de fora — já têm
  o próprio alvo.
- **`Assumptions` compacto**: repetido nos 5 indicadores do score, o par
  "filete + Como calculamos" virava cinco réguas iguais. O modo compacto
  guarda a mesma divulgação atrás do ⓘ, com `title`/`aria-label` —
  `decisions/0010` continua satisfeito.
- **3 KPI do Painel lado a lado** em `auto-fit`, sem `<hr>` entre eles, e o
  card nasce em largura inteira.
- **Gauge no limite de cartão**: a barra amarela de largura inteira virou
  arco. `DebtServiceGauge` ganhou prop `bands`, então deixou de ser
  específico de comprometimento de renda; `CARD_USAGE_BANDS` usa os mesmos
  cortes de `capUsageState`, para o arco e qualquer badge do mesmo número
  nunca discordarem.
- **Sparkline no KPI** (`Sparkline` em `components/ui`): SVG à mão, não
  Recharts — sem tooltip, eixo ou legenda, a biblioteca não se paga num
  tile que aparece várias vezes na tela. Série plana desenha no meio: sem
  esse guard, `span = 0` gerava `NaN` no path e o desenho sumia sem aviso
  (testado com série plana, toda zerada, dois pontos e negativos).
- **Status de cotação como pill**: `select--pill` reusa os valores exatos
  de `.badge--*`. Continua sendo o mesmo gatilho de dropdown, então trocar
  o status pela tabela não se perdeu.

**Não feito**: gauge no Health Score. O hero virou card accent escuro, e o
gauge deriva as cores de `useEffectiveSurface`, que em modo claro devolve
'paper' mesmo dentro do accent — o arco sairia com a trilha de superfície
clara sobre fundo escuro. Exigiria um prop de superfície explícito no
gauge, e não dá para verificar isso fora do app real.

## 01/09/2026 — Imobilizado fora das metas, e o ⓘ no título

**Bug de dados, achado pelo usuário.** Imobilizado contava como carteira.
Medido no banco real antes de mexer: carteira negociável R$ 1.765,82 contra
R$ 3.500,00 de imobilizado (Setup + celular) — o bem era **66% da base das
metas**. A meta "2 noites nas montanhas" aparecia batida (R$ 5.265 / R$ 2.500
= 210%); depois do corte, 70,6%. A rentabilidade sofria o inverso: +46,3%
reais diluídos para +11,6% pelo aporte de um bem que nunca se revaloriza.

A raiz era `positions()` significar "tudo que você tem" enquanto quase todo
consumidor queria "a carteira". Em vez de filtrar em cinco lugares, criou-se
`tradablePositions()`; `positions()` cru sobrou só para `netWorth`,
`netWorthHistory` e `illiquidOverview`, onde a pergunta é mesmo patrimônio.
`classFilter` também mudou: o caso "sem classe" passou a significar a
carteira, o que conserta de uma vez `performanceSeries`, `snapshotAsOf`,
`portfolioMonthlyReturns`, `profitabilityTable` e `rangeSummary`. A reserva
de emergência entrou junto: uma reserva que exige vender um bem não é
reserva.

**Rótulo errado achado no caminho**: o StatTile "Liquidez" da Saúde
financeira mostra `saldo + TODOS os investimentos − dívida`, que é
patrimônio líquido. Chamar de liquidez um número que inclui um Setup e um
celular é o oposto do que a palavra diz. Só o rótulo mudou; a fórmula é a
mesma.

**O ⓘ.** "Como calculamos" saiu do fim do corpo do card e virou um ⓘ de
24×24 colado no título, via prop `assumptions` em `Card`/`Slab`. Doze
chamadas migraram. Três detalhes que só apareceram medindo:
- o painel aberto é absoluto, então o card não cresce nem o título é
  empurrado (129px fechado, 129px aberto);
- `.assumptions[open] > summary` tem a MESMA especificidade da regra
  compacta e vem depois no arquivo: sem dobrar a classe, o ⓘ pulava 4px ao
  ser clicado;
- dentro de `.table-wrap` (overflow-x auto faz overflow-y virar auto) e de
  `.card--flush` (overflow hidden) o popover seria cortado — ali ele volta
  ao fluxo;
- num slab escuro o painel precisa de fundo OPACO: ele transborda o slab, e
  um overlay translúcido compunha com a página clara atrás, devolvendo
  branco sobre branco. Agora `--slab-accent-bg`, 20:1.

Os dois `Assumptions` do `SimulatorModal` seguem com rótulo completo: não há
título de seção ali para o ⓘ acompanhar.

## 01/09/2026 — Layout: masonry sai, linha alinhada + conteúdo elástico entra

Estudo com os quatro layouts possíveis para duas colunas, medido ao vivo
(artefato publicado). Números na mesma amostra de 8 cards, 1200px:

| modo | altura | pares com topo alinhado | topos distintos | vazio no card | gráfico |
|---|---|---|---|---|---|
| A masonry | 1070 | 1 de 6 | 7 | 5k px² | 96px |
| B linha alinhada | 1204 | 3 de 4 | 5 | 150k px² | 96px |
| C topo alinhado | 1204 | 3 de 3 | 5 | 5k px² | 96px |
| D linha + elástico | 1204 | 3 de 4 | 5 | 5k px² | **208px** |

O usuário escolheu D. O argumento decisivo é a última coluna: no B a altura
extra da linha virava 150 mil px² de nada; no D vira resolução vertical do
dado.

**A queixa original estava mal diagnosticada** (por mim, em 01/09): "cards
com espaço vazio" não vinha de `align-items: stretch`, vinha de conteúdo
parado dentro de card alto. Trocar para `start` e depois para masonry
tratou o sintoma.

**Duas metades inseparáveis.** `align-items: stretch` no `.bento` só é
aceitável junto com os blocos que crescem (`.chart`, `.card__fill`, e o
padrão declarativo em `.card > .stack/.kv/.ranked/.table-wrap`). Ligar a
primeira sem a segunda devolve exatamente o problema de origem.

**Contrapartida medida e tratada.** Sem teto, 40 linhas de tabela levavam o
card a 948px e o gráfico vizinho a 840px — tão ruim quanto o vazio. Daí
`--card-content-cap: 420px` com rolagem interna em `.card > .table-wrap`.

**O que ainda custa.** Uma lista curta ao lado de um card alto fica com
vazio visível de verdade: medido em 236px numa `.stack` de 2 itens ao lado
de uma `.kv` de 12. `.card__fill--center` e `--spread` existem para afinar
isso caso a caso; o padrão continua alinhado ao topo porque lista
centralizada se desgruda do próprio título. Só o número hero centraliza por
padrão (`.hero-figure__block`).

Uma armadilha que só apareceu porque tentei reproduzir o masonry numa demo
sem `align-items: start`: sem ele, o card estica para preencher o span, a
medição seguinte lê a altura esticada e o span cresce um gap por passo. Na
demo o grid cresceu 16.320px em 2 segundos. O app nunca teve isso, porque
o `start` estava lá — mas quem for reintroduzir masonry precisa saber.

## 01/09/2026 — Passo 2: PeriodNav único

Quatro páginas (Diário, Motor financeiro, Saúde financeira, Metas do mês)
tinham `shiftPeriod` copiada **byte a byte idêntica** (md5 igual nas
quatro) e três gramáticas visuais diferentes para a mesma ação. Agora:
`lib/period.ts` tem a função, `ui/PeriodNav.tsx` tem o controle,
`ui/MonthGrid.tsx` tem a grade que o `PeriodPickerPopover` também passou a
usar.

**O bug que o item de design escondia**: só o Diário travava a navegação no
mês corrente. As outras três paginavam indefinidamente para meses vazios no
futuro. O `PeriodNav` desabilita "próximo" em `period >= max`, e a grade
desabilita mês futuro em vez de escondê-lo (esconder muda a forma da grade
mês a mês).

**Duas correções ao escopo que eu mesmo tinha escrito na auditoria:**
- O "Anterior/Seguinte" de Lançamentos é **paginação de tabela**, não
  período. Nunca foi um quarto seletor.
- Endividamento não tem navegação de mês; usa um `<select>` de meses. Cai
  no item de dropdown, não neste.
Então são 4 telas, não 5 nem 8. Visão geral, Lançamentos e DRE seguem no
`PeriodPickerPopover` porque escolhem um **intervalo de datas**, não um mês
— forma de dado diferente, componente diferente, mas agora com a mesma
grade e a mesma seta.

**A seta esquerda não existia.** O `Icon.tsx` tinha `arrowRight`,
`chevronRight`, `chevronDown` e nenhuma seta para a esquerda — daí o
`PeriodPickerPopover` desenhar "ano anterior" com um `chevronRight` virado
por `transform: scaleX(-1)`. Entrou `arrowLeft` (`IconArrowBigLeftFilled`,
espelho exato do `arrowRight`) e o hack saiu.

**Erro meu na especificação**: a auditoria dizia altura 32px "para alinhar
com `.btn--sm`". Medido, `.btn--sm` tem **30px**. O componente é 30, e o
documento foi corrigido.

Verificado por medição: 30px igual ao `.btn--sm`, setas 30×30 (acima do
alvo de toque de 24), bordas internas sobrepostas em 1px em vez de dobradas,
raio só nas pontas, desabilitado em `opacity .45` + `not-allowed` igual ao
`.btn:disabled`. E 17 asserções em node sobre a aritmética: virada de ano
nos dois sentidos, mês sempre com dois dígitos (sem isso a comparação
lexicográfica da guarda quebraria em outubro), e o caso de período futuro
já no estado.

## 01/09/2026 — Passo 3: o item de dropdown estava mal diagnosticado

**A premissa da auditoria era falsa.** Eu escrevi "36 `<select>` nativos em
12 páginas, migrar para o `Dropdown`". Não existe **nenhum** `<select>`
nativo no app: os 3 casamentos de `grep` são comentários, e um único
`role="listbox"` em todo o código, dentro de `Dropdown.tsx`. O número 36
veio de um `grep -c "<Select\|<select"`, que casa o COMPONENTE e o
elemento nativo ao mesmo tempo, sem distinguir maiúscula. `Select`,
`FilterSelect` e `CategorySelect` já passam todos pelo `DropdownSelect`,
que já é portado para o body com `position: fixed`.

**O defeito real, esse existe** e está na largura usada para prender o
painel na viewport:

```
estimatedWidth = min(max(rect.width, 200), min(360, 90vw))
```

O piso de 200px é chute. Um gatilho estreito com rótulos longos — a pílula
de status de uma cotação, "Em revisão"/"Reprovada" — tem painel de ~300px,
e o clamp calculado para 200 deixava o resto fora da tela. Medido em 6
casos realistas: **3 transbordavam**, até 160px no desktop e 100px num
viewport de celular. Isso é o "recorte" do briefing.

A largura medida já estava disponível: o painel renderiza uma vez com
`visibility: hidden` antes do `useLayoutEffect`, que é o mesmo motivo por
que `panelHeight` funciona no primeiro abrir. Agora o clamp usa
`min(max(medida, rect.width, panelMinWidth), min(360, 90vw))`. O `max` com
`rect.width` importa porque a primeira medição acontece antes de o
`minWidth` inline ser aplicado. Zero transbordos em 8 casos, incluindo
viewport menor que o painel.

**Achados laterais:**
- `src/components/ui/select.tsx` (shadcn, com markup de `<select>` nativo)
  não é importado em lugar nenhum — é a origem do meu falso positivo.
  `badge.tsx`, `card.tsx` e `popover.tsx` também estão órfãos.
- Endividamento usa `<Select>` com `recentClosedMonths(24)`. Não vale
  trocar pelo `PeriodNav`: ali a lista de meses fechados é o domínio
  válido, não uma navegação livre.

## 02/09/2026 — A pílula de status não tinha seta

O usuário descreveu o problema do dropdown como "espaçamento e posição da
seta". Medido, eram dois bugs meus na `.select--pill` de 01/09, e o
segundo é pior do que "posição":

**1. O shorthand `background` apagava a seta.** A seta do `.select` é
desenhada com dois gradientes em `background-image`. As três regras de
status (`.select--pill.select--good/warning/critical`) usavam
`background: <cor>`, e o shorthand reseta `background-image` para `none`.
As pílulas de status **nunca tiveram seta** — `backgroundImage: "none"`
confirmado no navegador, contra o gradiente presente numa pílula sem
classe de status. O que o usuário leu como "posição da seta" era a
ausência dela. Agora é `background-color`.

**2. O `padding: 2px 10px` sobrescrevia o espaço reservado.** `.select`
tem `padding-right: 28px` justamente para a seta não encostar no texto. A
pílula redeclarava o padding nos quatro lados e derrubava isso para 10px.
Agora `padding: 2px 20px 2px 10px`, com 7px de folga medidos entre texto e
seta nos três comprimentos de rótulo.

**A causa raiz, corrigida junto:** o Y da seta era pixel absoluto
(`background-position: ... 16px`), calibrado para o `min-height: 36px` do
`.select`. Toda variante de altura tinha que recalibrar dois números
mágicos — `--bare` e `--toolbar` (30px) recalibraram para 13px, e a
pílula (26px) não recalibrou. Virou `center`, que acerta qualquer altura
sozinha, e os três valores mágicos saíram do arquivo.

A cor da seta virou `--select-arrow` (padrão `--ink-3`), e as pílulas usam
`currentColor` — seta cinza sobre fundo âmbar parecia peça de outro
componente. Contraste da seta medido: 5,17 a 6,23:1 nos três estados.

Verificado em 7 casos, incluindo um `.select` de 130px onde o rótulo
trunca: seta presente e centrada em todos, zero invasão do texto.

**Armadilha do harness, para a próxima vez:** `align-items: flex-start`
num container de flex-column sem largura definida quebra o `width: 100%`
do `.select` — o botão colapsa para o tamanho do padding (34px) e o span
com `min-width: 0` vai a zero. A primeira medição acusou colisão em
`--bare` e `--toolbar` por causa disso, não por bug do app. Medir `.select`
exige um container com largura definida, como ele tem no app real.

## 02/09/2026 — Visualização futura: itens 1 e 3

**O backend já fazia quase tudo.** `cashFlowForecasts` tem
`recurring | installment | single`, `dueDay` e `endPeriod`; o
materializador cria linhas pendentes reais 24 meses à frente (ADR 0028);
`forwardBoundsFor` já calcula janelas de 3/6/12/24 meses. A lacuna era
**ver**: toda série (`monthlySeries`, `dailySeries`, `netFlowSeries`)
filtra `pending = false` por ADR 0003, então os 24 meses materializados
eram invisíveis a qualquer gráfico. `receivable()` era a única leitura
para frente e devolve um escalar.

**Decisão de arquitetura.** Não resolver deixando o período selecionado ir
para o futuro: a ADR 0030 documenta que `anchor` nunca passa de hoje
porque um lançamento mal datado arrastaria "Mês atual" e todo preset. Se o
período avança, todo total realizado fica errado. A projeção é **eixo
separado**, como `forwardBoundsFor` já é para os cards de pendência.

**Item 1 — `analytics.cashFlowProjection`.** Realizado e pendente em
faixas separadas, nunca somados na saída. O caso que obriga isso é a
pendência ATRASADA: 3 meses passados do banco real têm vencimento passado
e não confirmado, e "R$ 8.000 em setembro" esconderia se o dinheiro
entrou.

Classificação igual às outras séries: `transfer` e pagamento de fatura
fora dos dois lados, `investment` como via própria. A consequência está
declarada em `assumptions` — com filtro de conta a linha de saldo ignora
transferência entre contas próprias, e o consolidado é o confiável.

**A linha de saldo tem duas metades, e a primeira versão estava errada.**
Eu reconstruía o passado para trás descontando o net de cada mês. Mas o
net exclui transferência, então a reconstrução errava por exatamente o
volume transferido: rodando contra o banco real, mostrava **R$ −5.247 em
março**, que o usuário leria como "estive no vermelho" sem ter estado. O
saldo real é fato consultável. Agora mês passado usa o saldo confirmado do
banco (março virou R$ −85) e do mês corrente para frente acumula.

Verificado com 7 asserções contra o banco real: net coerente nos 10 meses,
mês corrente fechando no saldo real exato (R$ 190,57), futuro acumulando
sem degrau, nenhum mês futuro com realizado, nenhum passado sem.

**Item 3 — fim de contrato.** `endPeriod` existia no banco, no serviço e
na API, e **nenhum formulário mandava** (grep em `src/`: zero). O campo
aparece só em "Recorrente"; parcelado termina pela contagem e pontual
acontece uma vez. Guarda dos dois lados contra fim antes do início, que
geraria uma previsão salva e invisível — o silêncio que a ADR 0020 fechou
para outro caso.

**Falta:** item 2 (gráfico de abertura do Painel) e item 4 (cards de
pendência interativos com o gráfico).

## 02/09/2026 — Precificação: rosca e barras (funil segurado)

Rodado contra o banco real ANTES de construir: 3 cotações (2 em revisão, 1
aprovada). Os três gráficos pedidos renderizariam como rosca de 2 fatias,
2 barras em 12 meses e um funil 3→3→3→1 — um retângulo com um degrau. O
usuário já rejeitou gráficos por "não fizeram sentido e só ocupam espaço",
então levei os números antes. **Decisão dele: fazer a rosca e as barras,
segurar o funil.**

**Duas limitações de dado, não de desenho**, ambas declaradas em
`assumptions`:
- **Não existe data de aprovação.** `updatedAt` muda a cada edição (ADR
  0021) e o `paidOn` fica na transação. Então "aprovado por mês" conta a
  cotação no mês em que foi CRIADA. Ciclo curto coincide, longo não. Uma
  coluna `approvedAt` resolveria.
- **Não existe histórico de transições.** O funil teria de inferir
  ("aprovada logo foi enviada"), e não diz quantas voltaram atrás, porque
  "Em ajuste" é retorno, não etapa. É por isso que ele foi segurado.

**Cor das fatias.** Três status compartilham o tom neutro, e três roscas
cinzas não servem. A divisão ficou semântica: as três ETAPAS de caminho
usam passos da rampa sequencial azul (`--seq-300/450/600`, do claro ao
escuro na ordem em que a cotação anda) e os três VEREDITOS usam as cores
de status reservadas. Medido: as seis passam 3:1 contra o papel (3,02 /
5,74 / 12,87 / 4,48 / 4,00 / 4,21). Entre azuis vizinhos a separação cai
a 1,9 — o máximo que uma rampa de matiz único dá sem invadir os hues
reservados —, aceitável porque o `CategoryRing` sempre desenha a lista
ranqueada nomeada ao lado: a cor nunca é o único diferenciador.

**Um erro que a verificação pegou.** A fatia é dimensionada por DINHEIRO
(preço recomendado), mas o `shareBps` do serviço é calculado sobre
CONTAGEM. Reaproveitá-lo faria o anel desenhar uma fatia de 81,7% escrita
"66,7%" — medido, com os dados reais. A participação passou a ser
recalculada no componente sobre a mesma base do ângulo.

`CategoryRing` ganhou `countLabel` (padrão 'Lançamentos'): o rótulo estava
cravado e a rosca de cotações conta outra coisa. O tooltip virou fábrica
memoizada, porque era const de módulo e não alcançava a prop.

**Não verificado:** a renderização dos dois gráficos. A aplicação exige
login. Matemática, contraste e build conferidos; o desenho, não.

## 02/09/2026 — Revisão de UI com o app rodando (primeira vez)

O usuário fez login no navegador, então esta revisão foi por MEDIÇÃO no app
real, não por leitura de código. Isso mudou o resultado três vezes.

**O bug do Health Score era meu.** Não era falta de dado (12 pontos, todos
com score, conferido no banco). Na mudança de layout de 01/09 eu converti
`height` para `minHeight` nos 15 gráficos de uma vez. Nos 12 que usam
`ResponsiveContainer` direto foi seguro. Nos 3 que passam pelo
`ChartContainer` do shadcn não: ele embute um `ResponsiveContainer` com
`height: 100%`, e **`100%` só resolve contra pai de altura DEFINIDA**.
`min-height` faz a altura *usada* ser 220px mas não a torna definida —
então o Recharts resolveu contra `auto`, caiu para altura de conteúdo e
deu zero. Medido: contêiner 220px, `ResponsiveContainer` 0px, nenhum SVG
no DOM. Corrigido com `.chart__plot--basis { flex: 1 1 auto }` e o
`height` inline de volta como flex-basis: definida para o Recharts, e
ainda elástica. Depois: 220px, SVG presente, 2 traços.

**Buracos de linha, medidos e fechados.** O grid tem duas colunas desde
01/09, e as páginas ainda usavam spans da era de 12 (3, 4, 5, 7, 8): 7 e 8
mapeiam para largura inteira, então um `span={8}` nunca pareia com um
`span={4}`.

| página | linhas antes | buracos antes | depois |
|---|---|---|---|
| Saúde financeira | 8 | 2 | 6, zero |
| Endividamento | 5 | 2 | 4, zero |
| Diário | 8 | 1 | 7, zero |
| Investimentos (5 abas) | 11+ | 5 | 9, zero |

Dois padrões recorrentes: **KPI ímpar** (3 ou 5 num grid de 2 sempre deixa
órfão) resolvido com um card único em `auto-fit`, o mesmo padrão do Painel;
e **um número em largura inteira** (o "A receber" do Diário ocupava 1105px
enquanto os quatro KPI ao lado tinham 545).

Uma decisão documentada foi preservada: um comentário em `FinancialHealth`
dizia que "Patrimônio consolidado" é vizinho do Runway de propósito. A
intenção existia no código e o layout não a entregava — agora entrega, e o
script de reordenação carrega o comentário junto do card, senão a
explicação apontaria para o card errado.

**A única quebra real de mobile: o controle de abas.** `.segmented` era
`inline-flex` sem escape, e as cinco abas de Investimentos somavam 451px
num viewport de 390 — esticavam o LAYOUT INTEIRO para 451, dando rolagem
horizontal e deixando todo card 61px mais largo que a tela. Agora
`max-width: 100%` + `overflow-x: auto`, com a barra escondida. Dormente no
desktop.

**Duas armadilhas na minha própria medição**, que valem para a próxima:
- `<details>` fechado: os filhos ainda têm caixa de layout, e um scan de
  overflow ingênuo acusou 13 elementos "transbordando" dentro de acordeões
  invisíveis. Filtrar por `details:not([open])` e `contentVisibility`.
- Comparar overflow contra `innerWidth` se anula: quando o conteúdo estica
  o layout, `innerWidth` estica junto (451) e a comparação nunca dispara. O
  limite verdadeiro é `documentElement.clientWidth` (390).

## 02/09/2026 — Alinhamento nas 16 rotas (o resto)

Auditoria medida no app rodando, desktop (1440) e mobile (390), nas 16
rotas de `App.tsx` — não só nas que aparecem na navegação. Buraco de linha
= um card de MEIA largura sozinho, com a outra metade vazia.

| rota | buracos antes | o que era |
|---|---|---|
| `/` | 1 | hero sozinho; o card de KPI ao lado era largura inteira |
| `/motor` | 1 | hero sozinho; "Como chegamos" era inteira |
| `/metas` | 2 | "Teto de gastos" e "Histórico de metas" |
| `/cartoes` | 1 | hero sozinho; só há 2 cards na página |
| `/precificacao` | 1 | o estado vazio "Nenhuma simulação" |
| `/ajustes` | 1 | terceiro de três slabs de contagem |
| `/importar` | 1 | "Como a importação funciona" |

Padrões, os mesmos das quatro primeiras páginas:
- **hero de meia largura sozinho no topo** — pareado com o card que o
  explica (Motor: o número e "como chegamos"; Painel: o resultado e as
  entradas/saídas que o produzem);
- **contagem ímpar de KPI** — 3 num grid de 2 sempre deixa órfão,
  resolvido com um card único em `auto-fit`, agora em quatro lugares
  (Painel, Carteira, Rentabilidade, Ajustes);
- **sem par possível** — `/cartoes` tem só dois cards e um é tabela, então
  o hero vai a largura inteira; meia largura ali seria buraco por
  definição.

**Uma nota que estava desatualizada.** Em 01/09 eu pus o card de KPI do
Painel em largura inteira alegando que "em meia largura os números grandes
se espremem". Medido agora: não se espremem. O `clamp()` que entrou em
`.stat__value` na MESMA revisão resolveu isso — com "R$ 128,4 mil" nos
três stats, nada corta a 469px. A justificativa foi invalidada pela
correção vizinha e eu não tinha voltado para conferir.

**Spans ímpares que sobraram** (3, 4, 5, 7 em Transactions, Import,
Categories, Aposentadoria, Pricing, Dashboard) foram deixados de
propósito: o CSS já os mapeia para 6/12, então trocá-los não muda um pixel
— seria churn sem ganho. O que importa é o resultado medido, e ele está
limpo.

**Erro meu, registrado:** ao testar o layout padrão do Painel eu removi a
chave do `localStorage` guardando a cópia numa variável de página e em
seguida chamei `location.reload()`. O reload destrói o contexto, e a cópia
foi com ele — o layout salvo do usuário foi perdido. Para testar storage,
a cópia tem de sair da página antes de qualquer reload.

## 02/09/2026 — O gráfico do Health Score tinha DOIS bugs empilhados

O usuário reportou "não está sendo exibido". Eu achei o primeiro bug e
declarei resolvido cedo demais; medindo no app, havia um segundo por baixo.

**Bug 1 — altura zero.** `min-height` não é altura DEFINIDA, e o
`ResponsiveContainer` que o `ChartContainer` do shadcn embute usa
`height: 100%`, que só resolve contra pai definido. Corrigido com
`.chart__plot--basis { flex: 1 1 auto }` e o `height` inline de volta.

**Bug 2 — `clipPath` de animação preso em `width: 0`.** Com a altura
corrigida, a geometria passou a estar certa (curva de 167×66, traço azul
de marca) e ainda assim NADA pintava. A causa: o Recharts anima área por
um clipPath que começa em largura zero, e quando essa animação não
progride a área fica recortada a zero — geometria e cor corretas, tela
vazia. Foi visível só ao inspecionar os `clipPath` do SVG:
`animationClipPath-... width="0"`.

**A convenção do app já resolvia, e três arquivos não seguiam.** Seis dos
nove arquivos de gráfico usam `isAnimationActive={false}` — inclusive o
`NetWorthHistoryChart`, que fica ao LADO do quebrado e sempre funcionou.
Os três que não usavam são exatamente os três que passam pelo
`ChartContainer`: `ScoreHistoryChart`, `SpendAreaChart` e
`DecumulationChart`. Os mesmos três também omitiam `strokeWidth`, caindo
no padrão 1 do Recharts em vez do `MARK.lineWidth: 2` do sistema — metade
do peso de linha, o que ajudava a ler como ausente.

Ou seja: esses três nasceram sem seguir as convenções de gráfico do
projeto, e as três omissões (altura, animação, espessura) morderam juntas.

**Lição de método:** "o path existe no DOM com a geometria certa" NÃO
significa "aparece". Faltava checar recorte. Depois de corrigir uma causa,
olhar a tela de novo em escala real — igualar o viewport à largura do
painel, porque a 0,55x um traço de 2px não se julga.

Verificado desenhando: Health Score (curva subindo de 28,6% a 38,1%) e
Intensidade por dia em agosto (415×194, traço 2px). O de Decumulação usa o
mesmo código e padrão, mas precisa de premissas preenchidas para ter dado
— não deu para ver desenhando.

## 02/09/2026 — Limpeza, performance e travessões

**Travessões (ADR 0007).** A ADR já definia o corte: proibido em texto que
o usuário vê, comentário de código e log de servidor explicitamente FORA
de escopo, e cada ocorrência reescrita com a pontuação que a frase pede,
nunca trocada por hífen. Havia 9 violações em UI, incluindo duas que eu
mesmo introduzi (as premissas de `cashFlowProjection` e de
`quoteAnalytics`) e o subtítulo dos dois gráficos da Saúde financeira.
Reescritas com ponto, dois-pontos, vírgula ou conector, uma a uma.

Para achá-las foi preciso um parser que separa string e texto JSX de
comentário: um grep simples devolve 922 falsos positivos, porque
comentário é onde o travessão mais aparece e é justamente o que a ADR
permite.

**Código morto: 550 linhas.** Quatro arquivos shadcn órfãos (`badge`,
`card`, `popover`, `select` — 452 linhas), `PortfolioPerformanceChart` (72
linhas, referenciado só por um comentário), e seis exports sem uso algum
(`moneyWhole`, `percent`, `brlWhole`, `isAfter`, `manifestPath`,
`closeDb`). O `isAfter` era meu, de ontem, e nunca foi usado.

O detector precisou de duas correções: `server/src/db/reset.ts` parecia
órfão mas é entry point de `npm run db:reset`, e o único "TODO" do projeto
é a palavra portuguesa em "Exporta TODO o filtro atual".

**Performance: as fontes eram o gargalo, não o JavaScript.** 1371 kB de
TTF contra 703 kB do maior chunk JS.

| | antes | depois |
|---|---|---|
| TTF local | 13 arquivos, 1371 kB | 5 arquivos, 513 kB |
| Google Fonts | 15 faces pedidas | 3 arquivos |
| faces declaradas | 73 | 19 |

O corte saiu de medição no DOM das 16 rotas, não de leitura de CSS: o app
resolve **Barlow Condensed 600** (e 400 no campo numérico), **Inter
400/500/600/700** e **JetBrains Mono 400**. Nada mais. Barlow Condensed no
Google é estática, uma face por peso, então cada um dos 9 pesos pedidos
era arquivo baixado à toa.

**Um erro meu, corrigido pelo próprio briefing.** Apaguei Barlow-Bold e
Barlow-Black por "não serem pedidos por nenhuma regra". Mas o comentário
de `fonts.css` registra que o brandboard os nomeia como fonte principal da
marca, e o briefing de design dizia "não sugira mudanças de cor de marca,
fonte ou logo". Restaurei os dois: apagar ativo de marca para economizar
bytes não é troca que se faça sozinho.

**O que investiguei e decidi NÃO fazer**, porque o risco supera o ganho:
- **Subsetting de fonte** (mais 55%): derivei o conjunto de glifos do
  código e são 10 caracteres fora do Latin-1. Mas descrição de extrato
  bancário é dado do usuário e pode trazer caractere que o scan não vê;
  tofu na tela é pior que 500 kB.
- **Escopar os 63 `invalidateQueries()` sem argumento**: medido, o Painel
  faz 12 requisições, e um lançamento novo realmente muda quase todos
  aqueles números — ali o invalidate amplo é correto. Trocaria custo de
  rede por risco de UI velha, que é pior.
- **A requisição dobrada de `/api/meta`**: é o `StrictMode`, que dobra
  efeitos só em desenvolvimento. Não existe em produção.

Sobrou uma afinação segura: `useMeta` ganhou `staleTime` de 60s, igual ao
`useCategories`. É metadado que muda raramente, já invalidado
explicitamente quando muda, e era refeito em quase toda navegação por oito
telas mais o shell.


## 07/10/2026 — Plano de compra de imóvel (decisions/0041)

Calculadora "Imóvel" em Investimentos › Calculadoras e meta `buy_property`
com plano (`property_plans`), na aba Metas. Contas puras em
`shared/propertyPlan.ts` (espelho `_shared/core/propertyPlan.ts`).

- **Dívida amortizada é opcional por dívida** (`debts.amortization`,
  `monthly_fees_cents`). Nulo mantém o ramo antigo; conferido que as cinco
  dívidas reais saem idênticas. Com SAC/Price o saldo é o do cronograma
  pelas parcelas pagas, e cada pendência tem o valor da sua parcela.
- **`assets.goal_id`**: meta com ativo ligado mede só esses ativos
  (`goalBase`); sem ativo ligado, carteira inteira como antes. Exclusivo
  com a reserva. A tela de ligar ativos só existe no plano de imóvel; a
  decisão geral (metas dividindo a carteira) segue na segunda etapa.
- **Comportamento antigo observado, não corrigido**: excluir um pagamento
  manual de dívida não volta a parcela pendente que ele confirmou
  (`createPayment` → `settleOldestPendingInstallment`, `deletePayment`
  não desfaz). Vale para todas as dívidas.
- Publicar: `insights` e `ledger`.

## 07/10/2026 — Revisão com as skills instaladas (só ajustes seguros)

Cinco revisões só de leitura (userinterface-wiki, vercel-react-best-practices,
vercel-composition-patterns, apple-design, impeccable critique+distill; nota
da crítica 23/40). Aplicado o que não pede decisão:
- tema escuro dos estados (linhas de erro/duplicado, badges, pílulas, botão
  de excluir) por `color-mix` dos tokens de status; claro intacto;
  contraste medido no escuro entre 4,76 e 8,08 (texto) e >16 (linhas);
- `LoadError` com "Tentar de novo" no Painel, Investimentos, Saúde e
  Patrimônio (antes: esqueleto eterno se a 1ª busca falhasse);
- "-" no lugar de R$ 0,00 enquanto carrega (Diário, Lançamentos);
- carteira vazia não esconde Metas, Aposentadoria e Calculadoras;
- `:active`, entrada de modal/overlay/dropdown/popover/toast, toast com X e
  pausa no hover, Esc do Dropdown não fecha o Modal, `dvh`, alvos coarse;
- `useMeta` só com sessão (sem o 401 + retry de ~1s na largada);
  `AuthProvider` com `value` memoizado; busca de Lançamentos com 250ms;
  abas de Investimentos em `lazy`; grupos de vendor no build (index 722 →
  135 kB); pré-carga do gerador de PDF no detalhe do orçamento.
- Ferramenta: o React Query pausa o retry com a janela sem foco, então no
  painel de automação um 404 pode parecer esqueleto eterno.
Pendentes de decisão: receita dupla cotação × orçamento, modelo único de
período, caixa "A conferir", um sistema de modal só (e folha no celular),
enxugar telas repetidas, textos técnicos e menu.


## 08/10/2026 — Endividamento e DRE revisados; "Minha empresa" (MEI)

- Revisão beta + impeccable (relatório local em docs/beta-reviews, fora do
  git). Ajustes rápidos: aviso de taxa x contrato em Endividamento
  (`impliedMonthlyRate`), data livre de dívidas e prazo por dívida, nota do
  gráfico pela estratégia, "como calculamos" na renda comprometida;
  retiradas na DRE formal.
- "Minha empresa" (decisions/0043) substitui a DRE em `/dre`: retirada
  possível, cascata do MEI, teto do MEI, cobertura do custo de vida, 12
  meses, e a DRE antiga recolhida (`DreDetails`, uma coluna por conta
  pessoal). Repasse PJ → pessoal unificado em `services/withdrawals.ts`.
- Dado observado: só um DAS na conta PJ em 2026 (jan, R$ 81,90); a conta PJ
  tem gastos pessoais. Usuário é MEI; o fixo do estúdio (R$ 4.000) cai na PJ
  e conta como faturamento.
- Próximo: spec do novo Endividamento (cartão junto, calendário de saída,
  custo em reais, data livre coerente, renegociação). Publicar `insights` e
  `ledger`.

## 08/10/2026 — Endividamento v2 e o resumo dos cartões (decisions/0044)

- Parte 1 (`specs/card-summary-sync`): cartão do app ligado a uma conta de
  cartão do Meu Pluggy (Ajustes → Open Finance), só o resumo: limite,
  disponível (só quando > 0), saldo da fatura, 12 faturas fechadas e
  `card_months` (lançado + parcelas projetadas + encargos). Nenhuma compra
  vira lançamento. Achados da primeira sincronização real: pagamento de
  fatura precisa ficar fora da soma; `billForecastDate` não é confiável (o
  mês vem do fechamento real das faturas); total de fatura fechada vem do
  banco, não da soma. Os quatro cartões ligados em 09/10/2026; dois achados a
  mais: em alguns bancos o `balance` é o total usado (não a fatura), e
  antecipação de parcelas vem com outra descrição (a compra termina na maior
  parcela lançada). Em aberto: encargos de 12 meses pelas faturas são brutos
  (não descontam o crédito de juros de uma antecipação).
- Parte 2 (`specs/debt-v2`): `GET /debts/overview-v2` com total (dívidas +
  cartões), comprometimento sobre a renda típica pessoal do Orçamento,
  calendário de 6 meses, custo em reais (mês e 12 meses), data livre pelo
  cronograma, acordos. "Usar a taxa do contrato" e "Registrar acordo"
  (`debt_renegotiations`, `closed_reason`). Dívida ganha TAG
  (`debts.category_id`) herdada pelas parcelas pendentes. Contas puras em
  `shared/debt.ts` (espelho `_shared/core/debtPlan.ts`).
- Migrações aplicadas: `20261009120000_card_summary`, `20261010120000_debt_v2`.
- Dado observado: a dívida ativa tem 1 pagamento gravado e 2 parcelas
  confirmadas (o fix da outra sessão, `add_settled_transaction_to_debt_payments`,
  ainda não está no main); a taxa cadastrada (4,86% a.m.) não fecha o
  contrato. A TAG da dívida foi trocada para "Financeiro › Empréstimos"
  (Custos Fixos no Orçamento); "Financeiro" sozinha não tem grupo.
- Testado com dado [teste] e apagado: registrar acordo (desconto, custo, 409
  na repetição, 400 no próprio), "Usar a taxa do contrato" (e 409 quando
  nenhuma taxa fecha).
- Publicar `ledger` e `insights`.

## 09/10/2026 — Saúde, Diário e Patrimônio leem as telas donas (decisions/0045)

- Revisão beta das três telas (relatório local em docs/beta-reviews): três
  comprometimentos de renda, dois tetos, três custos de vida, patrimônio sem
  cartões e com a PJ, Diário abrindo em agosto ao recarregar (Orçamento
  também; data fixa "2026-08-19" trocada pela do aparelho).
- Achado de dado: a renegociação do PicPay é o TPARC da fatura do cartão;
  estava contada duas vezes. Agora `debts.paid_via_card_id`: não gera
  pendência na conta, sai do limite usado do cartão e do calendário, e entra
  no Orçamento pela TAG. A carteira PicPay negativa (−R$ 1.258,75) é real,
  confirmada pelo usuário.
- Fontes: renda e custo de vida pessoais e teto (`budget.typicalPersonalSpending`,
  `monthSpendingVsCap`), dívida e comprometimento (`debtOverviewV2`),
  retirável (`companyOverview`). Liquidez saiu do score. Patrimônio pessoal,
  empresa à parte (cartão da PJ vai para a empresa). Diário: `services/daily.ts`.
- Fotos mensais em `monthly_snapshots`, gravadas pela rotina das 22:00
  (`/ledger/cron/bank-sync`); outubro/2026 já tem a primeira.
- Migração aplicada: `20261011120000_personal_picture`.
- Motor: Custos PJ da Minha empresa subiu o ponto de equilíbrio da
  Precificação em R$ 163,07.
- Publicar `ledger`, `insights` e `pricing` (o Motor está no `_shared`).

## 09/10/2026 — Visão geral pessoal (decisions/0045)

- Revisão beta da Visão geral: topo com receita/despesa de todas as contas,
  teto e meta das Metas do mês, saldo com a PJ, variação contra a janela
  errada e a tela parada em "janeiro de 2026" quando /meta falhava (data fixa
  em `lib/store.tsx`).
- Agora: escopo pessoal (`scope=personal` em `/dashboard`, `/analytics/monthly`
  e `/analytics/daily-series`), retiradas da PJ como renda, teto e renda típica
  do Orçamento, linha da empresa, pendências pessoal + empresa, cards
  repetidos viram links, sino pela mesma projeção do Diário
  (`daily.spendProjection`).
- Em aberto: teto por categoria do sino ainda das Metas do mês.
- Publicar `insights` (e `ledger`/`pricing` se ainda não publicados).

## 12/10/2026 — Rodada de revisão (banco + code smell)

- Cache por requisição (`core/requestCache.ts`, AsyncLocalStorage) em
  `accountBalances`, `accountScope`, `companyOverview`, `debtOverviewV2`,
  `debtSchedule`, `positions`, `reserveStatus`; `contributeToReserve` limpa o
  cache. Serviços em sequência (sem Promise.all) por causa do pooler da Edge.
- Histórico da Saúde/Patrimônio e Motor em lote (5,3→1,6 s, 3,7→1,3 s,
  15,4→2,2 s) com números idênticos. `todayIso` agora em America/Sao_Paulo.
- Renegociação: `createDebtWithAgreement` (valida antes, desfaz se falhar), 409 em
  corrida; apagar o acordo reabre as dívidas de origem (`deleteDebt` transacional).
- Migração aplicada: `20261012120000_db_indexes` (5 índices parciais/FK; 2
  duplicados removidos). Sem mudança de dados.
- Fluxograma de rotas: `docs/fluxograma-rotas.html`.
- Publicar `ledger`, `insights` e `pricing`.

## 18/10/2026 — Rotas do Edge travando (fan-out no pooler de transação)

- Sintoma em produção: `/budget/:periodo`, `/home/banners`, `/financial-health/score`,
  `/financial-health/runway`, o patrimônio e "Minha empresa" ficavam sem resposta
  (45 s+), enquanto o resto respondia em ~1 s. Em Node (Fastify) nada disso aparecia.
- Causa: `Promise.all` com várias consultas na carga do Orçamento
  (`loadBudgetInputs`, `budgetSettings`, `incomeByMonth`), em `companyOverview`,
  `pjWithdrawals`, `accountScope` e `materialization.run`. O pooler de transação do
  Supabase deixa a rota sem resposta com esse fan-out. Os `Promise.all` que a revisão
  de 12/10 tinha aceitado como dívida antiga eram esses.
- Conserto: tudo em sequência. Lição: **no Edge, nunca `Promise.all` de consultas**.
  (11/11/2026: a causa real era o pipelining do `postgres-js`; com
  `max_pipeline: 0` o paralelo responde. Ver a seção de performance de 11/11.)
- Como reproduzir sem publicar: rodar o serviço sob Deno com a configuração de
  conexão do Edge (host/usuário/senha do `.env` como `APPDB_*`, porta 6543, `max: 5`),
  `deno run -A --config supabase/functions/insights/deno.json <script>`, uma leitura
  por processo com limite de 30 s. Antes: `budgetFor`, `budgetSettings`, `runway`,
  `netWorth` e `companyOverview` sem resposta; depois: 20 leituras em 0,5 a 3 s.
- Armadilha de deploy: a pasta local estava no `main` antigo (PR #12) e as funções
  subiram sem as rotas novas (404). Antes de publicar: `git switch main && git pull`
  e conferir `git log -1`.
- Ainda com `Promise.all` (funcionavam, mas são candidatos se travarem): `goals`
  (versão Deno já sequencial), `cardSync.cardSummaries`, `cashFlow`, `creditCards`,
  `criteria`, `debt` (paydown), `dre`, `financialEngine` (resumo PJ), `investments`,
  `partners`, `propertyPlans`, `transactions`.

## 21/10/2026 — Clientes e negócios (specs/clientes-e-negocios, fases 1 a 4)

- Migração `20261021120000_clients_and_deals` aplicada e registrada (manual, como
  sempre): `clients`, `client_contacts`, `client_payer_aliases`, `service_catalog`,
  `client_id` em `project_quotes`/`service_proposals`, `service_id` nos itens,
  `negotiating`/`paused` no enum `proposal_status`. Idempotente (`if not exists`),
  então os testes a rodam de novo dentro da transação sem efeito.
- Precificação: Painel (padrão: KPIs, funil, valor por estágio, enviado x aprovado,
  maiores clientes, serviços; lê `/pricing/deals/analytics`), Negócios (lista e
  quadro), Clientes (+ ficha `/precificacao/clientes/:id`), Serviços, Parâmetros.
  `ProposalsTab` e a aba Cotações saíram; a cotação abre e se exclui pelo modal de
  edição (Negócios ou ficha), e "Calcular preço" abre a simulação.
- Regra: a fonte dos estágios unificados é `shared/deals.ts`; na cotação,
  `in_review`/`needs_changes` leem como "Em negociação" e a volta grava `in_review`.
  Aprovar nunca passa por `/pricing/deals/:kind/:id/stage` (422): sempre o modal.
- LTV realizado vem do extrato: receitas com `source_proposal_id`/`source_quote_id`
  do cliente mais as entradas cujo nome bate com um "nome no extrato" do cliente
  (o mais longo vence). O extrator de pagador (`payerOf`) pega só o trecho logo
  depois de "Transferência Recebida - " (o resto é CPF, banco, agência).
- Lançamento escolhido à mão (`client_transaction_links`, migração
  `20261021180000`, aplicada e registrada): na ficha, "Escolher lançamentos". Ordem
  de quem leva a receita: escolhido > documento de origem > nome do pagador. Um
  lançamento tem no máximo um cliente; escolhido para outro, a ligação é recusada.
- Edge: as leituras novas rodam em sequência; varredura sob Deno com a conexão do
  Edge em 0,1 a 1 s cada.
- Deploy: migração antes da função `pricing` (as leituras de cotação e orçamento
  já selecionam `client_id`).


## 22/10/2026 — Tarefas, Comercial, Google Agenda e contador (specs/tarefas-comercial-contador)

- Tarefas: as automáticas são CALCULADAS na leitura (`services/tasks.ts`), a partir
  das fontes que já existem; só as manuais e o "feito" são gravados (`tasks`,
  `task_completions`, chave estável por ocorrência: `manual:12:2026-11-05`,
  `das:2026-11`, `card:3:...`, `closing:2026-09:dre-review`). Pendência e saque
  não se concluem por aqui (some ao baixar ou sacar).
- Saúde financeira fora do menu: peças em `src/pages/health/healthParts.tsx`,
  cards em `HealthCards.tsx`; `/saude` continua com os ajustes.
- Comercial = `/precificacao` com aba Parceiros; plataformas AO LADO do MRR
  (`partners.partnersRecurring`, média de 3 meses fechados por `earned_on`).
- Google Agenda: OAuth com retorno pelo próprio site (`/tarefas/google`) e o
  código enviado com a sessão; refresh token só no banco. `syncQuietly` depois de
  mexer numa tarefa; erro fica em `last_error`. Precisa de GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI nos secrets. App OAuth em modo de
  teste expira o acesso em 7 dias: publicar.
- Contador: função `accountant` é a ÚNICA que aceita outro login
  (`requireAccountAccess` em `_shared/auth.ts`); todas as outras seguem
  `requireAdmin`. Recorte por lista de permissão em `services/accountantView.ts`
  (teste confere que nada pessoal sai). O front decide pelo id do dono
  (`OWNER_USER_ID` em `App.tsx`, o mesmo de `auth.ts`); outro login pergunta a
  `/accountant/me`. Pacotes no bucket `accountant-packages` (dono grava; links
  assinados de 7 dias). Deploy da `accountant` com `--no-verify-jwt`.

## 11/11/2026 — Revisão geral: o app recomenda, DRE com IR, telas mais leves

- **ADR 0047 (o app recomenda)** substitui a 0010 e revoga em parte
  0011/0035/0036/0046: o sistema é pessoal, então sugere em vez de só mostrar.
  Recomendações novas: estratégia de dívida (`recommendStrategy`, empate em 1%),
  ordem do Motor ("Comece por"), rebalanceamento no próximo aporte
  (`rebalanceAdvice`; Caixa fica fora porque é a reserva, e vender só aparece como
  opção a partir de 5 p.p.), teto do MEI (`ceilingProjection.advice`; citar a LC
  123 art. 18-A foi de memória, confirmar com o contador), regra automática ao dar
  TAG (padrão ligado; Pix/TED/transferência nunca viram regra) e "Usar X?" nos
  sem TAG. O assistente perdeu o filtro de conselho.
- **Minha empresa** termina no DRE formal (PJ) + card do IR. Saíram as colunas
  por conta, a reconciliação PJ↔PF, o Sankey (`AccountFlowSankey`,
  `shared/accountFlowGraph.ts`) e as rotas `/analytics/flows` e `/analytics/dre`.
  `formalDre` devolve `withdrawnToPfCents`/`keptCents`. O card do mês
  (`services/company.ts`) passou a contar saída sem categoria como custo, igual
  ao DRE: os dois fecham o mesmo lucro.
- **IRPF**: coluna `categories.irpf_group` (enum, migração 20261111120000),
  `core/irpf.ts` (inferência pela folha; farmácia/academia/pet/curso livre não
  deduzem; o gravado vence o nome; `none` = não deduz), `GET /analytics/irpf`
  só nas contas pessoais, campo no editor de Categorias, testes em
  `scripts/irpf` (`npm run test:irpf`). O card diz o ano-base, não o da declaração.
- **Performance**: auth com cache de 10 min limitado ao `exp` + dedupe de
  verificações simultâneas; `postgres` com `fetch_types:false`; prefetch do
  Painel; query keys unificadas; `performanceSeries` numa query só (2,4 s →
  ~0,1 s). Pendente: cache entre requisições das funções pesadas, tirar a
  materialização do GET, `/dashboard` com ~16 queries em série,
  `netWorthHistory` mês a mês. Feito na rodada seguinte (PR #37, abaixo).
- **Lixo removido**: scripts de backup/restore/verify do SQLite, `better-sqlite3`,
  `date-fns`, rotas de backup/reset do servidor local, exports sem uso.
  `/card-connections` agora vai para a `ledger` (dava 404 em prod).
  Pendente de decisão: rotas sem uso (criteria, renegotiation, quotes
  analytics), `drizzle-kit` (sqlite), a pasta `data/` (150 MB de bancos
  antigos com dado real), `src/assets/negociacao-*.xlsx`.
- **Telemetria (uso)**: painel 525, lançamentos 181, comercial 124,
  investimentos 105, diário 92, patrimônio 87, saúde 77, DRE 70. Quase sem uso:
  aposentadoria, categorias, configurações, cartões, importar. Erros: 546
  (WORKER_LIMIT) no painel e em `/investments`; 401 ×310.
- Patrimônio ganhou o crescimento por mês (faixa + tooltip + tabela,
  média composta); as calculadoras viraram cards que abrem uma de cada vez.

## 11/11/2026 — Performance: cache das leituras da insights (PR #37)

- **Medição antes** (local, ~25 ms por consulta): radar de risco 51 consultas e
  abre em toda tela (sino); saúde/patrimônio/runway 41 a 57 cada; Painel 14
  consultas em ~1 s; `ensureMaterialized` 73 consultas (3,3 s) em toda instância
  nova da função, ou seja, quase sempre num app de uso esporádico.
- **Cache entre requisições** (`_shared/core/responseCache.ts`, middleware da
  `insights` depois do `requireAdmin`): a resposta de cada GET fica em
  `api_cache` com a `data_version` e o dia (`todayIso`). Vale enquanto os dois
  não mudam; hit custa uma consulta (header `x-cache: hit|miss`). A versão lida
  ANTES de calcular é a gravada, então uma escrita no meio invalida. Gravação
  via `EdgeRuntime.waitUntil`. Se o cache falhar, a rota calcula. `/google/`
  fica de fora (lê API externa). Testes: `insights/responseCache.test.ts`.
- **Invalidação**: trigger por comando `bump_data_version` em todas as tabelas
  public (62), menos `usage_events`, `api_cache` e `data_version`. Migração
  `20261111180000_response_cache`. **Tabela nova chama
  `select attach_data_version('nome')` na própria migração.** Conferido no banco:
  nove leituras não sobem a versão; um `delete ... where false` sobe (trigger por
  comando dispara com zero linhas).
- **Deploy**: `npm run deploy:fn -- insights ledger` publica (a `accountant` sai com `--no-verify-jwt` sozinha) e sobe a
  `data_version`; o `supabase functions deploy` direto deixa respostas no formato
  antigo até a próxima escrita ou o dia seguinte.
- **Materialização**: a assinatura vai para `api_cache` (`__materialization`,
  prefixada com `LOGIC_VERSION`; mudar a lógica de geração = subir esse número).
  Instância nova: 3,5 s → 0,3 s quando nada mudou.
- **`/dashboard`**: as quebras por TAG viraram uma consulta (`categorySpending`,
  helper `toSlices`) e o resto roda em duas frentes, cada uma em sequência.
  Saída idêntica em 5 recortes, metade do tempo.
- **Paralelo no Edge, testado sob o pooler** (código do Edge no Deno, porta 6543,
  `max: 5`): `/dashboard` (duas frentes) e o `Promise.all` de 2 da materialização
  respondem (0,9 s e 0,3 s), inclusive dois `/dashboard` ao mesmo tempo. A
  regra de 18/10 fica mais precisa: o que trava é fan-out largo, não 2 frentes.
- **Causa das travas do Edge (resolvida na sequência, branch
  `fix/trava-edge-concorrente`)**: no mesmo processo, radar + orçamento +
  banners ao mesmo tempo travavam de forma intermitente (4 de 7 rodadas), já
  antes do PR #37 (testado no commit `e063039`). Rastreando as consultas em
  voo: na trava sobravam 1 ou 2 consultas triviais abertas para sempre (ex.:
  `select pj_account_id from financial_engine_settings`) com o pool longe de
  cheio. Causa: o `postgres-js` encaixa até 100 consultas numa conexão já
  ocupada (pipelining, `max_pipeline` padrão 100) e o pooler de transação do
  Supabase às vezes perde uma consulta encaixada. Isso também explica o
  `max: 1` que travava e a regra "nunca `Promise.all`" de 18/10. Conserto:
  `max_pipeline: 0` em `_shared/db/client.ts` (a opção falta nas tipagens, vai
  num objeto à parte). Depois: 15 de 15 rodadas responderam em ~2 s, até seis
  leituras juntas com 170 consultas. Vale para as seis funções (todas usam o
  mesmo client). O servidor Node usa o pooler de sessão e não precisa. Pode
  ser a origem dos 546 (WORKER_LIMIT) da telemetria; conferir a contagem depois
  do deploy. Os trechos que viraram sequenciais por causa da regra de 18/10
  podem voltar a ser paralelos, mas não há pressa: o cache já cobre as
  leituras repetidas.
- **Como reproduzir o Edge localmente** (o que achou a causa): Node lê o
  `.env` com `process.loadEnvFile()`, mapeia para `APPDB_*`, faz UMA conexão de
  checagem na 6543 e roda um script Deno (`deno run -A --no-check --config
  supabase/functions/insights/deno.json`) com `spawnSync` e esse `env`. No
  script, envolver `(db as any).$client.unsafe` para listar as consultas em voo
  quando estourar o tempo.
- **netWorthHistory** ficou mês a mês: `performanceSeries` exclui imobilizado e
  mudaria o gráfico. O cache cobre.
- **Incidente (do Claude)**: para testar sob o Deno, o `.env` foi carregado com
  `source` no shell; a senha tem caractere especial, chegou corrompida, e o
  pooler bloqueou TODAS as conexões novas (`ECIRCUITBREAKER`, inclusive a 5432
  local) por ~1 minuto. Para reproduzir o Edge, passar o `.env` pelo Node
  (`process.loadEnvFile()` → `env` do `spawnSync`) e fazer UMA conexão de
  checagem antes de abrir várias.
- **Regressão do `max_pipeline: 0` (mesmo dia, depois do deploy do #38)**: todo
  `db.transaction` do Edge passou a falhar com `UNSAFE_TRANSACTION: Only use
  sql.begin, sql.reserved or max: 1` (achado ao apagar uma transação de
  dívida; afetava também importação, orçamento, investimentos, clientes e o
  apply do assistente). O `sql.begin` do `postgres-js` só reserva a conexão num
  gancho (`onexecute`) avaliado depois de `sent.length < max_pipeline`, que com
  0 nunca passa. Conserto em `_shared/db/client.ts`: o `begin` do client foi
  trocado por um que reserva a conexão (`sql.reserve`) e manda
  begin/commit/rollback por ela, com `savepoint` para o `tx.transaction`
  aninhado. Testado sob a 6543: sem o conserto, o erro reproduz; com ele, 3
  rodadas de 4 transações (rollback, savepoint, txid estável) + 4 leituras
  juntas passaram. Lição: **mudança no client do banco precisa de teste de
  escrita/transação, não só de leitura.** (PR #40; as seis funções publicadas.)
- **Endividamento sem dívida ativa (PR #41)**: ao apagar a última dívida, a
  tela trocava tudo pelo convite "Cadastre saldo e taxa" e escondia o que não
  depende de dívida cadastrada (cartões e limite usado, renda comprometida,
  calendário de 6 meses, juros pagos, conciliação, encerradas). Agora
  `hasActive` esconde só projeção, recomendação, composição e a tabela; no
  lugar de "Quando fico livre" entra `NoActiveDebtCard`. Renegociação aparece
  com dívida ativa ou acordo; o calendário, com dívida ativa ou cartão. O
  convite de tela cheia (`nothingToShow`) só sem cartão, encerrada, acordo,
  juro pago nem saldo medido. "Evolução da dívida" só aparece com algum saldo
  acima de zero.
  - **Aberto**: com todas as dívidas encerradas, o `trend` (`debt.ts#debtTrend`)
    volta zerado em todas as datas, embora as encerradas tenham tido saldo.
    Provável que só some as ativas; não investigado. Se for, o histórico
    devia incluir as encerradas.

## 12/11/2026 — DRE: margens, gasto pessoal na PJ e margem da precificação

Ponto de partida: aula de margem, markup e DRE (funil receita bruta →
deduções → receita líquida → custos → lucro bruto → despesas → EBIT →
financeiro e imposto sobre o lucro → lucro líquido; margem = lucro ÷
receita líquida; markup = preço ÷ custo).

- **Achado**: nenhuma categoria tinha `dre_group`. Deduções, CSP, financeiro
  e impostos davam zero em todos os meses e a DRE virava receita − despesa.
- **Dados (feito no banco, com o OK do usuário)**: `Negócio › Impostos` (#44)
  → `deduction` (o DAS incide sobre a receita) e `Negócio › Serviços
  terceirizados` (#43) → `cost`. Escritório, SaaS e Marketing seguem como
  despesa operacional.
- **Código** (`_shared/services/dre.ts`, espelhado em `server/src`):
  - margens bruta, operacional e líquida sobre a receita líquida, e as mesmas
    somando os 6 meses anteriores (só meses com receita);
  - gasto de categoria pessoal pago pela conta PJ (sem `dre_group`, nem ela
    nem a mãe `budget_excluded`, que é o marcador do Negócio) sai da despesa
    operacional e vira retirada em "Depois das retiradas". "Ficou na empresa"
    não muda (o cascade de Minha empresa dá o mesmo número);
  - custo, imposto e dedução somam pelo valor líquido (estorno reduz);
  - entrada em categoria de despesa sem grupo vem em `uncountedInflow` e a
    tela avisa (eram recebimentos de clientes restaurantes categorizados como
    "Alimentação › Restaurante", dez/2025 a fev/2026).
- **DAS**: `isDasCategory` aceita `deduction` além de `tax` (core/company.ts
  e shared/company.ts). Rótulos dos grupos em Categorias explicam o que vai
  em cada um ("o MEI não tem" imposto sobre o lucro).
- **Precificação**: a "margem extra" era markup (preço × 1,2 para 20% = 16,7%
  de margem) somado depois do imposto. Agora preço × (1 − imposto − margem) =
  preço ajustado. Cotações salvas guardam o preço; só mudam se editadas.
- **Leitura com os dados de jan–nov/2026**: despesa operacional da empresa é
  zero de fato (o que havia era mercado, delivery, lazer, internet de casa
  etc., agora retirada). Margem líquida ~100% na maioria dos meses; jan
  64,9% (DAS + terceirizado), mai 89%, out 96,1% (terceirizado).
- **Aberto**: o DAS só aparece pago pela PJ em jan/2026; de fev em diante
  não há DAS na conta PJ (pago por outra conta, com outra categoria, ou não
  pago). Rendimentos da PJ (kind `investment`) e os juros dentro da parcela
  de empréstimo não entram no resultado financeiro.
- **Entregue**: PR #42, merge `13b9084`; `insights` (DRE e DAS) e `pricing`
  publicadas pelo usuário. Verificado pela API local (margens = lucro ÷
  receita líquida; "Ficou na empresa" de out/2026 igual ao de antes;
  simulação com 20% de margem extra dá margem de 20% do preço final). O card
  na tela não foi visto: o app local pediu login.
- **Pendência do usuário**: conferir onde está o DAS desde fev/2026.
- **Recebimentos de restaurantes (feito no banco, a pedido do usuário)**: os
  três Pix de clientes restaurantes na PJ (ids 2106, 2138 e 2236; dez/2025,
  jan e fev/2026) saíram de "Alimentação › Restaurante" para "Receitas de
  Trabalho › Receita de Projetos Pontuais / Clientes" (#107), via
  `setCategory` com aprendizado (assinaturas "pizzaria tomatto" e "ataliba
  restaurante", 1 acerto cada, ainda sem regra). Margem líquida de jan/2026
  foi de 64,9% para 84,7%.
- **Estornos em categoria de despesa ficam como estão (decisão do usuário)**:
  reembolso do iFood (fev/2026), Facebook (2023) e um Pix em Manutenção casa
  (2025) estão certos na categoria de despesa, e o aviso de "entrada fora do
  DRE" continua aparecendo para eles. Não trocar por abater o estorno na
  própria categoria.
- **Ideias que ficaram de fora**: juros da parcela de empréstimo como
  despesa financeira (hoje a parcela inteira vai para despesa ou retirada);
  rendimentos da PJ como receita financeira.

## 12/11/2026 — Patrimônio: seletor de período na Evolução (PR #45)

- **Pedido**: filtrar o crescimento do patrimônio com o mesmo seletor de
  Investimentos (desde o início, 12 meses, 2/5/10 anos, data personalizada).
- **Tela** (`src/pages/Patrimonio.tsx`): seletor no cabeçalho do card,
  padrão 12 meses. A faixa de crescimento (`GrowthRow`, último mês, média
  mensal composta e acumulado) segue a janela escolhida, e o subtítulo mostra
  o intervalo. Na troca, o gráfico anterior fica esmaecido
  (`placeholderData`). As opções do seletor saíram de `Investments.tsx` para
  `src/lib/rangePresets.ts`, usadas pelas duas telas.
- **Servidor** (`financialHealth.ts#netWorthHistory`, espelhado em
  `server/src`; rota `/financial-health/net-worth-history` na Edge e no Node):
  - aceita `months` (até `NET_WORTH_MAX_MONTHS` = 120), `from`/`to` (YYYY-MM)
    e `from=start`; sem parâmetro, os últimos 12 meses (Saúde financeira
    continua pedindo 12);
  - o começo é recortado no primeiro mês com lançamento, negociação ou foto
    mensal (`firstDataPeriod`): hoje jan/2019, então "Desde o início" e "10
    anos" dão a mesma série de 95 meses;
  - os meses sem foto são reconstruídos 3 de cada vez (antes, um por um por
    causa da regra de 18/10, que vinha do pipelining desligado no #38).
- **Medido na API local**: 12 meses ~1,1 s; desde o início (95) ~3,2 s;
  60 meses ~2,2 s; intervalo de 6 meses ~0,4 s. Typecheck e build passaram.
  A tela não foi vista (o app local pediu login).
- **Deploy**: `insights` publicada pelo usuário depois do merge (`025b550`).
- **Observação**: na série desde o início há um salto entre o último mês
  reconstruído e o primeiro com foto (out/2026). A reconstrução não tem os
  cartões; é a diferença que o `historyNote` já explica no subtítulo.

## 13/11/2026 — Histórico antigo, saques da Hostinger e da Wbuy

- **Por que 2019–2024 parece faltar dado (só diagnóstico, nada mudou)**:
  - os ajustes de saldo lançados em out–nov/2026 deslocam todos os meses
    anteriores: Nubank PF +1.423,51, PicPay +2.590,06, PJ −666,41;
  - buracos entre o fim dos CSV e o começo do Open Finance: PicPay e Inter
    abr→mai/2026 (07/04 e 08/04 até 21/05), PJ 18→24/09, PF 22→24/09;
  - o saldo inicial da Nubank PF está −584,67;
  - investimentos só existem a partir de 13/05/2022;
  - o gráfico de Minha empresa é fixo em 12 meses
    (`company.ts`, `first = addMonths(period, -11)`), e "reconstruído" quer
    dizer "calculado pelos lançamentos" (saldo inicial + transações até a
    data), não que faltou o CSV.
- **Proposta, parada à espera do usuário** (ele respondeu "entendi"):
  exportar os extratos dos buracos para importar e redatar o que sobrar dos
  ajustes; informar o saldo real do começo da Nubank PF; confirmar se havia
  investimento antes de 2022. Código opcional: seletor de período no gráfico
  de Minha empresa e trocar "reconstruído" por "calculado pelos lançamentos".
- **Saque da Hostinger (feito no banco, a pedido do usuário)**: US$ 132,58
  pagos no PayPal em 20/12 e mandados para a Nubank PF (sem conta nova para
  o PayPal). Lançamento **pendente** 11345 na Nubank PF, 20/12/2026,
  R$ 715,37, categoria Comissões (#103), `partner_platform_id` 3, com nota da
  conta (cotação de 13/11 de 5,65 menos ~4,5% de spread). Para o saldo da
  plataforma fechar com o saque, entrou o ajuste de comissão id 12
  (R$ 38,89, 13/11/2026); saldo da Hostinger no app = R$ 715,37 até o
  lançamento ser confirmado.
- **Pendência**: quando o dinheiro cair, trocar o valor do 11345 e do ajuste
  12 pelo real e tirar o pendente (o usuário avisa o valor).
- **Saque da Wbuy (feito no banco)**: o dinheiro já tinha entrado pelo Open
  Finance (lançamento 11344, Nubank PJ, 22/10/2026, R$ 73,51, "Transferência
  Recebida | WBUY LOJAS VIRTUAIS", estava sem categoria). Em vez de criar
  outro, ligado à Wbuy (`partner_platform_id` 2) e categorizado em Comissões
  (#103) via `setCategory` com aprendizado. Saldo da Wbuy = 0. Como caiu na
  PJ, conta como receita bruta na DRE de out/2026.
- **Regra que ficou**: saque de plataforma parceira que já veio pelo Open
  Finance se registra ligando o lançamento existente à plataforma, nunca
  criando outro.

## 08/12/2026 — Compras: lista de desejos e Mercado renomeado (PR #50)

- **Pedido**: wishlist para planejar compras pessoais e da casa, integrada ao
  painel, e a seção Mercado passar a se chamar Compras. Depois, mais três
  destinatários: Pets (os gatos), Bebê (a filha) e Rafa (compras para a noiva).
- **Navegação**: menu lateral e menu inferior do celular dizem "Compras", rota
  `/compras`; `/mercado` redireciona mantendo `?aba=`. Abas: Lista, No
  mercado, Desejos (nova) e Painel (era Análise; `?aba=analise` abre o Painel).
- **Dados**: tabela `wishlist_items` (escopo `pessoal`/`casa`/`pets`/`bebe`/
  `rafa`, prioridade, `estimated_cents`, `target_month`, link, observação,
  `status` wanted/bought, `paid_cents`, `bought_on`, `transaction_id` único com
  `on delete set null`). Como no mercado, o desejo nunca cria lançamento: ao
  comprar grava valor pago e data e pode apontar para o lançamento real
  (candidatos: saídas de 3 dias antes a 7 depois, valor mais perto do pago).
- **Código**: serviço `_shared/services/wishlist.ts` (espelho em `server/src`),
  rotas `/wishlist/**` na `ledger` e no Fastify; conta pura em
  `shared/wishlist.ts` (reserva mensal = estimativa ÷ meses até o alvo,
  próximos 3 meses com atrasados, plano por mês, comprado no ano). O resumo do
  Painel é calculado no navegador sobre `GET /wishlist`, sem rota de insights.
  Filtro e formulário usam chips (cinco destinatários não cabem num Segmented
  no celular); no gráfico, um quinto destinatário com valor dobra em "Outros".
  Spec: `docs/specs/lista-de-desejos/spec.md`. Testes: `npm run test:wishlist`
  (12 puros + 5 de banco em transação desfeita).
- **Migrações (aplicadas por Claude com o OK do usuário)**: `20261208150000_wishlist`
  e `20261208160000_wishlist_scopes`, cada uma aplicada pelo cliente Node e
  registrada à mão em `supabase_migrations.schema_migrations`.
- **`supabase db push` não serve hoje**: o histórico remoto tem
  `20261007190000_add_settled_transaction_to_debt_payments` sem arquivo local,
  e a pasta tem `20260828113852` e `20260829200000` sem registro remoto
  (aplicadas à mão na época). Não usar o `migration repair --status reverted`
  que a CLI sugere. Alinhar o histórico é uma rodada separada. A CLI também
  precisa de `SUPABASE_DB_PASSWORD`: passar pelo Node
  (`process.loadEnvFile()` + `execSync`), nunca com `source`.
- **Dados (a pedido do usuário, via sessão principal)**: pesquisa custo-benefício
  no Mercado Livre e Shopee sobre a planilha `Wishlist Casa.xlsx`. Oito itens
  trocaram para o ML (lâmpadas, kit de 10 travas antitombamento no lugar de 3
  kits, prateleiras, porta-temperos, arranhador, tapete coletor, luminárias
  noturnas, tatame bege); cabides e lixeira ficaram na loja original. Entraram
  9 itens de manutenção do PC (soprador Vedo, filtros magnéticos, pulseira
  antiestática, isopropílico, iClamper, chave elétrica, MX-4, pincéis, velcro)
  e um kit de travas e protetores de quina para a bebê. 44 desejos no app
  (casa 23, pessoal 10, bebê 6, pets 5); mês-alvo: "Agora" = dez/2026, "Em
  seguida" = jan/2027, "Depois" = mar/2027. Planilha nova em
  `Downloads/Wishlist Casa (atualizada 08-12).xlsx` (a original intacta). A
  Shopee quase não aparece no WebSearch e saiu mais cara nos sopradores; a API
  do ML é bloqueada pelo classificador e o ML no navegador pede login.
- **Entregue**: PR #50, merge `2adf0b3` (rebase sobre o #49, conflito em
  `App.tsx` resolvido mantendo a remoção de Tarefas). `ledger` e `insights`
  republicadas pelo usuário a partir do `main`. Typecheck, `vite build` e
  testes passaram. Project-memory no PR #52 (merge `2d550ac`).
- **Conferido no navegador (mesma noite)**: o painel de navegador do app já
  estava logado (a sessão persiste entre rodadas; checar antes de assumir o
  muro de login). Aba Desejos: chips com contagem (Todos 44, Pessoal 10, Casa
  23, Pets 5, Bebê 6, Rafa vazio), filtros Pets e Bebê com os totais certos,
  formulário de edição com o destinatário marcado e a dica embaixo. Painel:
  KPIs, plano por mês com uma cor por destinatário e próximas compras. Console
  sem erros; nada foi salvo.
- **Servidores de dev**: um Vite antigo de outra sessão segurava a 5173 e outro,
  da worktree `.claude/worktrees/ajustes-nav-comercial`, a 5174; os dois foram
  encerrados a pedido do usuário (identificar pelo CommandLine do processo
  antes de matar). O `preview_start` cai para a próxima porta livre quando a
  5173 está ocupada.
- **Espaçamento da lista (PR #54, merge `3a4c8a1`)**: preço e "Comprei"
  saíam cortados na borda direita. Os cartões da lista são `Card flush`
  (padding 0 e `overflow: hidden`) e a lista não tinha respiro. A `.wish-list`
  ganhou o padding da `.grocery-analysis-list` (`0 var(--sp-5) var(--sp-2)`).
  Regra: lista dentro de `Card flush` leva o próprio padding lateral. Conferido
  em 375 px e no desktop. No celular os nomes ainda truncam com "…"; quebrar
  em duas linhas ficou como opção, sem decisão do usuário.

## 14–15/12/2026 — Revisão do Open Finance e compras do cartão (decisions/0048)

- **Revisão (14/12, comparando direto pela API da Pluggy)**: as 4 conexões
  estavam UPDATED, consentimento até out/2027, rotina diária sem erro.
  Faturas fechadas, saldo e limite dos cartões batiam centavo por centavo.
  Achados:
  - as compras do cartão nunca entravam (decisão 0044); ~690 em 12 meses;
  - quatro receitas recorrentes da Nubank PJ (set a dez) foram importadas e
    depois apagadas pela exclusão de Transações. O app não guarda quem
    excluiu; as linhas originais seguem em `staged_transactions` (lotes 313,
    326, 364, 405). **Restaurar ainda está pendente, à espera do usuário**;
  - o DAS de 16/11 foi casado por data e valor com um Pix e não entrou
    (lote 384, em revisão). Também pendente;
  - 5 linhas em lotes de revisão desde out/nov (328, 339, 341, 382, 384);
  - a rotina das 22:00 rodava antes de a Pluggy atualizar o Nubank (22:10 e
    23:28 de Brasília) e trazia sempre o dia anterior.
- **Compras do cartão (PR #60, merge `b3ac4f0`)**: conta "Cartão <nome>"
  (`kind = credit_card`, ids 486–489) por cartão, ligada por uma conexão
  bancária à mesma conta de cartão da Pluggy do resumo. Regras em
  `shared/cardLedger.ts` (sinal invertido, `PENDING` entra, data futura não,
  TAG pronta para pagamento, ajuste de fatura, juros, tarifa e cashback);
  `reconcileCardRows` alinha o que está em aberto. Conta de cartão fora de
  `accountBalances`, da projeção e de `daysSinceNegativeBalance`;
  `accountScope().pjCards` põe o cartão da PJ com a PJ (DRE, Minha
  empresa). Ativado em 15/12 com corte em 01/11/2025: 691 lançamentos,
  36 sem categoria. Dados criados: TAG Transferências › Ajuste de fatura e a
  regra "picpay robert da sil" → Entre contas próprias (recarga da carteira
  pelo cartão, que do lado do PicPay já era essa TAG).
- **Armadilhas**:
  - na conta de cartão da Pluggy o gasto é positivo e `type` não ajuda (o
    pagamento vem `CREDIT` negativo); usar `cardAmountCents`;
  - o id da Pluggy se mantém de `PENDING` para `POSTED` (a linha é
    atualizada no lugar), mas a compra pendente pode sumir; ao apagar a
    linha sumida, apagar também a do lote, senão o id fica "conhecido" e
    nunca volta;
  - "IOF/Multa ... de renegociação" é encargo, não ajuste; "ANTECIPACAO
    PARCELA" do Inter com a mesma data de compra de um "PARC SALDO TOT" é
    ajuste;
  - `npm run deploy:fn` sem nomes só imprime o uso: sempre
    `npm.cmd run deploy:fn -- ledger insights`.
- **Ajustes (PR seguinte)**: rotina diária às 06:00 de Brasília
  (`20261215090000_bank_sync_at_6h.sql`, o usuário aplica); desconectar um
  cartão também apaga a conexão das compras (a conta e o histórico ficam).
- **Teste que já falhava no `main`**: `scripts/accountant` espera a chave
  `invoices` no recorte do contador.
