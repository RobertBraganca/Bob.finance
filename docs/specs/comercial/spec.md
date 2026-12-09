# Spec: Comercial (fase 1)

Status: implementada, em PR (08/12/2026)

Referência visual: BERA.OS no Figma (área comercial, nó 49-13298, e mobile, nó 60-30377). O visual segue `docs/design-system-bob-finance.md`.
Antecede: `docs/specs/clientes-e-negocios/estudo.md` (fases 1 a 4, em que o negócio era uma lista virtual de cotações e orçamentos).

## Objetivo
Acompanhar cada oportunidade desde o primeiro contato até o dinheiro entrar: em que estágio está, o que foi combinado, qual é o próximo passo e o que já foi conversado. Hoje o app só enxerga a venda quando já existe uma cotação ou um orçamento.

## Decisões (08/12/2026)

| Pergunta | Decisão |
|---|---|
| Negócio | **Entidade própria** que nasce no primeiro contato. Cotações e orçamentos viram documentos dele. |
| Estágios | Contato feito → Reunião → Proposta enviada → Negociação, mais os desfechos Ganho e Perdido (Perdido exige motivo). Pausado é um selo, não um estágio. |
| Base | Clientes viram **empresas** e contatos viram **pessoas**. O ciclo de vida é semiautomático: Lead e Qualificado são manuais; Cliente e Antigo vêm do histórico. |
| Acompanhamento | **Trilha de toques** (manuais e automáticos) e **um próximo passo** por negócio. Sem tela de tarefas. |
| Recorrência | O negócio recorrente tem um contrato (início, meses ou sem prazo, renovação automática, nota de reajuste). As cobranças vêm das receitas reais ligadas. |
| Origem | Lista fixa (indicação, Instagram, site, prospecção ativa, cliente antigo, outro) mais uma nota |
| Arquitetura | Seção própria `/comercial` com sub-rotas. As rotas antigas `/precificacao…` redirecionam. `Pricing.tsx` é dividido. |
| Fora | Envio de e-mail ou qualquer envio ao cliente a partir do app, arquivos, responsável e equipe, recortes configuráveis |

## Histórias de usuário
- Como freelancer, quero registrar um negócio assim que alguém me procura, antes de existir qualquer orçamento, para não perder o lead.
- Como freelancer, quero ver o funil por estágio, com o valor de cada coluna, para saber quanto está em jogo.
- Como freelancer, quero que o app me avise dos negócios sem próximo passo, parados, sem valor ou com o passo atrasado, para não deixar nenhum esfriar.
- Como freelancer, quero registrar uma ligação, reunião ou mensagem em poucos toques, para lembrar o que foi dito.
- Como freelancer, quero ver numa ficha tudo o que aconteceu com uma empresa (conversas, negócios, orçamentos, receitas), para retomar o contato sabendo o contexto.
- Como freelancer com clientes mensais, quero saber o que já foi pago, o que falta faturar e quando o contrato acaba, para renovar a tempo.

## Modelo de dados

**Tabelas novas**

| Tabela | O que representa |
|---|---|
| `deals` | Uma oportunidade. Campos: `title`, `client_id` (opcional), `stage`, `paused`, `kind` (pontual ou recorrente), `value_cents` (opcional), `lost_reason`, `origin`, `origin_note`, `agreed_note` (o que foi combinado), `next_step`, `next_step_on`, `contract_start`, `contract_months` (nulo = sem prazo), `auto_renew`, `adjustment_note`, `opened_on`, `closed_on`, `created_at`, `updated_at`. |
| `deal_stage_history` | Cada mudança de estágio ou de pausa: `deal_id`, `from_stage`, `to_stage`, `paused`, `changed_at`. Base dos "dias no estágio" e do ciclo. |
| `touches` | A trilha manual: `kind` (ligação, reunião, WhatsApp, e-mail, nota), `happened_on`, `text`, e `client_id`, `person_id` e `deal_id`, todos opcionais (pelo menos um preenchido). |
| `people` | Pessoas: `client_id` (opcional), `name`, `role`, `email`, `phone`, `is_primary`, `role_in_deals` (texto livre: decisor, financeiro, operacional…), `notes`. |

**Tabelas alteradas**

