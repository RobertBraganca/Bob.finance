# Handoff: redesign BOB.finance (Figma, etapas 1–13)

Especificação para levar o redesign do Figma para o app (React + Vite, CSS em `src/styles/`). Complementa `docs/design-system-bob-finance.md`, que continua sendo a fonte das cores e das regras de marca; aqui ficam os **padrões novos**, o **mapa das telas** e o que ainda está em aberto.

- Arquivo Figma: "Sem título", páginas `Redesign · …`.
- Componentes novos: página **Componentes**, seção **Redesign · componentes**.
- Versões antigas: página **Arquivo · Versões antigas** e páginas com prefixo `Arquivo ·`. Não implementar nada dali.

> Regra de dados: os frames usam números reais do app em 15/12/2026. Onde não havia dado, o frame usa exemplo e isso está listado em [§9](#9-exemplos-e-números-derivados-nos-frames). Na implementação, todo número vem da API; nada é fixo no componente.

---

## 1. Mapa das telas

| Página no Figma | O que tem | Rota no app |
|---|---|---|
| Redesign · Visão geral (v5.1) | Visão geral web, mapa de calor amplo | `/` |
| Etapa 2 (Acompanhar) | Patrimônio, Minha empresa, Diário | `/patrimonio`, `/empresa`, `/diario` |
| Etapa 3 (Lançamentos e Importar) | Lançamentos v3, Importar | `/lancamentos`, `/importar` |
| Etapa 4 (Planejar) | Orçamento, Compras | `/metas`, `/compras` |
| Etapa 5 (Investir e dívidas) | Investimentos, Endividamento, Saúde | `/investimentos`, `/dividas`, `/saude` |
| Etapa 6 (Comercial) | Painel, Parceiros | `/comercial` |
| Etapa 7 (Conta) | Perfil, Contas e bancos, Cartões, Contador, TAGs e regras | `/configuracoes/*` |
| Etapa 8 (Estados) | Primeiro acesso, carregando, erro | estados das telas acima |
| Etapa 9 (Mobile) | 21 telas em 390 px | as mesmas rotas, < 768 px |
| Etapa 10 (Abas) | 19 abas secundárias | abas dentro de cada tela |
| Etapa 11 (Modais) | 11 modais de criação, toasts, modal sobre a tela; seção **Edição** | modais |
| Etapa 12 (Estados) | vazio, carregando, erro, offline, Open Finance | estados globais |

Ordem sugerida de implementação: **componentes (§4)** → **padrão de edição (§5)** → telas web por etapa → mobile → estados.

---

## 2. Tokens

O Figma usa variáveis com nomes curtos; no código os nomes são outros. Use sempre o token do código.

### 2.1 Cor

| Figma | CSS | Uso |
|---|---|---|
| `ink1` | `--ink-1` | texto principal, valores |
| `ink2` | `--ink-2` | rótulos de campo, texto secundário forte |
| `ink3` | `--ink-3` | subtítulos, metadados ("13/12/2026 · 27%") |
| `ink4` | `--ink-4` | placeholder, "›" de linha, separador "·" |
| `on1` / `on2` | `--on-slab-1` / `--on-slab-2` | texto sobre o card escuro |
| `muted` | `--surface-muted` | trilha do segmentado, fundo de estado vazio, linha em hover |
| `hair` | `--hairline` | divisória entre linhas de lista |
| `line` | `--line` | borda de input, botão "⋯", menu |
| `card` | `--paper` | card |
| `canvas` | `--surface` | fundo da página |
| `red` | `--brand` / `--status-critical` | ação primária, Excluir, erro |
| `green` / `green5` | `--status-good` / `--series-3` | sucesso, sincronizado |
| `amber` | `--status-warning` | atenção, contador da fila de revisão |
| `yellow` | `--brand-yellow` | fundo de alerta (a 18% de opacidade) |
| `blue` `pink` `green5` `purple` | `--series-1..4` | séries de gráfico, barra de desejos por destinatário |

**Fundos tingidos** (pill, nota, fila de revisão): a cor do status com opacidade, não uma cor nova.

| Uso | Opacidade |
|---|---|
| Pill | 14% |
| Nota de alerta, fila de revisão | 18% |
| Divisória dentro da fila | 30% |

Em CSS: `color-mix(in srgb, var(--status-good) 14%, transparent)`.

### 2.2 Tipografia (estilos do Figma → tokens)

| Estilo Figma | Família / peso | Tamanho | Token | Uso |
|---|---|---|---|---|
| `dxl` | Barlow Condensed SemiBold | 28/40 (R$ menor) | `--text-xl` / `--text-2xl` | valor herói |
| `d2` | Barlow Condensed SemiBold | 18/22 (R$ menor) | `--text-lg` | valor de KPI |
| `dlg` | Barlow Condensed SemiBold | 20 | `--text-lg` | título de card e de modal |
| `baseM` | Inter Medium | 14 | `--text-base` | valor dentro de input |
| `smS` / `smM` / `sm` | Inter 600 / 500 / 400 | 13 | `--text-sm` | valor em linha, nome do item, subtítulo |
| `x2` / `xs2S` | Inter 400 / 600 | 11 | `--text-2xs` | metadado, texto de ajuda, texto de pill |
| `eyebrow` | Inter 600, caixa alta | 11 | `--text-2xs` | título de grupo ("CONTAS CONECTADAS") |

**Dinheiro com tamanhos mistos:** o `R$ ` e os centavos (`,00`) saem menores que a parte inteira.

| Uso | R$ e centavos | Parte inteira |
|---|---|---|
| KPI | 18 | 22 |
| Herói | 28 | 40 |

Implementar como `<Money>` com três `<span>` e `font-variant-numeric: tabular-nums`.

### 2.3 Espaço e raio

| Medida no Figma | Token |
|---|---|
| gap de campos no modal 16 | `--sp-4` |
| padding do corpo do modal 18/24/22/24 | `--sp-5` / `--sp-6` |
| padding do card 22–24 | `--sp-6` |
| gap entre colunas de campo 12 | `--sp-3` |
| raio de card 16–20 | `--r-card` (16); o modal usa 20, **novo token `--r-modal: 20px`** |
| raio de input 10, de linha clicável 12 | `--r-xl` (12); input pode usar 10 ou subir para 12 |
| pill, botão, chip | `--r-pill` |
| sombra do modal | `--shadow-pop` (o Figma usa 0 24 64 / 18%, mais forte; ajustar `--shadow-pop` ou criar `--shadow-modal`) |

---

## 3. Layout e responsivo

| Faixa | Comportamento |
|---|---|
| ≥ 1280 | grade de 3 colunas na Visão geral; telas internas em 12 colunas, cards de 4/6/8/12 |
| 1024–1279 | 2 colunas; cards de 1/3 viram 1/2 |
| 768–1023 | 1 coluna de cards; tabelas mantêm colunas, com rolagem horizontal **só dentro** da tabela |
| < 768 (`max-width: 767px`, breakpoint já usado no app) | layout mobile da Etapa 9: barra de abas fixa embaixo, sem sidebar, **tabelas viram listas** (§5.3) |

Regras que saíram das revisões e valem para todas as telas:

1. **Sem espaço morto.** Card com HUG de altura (não esticar para alinhar com o vizinho, salvo numa linha de KPIs, onde todos ficam com a altura do maior).
2. **Tabela não desce para o mobile.** Quando a largura não cabe, os títulos das colunas quebram e o texto vai para a direita. No mobile, cada linha vira item de lista: título + metadado à esquerda, valor + submetadado à direita, "›".
3. **Um card escuro por tela** (já é regra do design system).

---

## 4. Componentes novos

Todos em **Componentes › Redesign · componentes**, com propriedades de texto expostas.

| Componente | Variantes | Propriedades | Notas |
|---|---|---|---|
| `Pill` | Tom: Verde, Vermelho, Âmbar, Azul, Neutro | rótulo | Fundo = cor do tom a 14%; texto na cor cheia. Neutro usa `--ink-3`, nunca cinza claro (ficava ilegível). Sempre com texto; ícone opcional. |
| `Campo` | Estado: Padrão, Vazio, Foco, Erro, Desabilitado | Rótulo, Valor, Ajuda | Rótulo sempre visível acima. "opcional" ao lado do rótulo, em `--ink-4`. Altura 44. Foco: borda `--ink-1` 1,5 px + anel `--focus`. Erro: borda e ajuda em `--status-critical`, com texto que diz o que corrigir. |
| `Segmentado` | Opções: 2, 3 | Opção 1..3 | Trilha `--surface-muted`; opção ativa branca com sombra leve. Substitui selects de 2–3 opções (Entrada/Saída, Compra/Venda/Provento, Baixa/Média/Alta). |
| `Estado vazio` | Tom: Neutro, Sucesso, Erro | Título, Descrição | Estrutura: o que é + por que está vazio + uma ação. Erro sempre com "Tentar de novo". |
| `Toast` | Tom: Sucesso, Info, Erro | Mensagem, Ação | Fundo `--ink-1`. Ação opcional ("Desfazer", "Ver"). |
| `Linha de lista` | Tipo: Web · ações, Card · Editar, Mobile · abrir | Nome, Detalhe, Valor | Ver §5. |
| `Menu de ações` | — | itens | Aberto pelo "⋯". Excluir sempre por último, em vermelho. |
| `Modal` | — | Título, Subtítulo, Mostrar excluir | Corpo é slot. Rodapé: Excluir à esquerda; Cancelar (quiet) + ação primária à direita. |

O `Button` (1:868) já existe: Primary, Ghost, Quiet.

---

## 5. Padrão de edição (Etapa 11 › Edição)

**Problema que resolve:** os modais de edição já existem no código (`WishModal`, `GoalModal`, `AccountModal`, `EditQuoteModal`, formulário de bem do Patrimônio), mas a entrada some. A lista de desejos só mostra "Comprei" e o Imobilizado tem um lápis pequeno.

### 5.1 Regra

| Contexto | Entrada para editar |
|---|---|
| Lista web (desejos, lançamentos, clientes, serviços) | **A linha inteira abre a edição.** Em hover, a linha ganha `--surface-hover` e `cursor: pointer`. À direita fica a ação principal do item (ex.: "Comprei") e um botão **"⋯"** sempre visível, não só em hover. |
| Card estreito (Imobilizado, metas, contas) | **"Editar" escrito** sob o valor, sublinhado, `--ink-2`. Nada de lápis sozinho. |
| Mobile | A linha mostra **"›"** e abre a edição em **tela cheia**: Cancelar / título / Salvar no topo, Excluir no fim da tela. |

**Menu "⋯":** `Editar …` primeiro, depois as ações do item (Abrir o link, Mover de mês, Duplicar…), depois `Excluir` em vermelho, separado.

### 5.2 Modais de edição

São os mesmos campos do cadastro, já preenchidos.

- **Título:** "Editar desejo" / "Editar bem" / …
- **Subtítulo:** nome do item e contexto curto.
- **Excluir:** no rodapé à esquerda, sempre com confirmação (`ConfirmDeleteModal`, que já existe).

| Modal (frame) | Componente no código | O que muda além de preencher |
|---|---|---|
| Editar desejo | `src/pages/grocery/wishlist/WishModal.tsx` | **Foto do produto** (104 px) ao lado do link, com "Trocar foto · Remover" e o selo "Foto e preço lidos do link". O preço estimado mostra o preço lido do link como ajuda. Prioridade vira `Segmentado`. |
| Editar bem | formulário de bem em `src/pages/Patrimonio.tsx` | O "Valor atual" vira um bloco à parte (fundo `--surface-muted`) com "Quanto vale hoje" + "Em" (data), e mostra o último valor registrado. **Cada atualização vira um ponto de histórico**, sem sobrescrever o anterior. |
| Editar meta | `src/components/ui/GoalModal.tsx` | Nota em amarelo quando o aporte não chega à data-alvo: "Para chegar em jul/50: R$ X por mês" (valor calculado pelo motor, não fixo). |
| Editar conta | `AccountModal` em `src/pages/Settings.tsx` | Bloco "Sincronizada pelo Meu Pluggy" com o final da conta e "Desconectar". |
| Editar orçamento (comercial) | campos de `src/pages/proposals/ProposalFormPage.tsx` | Decidido: modal largo (720) para editar; a página fica só para criar. Serviços com quantidade −/+, "⋯" por serviço, "Trazer de uma cotação", total no card escuro. Rodapé: Excluir orçamento · Cancelar · **Salvar rascunho** · **Salvar e enviar**. A página atual continua para criação longa. |
| Editar cartão | modal de cartão (Configurações › Cartões) | Excluir cartão no rodapé. |

### 5.3 Foto na lista de desejos (backend)

- **Ao salvar o desejo com link**, uma Edge Function busca a página e lê `og:image` e, se houver, `product:price:amount`. Tem que ser no servidor: o navegador é barrado por CORS.
- **Guarda uma miniatura WebP** de cerca de 200 px (10–20 KB) no Supabase Storage. A lista nunca carrega a imagem da loja.
- **Exibição:** miniatura de 52 px na linha e de 104 px no modal, com `loading="lazy"` e `width`/`height` fixos para não deslocar o layout.
- **Fallback:** sem link, ou quando a loja bloqueia a leitura (Amazon costuma bloquear), mostra o ícone do destinatário, e "Trocar foto" permite enviar uma imagem à mão.
- O preço lido vira ajuda no campo ("No link: R$ X em dd/mm"). Avisar quando o preço cair fica para depois.

---

## 6. Estados e interações

| Elemento | Estado | Comportamento |
|---|---|---|
| Linha clicável | hover | fundo `--surface-hover`, `--dur-fast` `--ease-out` |
| Linha clicável | foco (teclado) | anel `--focus` de 2 px, raio `--r-xl` |
| Botão primário | pressionado | `scale(0.97)` em 100 ms, no pointer-down |
| Botão | carregando | rótulo some, spinner no lugar, largura mantida, `aria-busy` |
| Campo | erro | borda vermelha + mensagem abaixo do campo, validação ao sair do campo (não só no envio) |
| Modal | abrir/fechar | fade do scrim + subida de 8 px, `--dur-base` `--ease-out`; fecha pelo mesmo caminho. Com `prefers-reduced-motion`: só fade. |
| Toast | entrada | sobe 8 px, fica 4 s; com ação, 6 s; pausa no hover |
| Menu "⋯" | abrir | ancorado no botão, `transform-origin` no canto do botão |
| Fila de revisão (Open Finance) | linha | abre a revisão daquele lote em Importar; "Revisar tudo" abre a fila inteira |
| Sincronização (Compras) | estados | Salvando… → Salvo · Sem conexão · N pendentes → Tentando salvar (textos reais do app) |

### Estados de tela (Etapas 8 e 12)

| Estado | Como mostrar |
|---|---|
| Vazio | componente `Estado vazio`, com textos reais de cada tela no frame da Etapa 12 |
| Carregando | skeleton com a forma do conteúdo. Spinner só em cálculo pontual ("Calculando projeção…") |
| Erro | "Falha ao carregar" + "Tentar de novo" no lugar do card; o resto da tela continua |
| Offline | barra global fina no topo (decidido, §8); Compras mantém o indicador de sincronização próprio |
| Open Finance desconectado | alerta na Visão geral ("Inter desconectado há N dias") + pill de dado desatualizado nos cards afetados + "Reconectar no Meu Pluggy" na tela de contas |

---

## 7. Acessibilidade

- **Linha clicável:** é um `<button>` ou `<a>`, ou um `<li>` com `role="button"` e `tabindex="0"`, que abre com Enter/Espaço. Botões internos ("Comprei", "⋯") param a propagação e ficam na ordem de tab depois da linha.
- **"⋯":** `aria-label="Mais ações para {nome}"`, `aria-haspopup="menu"`, `aria-expanded`. O menu fecha com Esc e devolve o foco ao botão; as setas navegam entre os itens.
- **Modal:**
  - `role="dialog"`, `aria-modal="true"`, `aria-labelledby` no título;
  - o foco vai para o primeiro campo e fica preso no modal;
  - Esc fecha;
  - ao fechar, o foco volta para quem abriu.
- **Excluir:** sempre leva a uma confirmação com o nome do item e a consequência; nunca exclui direto.
- **Toast:** `role="status"`; o de erro usa `role="alert"`.
- **Status nunca só por cor:** pill sempre com texto, e alerta sempre com ícone.
- **Alvos de toque no mobile:** ≥ 44 px. A linha de lista tem 56 px; o "⋯" tem 32 px no web e precisa de área de toque de 44 em `pointer: coarse`.
- **Foto do desejo:** `alt` com o nome do item. Quando é o ícone de fallback, `alt=""`.

---

## 8. Decisões tomadas na etapa 13

| Tema | Decisão |
|---|---|
| Valor da reserva de emergência | O Figma tinha R$ 30.019,92 (meta) e R$ 29.418,48 (falta), de uma leitura antiga. Atualizado para o que a API devolve hoje: meta **R$ 35.159,82** (6× custo de vida de R$ 5.859,97), falta **R$ 34.558,38**. Na implementação, sempre ler de `/api/investments/reserve`. |
| Versões antigas | Movidas para **Arquivo · Versões antigas**: Visão geral v2, v4.1, v5; Lançamentos v2; e 20 screenshots de referência. As páginas antigas `Telas · Web`, `Telas · Mobile` e `Rascunho` ganharam o prefixo `Arquivo ·`. |
| Componentização | 8 componentes novos (§4). As telas existentes ainda usam cópias e não instâncias; trocar por instâncias fica como manutenção do arquivo, sem impacto no código. |

| Nome da aba do Comercial | **"Clientes"** em todo lugar. Trocar "Base" no app: aba em `src/pages/Pricing.tsx:157` (o `value: 'base'` pode ficar) e o fallback do título em `src/pages/comercial/PersonDetailPage.tsx:43`. |
| Editar orçamento comercial | **Modal** (720 px, §5.2) para editar. A página `ProposalFormPage` continua só para criar. |
| Transferência | **Sem modal próprio.** Continua como lançamento comum com a TAG "Transferências / Entre contas". O frame foi para o arquivo. |
| Offline | **Barra global** para o app todo, fina, no topo: "Sem conexão · mostrando dados de {hora}". Some sozinha ao voltar e mostra "Conectado" por 2 s. Compras mantém o indicador próprio de pendências. Usar `role="status"`. |

---

## 9. Exemplos e números derivados nos frames

Não são dados do app. **Não copiar para o código.**

- **Editar desejo:** link `loja.exemplo/…` e a observação do armário.
- **Editar orçamento:** o único serviço da Opus Liberi (o total de R$ 1.500,00 é real); prazo e pagamento estão como placeholder.
- **Editar bem:** a data de aquisição dos bens está vazia no app.
- **Contas e cartões:**
  - saldo inicial da conta;
  - dias de fechamento e de vencimento do cartão Nubank PF;
  - limite do cartão.
- **Compras:** as quantidades da lista são ilustrativas.
- **Números derivados por soma ou multiplicação nos frames** (conferir com a API ao implementar):
  - totais de quantidade × preço;
  - 26 pagamentos;
  - 67% de conversão;
  - 3 recorrentes;
  - R$ 61.223;
  - 120 h;
  - R$ 16,73;
  - "6 lançamentos para revisar" (soma dos lotes da fila).
