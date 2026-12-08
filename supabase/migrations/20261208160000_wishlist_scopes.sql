-- Lista de desejos: mais três destinatários além de pessoal e casa (08/12/2026):
-- pets (os gatos), bebê (a filha) e rafa (compras para a noiva).

alter table wishlist_items drop constraint if exists wishlist_items_scope_check;
alter table wishlist_items add constraint wishlist_items_scope_check
  check (scope in ('pessoal', 'casa', 'pets', 'bebe', 'rafa'));
