-- Cardápio, promoções e pedidos.
-- Visitante: lê a loja e os sabores disponíveis, confere cupom e cria pedido pelas funções.
-- Administrador (privado.admins): lê e altera tudo.

alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;
alter default privileges for role postgres revoke execute on functions from public;

create schema privado;
grant usage on schema privado to anon, authenticated;

create table privado.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table privado.admins enable row level security;

create function privado.eh_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from privado.admins where user_id = (select auth.uid())) $$;
grant execute on function privado.eh_admin() to authenticated;

create table public.loja (
  id smallint primary key default 1 check (id = 1),
  whatsapp text not null check (whatsapp ~ '^55\d{10,11}$'),
  hora_limite smallint not null check (hora_limite between 0 and 24),
  hora_entrega text not null,
  retirada text not null,
  massa text not null,
  farofa text not null,
  gratis_ate smallint not null check (gratis_ate >= 0),
  minimo numeric(8,2) not null check (minimo >= 0),
  por_km numeric(8,2) not null check (por_km >= 0),
  max_km smallint not null check (max_km >= gratis_ate),
  aviso text not null default '' check (length(aviso) <= 200),
  aviso_de date,
  aviso_ate date,
  desconto_a_partir smallint check (desconto_a_partir >= 2),
  desconto_percentual smallint check (desconto_percentual between 1 and 90),
  check ((desconto_a_partir is null) = (desconto_percentual is null))
);

create table public.sabores (
  id bigint generated always as identity primary key,
  nome text not null unique check (length(nome) between 1 and 80),
  em_alemao text not null default '',
  preco numeric(8,2) not null check (preco > 0),
  ordem integer not null default 0,
  descricao text not null default '' check (length(descricao) <= 500),
  recheio text not null default '',
  cobertura text not null default '',
  alergicos text not null default '',
  pode_conter text not null default '',
  kcal smallint check (kcal > 0),
  novo boolean not null default false,
  salgada boolean not null default false,
  disponivel boolean not null default true,
  fatia text not null default 'farofa' check (fatia in ('simples', 'nata', 'chocolate', 'farofa', 'california')),
  foto text check (foto ~ '^[a-z0-9-]+\.(webp|jpg)$'),
  promo_preco numeric(8,2) check (promo_preco > 0 and promo_preco < preco),
  promo_de date,
  promo_ate date,
  check (promo_ate >= promo_de)
);

create table public.cupons (
  id bigint generated always as identity primary key,
  codigo text not null unique check (codigo ~ '^[A-Z0-9]{3,20}$'),
  percentual smallint not null check (percentual between 1 and 90),
  valido_ate date,
  ativo boolean not null default true
);

create table public.pedidos (
  id bigint generated always as identity primary key,
  chave uuid not null unique,
  criado_em timestamptz not null default now(),
  situacao text not null default 'novo' check (situacao in ('novo', 'confirmado', 'entregue', 'cancelado')),
  data date not null,
  nome text not null,
  modo text not null check (modo in ('entrega', 'retirada')),
  bairro text not null default '',
  rua text not null default '',
  numero text not null default '',
  complemento text not null default '',
  km numeric(5,1),
  pagamento text not null check (pagamento in ('Pix', 'Cartão', 'Dinheiro')),
  troco text not null default '',
  obs text not null default '',
  itens jsonb not null,
  subtotal numeric(10,2) not null,
  desconto numeric(10,2) not null default 0,
  motivo_desconto text not null default '',
  taxa numeric(8,2),
  total numeric(10,2) not null,
  total_visto numeric(10,2)
);
create index pedidos_data_idx on public.pedidos (data);
create index pedidos_criado_em_idx on public.pedidos (criado_em);

alter table public.loja enable row level security;
alter table public.sabores enable row level security;
alter table public.cupons enable row level security;
alter table public.pedidos enable row level security;

grant select on public.loja, public.sabores to anon;
grant select, update on public.loja to authenticated;
grant select, insert, update, delete on public.sabores, public.cupons to authenticated;
grant select, delete on public.pedidos to authenticated;
grant update (situacao) on public.pedidos to authenticated;

create policy "visitante lê a loja" on public.loja for select to anon using (true);
create policy "admin lê a loja" on public.loja for select to authenticated using ((select privado.eh_admin()));
create policy "admin altera a loja" on public.loja for update to authenticated
  using ((select privado.eh_admin())) with check ((select privado.eh_admin()));
create policy "visitante lê sabores disponíveis" on public.sabores for select to anon using (disponivel);
create policy "admin cuida dos sabores" on public.sabores for all to authenticated
  using ((select privado.eh_admin())) with check ((select privado.eh_admin()));
create policy "admin cuida dos cupons" on public.cupons for all to authenticated
  using ((select privado.eh_admin())) with check ((select privado.eh_admin()));
create policy "admin lê pedidos" on public.pedidos for select to authenticated using ((select privado.eh_admin()));
create policy "admin muda a situação" on public.pedidos for update to authenticated
  using ((select privado.eh_admin())) with check ((select privado.eh_admin()));
create policy "admin apaga pedidos" on public.pedidos for delete to authenticated using ((select privado.eh_admin()));

create function privado.hoje() returns date
language sql stable set search_path = ''
as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

-- Percentual do cupom, ou null se não valer.
create function privado.percentual_do_cupom(p_codigo text) returns smallint
language sql stable security definer set search_path = ''
as $$
  select percentual from public.cupons
  where codigo = upper(btrim(p_codigo)) and ativo and (valido_ate is null or valido_ate >= privado.hoje())
$$;
grant execute on function privado.percentual_do_cupom(text) to anon, authenticated;