| Tabela | Mudança |
|---|---|
| `clients` | ganha `lifecycle_manual` (`lead` ou `qualified`, padrão `lead`) |
| `service_proposals`, `project_quotes` | ganham `deal_id` (FK para `deals`, `on delete set null`) |
| `cash_flow_forecasts` | ganha `source_deal_id` |
| `transactions` | ganha `source_deal_id`, preenchido pela aprovação a partir de agora (as antigas continuam ligadas por `source_quote_id` e `source_proposal_id`) |
| `client_contacts` | deixa de ser usada pelo app. **Não é apagada.** |

As tabelas novas entram no `attach_data_version` do cache de respostas.

**Eventos automáticos da trilha** não ficam em tabela própria. São montados na leitura a partir de `deal_stage_history`, das datas de criação e envio de cotações e orçamentos e das receitas ligadas.

## Contrato de API
Na Edge Function `pricing` e no espelho Fastify. O espelho `_shared` é idêntico, com extensões `.ts`.

| Rota | Método | Entrada | Saída | Observação |
|---|---|---|---|---|
| `/deals` | GET | `stage?`, `kind?`, `clientId?`, `alert?`, `closed?` + `from`/`to` | `{ deals, summary }` | `summary`: abertos, valor informado, sem valor, contagem por alerta e por estágio |
| `/deals` | POST | título, empresa?, tipo, valor?, origem, nota de origem?, próximo passo? | `Deal` | nasce em Contato feito; grava a primeira linha do histórico |
| `/deals/:id` | GET | | `DealDetail` | negócio + histórico + documentos + trilha + receitas + cobranças (se recorrente) |
| `/deals/:id` | PATCH | campos editáveis | `Deal` | não muda estágio |
| `/deals/:id/stage` | POST | `stage`, `lostReason?` | `Deal` | Ganho não passa por aqui (ver regras) |
| `/deals/:id/pause` | POST | `paused` | `Deal` | grava no histórico |
| `/deals/:id/win` | POST | o corpo atual da aprovação (parcelas, conta, data, recorrente) + documento escolhido | `Deal` + receitas ou previsão | reaproveita `approveQuote` e `approveProposal` |
| `/deals/:id/reopen` | POST | | `Deal` + `{ keptTransactions }` | volta para Negociação |
| `/deals/:id` | DELETE | | `{ ok }` | os documentos ficam, com `deal_id` nulo |
| `/touches` | POST | tipo, data, texto, empresa?, pessoa?, negócio? | `Touch` | |
| `/touches/:id` | PATCH, DELETE | | | só toques manuais |
| `/base/companies` | GET | `segment?` (recorte), `q?` | lista com ciclo de vida, último toque, negócios abertos, receita no ano, origem | |
| `/base/people` | GET | `q?` | lista | |
| `/clients/:id` | GET | | ficha da empresa com trilha completa | estende a rota que já existe |
| `/people`, `/people/:id` | GET, POST, PATCH, DELETE | | | substituem `/clients/:id/contacts` |
| `/proposals`, `/quotes` | POST | ganham `dealId?` | | criar a partir da ficha já liga o documento ao negócio |

As rotas antigas `/deals/summary`, `/deals/analytics` e `/deals/:kind/:id/stage` (a lista virtual) são substituídas. Quem usa `/deals/analytics` no Painel passa a ler a nova base.

## Regras de negócio
Funções puras em `shared/comercial.ts`, com cópia no `_shared` quando o servidor também usar.

**Alertas** (só negócios abertos e não pausados; um negócio pode ter vários)
- **Sem próximo passo:** `next_step` vazio.
- **Próximo passo atrasado:** `next_step_on < hoje`.
- **Parado:** mais de 30 dias desde o mais recente entre a última linha de `deal_stage_history` e o último toque do negócio.
- **Sem valor:** `value_cents` nulo ou zero.
- **Contrato acaba em 30 dias:** negócio recorrente ganho, com `contract_months` preenchido, `auto_renew` falso e `contract_start + contract_months` entre hoje e hoje + 30.
- Despausar conta como movimento, então a contagem de dias parado recomeça.

