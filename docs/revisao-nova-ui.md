# Revisão da nova UI (branch `feat/nova-ui-redesign`)

Implementação do redesign do Figma em 5 blocos, cada um num commit local. Nada foi enviado ao GitHub.
Verificação final (16/12/2026): `npm run typecheck` ok, `npm run build` ok, `npm run test:wishlist` 29/29, `npm run test:comercial` 51/51 (bloco 4).

Como revisar: `git log --oneline main..feat/nova-ui-redesign` e `npm.cmd run dev`.

## Bloco 1 · Fundações (62ee320)
- Tokens: `--r-modal`, `--shadow-modal`, `--placeholder` (contraste ≥ 4,5:1).
- Componentes novos em `src/components/ui/`: `Money`, `Pill`, `ListRow`, `ActionMenu` ("⋯"), `OfflineBar` (barra global de conexão).
- `Segmented` com teclado; `Modal` com subtítulo, primário e "Excluir" à esquerda com confirmação.
- Revisar: raio, sombra e animação novos valem para todos os 64 modais do app. O texto do `Pill` usa um tom escuro da cor do status (a cor cheia não passava em contraste).

## Bloco 2 · Padrão de edição (7cc787d)
- Desejos, Contas e Cartões: a linha inteira abre a edição; "⋯" com Editar, ações do item e Excluir.
- Patrimônio › Imobilizado: "Editar" sob o valor, meta "data · %".
- Mobile: linhas com "›"; modais com ação primária em tela cheia (Cancelar e Salvar no topo).
- Fora: Metas continuam como seletor (ganharam "⋯"); Imobilizado sem Excluir (não há API); no mobile o "⋯" sai da linha, então "Abrir o link" do desejo só existe no modal.

## Bloco 3 · Desejos "Por mês" (a85bfb3)
- Nova visão padrão com `Segmented` "Por mês | Lista" (guarda a escolha). Card escuro do mês, lojas pelo link, sugestões calculadas, plano por mês em barras e seções por mês.
- Extras: seção "Sem data"; sugestão de loja termina com "Compare o preço antes de fechar." (texto novo, revisar).
- Fora: remarcação em massa (só leva ao mês ou abre o primeiro atrasado).

## Bloco 4 · Comercial (981d227)
- "Base" → "Clientes" nos rótulos visíveis (rotas e chaves iguais).
- Editar orçamento em modal de 720 px (lápis do detalhe e "⋯" das listas, com Duplicar e Excluir). Criação e link `/editar` seguem na página.
- Não testado: salvar e excluir pelo modal de ponta a ponta.
- Fora: "Salvar rascunho / Salvar e enviar" e −/+ de quantidade do Figma. Título do orçamento no painel estreito: corrigido (valor desce para a segunda linha).

## Bloco 5 · Correções visuais (fc7e365)
- Cards escuros do Diário e Patrimônio com `Money` e rótulos legíveis.
- Open Finance no celular: fila de revisão, contas e cartões em lista, pill "hoje, HH:MM", modal de detalhes com Sincronizar e Desconectar.
- Cinza claro em dados: só 1 caso real (Categorias), corrigido.
- Nome do lote na fila do celular: corrigido (conta no título, período na meta). Pendente: card Composição do Patrimônio encavala em desktop estreito (já existia).

## Telas no layout do Figma (etapas 1 a 8 e 12)
- **Visão geral** (db4698d, ajustes até 7da7e0e): herói com resultado, card escuro do Assistente; mostra Ritmo, Gasto por dia e Para onde foi, o resto em "Exibir mais". Em aberto: completar a 2ª linha com Sobrou e Cartões; manter ou tirar "Fluxo até o fim do mês".
- **Acompanhar** (927c45d, c3a64cd, 0f7c685): Patrimônio, Minha empresa, Diário. Revisar: semanas do Diário somam mais que o total do card (série por dia inclui TAGs fora do Orçamento; aviso no card).
- **Lançamentos e Importar** (7e1f4ab, 3c00c84): linha abre edição, "⋯" sempre visível, lista por dia no celular; revisão de lote no Modal.
- **Planejar** (1b6c29c, 8aecfcb): Orçamento com alerta de estouro e tabela de grupos; Compras em pílulas. Não testado no navegador: Lista e No mercado com compra em andamento.
- **Investir e dívidas** (155ee05, a71a1ea, db09420): Saúde, Endividamento, Investimentos.
- **Conta** (ba4e7ed, f7c0b93, d23adb9, 5b0634e, dcdc185): Perfil, Contas e bancos, Cartões, Contador, TAGs e regras. `test:accountant` tem 1 falha que já existe no `main` (chave `invoices`).
- **Comercial** (83f929e, 4431b73): Painel, Negócios, Clientes, Serviços, Parceiros, Parâmetros. Não conferido: cards de negócio aberto (banco local vazio).
- **Estados** (53bd42a): EmptyState, LoadError, skeletons, toast e barra offline no visual do Figma; primeiro acesso; aviso de Open Finance parado; 22 erros soltos padronizados.

Verificação final (16/12/2026): typecheck ok, build ok, test:wishlist 29/29, test:grocery 75/75, test:comercial 51/51.

## Fica para depois
- Foto do produto nos desejos (precisa de Edge Function nova e deploy seu).
- Tokens de status mais escuros para os ~900 textos entre 3:1 e 4,5:1 (decisão sua).
- Abas secundárias que só ganharam o topo novo (TAGs: Visão por gasto, Regras, Aprendizado) e fichas do Comercial sem frame próprio.
