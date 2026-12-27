-- Agenda: quantas cucas cabem em cada dia. Dia sem linha não tem limite; 0 é dia sem encomendas.
create table public.dias (
  dia date primary key,
  limite smallint not null check (limite between 0 and 500)
);
alter table public.dias enable row level security;
grant select, insert, update, delete on public.dias to authenticated;
create policy "admin cuida da agenda" on public.dias for all to authenticated
  using ((select privado.eh_admin())) with check ((select privado.eh_admin()));

-- Entrou além do limite (página aberta antes de o dia lotar): o painel mostra, para combinar com o cliente.
alter table public.pedidos add column acima_do_limite boolean not null default false;

-- O pedido e suas correções, até a que ainda pode ser regravada. Mesmo caminho de privado.criar_pedido.
create function privado.cadeia(p_chave uuid) returns uuid[]
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_cadeia uuid[] := '{}';
  v_chave uuid := p_chave;
begin
  while v_chave is not null loop
    v_cadeia := v_cadeia || v_chave;
    select md5(v_chave::text)::uuid into v_chave from public.pedidos where chave = v_chave and situacao <> 'novo';
  end loop;
  return v_cadeia;
end;
$$;

-- Cucas que ainda cabem no dia para quem corrige os pedidos de p_cadeia; null = sem limite.
-- Quem já tinha lugar não o perde quando o limite baixa depois.
create function privado.vagas(p_dia date, p_cadeia uuid[]) returns integer
language sql stable security definer set search_path = ''
as $$
  select greatest(0,
    d.limite - coalesce(sum(q.cucas) filter (where p.chave <> all (p_cadeia)), 0),
    max(q.cucas) filter (where p.chave = any (p_cadeia) and not p.acima_do_limite))::integer
  from public.dias d
  left join public.pedidos p on p.data = d.dia and p.situacao <> 'cancelado'
  left join lateral (select sum((i->>'qtd')::integer) as cucas from jsonb_array_elements(p.itens) i) q on true
  where d.dia = p_dia
  group by d.limite
$$;

-- Para a página do cliente: só os dias com limite, e quantas cucas ainda cabem.
create function privado.agenda(p_chave uuid) returns table (dia date, livres integer, corrigindo integer)
language sql stable security definer set search_path = ''
as $$
  select d.dia, privado.vagas(d.dia, '{}'), privado.vagas(d.dia, c.cadeia)
  from public.dias d, (select privado.cadeia(p_chave) as cadeia) c
  where d.dia between privado.hoje() and privado.hoje() + 366
  order by d.dia
$$;
grant execute on function privado.agenda(uuid) to anon, authenticated;
create function public.agenda(chave uuid default null) returns table (dia date, livres integer, corrigindo integer)
language sql stable security invoker set search_path = ''
as $$ select * from privado.agenda(chave) $$;
grant execute on function public.agenda(uuid) to anon, authenticated;

-- p.espera: a página aguarda a resposta antes de abrir o WhatsApp, então dia lotado recusa.
-- Sem isso o cliente já está com a mensagem aberta: o pedido entra marcado, para não se perder.
create function privado.receber_pedido(p jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_dia date := (p->>'data')::date;
  v_chave uuid := (p->>'chave')::uuid;
  v_vagas integer;
  v_acima boolean;
begin
  perform 1 from public.dias where dia = v_dia for update; -- um pedido por vez em cada dia com limite
  v_vagas := privado.vagas(v_dia, privado.cadeia(v_chave));
  perform privado.criar_pedido(p);
  v_acima := coalesce((select sum((i->>'qtd')::integer) from jsonb_array_elements(p->'itens') i) > v_vagas, false);
  if v_acima and p->>'espera' = 'true' then raise exception 'sem_vaga'; end if;
  update public.pedidos set acima_do_limite = v_acima
  where chave = any (privado.cadeia(v_chave)) and situacao = 'novo' and acima_do_limite <> v_acima;
end;
$$;
grant execute on function privado.receber_pedido(jsonb) to anon, authenticated;
create or replace function public.criar_pedido(p jsonb) returns void
language sql security invoker set search_path = ''
as $$ select privado.receber_pedido(p) $$;
-- Direto, pularia o limite.
revoke execute on function privado.criar_pedido(jsonb) from anon, authenticated;
