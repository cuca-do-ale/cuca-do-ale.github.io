-- Aviso no aparelho do administrador quando entra um pedido.
-- pedido -> privado.avisos -> pg_net chama a função avisar (supabase/functions/avisar) -> notificação.
create extension if not exists pg_net;

-- Uma linha: token que só o banco e a função conhecem, e as chaves que a função cria no primeiro uso.
create table privado.avisar (
  id smallint primary key default 1 check (id = 1),
  token uuid not null default gen_random_uuid(),
  chave_publica text,
  chave_privada text
);
insert into privado.avisar default values;
create table privado.avisos (
  id bigint generated always as identity primary key,
  titulo text not null,
  corpo text not null,
  criado_em timestamptz not null default now()
);
alter table privado.avisar enable row level security;
alter table privado.avisos enable row level security;

create table public.aparelhos (
  endpoint text primary key check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  user_id uuid not null default auth.uid() references privado.admins (user_id) on delete cascade,
  criado_em timestamptz not null default now()
);
alter table public.aparelhos enable row level security;
grant select, insert, update, delete on public.aparelhos to authenticated;
create policy "admin cuida dos aparelhos" on public.aparelhos for all to authenticated
  using ((select privado.eh_admin())) with check ((select privado.eh_admin()) and user_id = (select auth.uid()));

alter table public.pedidos add column avisou_mudanca timestamptz;

create function privado.enviar_avisos() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://pgxqnjvweecxgojwgtpi.supabase.co/functions/v1/avisar',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-token', (select token from privado.avisar)),
    timeout_milliseconds := 15000);
  return null;
end;
$$;
create trigger enviar_avisos after insert on privado.avisos for each statement execute function privado.enviar_avisos();

create function privado.avisar_pedido() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_cucas bigint;
begin
  -- Tocar em enviar de novo sem mudar nada não avisa outra vez.
  if tg_op = 'UPDATE' and (old.itens, old.data, old.nome, old.modo, old.bairro, old.rua, old.numero, old.complemento, old.pagamento, old.troco, old.obs, old.total)
      is not distinct from (new.itens, new.data, new.nome, new.modo, new.bairro, new.rua, new.numero, new.complemento, new.pagamento, new.troco, new.obs, new.total)
  then return null; end if;
  -- Mudanças em seguida do mesmo pedido avisam uma vez por minuto: ninguém faz o celular tocar sem parar.
  if new.avisou_mudanca > now() - interval '1 minute' then return null; end if;
  if not exists (select 1 from public.aparelhos) then return null; end if;
  if tg_op = 'UPDATE' then update public.pedidos set avisou_mudanca = now() where id = new.id; end if;
  select sum((i->>'qtd')::integer) into v_cucas from jsonb_array_elements(new.itens) i;
  insert into privado.avisos (titulo, corpo) values (
    case when tg_op = 'UPDATE' then 'O cliente mudou o pedido' when new.correcao_de <> '' then 'Correção do pedido #' || new.correcao_de else 'Novo pedido' end
      || ': R$ ' || replace(to_char(new.total, 'FM9999990.00'), '.', ','),
    new.nome || ', ' || v_cucas || case v_cucas when 1 then ' cuca' else ' cucas' end
      || case when new.data = privado.hoje() then ' para hoje' else ' para ' || to_char(new.data, 'DD/MM') end
      || case new.modo when 'entrega' then ', entrega' else ', retirada' end);
  return null;
exception when others then
  raise warning 'aviso não enviado: %', sqlerrm; -- o aviso nunca pode impedir o pedido
  return null;
end;
$$;
create trigger avisar_pedido_novo after insert on public.pedidos for each row execute function privado.avisar_pedido();
create trigger avisar_pedido_mudou after update of mudou_em on public.pedidos for each row execute function privado.avisar_pedido();

create function privado.testar_aviso() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not privado.eh_admin() then raise insufficient_privilege; end if;
  insert into privado.avisos (titulo, corpo) values ('Avisos ligados', 'Você será avisado aqui quando entrar um pedido.');
end;
$$;
grant execute on function privado.testar_aviso() to authenticated;
create function public.testar_aviso() returns void
language sql security invoker set search_path = ''
as $$ select privado.testar_aviso() $$;
grant execute on function public.testar_aviso() to authenticated;

-- Daqui para baixo, só a função avisar (service_role) usa.
grant usage on schema privado to service_role;

-- Guarda o par de chaves na primeira vez e devolve sempre o que está guardado.
create function privado.chave_de_aviso(p_publica text, p_privada text) returns text
language plpgsql security definer set search_path = ''
as $$
begin
  update privado.avisar set chave_publica = p_publica, chave_privada = p_privada where chave_publica is null and p_publica is not null;
  return (select chave_publica from privado.avisar);
end;
$$;
grant execute on function privado.chave_de_aviso(text, text) to service_role;
create function public.chave_de_aviso(publica text default null, privada text default null) returns text
language sql security invoker set search_path = ''
as $$ select privado.chave_de_aviso(publica, privada) $$;
grant execute on function public.chave_de_aviso(text, text) to service_role;

-- Entrega os avisos pendentes uma única vez.
create function privado.pegar_avisos(p_token uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_avisos jsonb;
begin
  if p_token is distinct from (select token from privado.avisar) then return null; end if;
  -- "where true": a API do Supabase recusa delete sem where.
  with tirados as (delete from privado.avisos where true returning id, titulo, corpo, criado_em)
  select jsonb_agg(jsonb_build_object('titulo', titulo, 'corpo', corpo) order by id) into v_avisos
  from tirados where criado_em > now() - interval '1 day';
  return jsonb_build_object('avisos', coalesce(v_avisos, '[]'),
    'aparelhos', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', endpoint, 'keys', jsonb_build_object('p256dh', p256dh, 'auth', auth))), '[]') from public.aparelhos),
    'publica', (select chave_publica from privado.avisar), 'privada', (select chave_privada from privado.avisar));
end;
$$;
grant execute on function privado.pegar_avisos(uuid) to service_role;
create function public.pegar_avisos(token uuid) returns jsonb
language sql security invoker set search_path = ''
as $$ select privado.pegar_avisos(token) $$;
grant execute on function public.pegar_avisos(uuid) to service_role;

create function privado.esquecer_aparelhos(p_endpoints text[]) returns void
language sql security definer set search_path = ''
as $$ delete from public.aparelhos where endpoint = any (p_endpoints) $$;
grant execute on function privado.esquecer_aparelhos(text[]) to service_role;
create function public.esquecer_aparelhos(endpoints text[]) returns void
language sql security invoker set search_path = ''
as $$ select privado.esquecer_aparelhos(endpoints) $$;
grant execute on function public.esquecer_aparelhos(text[]) to service_role;
