-- Mercadim Assados — banco protegido (Supabase Auth + permissões por perfil).
-- Rodar TODO este arquivo no SQL Editor. Pode rodar de novo sem duplicar nada.
-- ATENÇÃO: apaga os cadastros antigos (sem login do Supabase). Produtos, pedidos e caixa ficam.
--
-- Existe no máximo UM Administrador: a opção aparece no cadastro do app só enquanto
-- não houver nenhum.

create table if not exists public.users (
  id text primary key,
  codigo text not null,
  role text not null default 'CLIENT' check (role in ('ADMIN', 'USER', 'CLIENT')),
  doc_type text not null default 'CPF',
  documento text not null default '',
  nome text not null,
  razao_social text,
  nome_fantasia text,
  telefone text not null default '',
  email text not null,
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

create table if not exists public.store_config (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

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
create index if not exists orders_cliente_idx on public.orders (cliente_id);

-- Senhas agora ficam só no Supabase Auth.
alter table public.users drop column if exists senha;
delete from public.users where id not in (select id::text from auth.users);

-- Só pode existir um caixa aberto.
update public.cash_registers set aberto = false, fechado_em = coalesce(fechado_em, now())
 where aberto and id <> (select id from public.cash_registers where aberto order by aberto_em desc limit 1);
create unique index if not exists cash_registers_um_aberto on public.cash_registers ((aberto)) where aberto;

create sequence if not exists public.cliente_seq;
create sequence if not exists public.pedido_seq;
create sequence if not exists public.usuario_seq;

-- Códigos gerados pelo Administrador. Cada um vale para UM cadastro, de um tipo.
create table if not exists public.invites (
  code text primary key,
  role text not null check (role in ('USER', 'CLIENT')),
  created_at timestamptz not null default now(),
  used_by text,
  used_at timestamptz
);

-- ---------------- Perfil ----------------
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as
$$ select role from public.users where id = auth.uid()::text $$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce(public.my_role() in ('ADMIN','USER'), false) $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce(public.my_role() = 'ADMIN', false) $$;

-- Só um Administrador.
create unique index if not exists users_um_admin on public.users ((role)) where role = 'ADMIN';

create or replace function public.has_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.users where role = 'ADMIN') $$;

-- ADMIN: só o primeiro. USUÁRIO e CLIENTE: só com código do Administrador.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb); perfil text; cod text;
begin
  perfil := coalesce(m->>'role', 'CLIENT');
  if perfil = 'ADMIN' then
    perform pg_advisory_xact_lock(724001); -- dois cadastros ao mesmo tempo esperam a vez
    if public.has_admin() then raise exception 'Já existe um Administrador.'; end if;
    cod := 'ADM-0001';
  else
    update public.invites set used_by = new.id::text, used_at = now()
     where code = upper(trim(m->>'codigoConvite')) and role = perfil and used_by is null;
    if not found then raise exception 'Código inválido ou já usado.'; end if;
    cod := case when perfil = 'USER' then 'USR-' || lpad(nextval('public.usuario_seq')::text, 4, '0')
                else 'CLI-' || lpad(nextval('public.cliente_seq')::text, 4, '0') end;
  end if;
  insert into public.users (id, codigo, role, doc_type, documento, nome, razao_social, nome_fantasia, telefone, email)
  values (new.id::text, cod, perfil,
    coalesce(m->>'docType', 'CPF'), coalesce(m->>'documento', ''),
    coalesce(nullif(m->>'nome', ''), split_part(new.email, '@', 1)),
    nullif(m->>'razaoSocial', ''), nullif(m->>'nomeFantasia', ''),
    coalesce(m->>'telefone', ''), new.email)
  on conflict (id) do nothing;
  return new;
end $$;

create or replace function public.check_invite(p_code text, p_role text) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.invites
     where code = upper(trim(p_code)) and role = p_role and used_by is null) $$;

create or replace function public.create_invite(p_role text) returns text
language plpgsql security definer set search_path = public as $$
declare c text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
begin
  if not public.is_admin() then raise exception 'Sem permissão.'; end if;
  insert into public.invites (code, role) values (c, p_role);
  return c;
end $$;

