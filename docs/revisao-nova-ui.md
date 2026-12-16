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

## Fica para depois
- Foto do produto nos desejos (precisa de Edge Function nova e deploy seu).
- Tokens de status mais escuros para os ~900 textos entre 3:1 e 4,5:1 (decisão sua).
- Demais telas do Figma ainda não portadas.
