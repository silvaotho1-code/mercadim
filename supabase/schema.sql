-- Mercadim Assados — Supabase (rodar no SQL Editor do Supabase, projeto novo).
-- Cria as tabelas. Pode rodar de novo sem duplicar nada.
-- Depois: copiar a URL do projeto e a chave anon (Publishable) para o Cloudflare
-- como VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY. Nunca usar a chave Secret/service_role no app.

create table if not exists public.users (
  id text primary key,
  codigo text not null,
  role text not null check (role in ('ADMIN', 'USER', 'CLIENT')),
  doc_type text not null default 'CPF',
  documento text not null default '',
  nome text not null,
  razao_social text,
  nome_fantasia text,
  telefone text not null default '',
  email text not null,
  senha text not null,
  foto text,
  biometria_ativa boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id text primary key,
  codigo text not null,
  nome text not null,
  descricao text not null default '',
  categoria text not null,
  unidade text not null check (unidade in ('UN', 'KG')),
  preco numeric not null default 0,
  estoque numeric not null default 0,
  estoque_minimo numeric not null default 0,
  ativo boolean not null default true,
  foto text,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id text primary key,
  numero text not null,
  cliente_id text not null,
  cliente_nome text not null,
  cliente_telefone text not null default '',
  itens jsonb not null default '[]'::jsonb,
  total numeric not null default 0,
  forma_pagamento text not null,
  status text not null,
  horario_retirada text not null default '',
  observacoes text not null default '',
  comprovante_pix text,
  precisa_troco boolean not null default false,
  troco_para numeric,
  valor_troco_calculado numeric,
  notificacao_cliente_lida boolean not null default false,
  notificacao_staff_lida boolean not null default false,
  origem text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Config da loja: uma só linha (id = 'main'), o objeto inteiro em JSON.
create table if not exists public.store_config (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

-- Caixas: o caixa aberto e o histórico ficam na mesma tabela.
-- Aberto = aberto true. Fechado = aberto false, com fechado_em e os totais.
create table if not exists public.cash_registers (
  id text primary key,
  aberto boolean not null default true,
  operador_nome text not null,
  valor_inicial numeric not null default 0,
  aberto_em timestamptz not null default now(),
  fechado_em timestamptz,
  movimentacoes jsonb not null default '[]'::jsonb,
  total_pix numeric,
  total_dinheiro numeric,
  total_cartao numeric,
  total_sangrias numeric,
  total_suprimentos numeric,
  saldo_final_esperado numeric
);

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists cash_registers_aberto_idx on public.cash_registers (aberto);

-- RLS permissivo (demonstração, mesmo padrão dos outros apps) + GRANTs.
-- O GRANT evita o erro 401 "permission denied" que já aconteceu no MasterClean.
alter table public.users enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.store_config enable row level security;
alter table public.cash_registers enable row level security;

drop policy if exists "Acesso total (demo)" on public.users;
drop policy if exists "Acesso total (demo)" on public.products;
drop policy if exists "Acesso total (demo)" on public.orders;
drop policy if exists "Acesso total (demo)" on public.store_config;
drop policy if exists "Acesso total (demo)" on public.cash_registers;

create policy "Acesso total (demo)" on public.users for all using (true) with check (true);
create policy "Acesso total (demo)" on public.products for all using (true) with check (true);
create policy "Acesso total (demo)" on public.orders for all using (true) with check (true);
create policy "Acesso total (demo)" on public.store_config for all using (true) with check (true);
create policy "Acesso total (demo)" on public.cash_registers for all using (true) with check (true);

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.users to anon, authenticated;
grant select, insert, update, delete on public.products to anon, authenticated;
grant select, insert, update, delete on public.orders to anon, authenticated;
grant select, insert, update, delete on public.store_config to anon, authenticated;
grant select, insert, update, delete on public.cash_registers to anon, authenticated;