create or replace function public.delete_invite(p_code text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Sem permissão.'; end if;
  delete from public.invites where code = p_code and used_by is null;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Perfil de quem já tem login mas ficou sem cadastro.
insert into public.users (id, codigo, nome, email)
select a.id::text, 'CLI-' || lpad(nextval('public.cliente_seq')::text, 4, '0'), split_part(a.email, '@', 1), a.email
  from auth.users a
 where a.email is not null and not exists (select 1 from public.users u where u.id = a.id::text);

create or replace function public.protect_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if; -- SQL Editor
  new.id := old.id; new.codigo := old.codigo; new.email := old.email; new.created_at := old.created_at;
  if new.role is distinct from old.role then
    if not public.is_admin() then raise exception 'Apenas o Administrador muda o tipo de cadastro.'; end if;
    if old.id = auth.uid()::text then raise exception 'Você não pode mudar o seu próprio tipo.'; end if;
  end if;
  return new;
end $$;

drop trigger if exists protect_user on public.users;
create trigger protect_user before update on public.users
  for each row execute function public.protect_user();

create or replace function public.delete_account(p_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Sem permissão.'; end if;
  if p_id = auth.uid()::text then raise exception 'Você não pode excluir o usuário logado.'; end if;
  delete from public.users where id = p_id;
  delete from auth.users where id::text = p_id;
end $$;

-- ---------------- Estoque (uso interno) ----------------
-- O preço e o estoque vêm do banco, nunca do aparelho.
create or replace function public.take_stock(p_itens jsonb, out itens jsonb, out total numeric)
language plpgsql security definer set search_path = public as $$
declare r record; p public.products%rowtype;
begin
  itens := '[]'::jsonb; total := 0;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Pedido sem itens.';
  end if;
  for r in
    select x->>'productId' as pid, round(sum((x->>'quantidade')::numeric), 3) as qtd
      from jsonb_array_elements(p_itens) x group by 1 order by 1
  loop
    select * into p from public.products where id = r.pid for update;
    if not found or not p.ativo then raise exception 'Produto indisponível.'; end if;
    if r.qtd is null or r.qtd <= 0 or (p.unidade = 'UN' and r.qtd <> trunc(r.qtd)) then
      raise exception 'Quantidade inválida para %.', p.nome;
    end if;
    if r.qtd > p.estoque then raise exception 'Estoque insuficiente de %.', p.nome; end if;
    update public.products set estoque = estoque - r.qtd where id = p.id;
    itens := itens || jsonb_build_object('productId', p.id, 'nome', p.nome, 'unidade', p.unidade,
      'precoUnitario', p.preco, 'quantidade', r.qtd,
      'foto', case when p.foto like 'http%' then p.foto end);
    total := total + p.preco * r.qtd;
  end loop;
  total := round(total, 2);
end $$;

create or replace function public.add_sale(p_cash text, p_id text, p_desc text, p_valor numeric, p_forma text)
returns void language sql security definer set search_path = public as $$
  update public.cash_registers set movimentacoes = jsonb_build_array(jsonb_build_object(
    'id', p_id, 'tipo', 'VENDA', 'descricao', p_desc, 'valor', p_valor,
    'formaPagamento', p_forma, 'createdAt', now())) || movimentacoes
  where id = p_cash
$$;

-- ---------------- Pedidos ----------------
create or replace function public.create_order(
  p_id text, p_itens jsonb, p_pagamento text, p_horario text, p_obs text,
  p_precisa_troco boolean, p_troco_para numeric)
returns text language plpgsql security definer set search_path = public as $$
declare me public.users%rowtype; s record; num text; troco boolean;
begin
  select * into me from public.users where id = auth.uid()::text;
  if not found then raise exception 'Faça login novamente.'; end if;
  if p_pagamento not in ('PIX','DINHEIRO','CARTAO_CREDITO') then raise exception 'Forma de pagamento inválida.'; end if;
  select numero into num from public.orders where id = p_id and cliente_id = me.id;
  if found then return num; end if;
  select * into s from public.take_stock(p_itens);
  num := '#' || lpad(nextval('public.pedido_seq')::text, 4, '0');
  troco := p_pagamento = 'DINHEIRO' and coalesce(p_precisa_troco, false);
  insert into public.orders (id, numero, cliente_id, cliente_nome, cliente_telefone, itens, total,
    forma_pagamento, status, horario_retirada, observacoes, precisa_troco, troco_para,
    valor_troco_calculado, notificacao_cliente_lida, notificacao_staff_lida, origem)
  values (p_id, num, me.id, me.nome, me.telefone, s.itens, s.total, p_pagamento,
    case when p_pagamento = 'PIX' then 'AGUARDANDO_COMPROVANTE_PIX' else 'EM_SEPARACAO' end,
    left(coalesce(nullif(p_horario, ''), 'Imediato'), 100), left(coalesce(p_obs, ''), 500), troco,
    case when troco then p_troco_para end,
    case when troco and p_troco_para > s.total then round(p_troco_para - s.total, 2) end,
    true, p_pagamento = 'PIX', 'APP');
  return num;
end $$;

create or replace function public.create_counter_sale(p_id text, p_itens jsonb, p_pagamento text)
returns text language plpgsql security definer set search_path = public as $$
declare c public.cash_registers%rowtype; s record; num text;
begin
  if not public.is_staff() then raise exception 'Sem permissão.'; end if;
  if p_pagamento not in ('PIX','DINHEIRO','CARTAO_CREDITO') then raise exception 'Forma de pagamento inválida.'; end if;
  select * into c from public.cash_registers where aberto for update;
  if not found then raise exception 'O caixa está fechado.'; end if;
  select numero into num from public.orders where id = p_id;
  if found then return num; end if;
  select * into s from public.take_stock(p_itens);
  num := '#B-' || lpad(nextval('public.pedido_seq')::text, 4, '0');
  insert into public.orders (id, numero, cliente_id, cliente_nome, cliente_telefone, itens, total,
    forma_pagamento, status, horario_retirada, observacoes, notificacao_cliente_lida, notificacao_staff_lida, origem)
  values (p_id, num, 'balcao', 'Venda no Balcão', '-', s.itens, s.total, p_pagamento, 'FINALIZADO',
    'Balcão', 'Venda presencial', true, true, 'BALCAO');
  perform public.add_sale(c.id, 'mov-' || p_id, 'Venda Balcão ' || num, s.total, p_pagamento);
  return num;
end $$;

create or replace function public.attach_receipt(p_order_id text, p_data text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_data is null or p_data not like 'data:image/%' or length(p_data) > 1500000 then
    raise exception 'Imagem inválida ou muito grande.';
  end if;
  update public.orders set comprovante_pix = p_data, notificacao_staff_lida = false, updated_at = now()
   where id = p_order_id and cliente_id = auth.uid()::text and status = 'AGUARDANDO_COMPROVANTE_PIX';
  if not found then raise exception 'Pedido não encontrado.'; end if;
end $$;

create or replace function public.set_order_status(p_order_id text, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare o public.orders%rowtype; c public.cash_registers%rowtype; it jsonb;
begin
  if not public.is_staff() then raise exception 'Sem permissão.'; end if;
  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if o.status = p_status then return; end if;
  if not ((o.status = 'AGUARDANDO_COMPROVANTE_PIX' and p_status in ('EM_SEPARACAO','CANCELADO'))
       or (o.status = 'EM_SEPARACAO' and p_status in ('PRONTO_RETIRADA','CANCELADO'))
       or (o.status = 'PRONTO_RETIRADA' and p_status in ('FINALIZADO','CANCELADO'))) then
    raise exception 'Este pedido já mudou. Atualize a tela.';
  end if;
  if p_status = 'FINALIZADO' and o.origem = 'APP' then
    select * into c from public.cash_registers where aberto for update;
    if not found then raise exception 'Abra o caixa antes de finalizar o pedido.'; end if;
    perform public.add_sale(c.id, 'mov-' || o.id, 'Pedido App ' || o.numero, o.total, o.forma_pagamento);
  end if;
  if p_status = 'CANCELADO' then
    for it in select * from jsonb_array_elements(o.itens) loop
      update public.products set estoque = estoque + (it->>'quantidade')::numeric where id = it->>'productId';
    end loop;
  end if;
  update public.orders set status = p_status, notificacao_staff_lida = true,
    notificacao_cliente_lida = case when p_status = 'PRONTO_RETIRADA' then false else notificacao_cliente_lida end,
    updated_at = now() where id = o.id;
end $$;

create or replace function public.set_order_change(p_order_id text, p_valor numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Sem permissão.'; end if;
  if p_valor is null or p_valor < 0 then raise exception 'Valor inválido.'; end if;
  update public.orders set valor_troco_calculado = round(p_valor, 2), notificacao_cliente_lida = false,
    updated_at = now() where id = p_order_id;
end $$;

create or replace function public.mark_read() returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.is_staff() then
    update public.orders set notificacao_staff_lida = true where not notificacao_staff_lida;
  else
    update public.orders set notificacao_cliente_lida = true
     where cliente_id = auth.uid()::text and not notificacao_cliente_lida;
  end if;
end $$;

-- ---------------- Caixa ----------------
create or replace function public.open_cash(p_valor numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Sem permissão.'; end if;
  if p_valor is null or p_valor < 0 then raise exception 'Valor inválido.'; end if;
  if exists (select 1 from public.cash_registers where aberto) then raise exception 'O caixa já está aberto.'; end if;
  insert into public.cash_registers (id, operador_nome, valor_inicial)
  select 'cx-' || gen_random_uuid(), nome, p_valor from public.users where id = auth.uid()::text;
end $$;

create or replace function public.cash_move(p_tipo text, p_valor numeric, p_desc text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Sem permissão.'; end if;
  if p_tipo not in ('SANGRIA','SUPRIMENTO') or p_valor is null or p_valor <= 0 then raise exception 'Valor inválido.'; end if;
  update public.cash_registers set movimentacoes = jsonb_build_array(jsonb_build_object(
    'id', 'mov-' || gen_random_uuid(), 'tipo', p_tipo, 'descricao', left(p_desc, 200),
    'valor', p_valor, 'createdAt', now())) || movimentacoes
  where aberto;
  if not found then raise exception 'O caixa está fechado.'; end if;
end $$;

create or replace function public.close_cash() returns void
language plpgsql security definer set search_path = public as $$
declare c public.cash_registers%rowtype; pix numeric; din numeric; car numeric; san numeric; sup numeric;
begin
  if not public.is_staff() then raise exception 'Sem permissão.'; end if;
  select * into c from public.cash_registers where aberto for update;
  if not found then raise exception 'O caixa já está fechado.'; end if;
  select coalesce(sum(v) filter (where t='VENDA' and f='PIX'),0),
         coalesce(sum(v) filter (where t='VENDA' and f='DINHEIRO'),0),
         coalesce(sum(v) filter (where t='VENDA' and f='CARTAO_CREDITO'),0),
         coalesce(sum(v) filter (where t='SANGRIA'),0),
         coalesce(sum(v) filter (where t='SUPRIMENTO'),0)
    into pix, din, car, san, sup
    from (select m->>'tipo' t, m->>'formaPagamento' f, (m->>'valor')::numeric v
            from jsonb_array_elements(c.movimentacoes) m) x;
  update public.cash_registers set aberto = false, fechado_em = now(), total_pix = pix,
    total_dinheiro = din, total_cartao = car, total_sangrias = san, total_suprimentos = sup,
    saldo_final_esperado = c.valor_inicial + din + sup - san
  where id = c.id;
end $$;

-- ---------------- Permissões ----------------
alter table public.users enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.store_config enable row level security;
alter table public.cash_registers enable row level security;
alter table public.invites enable row level security;

-- Remove qualquer regra antiga (inclusive o "Acesso total").
do $$ declare p record; begin
  for p in select policyname, tablename from pg_policies where schemaname = 'public'
    and tablename in ('users','products','orders','store_config','cash_registers','invites') loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

create policy users_ver on public.users for select to authenticated
  using (id = auth.uid()::text or public.is_staff());
create policy users_editar on public.users for update to authenticated
  using (id = auth.uid()::text or public.is_admin())
  with check (id = auth.uid()::text or public.is_admin());
create policy produtos_ver on public.products for select to authenticated using (true);
create policy produtos_admin on public.products for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy pedidos_ver on public.orders for select to authenticated
  using (cliente_id = auth.uid()::text or public.is_staff());
create policy config_ver on public.store_config for select to authenticated using (true);
create policy config_admin on public.store_config for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy caixa_ver on public.cash_registers for select to authenticated using (public.is_staff());

create policy convites_admin on public.invites for select to authenticated using (public.is_admin());

revoke all on public.invites from anon, authenticated;
grant select on public.invites to authenticated;
revoke all on public.users, public.products, public.orders, public.store_config, public.cash_registers
  from anon, authenticated;
grant usage on schema public to anon, authenticated;
grant select, update on public.users to authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select on public.orders to authenticated;
grant select, insert, update on public.store_config to authenticated;
grant select on public.cash_registers to authenticated;

revoke execute on function
  public.my_role(), public.is_staff(), public.is_admin(), public.handle_new_user(), public.protect_user(),
  public.delete_account(text), public.take_stock(jsonb), public.add_sale(text,text,text,numeric,text),
  public.create_order(text,jsonb,text,text,text,boolean,numeric), public.create_counter_sale(text,jsonb,text),
  public.attach_receipt(text,text), public.set_order_status(text,text), public.set_order_change(text,numeric),
  public.mark_read(), public.open_cash(numeric), public.cash_move(text,numeric,text), public.close_cash()
  from public, anon, authenticated;
revoke execute on function public.has_admin() from public;
grant execute on function public.has_admin() to anon, authenticated;
grant execute on function
  public.my_role(), public.is_staff(), public.is_admin(), public.delete_account(text),
  public.create_order(text,jsonb,text,text,text,boolean,numeric), public.create_counter_sale(text,jsonb,text),
  public.attach_receipt(text,text), public.set_order_status(text,text), public.set_order_change(text,numeric),
  public.mark_read(), public.open_cash(numeric), public.cash_move(text,numeric,text), public.close_cash()
  to authenticated;

revoke execute on function public.check_invite(text,text), public.create_invite(text), public.delete_invite(text)
  from public, anon, authenticated;
grant execute on function public.check_invite(text,text) to anon, authenticated;
grant execute on function public.create_invite(text), public.delete_invite(text) to authenticated;

notify pgrst, 'reload schema';