**Ciclo de vida da empresa** (calculado na leitura, nunca gravado)
1. Negócio ganho ou receita ligada nos últimos 12 meses → **Cliente**. Com negócio recorrente ganho e contrato vigente → **Cliente recorrente**.
2. Negócio ganho ou receita ligada alguma vez, mas não nos últimos 12 meses → **Antigo**.
3. Nada disso → `lifecycle_manual` (**Lead** ou **Qualificado**).
- "Receita ligada" inclui `client_transaction_links`, transações com `source_deal_id`, e transações com `source_quote_id` ou `source_proposal_id` de documentos da empresa.

**Estágios**
- Abertos, em ordem: `contact`, `meeting`, `proposal_sent`, `negotiation`. Desfechos: `won`, `lost`.
- Qualquer estágio aberto pode ir para qualquer outro aberto (pular é permitido).
- **Perder** exige `lost_reason` não vazio e grava `closed_on`.
- **Ganhar** só pela rota `/win`, que chama a aprovação atual do documento escolhido. Gera as receitas em parcelas ou a previsão recorrente, com `source_deal_id`, e grava `closed_on`. Negócio sem documento pode ser ganho com valor e parcelas informados na hora.
- **Reabrir** um ganho ou perdido volta para Negociação e limpa `closed_on` e `lost_reason`. Receitas já lançadas ficam, e a resposta diz quantas.
- Toda mudança de estágio ou de pausa grava uma linha em `deal_stage_history`.

**Cobranças do contrato recorrente**
- Os meses vão de `contract_start` até o fim do contrato, ou até hoje + 2 meses quando não há prazo.
- Cada mês é **paga** (receita ligada com status pago), **a receber** (pendente no extrato) ou **prevista** (vem da previsão recorrente).
- "Falta faturar" é o valor mensal vezes os meses restantes, menos o que já foi pago ou lançado nesses meses.

**Mapeamento dos documentos existentes para estágio** (migração e documentos criados depois)
rascunho → Contato feito · enviado → Proposta enviada · em análise ou precisa de ajustes → Negociação · aprovado → Ganho · reprovado → Perdido (motivo "migrado: reprovado") · pausado (só cotação) → Negociação com `paused` marcado, porque o status antigo não guarda de onde veio.

## UI

**Navegação:** item "Comercial" no menu lateral, no lugar de "Precificação". No celular, fica no "Mais" (o menu inferior continua Visão geral · Lançamentos · Mercado · Mais).

| Rota | Tela |
|---|---|
| `/comercial` | Painel (as métricas atuais: MRR, LTV, taxa de aprovação), com abas Painel · Serviços · Parceiros · Parâmetros (inclui a calculadora) |
| `/comercial/negocios` | Funil: resumo no topo, filtros Todos · Pontuais · Recorrentes, Funil · Lista, faixa de alertas clicáveis, quatro colunas com total e contagem, lista "Fechados" com período, botão "+ Novo negócio" |
| `/comercial/negocios/:id` | Ficha do negócio: cabeçalho com estágio e ciclo, linha do tempo dos estágios, o que foi combinado, origem, próximo passo editável em linha, documentos, trilha com "+ Registrar toque", bloco do contrato e cobranças (se recorrente), lateral com empresa, pessoas e receitas. Ações: ganhar, perder, pausar, excluir. |
| `/comercial/base` | Abas Empresas · Pessoas, recortes fixos (Tudo · Leads · Qualificados · Clientes · Clientes recorrentes · Sem toque há 30 dias · Sem empresa), busca, tabela |
| `/comercial/empresas/:id` | Ficha da empresa: dados, ciclo de vida, receita no ano e total, trilha completa, pessoas, negócios, receitas ligadas |
| `/comercial/pessoas/:id` | Ficha da pessoa: dados, empresa, papel, trilha própria, negócios |

Decisões que não são óbvias no código:
- **Mudar de estágio por seletor**, no card e na ficha, sem arrastar. Arrastar no celular é ruim.
- **No celular**, as colunas do funil viram chips por estágio e a tabela da Base vira cards. O botão "+ Novo negócio" fica em pílula acima do menu inferior.
- **"Sem valor"** aparece em destaque no card, porque é um dos alertas.
- O status sempre leva ícone e rótulo; vermelho só para o passo atrasado.
- Os redirecionamentos (`/precificacao` → `/comercial`, `/precificacao/negocios…` → `/comercial/negocios…`, `/precificacao/clientes…` → `/comercial/base` ou à ficha) preservam links salvos.

