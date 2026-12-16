# Design system: BOB.finance (Finanças BEEKOFF®)

Documento autossuficiente para colar em outro chat e pedir telas, componentes, slides ou peças com a identidade da marca. Tudo aqui sai do código do app (`src/styles/tokens.css`, `components.css`, `fonts.css`) e das decisões em `docs/decisions`. Os valores de cor foram validados contra WCAG nas duas superfícies (`scripts/check-contrast.mjs`); **não invente cor nova nem mude um valor sem revalidar**.

Copie o bloco "Resumo para colar" e, se o outro chat precisar de código, o bloco de tokens CSS.

---

## Resumo para colar

> Marca **BOB.finance** (BEEKOFF®): app de finanças pessoais e de negócio para uma pessoa que mistura PF e PJ. Voz **direta, em português do Brasil, sem travessão** e sem conselho financeiro: o produto **evidencia** o dado e nunca diz o que fazer. Visual **nítido: botões e badges em pílula, cards de 16px, peças internas com cantos de 2 a 12px**, casca clara (`#FFFFFF`/`#FAFAFA`) com **um** card escuro de destaque por tela (`#080808`). **Vermelho `#FF0000`** é a cor da marca e só aparece em navegação, ação primária, foco e links; nunca em gráfico. Tipografia: **Barlow Condensed/Barlow** nos números grandes e títulos, **Inter** em todo o resto, **JetBrains Mono** só para valores técnicos. Números em reais no formato `R$ 1.234,56`. Gráficos usam só quatro cores de série (azul, rosa, verde, roxo); vermelho e amarelo são reservados a status, e status nunca depende só de cor (sempre ícone e rótulo).

---

## 1. Marca

| Item | Valor |
|---|---|
| Nome do produto | BOB.finance (no app: "Finanças"); marca-mãe **BEEKOFF®** |
| Persona | profissional autônomo/PJ que mistura PF e PJ, com cartões em vários bancos e dívidas |
| Promessa | "quanto falta para cada coisa", nunca "faça isto" |
| Logo | três versões em SVG: `logo-red.svg` (principal), `logo-black.svg`, `logo-white.svg` (`src/assets/`) |
| Uso do logo | vermelho sobre claro; branco sobre `#080808`; preto só em impressão monocromática |

Princípios (decisões 0002, 0007, 0010):
1. **Evidenciar, nunca prescrever.** Texto descreve o que o dado mostra e a distância até a meta que o próprio usuário definiu. Nada de "você deveria", "vale a pena", "recomendamos".
2. **Uma fonte para cada número.** O mesmo valor aparece igual em todas as telas; a tela dona do número é a referência.
3. **Casca clara, destaque escuro.** Navegação, tabelas e formulários em superfície neutra; KPIs e medidores ganham contraste. Exatamente **um** card de destaque (escuro) por tela.
4. **Cor significa algo.** Vermelho é chrome (marca), nunca dado. Verde/amarelo/vermelho de status nunca carregam o significado sozinhos.

---

## 2. Cor

### 2.1 Marca e neutros (tema claro, padrão)

| Papel | Token | Valor |
|---|---|---|
| Marca (ação primária, link, foco) | `--brand` | `#FF0000` |
| Marca em hover | `--brand-hover` | `#CC0000` |
| Marca, fundo suave | `--brand-wash` / `--brand-line` | `#FFECEC` / `#FFC7C7` |
| Anel de foco | `--focus` | `rgba(255,0,0,.35)` |
| Fundo da página | `--paper` | `#FFFFFF` |
| Card | `--surface` | `#FAFAFA` |
| Card suave / hover | `--surface-muted` / `--surface-hover` | `#F4F4F5` |
| Borda | `--line` | `#E4E4E7` |
| Borda de campo de formulário | `--line-strong` | `#8A8A93` (3,3:1, exigência WCAG 1.4.11) |
| Fio entre linhas de tabela | `--hairline` | `rgba(9,9,11,.08)` |
| Texto principal | `--ink-1` | `#09090B` |
| Texto secundário | `--ink-2` | `#52525B` |
| Texto terciário (rótulos) | `--ink-3` | `#71717A` |
| Decorativo (ícone, dica desabilitada; nunca texto essencial) | `--ink-4` | `#A1A1AA` |
| Card de destaque (escuro, 1 por tela) | `--slab-accent-bg` | `#080808` (texto `#FFFFFF`, secundário `rgba(255,255,255,.72)`) |

### 2.2 Tema escuro