create function public.conferir_cupom(codigo text) returns smallint
language sql stable security invoker set search_path = ''
as $$ select privado.percentual_do_cupom(codigo) $$;
grant execute on function public.conferir_cupom(text) to anon, authenticated;

-- Aberta a visitantes de propósito: é o único caminho para gravar um pedido. Preço, desconto e taxa saem do banco.
create function privado.criar_pedido(p jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_hoje date := privado.hoje();
  v_loja public.loja;
  v_itens jsonb;
  v_quantos integer;
  v_cucas integer;
  v_subtotal numeric;
  v_pct_cupom smallint := privado.percentual_do_cupom(p->>'cupom');
  v_pct smallint := 0;
  v_motivo text := '';
  v_desconto numeric;
  v_km numeric := (p->>'km')::numeric;
  v_taxa numeric := 0;
  v_entrega boolean := p->>'modo' = 'entrega';
  v_data date := (p->>'data')::date;
begin
  -- shortcut: limite geral, não por pessoa; trocar por limite por IP se alguém abusar
  if (select count(*) from public.pedidos where criado_em > now() - interval '1 hour') >= 60 then
    raise exception 'Muitos pedidos na última hora';
  end if;
  if jsonb_typeof(p->'itens') is distinct from 'array' or jsonb_array_length(p->'itens') not between 1 and 50 then
    raise exception 'Pedido sem itens';
  end if;
  if coalesce(btrim(p->>'nome'), '') = '' then raise exception 'Falta o nome'; end if;
  if v_data is null or v_data not between v_hoje and v_hoje + 366 then raise exception 'Data inválida'; end if;

  select * into strict v_loja from public.loja;

  select jsonb_agg(jsonb_build_object('nome', s.nome, 'qtd', i.qtd, 'preco', s.valor) order by s.preco, s.ordem, s.id),
         count(*), sum(i.qtd), sum(i.qtd * s.valor)
    into v_itens, v_quantos, v_cucas, v_subtotal
  from jsonb_to_recordset(p->'itens') as i (id bigint, qtd integer)
  join lateral (
    select *, case when promo_preco is not null and v_hoje between coalesce(promo_de, v_hoje) and coalesce(promo_ate, v_hoje)
                   then promo_preco else preco end as valor
    from public.sabores where id = i.id and disponivel
  ) s on true
  where i.qtd between 1 and 20;
  if v_quantos <> jsonb_array_length(p->'itens') then raise exception 'Item inválido ou em falta'; end if;

  -- Vale o maior desconto; eles não se somam.
  if v_cucas >= v_loja.desconto_a_partir then
    v_pct := v_loja.desconto_percentual;
    v_motivo := 'Quantidade';
  end if;
  if v_pct_cupom > v_pct then
    v_pct := v_pct_cupom;
    v_motivo := 'Cupom ' || upper(btrim(p->>'cupom'));
  end if;
  v_desconto := round(v_subtotal * v_pct / 100, 2);

  if v_entrega then
    v_taxa := case
      when v_km is null or v_km < 0 or v_km > v_loja.max_km then null
      when v_km <= v_loja.gratis_ate then 0
      else v_loja.minimo + v_loja.por_km * (ceil(v_km) - v_loja.gratis_ate - 1) end;
  end if;

  insert into public.pedidos (chave, data, nome, modo, bairro, rua, numero, complemento, km, pagamento, troco, obs,
    itens, subtotal, desconto, motivo_desconto, taxa, total, total_visto)
  values (
    (p->>'chave')::uuid, v_data, left(btrim(p->>'nome'), 60), p->>'modo',
    case when v_entrega then left(coalesce(p->>'bairro', ''), 60) else '' end,
    case when v_entrega then left(coalesce(p->>'rua', ''), 80) else '' end,
    case when v_entrega then left(coalesce(p->>'numero', ''), 10) else '' end,
    case when v_entrega then left(coalesce(p->>'complemento', ''), 80) else '' end,
    case when v_entrega and v_km between 0 and 999 then v_km end,
    p->>'pagamento', left(coalesce(p->>'troco', ''), 20), left(coalesce(p->>'obs', ''), 300),
    v_itens, v_subtotal, v_desconto, v_motivo, v_taxa, v_subtotal - v_desconto + coalesce(v_taxa, 0),
    (p->>'total')::numeric(10,2)
  )
  -- Cliente que corrige e envia de novo atualiza o mesmo pedido, enquanto ele ainda é novo.
  on conflict (chave) do update set
    data = excluded.data, nome = excluded.nome, modo = excluded.modo, bairro = excluded.bairro, rua = excluded.rua,
    numero = excluded.numero, complemento = excluded.complemento, km = excluded.km, pagamento = excluded.pagamento,
    troco = excluded.troco, obs = excluded.obs, itens = excluded.itens, subtotal = excluded.subtotal,
    desconto = excluded.desconto, motivo_desconto = excluded.motivo_desconto, taxa = excluded.taxa,
    total = excluded.total, total_visto = excluded.total_visto
  where pedidos.situacao = 'novo';
end;
$$;
grant execute on function privado.criar_pedido(jsonb) to anon, authenticated;

create function public.criar_pedido(p jsonb) returns void
language sql security invoker set search_path = ''
as $$ select privado.criar_pedido(p) $$;
grant execute on function public.criar_pedido(jsonb) to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 3145728, array['image/webp', 'image/jpeg']);
create policy "admin vê fotos" on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and (select privado.eh_admin()));
create policy "admin envia fotos" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (select privado.eh_admin()));
create policy "admin apaga fotos" on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and (select privado.eh_admin()));