## Casos de borda
- **Migração, cotação e orçamento do mesmo trabalho:** a cotação que deu origem a itens de um orçamento entra no mesmo negócio. O estágio vem do documento mais avançado.
- **Migração, documento sem empresa:** vira negócio sem empresa, com o selo "sem empresa" e o recorte na Base.
- **Migração, previsão recorrente existente** vinda de uma cotação: recebe o `source_deal_id` do negócio dessa cotação. As previsões sem origem ficam como estão.
- **Migração, contatos duplicados** (mesmo nome e e-mail na mesma empresa) viram uma pessoa só.
- **Migração, datas:** `opened_on` vem da criação do documento mais antigo; `closed_on`, da aprovação ou recusa (ou `updated_at` quando não houver).
- **A migração é idempotente:** documento com `deal_id` preenchido é pulado.
- **Negócio sem empresa** funciona normalmente; a ficha mostra "ligar a uma empresa".
- **Excluir uma empresa** com negócios: os negócios ficam sem empresa (`set null`), como já acontece com os documentos.
- **Reabrir um ganho com receitas lançadas:** as receitas ficam e aparece um aviso.
- **Funil vazio:** um estado vazio com "+ Novo negócio" e uma linha explicando o que é um negócio.
- **Toque sem negócio** (conversa geral com a empresa) entra só na trilha da empresa e da pessoa.
- **Contrato sem prazo** nunca gera o alerta de fim.

## Testes
- **Funções puras:** alertas (hoje, 30 dias exatos, pausado, despausado), ciclo de vida (12 meses exatos, recorrente vigente e vencido), mapeamento de status, cobranças (sem prazo, mês parcial, pago, pendente), fim de contrato.
- **Serviços com banco**, em transação revertida: criar, mover, pausar, ganhar (com e sem documento), perder sem motivo (erro), reabrir; histórico e trilha gravados.
- **Migração contra uma cópia dos dados:** todo documento tem `deal_id`, nenhum negócio sem documento de origem, pessoas = contatos menos duplicatas, previsões ligadas. Só depois disso, e com confirmação, em produção.
- **Navegador:** funil, ficha e Base no desktop e a 375px, além dos redirecionamentos.

## Fora de escopo
- Envio de e-mail, WhatsApp ou qualquer envio ao cliente a partir do app.
- Arquivos anexados.
- Responsável, equipe e permissões.
- Recortes ou estágios configuráveis.
- Tela de tarefas ou lembretes (o próximo passo cobre isso).
- O assistente criando negócios ou registrando toques por frase (pode vir depois sem mudar o desenho).
- Apagar `client_contacts` (fica para uma limpeza futura, depois que a fase 1 estiver estável).

## Desvios da implementação
- **Texto com check no lugar de enum** para estágio, tipo, origem, tipo de toque e ciclo manual (o padrão da wishlist): acrescentar um valor é trocar o check, sem `ALTER TYPE`.
- **Receita do negócio derivada dos documentos.** Vem do orçamento ou cotação ligados, da previsão ligada (`source_deal_id`) e de `transactions.source_deal_id`, que só o script de migração preenche. Ganhar sem documento cria um orçamento de um item já aprovado (pontual) ou uma previsão mensal (recorrente); assim a conciliação com o extrato não muda.
- **`Pricing.tsx` continua como a casca da seção** (Painel, Serviços, Parceiros e Parâmetros moram nele). As telas novas ficam em `src/pages/comercial/`; a aba é o caminho (`/comercial/negocios`), e `/precificacao...` redireciona.
- **`/pricing/deals/summary` e `/pricing/deals/analytics` ficaram** porque o Painel ainda os lê; a troca do Painel para `/pricing/comercial/analytics` é a próxima etapa.
- **Ficha da empresa:** a seção comercial (ciclo de vida, negócios, trilha) entrou na ficha de cliente que já existia, em vez de uma página nova. O cartão antigo "Negócios" (documentos) continua ali por enquanto.
- **Removidos** `DealsTab`, `ClientsTab` e `DealStageSelect`, substituídos pelo funil e pela Base.