`:root[data-theme='dark']` reaproveita a paleta "tinta": fundo `#080808`, card `#101010`, linha `#222222`, hover `#161616`, destaque `#262626`, texto `#FFFFFF` / `#A1A1AA` / `#71717A`, borda de campo `#666670`, decorativo `#52525B`. Marca continua `#FF0000`. O alternador de tema fica na barra lateral.

### 2.3 Séries de gráfico (identidade, nunca status): só 4

| Série | Claro | Escuro | Cor |
|---|---|---|---|
| 1 | `#007BFF` | `#007BFF` | azul |
| 2 | `#FF2EA6` | `#FF2EA6` | rosa |
| 3 | `#1E8E3C` | `#32D74B` | verde (no claro usa um passo mais escuro: o vivo dá 1,9:1) |
| 4 | `#BA2BE2` | `#BA2BE2` | roxo |

Vermelho e amarelo **não** são cor de série: ficam para status. Mais de 4 categorias: agrupe o resto em "Outros" (cinza `--neutral-mark` `#A1A1AA`; no escuro `#52525B`).

### 2.4 Rampa sequencial (magnitude: mapa de calor, intensidade)

Uma matiz só, ancorada no azul da marca: `#D6EAFF`, `#B8DAFF`, `#8FC5FF`, `#66B0FF`, `#3396FF`, `#1C8BFF`, `#007BFF`, `#0063CC`, `#004A99`, `#003D80`, `#003166`, `#00284D`, `#002347`. No claro, do mais claro (pouco) ao mais escuro (muito); no escuro, ao contrário, para o "quase zero" sempre recuar para o fundo.

### 2.5 Status (reservado)

| Estado | Preenchimento (barra, arco) | Texto pequeno | Fundo do badge / borda |
|---|---|---|---|
| Bom | `#1E8E3C` | `#14682A` | `#E8F7EC` / `#BFE3CB` |
| Atenção | `#A66A00` (amarelo decorativo `--brand-yellow` `#FFC700`, só em preenchimento grosso) | `#7A5B00` | `#FDF3E0` / `#F0DCAE` |
| Sério | `#E8590C` | | |
| Crítico | `#FF0000` | `#CC0000` | `#FFECEC` / `#FFC7C7` |
| Informação | | `#0056B3` | `#E6F2FF` / `#BCDCFF` |

Variação de valor: alta `--delta-up` `#14682A` (escuro: `#32D74B`), queda `--delta-down` `#CC0000` (escuro: `#FF0000`).
**Regra:** status sempre vai com **ícone e rótulo**; a cor sozinha não pode ser a única pista.

---

## 3. Tipografia

| Papel | Família | Uso |
|---|---|---|
| Display | **Barlow Condensed** (pilha: Barlow, Arial Black) | números grandes (KPI, hero), títulos de página |
| Texto | **Inter** | tudo o mais: corpo, rótulos, tabelas, botões |
| Técnico | **JetBrains Mono** | só valores técnicos (`<code>`) |

Pesos usados: Barlow 400, 600 (e 700/900 reservados à marca); Inter 400 a 700; sem itálico em lugar nenhum.

Escala (rem): `2xs .6875` (11px), `xs .75`, `sm .8125`, **`base .875` (14px, corpo)**, `md 1`, `lg 1.25`, `xl 1.75`, `2xl 2.25`, `hero 3`.

- **Número de KPI**: Barlow Condensed 600, `clamp(1.75rem, 4.5vw, 2.25rem)`, espaçamento de letra `-0.025em`, altura de linha `1.05`. Variante grande (hero): `clamp(2.25rem, 6vw, 3rem)`. Regra do projeto: número hero entre 32 e 48 px.
- **Rótulo de KPI**: Inter 500, `xs`, `--ink-3`.
- **Cabeçalho de tabela**: Inter 600, `2xs`, caixa alta, `letter-spacing .04em`, `--ink-2`, fundo `--surface-muted`.
- Corpo: Inter 14px, altura de linha 1.5, `-webkit-font-smoothing: antialiased`.
- **Dinheiro**: sempre `R$ 1.234,56` (`Intl.NumberFormat('pt-BR', currency BRL)`); compacto em eixos e cards apertados: `R$ 12,5 mil`, `R$ 1,2 mi`. Percentuais com vírgula decimal. Datas `dd/mm/aaaa`.

---

## 4. Espaço, forma, elevação e movimento

**Espaçamento** (`--sp-*`): 4, 8, 12, 16, 20, 24, 32, 40, 56 px.

**Raios:** `2 / 4 / 6 / 8 / 12` px para peças internas e **16 px nos cards** (`--r-card`); **botões e badges são pílula** (`9999px`). Cantos duros (2 a 12 px) nos controles internos; pílula só em botão, badge e ponto de status.

