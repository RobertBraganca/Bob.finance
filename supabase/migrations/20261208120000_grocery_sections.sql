-- Lista de compras: seção do mercado por produto (ajustes de 08/12/2026).
-- Agrupa a lista e alimenta o filtro por seção. Texto com check (e não enum)
-- para uma seção nova ser uma migração de uma linha. A sugestão por nome fica
-- no app (shared/grocery.ts#suggestSection); aqui só o valor escolhido.

alter table grocery_products
  add column if not exists section text not null default 'outros';

alter table grocery_products drop constraint if exists grocery_products_section_check;
alter table grocery_products add constraint grocery_products_section_check
  check (section in ('hortifruti', 'acougue', 'padaria', 'laticinios', 'mercearia', 'bebidas', 'limpeza', 'higiene', 'outros'));
