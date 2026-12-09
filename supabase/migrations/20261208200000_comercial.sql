-- Comercial, fase 1 (docs/specs/comercial/spec.md).
--
-- Só acrescenta: tabelas novas e colunas que o app publicado ignora. Os dados
-- atuais (cotações, orçamentos, contatos) vão para negócios e pessoas por
-- scripts/comercial/migrate-deals.ts, rodado à parte e com confirmação.
-- Estágio, tipo, origem e tipo de toque em texto com check, como wishlist.

-- Negócio: a oportunidade desde o primeiro contato. Cotações e orçamentos
-- viram documentos dele (deal_id). Ganho e Perdido são desfechos; pausado é selo.
create table if not exists deals (
  id bigint generated always as identity primary key,
  title text not null check (length(btrim(title)) > 0),
  client_id bigint references clients (id) on delete set null,
  stage text not null default 'contact'
    check (stage in ('contact', 'meeting', 'proposal_sent', 'negotiation', 'won', 'lost')),
  paused boolean not null default false,
  kind text not null default 'one_off' check (kind in ('one_off', 'recurring')),
  -- nulo = ainda sem valor (um dos alertas)
  value_cents bigint check (value_cents >= 0),
  lost_reason text,
  origin text check (origin in ('referral', 'instagram', 'website', 'outbound', 'past_client', 'other')),
  origin_note text,
  -- "o que foi combinado": prazo, forma de pagamento, observações
  agreed_note text,
  next_step text,
  next_step_on text check (next_step_on ~ '^\d{4}-\d{2}-\d{2}$'),
  -- contrato do negócio recorrente
  contract_start text check (contract_start ~ '^\d{4}-\d{2}-\d{2}$'),
  -- nulo = sem prazo
  contract_months integer check (contract_months > 0),
  auto_renew boolean not null default false,
  adjustment_note text,
  opened_on text not null default to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')
    check (opened_on ~ '^\d{4}-\d{2}-\d{2}$'),
  closed_on text check (closed_on ~ '^\d{4}-\d{2}-\d{2}$'),
  created_at text not null default now_iso(),
  updated_at text not null default now_iso(),
  check (stage <> 'lost' or length(btrim(coalesce(lost_reason, ''))) > 0),
  check ((stage in ('won', 'lost')) = (closed_on is not null))
);
create index if not exists deals_stage_idx on deals (stage, paused);
create index if not exists deals_client_idx on deals (client_id);

drop trigger if exists deals_set_updated_at on deals;
create trigger deals_set_updated_at before update on deals
  for each row execute function set_updated_at();

-- Cada mudança de estágio ou de pausa. Base dos dias no estágio e do ciclo.
create table if not exists deal_stage_history (
  id bigint generated always as identity primary key,
  deal_id bigint not null references deals (id) on delete cascade,
  -- nulo na primeira linha (o negócio nasceu)
  from_stage text,
  to_stage text not null,
  paused boolean not null default false,
  changed_at text not null default now_iso()
);
create index if not exists deal_stage_history_deal_idx on deal_stage_history (deal_id, changed_at);

-- Pessoas (substituem client_contacts, que fica no banco sem uso).
create table if not exists people (
  id bigint generated always as identity primary key,
  client_id bigint references clients (id) on delete set null,
  name text not null check (length(btrim(name)) > 0),
  role text,
  email text,
  phone text,
  is_primary boolean not null default false,
  -- decisor, financeiro, operacional...
  role_in_deals text,
  notes text,
  created_at text not null default now_iso(),
  updated_at text not null default now_iso()
);
create index if not exists people_client_idx on people (client_id);

drop trigger if exists people_set_updated_at on people;
create trigger people_set_updated_at before update on people
  for each row execute function set_updated_at();

-- Trilha manual: ligação, reunião, WhatsApp, e-mail, nota. Os eventos
-- automáticos (estágio, documentos, receitas) são montados na leitura.
create table if not exists touches (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('call', 'meeting', 'whatsapp', 'email', 'note')),
  happened_on text not null check (happened_on ~ '^\d{4}-\d{2}-\d{2}$'),
  text text,
  client_id bigint references clients (id) on delete cascade,
  person_id bigint references people (id) on delete cascade,
  deal_id bigint references deals (id) on delete cascade,
  created_at text not null default now_iso(),
  updated_at text not null default now_iso(),
  check (client_id is not null or person_id is not null or deal_id is not null)
);
create index if not exists touches_client_idx on touches (client_id, happened_on);
create index if not exists touches_person_idx on touches (person_id, happened_on);
create index if not exists touches_deal_idx on touches (deal_id, happened_on);

drop trigger if exists touches_set_updated_at on touches;
create trigger touches_set_updated_at before update on touches
  for each row execute function set_updated_at();

-- Colunas novas nas tabelas que já existem.
alter table clients add column if not exists lifecycle_manual text not null default 'lead'
  check (lifecycle_manual in ('lead', 'qualified'));
alter table service_proposals add column if not exists deal_id bigint references deals (id) on delete set null;
alter table project_quotes add column if not exists deal_id bigint references deals (id) on delete set null;
alter table cash_flow_forecasts add column if not exists source_deal_id bigint references deals (id) on delete set null;
alter table transactions add column if not exists source_deal_id bigint references deals (id) on delete set null;

create index if not exists service_proposals_deal_idx on service_proposals (deal_id);
create index if not exists project_quotes_deal_idx on project_quotes (deal_id);
create index if not exists cash_flow_forecasts_source_deal_idx on cash_flow_forecasts (source_deal_id);
create index if not exists transactions_source_deal_idx on transactions (source_deal_id);

-- Só as funções (service_role) acessam; sem policy para anon/authenticated.
alter table deals enable row level security;
alter table deal_stage_history enable row level security;
alter table people enable row level security;
alter table touches enable row level security;

select attach_data_version('deals');
select attach_data_version('deal_stage_history');
select attach_data_version('people');
select attach_data_version('touches');