**Sombras:** card `0 1px 2px rgba(17,18,20,.04), 0 8px 24px -16px rgba(17,18,20,.16)`; popover/menu `0 2px 6px rgba(17,18,20,.06), 0 12px 32px -8px rgba(17,18,20,.22)`. No escuro, sombra mais densa e sem brilho.

**Movimento:** entrada `cubic-bezier(.22,1,.36,1)` (ease-out), 120 ms (rápido) a 200 ms (base); saída cerca de 30% mais curta. Só anima propriedades baratas (opacidade, transform). Respeitar `prefers-reduced-motion` (some o deslocamento e a duração cai a ~0).

**Camadas (z):** célula 1 < sticky 20 < popover em fluxo 30 < gaveta 40 < modal 60 < toast 80 < flutuante 90.

**Layout:** barra lateral de 232 px, barra superior de 64 px, grade de 12 colunas (cards com `span` de 2 a 12), um card de destaque por tela. No celular a lateral vira gaveta e os KPIs empilham numa coluna só.

---

## 5. Componentes

**Card** (`.card`): fundo `--surface`, borda 1 px `--line`, raio 16, padding 20, conteúdo em coluna com espaço de 16. Variantes: `--flush` (sem padding, para tabela), `--muted` (`--surface-muted`).
**Card de destaque** (`.slab--accent`): fundo `#080808`, borda `#1F1F1F`, todo o texto em branco/cinza claro; **no máximo um por tela**, normalmente o KPI principal.
**Stat / KPI:** rótulo (Inter 500, xs, `--ink-3`) em cima, valor em Barlow Condensed, rodapé com variação (ícone + texto, cor `--delta-*`).

**Botão** (pílula, altura mínima 36, padding 8×16, Inter 600 `sm`):
- primário: fundo `#FF0000`, texto branco; hover `#CC0000`;
- fantasma: fundo `--surface`, borda `--line-strong`;
- silencioso: sem fundo, texto `--ink-2`;
- perigo: fundo claro, borda `#E6C3C2`, texto `#CC0000`;
- pequeno: altura 30; só ícone: quadrado/redondo com área de toque de **44 px** no mínimo;
- desabilitado: opacidade .45.

**Badge** (pílula, 2×8, `2xs`, peso 600): neutro, bom, atenção, crítico, informação (cores da seção 2.5). Sempre com ícone ou texto que diga o estado.
**Medidor** (`Meter`): trilho com preenchimento nas cores de status e um marcador de ritmo; sempre com nome acessível (`role="progressbar"`, `aria-label`).
**Tabela:** cabeçalho fixo (sticky), linhas separadas por **espaço**, não por grade: fio `--hairline`, padding vertical 12; hover `--surface-hover`; selecionada `--brand-wash`; números alinhados à direita; "sem dado" é hífen simples `-`.
**Campo de formulário:** rótulo visível acima, borda `--line-strong`, foco com anel vermelho de 2 px; erro junto do campo, com texto que diz o que fazer.
**Ícones:** Tabler Icons no estilo **preenchido** (`IconNomeFilled`); 14 a 16 px em linha de texto, 20 a 24 em navegação. Ícone decorativo com `aria-hidden`; botão só com ícone sempre com `aria-label`.
**Navegação lateral:** item ativo em pílula preta (a marca vermelha fica no logo, no foco e nas ações).

**Acessibilidade (obrigatório):** contraste de texto 4,5:1 e de componente 3:1; foco visível (`outline: 2px solid #FF0000`, offset 2); alvo de toque de 44 px; `aria-live="polite"` em respostas dinâmicas; teclado completo (Esc fecha diálogo, foco volta ao botão que abriu); sem informação só por cor.

---

## 6. Voz e texto (decisões 0007 e 0010)

- **Português do Brasil**, tom direto e calmo, frases curtas. Trate por "você".
- **Nunca travessão (—)** em texto visível ao usuário: use vírgula, ponto e vírgula, dois-pontos, parênteses, "e", ou divida a frase. Hífen simples só para "sem dado" numa célula.
- **Nada de conselho**: descreva ("faltam R$ 1.200 para a reserva"), não prescreva ("você deveria aportar").
- Erro diz **o que houve, por quê e o que fazer**; estado vazio diz o que é, por que está vazio e como começar.
- Botão com **verbo e objeto** ("Salvar meta", "Confirmar", "Desfazer"), nunca "OK" ou "Enviar" solto.
- Confirmações destrutivas dizem a consequência ("Isto apaga 3 lançamentos").
- Valores sempre em `R$ 0,00`; o mesmo número igual em todas as telas.

