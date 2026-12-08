-- Lista de desejos em Compras (docs/specs/lista-de-desejos).
--
-- Compras planejadas, pessoais ou para a casa, com preço estimado e mês-alvo.
-- Como a compra de mercado, o desejo nunca cria lançamento: ao comprar, grava
-- o valor pago e pode apontar para o lançamento real por transaction_id.
-- Escopo, prioridade e status em texto com check (uma opção nova é uma linha).

create table if not exists wishlist_items (
  id bigint generated always as identity primary key,
  name text not null check (length(btrim(name)) > 0),
  scope text not null default 'pessoal' check (scope in ('pessoal', 'casa')),
  priority text not null default 'media' check (priority in ('alta', 'media', 'baixa')),
  estimated_cents bigint check (estimated_cents >= 0),
  -- mês em que se quer comprar (YYYY-MM)
  target_month text check (target_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  url text,
  notes text,
  status text not null default 'wanted' check (status in ('wanted', 'bought')),
  bought_on text check (bought_on ~ '^\d{4}-\d{2}-\d{2}$'),
  paid_cents bigint check (paid_cents >= 0),
  transaction_id bigint unique references transactions (id) on delete set null,
  created_at text not null default now_iso(),
  updated_at text not null default now_iso(),
  check (status <> 'bought' or (bought_on is not null and paid_cents is not null))
);
create index if not exists wishlist_items_status_idx on wishlist_items (status, target_month);

drop trigger if exists wishlist_items_set_updated_at on wishlist_items;
create trigger wishlist_items_set_updated_at before update on wishlist_items
  for each row execute function set_updated_at();

-- Só as funções (service_role) acessam; sem policy para anon/authenticated.
alter table wishlist_items enable row level security;

select attach_data_version('wishlist_items');