Exemplos de microcopy:
- Vazio: "Nenhuma pendência neste mês. Quando você registrar uma receita ou despesa a receber, ela aparece aqui."
- Erro: "O assistente está indisponível agora. Nada foi gravado. Tente de novo em instantes."
- Confirmação: "Nada é gravado sem o seu Confirmar."

---

## 7. Tokens em CSS (copiar para um projeto novo)

```css
:root {
  color-scheme: light;
  --font-display: 'Barlow Condensed', 'Barlow', 'Arial Black', ui-sans-serif, sans-serif;
  --font-sans: 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
  --font-mono: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;

  --text-2xs: .6875rem; --text-xs: .75rem; --text-sm: .8125rem; --text-base: .875rem;
  --text-md: 1rem; --text-lg: 1.25rem; --text-xl: 1.75rem; --text-2xl: 2.25rem; --text-hero: 3rem;

  --paper: #ffffff; --surface: #fafafa; --surface-muted: #f4f4f5; --surface-hover: #f4f4f5;
  --line: #e4e4e7; --line-strong: #8a8a93; --hairline: rgba(9,9,11,.08);
  --ink-1: #09090b; --ink-2: #52525b; --ink-3: #71717a; --ink-4: #a1a1aa;

  --slab-accent-bg: #080808; --on-accent-1: #fff; --on-accent-2: rgba(255,255,255,.72); --on-accent-3: rgba(255,255,255,.5);

  --brand: #ff0000; --brand-hover: #cc0000; --brand-wash: #ffecec; --brand-line: #ffc7c7;
  --focus: rgba(255,0,0,.35); --brand-yellow: #ffc700;

  --series-1: #007bff; --series-2: #ff2ea6; --series-3: #1e8e3c; --series-4: #ba2be2;
  --status-good: #1e8e3c; --status-warning: #a66a00; --status-serious: #e8590c; --status-critical: #ff0000;
  --delta-up: #14682a; --delta-down: #cc0000;

  --r-xs: 2px; --r-sm: 4px; --r-md: 6px; --r-lg: 8px; --r-xl: 12px; --r-card: 16px; --r-pill: 9999px;
  --sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-4: 16px; --sp-5: 20px; --sp-6: 24px; --sp-7: 32px; --sp-8: 40px; --sp-9: 56px;

  --shadow-card: 0 1px 2px rgba(17,18,20,.04), 0 8px 24px -16px rgba(17,18,20,.16);
  --shadow-pop: 0 2px 6px rgba(17,18,20,.06), 0 12px 32px -8px rgba(17,18,20,.22);
  --ease-out: cubic-bezier(.22,1,.36,1); --dur-fast: 120ms; --dur-base: 200ms;
}
:root[data-theme='dark'] {
  color-scheme: dark;
  --paper: #080808; --surface: #101010; --surface-muted: #080808; --surface-hover: #161616;
  --line: #222222; --line-strong: #666670; --hairline: rgba(255,255,255,.08);
  --ink-1: #fff; --ink-2: #a1a1aa; --ink-3: #71717a; --ink-4: #52525b;
  --slab-accent-bg: #262626; --series-3: #32d74b;
  --delta-up: #32d74b; --delta-down: #ff0000;
}
```

Fontes: Google Fonts (`Inter`, `Barlow Condensed`) ou os arquivos locais em `src/assets/fonts` (Barlow Regular/SemiBold/Bold/Black e JetBrains Mono Regular).

---

## 8. O que NÃO fazer

- Vermelho em gráfico, fundo grande ou texto corrido (é só chrome da marca).
- Mais de um card escuro de destaque por tela.
- Cores fora das listadas, gradientes decorativos, sombras coloridas.
- Itálico, serifa, fonte decorativa em número.
- Travessão em texto, "OK" solto, conselho financeiro ("você deveria…").
- Status só por cor; gráfico com mais de 4 séries sem agrupar em "Outros".
- Cantos duros em botão (é pílula) ou pílula em card (é 16 px).

## 9. Como pedir algo em outro chat

Cole o "Resumo para colar" e este documento, e diga o que quer. Exemplos:
- "Crie uma landing page da BOB.finance seguindo este design system, em HTML e CSS, com tema claro e card de destaque escuro."
- "Monte 3 slides sobre o resultado do mês no estilo da marca, com um KPI em Barlow Condensed e o gráfico nas 4 cores de série."
- "Revise este componente e diga onde ele foge do design system."
