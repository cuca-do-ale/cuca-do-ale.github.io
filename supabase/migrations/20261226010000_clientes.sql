-- Clientes, fidelidade e indicação. Cliente só existe depois de um pedido entregue: assim ninguém
-- cadastra o número de outra pessoa sem passar pela conferência da loja.

alter table public.loja
  add column fidelidade_cucas smallint check (fidelidade_cucas between 1 and 100),
  add column fidelidade_percentual smallint check (fidelidade_percentual between 1 and 90),
  add column indicacao_amigos smallint check (indicacao_amigos between 1 and 100),
  add column indicacao_percentual smallint check (indicacao_percentual between 1 and 90),
  add column amigo_percentual smallint check (amigo_percentual between 1 and 90),
  add column premio_dias smallint not null default 30 check (premio_dias between 1 and 365),
  add constraint loja_fidelidade_par check ((fidelidade_cucas is null) = (fidelidade_percentual is null)),
  add constraint loja_indicacao_par check ((indicacao_amigos is null) = (indicacao_percentual is null)),
  add constraint loja_amigo_precisa_indicacao check (amigo_percentual is null or indicacao_amigos is not null);

create table public.clientes (
  telefone text primary key check (telefone ~ '^55[1-9]{2}(9\d{8}|[2-5]\d{7})$'),
  nome text not null,
  aceita_promo boolean not null default false,
  indicado_por text not null default '',
  criado_em timestamptz not null default now(),
  avisado_em timestamptz,
  saiu_em timestamptz,    -- quando deixou de aceitar: pedido feito antes disso não religa o aceite
  premio_indicacao text   -- origem do prêmio que já contou esta indicação
);
create index clientes_indicado_por_idx on public.clientes (indicado_por) where indicado_por <> '';
alter table public.clientes enable row level security;
grant select on public.clientes to authenticated;
grant update (aceita_promo, avisado_em) on public.clientes to authenticated;
create policy "admin lê clientes" on public.clientes for select to authenticated using ((select privado.eh_admin()));
create policy "admin altera clientes" on public.clientes for update to authenticated
  using ((select privado.eh_admin())) with check ((select privado.eh_admin()));

create function privado.ao_sair_das_promocoes() returns trigger
language plpgsql set search_path = ''
as $$ begin new.saiu_em := now(); return new; end $$;
create trigger ao_sair_das_promocoes before update of aceita_promo on public.clientes
  for each row when (old.aceita_promo and not new.aceita_promo) execute function privado.ao_sair_das_promocoes();

-- Cupom com telefone é prêmio pessoal, de uso único. origem evita dar o mesmo prêmio duas vezes.
alter table public.cupons
  add column uma_cuca boolean not null default false,
  add column telefone text references public.clientes (telefone) on delete cascade,
  add column origem text unique,
  add column meta smallint, -- cucas exigidas quando a fidelidade foi dada
  add column avisado boolean not null default false,
  add column usado boolean not null default false;
create index cupons_telefone_idx on public.cupons (telefone) where telefone is not null;

alter table public.pedidos
  add column telefone text not null default '',
  add column aceita_promo boolean not null default false,
  add column indicado_por text not null default '',
  add column cupom_id bigint references public.cupons (id) on delete set null,
  add column nota text not null default '';
create index pedidos_telefone_idx on public.pedidos (telefone) where telefone <> '';
create index pedidos_cupom_idx on public.pedidos (cupom_id) where cupom_id is not null;

-- '' quando não é um WhatsApp brasileiro com DDD.
create function privado.telefone_valido(p text) returns text
language sql immutable set search_path = ''
as $$ select case when p ~ '^55[1-9]{2}(9\d{8}|[2-5]\d{7})$' then p else '' end $$;

-- p_cadeia: o próprio pedido e suas correções não contam como uso.
create function privado.cupom_valido(p_codigo text, p_cadeia uuid[]) returns public.cupons
language sql stable security definer set search_path = ''
as $$
  select c.* from public.cupons c
  where c.codigo = upper(btrim(p_codigo)) and c.ativo and not c.usado
    and (c.valido_ate is null or c.valido_ate >= privado.hoje())
    and (c.telefone is null or not exists (
      select 1 from public.pedidos where cupom_id = c.id and situacao <> 'cancelado' and chave <> all (p_cadeia)))
$$;

-- p_chave: último pedido enviado por quem pergunta, para poder corrigi-lo sem perder o próprio cupom.
create function privado.ver_cupom(p_codigo text, p_chave uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_cadeia uuid[] := '{}';
  v_chave uuid := p_chave;
  v_cupom public.cupons;
begin
  while v_chave is not null loop
    v_cadeia := v_cadeia || v_chave;
    select md5(v_chave::text)::uuid into v_chave from public.pedidos where chave = v_chave and situacao <> 'novo';
  end loop;
  v_cupom := privado.cupom_valido(p_codigo, v_cadeia);
  if v_cupom.id is null then return null; end if;
  return jsonb_build_object('percentual', v_cupom.percentual, 'uma_cuca', v_cupom.uma_cuca);
end;
$$;
grant execute on function privado.ver_cupom(text, uuid) to anon, authenticated;
create function public.ver_cupom(codigo text, chave uuid default null) returns jsonb
language sql stable security invoker set search_path = ''
as $$ select privado.ver_cupom(codigo, chave) $$;
grant execute on function public.ver_cupom(text, uuid) to anon, authenticated;

-- Usada só por páginas abertas antes desta versão, que não conhecem desconto em uma cuca.
create or replace function privado.percentual_do_cupom(p_codigo text) returns smallint
language sql stable security definer set search_path = ''
as $$ select percentual from privado.cupom_valido(p_codigo, '{}') where not uma_cuca $$;

create function privado.dar_premio(p_origem text, p_telefone text, p_percentual smallint, p_dias smallint, p_meta smallint) returns void
language sql set search_path = ''
as $$
  insert into public.cupons (codigo, percentual, valido_ate, uma_cuca, telefone, origem, meta)
  values (upper(left(replace(gen_random_uuid()::text, '-', ''), 8)), p_percentual, privado.hoje() + p_dias, true, p_telefone, p_origem, p_meta)
  on conflict (origem) do nothing
$$;

-- Tira um prêmio que deixou de ser merecido, se ainda não foi avisado nem usado.
create function privado.tirar_premio(p_origem text) returns boolean
language sql set search_path = ''
as $$
  with tirado as (
    delete from public.cupons c where origem = p_origem and not avisado and not usado
      and not exists (select 1 from public.pedidos where cupom_id = c.id) returning 1)
  select exists (select 1 from tirado)
$$;

-- Prêmios que o cliente já merece. Mudar as regras no painel vale daqui para a frente, sem refazer o passado.
create function privado.premiar(p_telefone text, p_data date) returns void
language plpgsql set search_path = ''
as $$
declare
  v_loja public.loja;
  v_origem text := 'fidelidade:' || p_telefone || ':' || to_char(p_data, 'YYYY-MM');
  v_cucas bigint;
  v_amigos text[];
begin
  if not exists (select 1 from public.clientes where telefone = p_telefone) then return; end if;
  select * into strict v_loja from public.loja;

  select coalesce(sum((i->>'qtd')::integer), 0) into v_cucas
  from public.pedidos, jsonb_array_elements(itens) i
  where telefone = p_telefone and situacao = 'entregue' and date_trunc('month', data) = date_trunc('month', p_data);
  if v_cucas < (select meta from public.cupons where origem = v_origem) then
    perform privado.tirar_premio(v_origem);
  elsif v_cucas >= v_loja.fidelidade_cucas then
    perform privado.dar_premio(v_origem, p_telefone, v_loja.fidelidade_percentual, v_loja.premio_dias, v_loja.fidelidade_cucas);
  end if;

  while v_loja.indicacao_amigos is not null loop
    select array_agg(telefone) into v_amigos from (
      select telefone from public.clientes where indicado_por = p_telefone and premio_indicacao is null
      order by criado_em, telefone limit v_loja.indicacao_amigos) a;
    exit when coalesce(cardinality(v_amigos), 0) < v_loja.indicacao_amigos;
    v_origem := 'indicacao:' || gen_random_uuid();
    perform privado.dar_premio(v_origem, p_telefone, v_loja.indicacao_percentual, v_loja.premio_dias, null);
    update public.clientes set premio_indicacao = v_origem where telefone = any (v_amigos);
  end loop;
end;
$$;

-- Pedido entregue cria o cliente e os prêmios; desmarcar ou apagar o pedido desfaz.
create function privado.ao_mudar_situacao() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_pedido public.pedidos;
  v_cliente public.clientes;
begin
  if tg_op = 'DELETE' then v_pedido := old; else v_pedido := new; end if;
  update public.cupons c set usado = exists (select 1 from public.pedidos where cupom_id = c.id and situacao = 'entregue')
  where id = v_pedido.cupom_id and telefone is not null;
  if v_pedido.telefone = '' then return null; end if;

  if tg_op = 'UPDATE' and new.situacao = 'entregue' then
    -- A indicação vem do primeiro pedido do cliente, mesmo que outro seja entregue antes.
    insert into public.clientes (telefone, nome, aceita_promo, indicado_por)
    values (new.telefone, new.nome, new.aceita_promo, coalesce(
      (select indicado_por from public.pedidos where telefone = new.telefone and situacao <> 'cancelado' order by id limit 1), ''))
    on conflict (telefone) do update set nome = excluded.nome,
      aceita_promo = clientes.aceita_promo or (excluded.aceita_promo and new.mudou_em > coalesce(clientes.saiu_em, '-infinity'));
    select * into v_cliente from public.clientes where telefone = new.telefone;
  else
    select * into v_cliente from public.clientes where telefone = v_pedido.telefone;
    if not exists (select 1 from public.pedidos where telefone = v_pedido.telefone and situacao = 'entregue')
       and not exists (select 1 from public.cupons where telefone = v_pedido.telefone and (avisado or usado)) then
      delete from public.clientes where telefone = v_pedido.telefone;
      if privado.tirar_premio(v_cliente.premio_indicacao) then
        update public.clientes set premio_indicacao = null where premio_indicacao = v_cliente.premio_indicacao;
      end if;
    end if;
  end if;
  perform privado.premiar(v_pedido.telefone, v_pedido.data);
  if v_cliente.indicado_por <> '' then perform privado.premiar(v_cliente.indicado_por, v_pedido.data); end if;
  return null;
end;
$$;
create trigger ao_mudar_situacao after update of situacao on public.pedidos
  for each row when (old.situacao is distinct from new.situacao and 'entregue' in (old.situacao, new.situacao))
  execute function privado.ao_mudar_situacao();
-- Só no mês corrente: limpar pedidos antigos não pode apagar clientes nem prêmios.
create function privado.deste_mes(p_data date) returns boolean
language sql stable set search_path = ''
as $$ select p_data >= date_trunc('month', privado.hoje())::date $$;
grant execute on function privado.deste_mes(date) to authenticated;
create trigger ao_apagar_entregue after delete on public.pedidos
  for each row when (old.situacao = 'entregue' and privado.deste_mes(old.data))
  execute function privado.ao_mudar_situacao();

-- Apaga o cliente e tira o WhatsApp dele dos pedidos e das indicações.
create function privado.apagar_cliente(p_telefone text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not privado.eh_admin() then raise insufficient_privilege; end if;
  if p_telefone = '' then return; end if;
  update public.pedidos set telefone = '', aceita_promo = false where telefone = p_telefone;
  update public.pedidos set indicado_por = '' where indicado_por = p_telefone;
  update public.clientes set indicado_por = '' where indicado_por = p_telefone;
  delete from public.clientes where telefone = p_telefone;
end;
$$;
grant execute on function privado.apagar_cliente(text) to authenticated;
create function public.apagar_cliente(telefone text) returns void
language sql security invoker set search_path = ''
as $$ select privado.apagar_cliente(telefone) $$;
grant execute on function public.apagar_cliente(text) to authenticated;

-- Roda com as permissões de quem chama: só o administrador recebe linhas.
create function public.listar_clientes()
returns table (telefone text, nome text, aceita_promo boolean, avisado_em timestamptz, cucas_mes bigint, cucas_total bigint, ultima date, amigos bigint)
language sql stable security invoker set search_path = ''
as $$
  select c.telefone, c.nome, c.aceita_promo, c.avisado_em,
    coalesce(sum(q.cucas) filter (where date_trunc('month', p.data) = date_trunc('month', privado.hoje())), 0)::bigint,
    coalesce(sum(q.cucas), 0)::bigint, max(p.data),
    (select count(*) from public.clientes a where a.indicado_por = c.telefone)
  from public.clientes c
  left join public.pedidos p on p.telefone = c.telefone and p.situacao = 'entregue'
  left join lateral (select sum((i->>'qtd')::integer) cucas from jsonb_array_elements(p.itens) i) q on true
  group by c.telefone order by c.avisado_em nulls first, c.nome
$$;
grant execute on function privado.hoje() to authenticated;
grant execute on function public.listar_clientes() to authenticated;

create or replace function privado.criar_pedido(p jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_hoje date := privado.hoje();
  v_loja public.loja;
  v_itens jsonb;
  v_quantos integer;
  v_cucas integer;
  v_subtotal numeric;
  v_menor numeric;
  v_cupom public.cupons;
  v_cupom_id bigint;
  v_valor numeric;
  v_nota text := '';
  v_cadeia uuid[];
  v_motivo text := '';
  v_desconto numeric := 0;
  v_km numeric := (p->>'km')::numeric;
  v_taxa numeric := 0;
  v_entrega boolean := p->>'modo' = 'entrega';
  v_data date := (p->>'data')::date;
  v_chave uuid := (p->>'chave')::uuid;
  v_velho public.pedidos;
  v_fechado public.pedidos;
  v_novo public.pedidos;
  v_ip inet := nullif(nullif(current_setting('request.headers', true), '')::json->>'cf-connecting-ip', '')::inet;
  v_rede inet := case when family(v_ip) = 6 then network(set_masklen(v_ip, 64)) else v_ip end;
begin
  if v_chave is null then raise exception 'Falta a chave'; end if;
  if jsonb_typeof(p->'itens') is distinct from 'array' or jsonb_array_length(p->'itens') not between 1 and 50 then
    raise exception 'Pedido sem itens';
  end if;
  if coalesce(btrim(p->>'nome'), '') = '' then raise exception 'Falta o nome'; end if;
  if v_data is null or v_data not between v_hoje and v_hoje + 366 then raise exception 'Data inválida'; end if;

  select * into strict v_loja from public.loja;

  -- Sabor que saiu do cardápio com o pedido já montado entra marcado, para o pedido não se perder.
  select jsonb_agg(jsonb_build_object('nome', coalesce(s.nome, left(i.nome, 80), 'Sabor apagado'), 'qtd', i.qtd, 'preco', coalesce(s.valor, 0))
                   || case when s.disponivel then '{}'::jsonb else '{"falta": true}'::jsonb end order by s.preco, s.ordem, s.id),
         count(*), sum(i.qtd), sum(i.qtd * coalesce(s.valor, 0)), min(s.valor)
    into v_itens, v_quantos, v_cucas, v_subtotal, v_menor
  from jsonb_to_recordset(p->'itens') as i (id bigint, qtd integer, nome text)
  left join lateral (
    select *, case when promo_preco is not null and v_hoje between coalesce(promo_de, v_hoje) and coalesce(promo_ate, v_hoje)
                   then promo_preco else preco end as valor
    from public.sabores where id = i.id
  ) s on true
  where i.qtd between 1 and 20;
  if v_quantos <> jsonb_array_length(p->'itens') then raise exception 'Quantidade inválida'; end if;

  if v_entrega then
    v_taxa := case
      when v_km is null or v_km < 0 or v_km > v_loja.max_km then null
      when v_km <= v_loja.gratis_ate then 0
      else v_loja.minimo + v_loja.por_km * (ceil(v_km) - v_loja.gratis_ate - 1) end;
  end if;

  v_novo.data := v_data;
  v_novo.nome := left(btrim(p->>'nome'), 60);
  v_novo.modo := p->>'modo';
  v_novo.bairro := case when v_entrega then left(coalesce(p->>'bairro', ''), 60) else '' end;
  v_novo.rua := case when v_entrega then left(coalesce(p->>'rua', ''), 80) else '' end;
  v_novo.numero := case when v_entrega then left(coalesce(p->>'numero', ''), 10) else '' end;
  v_novo.complemento := case when v_entrega then left(coalesce(p->>'complemento', ''), 80) else '' end;
  v_novo.pagamento := p->>'pagamento';
  v_novo.troco := left(coalesce(p->>'troco', ''), 20);
  v_novo.obs := left(coalesce(p->>'obs', ''), 300);
  v_novo.telefone := privado.telefone_valido(p->>'telefone');
  v_novo.indicado_por := privado.telefone_valido(p->>'indicado_por');
  if v_novo.indicado_por = v_novo.telefone then v_novo.indicado_por := ''; end if;

  -- Enquanto o pedido é novo, reenviar corrige o mesmo. Depois disso, a correção entra como outro pedido, ligado ao primeiro.
  v_cadeia := array[v_chave];
  select * into v_velho from public.pedidos where chave = v_chave;
  while v_velho.id is not null and v_velho.situacao <> 'novo' loop
    v_fechado := v_velho;
    v_chave := md5(v_chave::text)::uuid;
    v_cadeia := v_cadeia || v_chave;
    select * into v_velho from public.pedidos where chave = v_chave;
  end loop;
  if v_velho.id is null then
    -- Reenvio idêntico de um pedido já tratado: nada a fazer.
    if (v_fechado.data, v_fechado.nome, v_fechado.modo, v_fechado.bairro, v_fechado.rua, v_fechado.numero, v_fechado.complemento,
        v_fechado.pagamento, v_fechado.troco, v_fechado.obs, v_fechado.itens, v_fechado.telefone, v_fechado.indicado_por)
     = (v_novo.data, v_novo.nome, v_novo.modo, v_novo.bairro, v_novo.rua, v_novo.numero, v_novo.complemento,
        v_novo.pagamento, v_novo.troco, v_novo.obs, v_itens, v_novo.telefone, v_novo.indicado_por) then return; end if;
    delete from privado.envios where em < now() - interval '1 hour';
    if (select count(*) from privado.envios where rede = v_rede) >= 15 or (select count(*) from privado.envios) >= 200 then
      raise exception 'Muitos pedidos na última hora';
    end if;
    insert into privado.envios (rede) values (v_rede);
  end if;

  -- Vale o maior desconto em reais; eles não se somam. No empate fica o primeiro, como em pedido.js.
  if v_cucas >= v_loja.desconto_a_partir then
    v_desconto := round(v_subtotal * v_loja.desconto_percentual / 100, 2);
    v_motivo := 'Quantidade';
  end if;
  v_cupom := privado.cupom_valido(p->>'cupom', v_cadeia);
  v_valor := round(case when v_cupom.uma_cuca then v_menor else v_subtotal end * v_cupom.percentual / 100, 2);
  if v_valor > v_desconto then
    v_desconto := v_valor;
    v_motivo := 'Cupom ' || v_cupom.codigo || case when v_cupom.uma_cuca then ' em uma cuca' else '' end;
    v_cupom_id := v_cupom.id;
  end if;
  if btrim(p->>'cupom') <> '' and v_cupom.id is null then
    v_nota := 'O cupom ' || left(upper(btrim(p->>'cupom')), 20) || ' não valeu: não existe, venceu ou já foi usado. ';
  end if;
  if v_novo.indicado_por <> '' and v_novo.telefone <> '' and v_loja.amigo_percentual is not null then
    if exists (select 1 from public.clientes where telefone = v_novo.telefone)
       or exists (select 1 from public.pedidos where telefone = v_novo.telefone and situacao <> 'cancelado' and chave <> all (v_cadeia)) then
      v_nota := v_nota || 'Sem o desconto de indicação: este WhatsApp já fez outro pedido.';
    else
      v_valor := round(v_menor * v_loja.amigo_percentual / 100, 2);
      if v_valor > v_desconto then
        v_desconto := v_valor;
        v_motivo := 'Indicação em uma cuca';
        v_cupom_id := null;
      end if;
    end if;
  end if;

  insert into public.pedidos (chave, data, nome, modo, bairro, rua, numero, complemento, km, pagamento, troco, obs,
    itens, subtotal, desconto, motivo_desconto, taxa, total, total_visto, correcao_de,
    telefone, aceita_promo, indicado_por, cupom_id, nota)
  values (v_chave, v_novo.data, v_novo.nome, v_novo.modo, v_novo.bairro, v_novo.rua, v_novo.numero, v_novo.complemento,
    case when v_entrega and v_km between 0 and 999 then v_km end, v_novo.pagamento, v_novo.troco, v_novo.obs,
    v_itens, v_subtotal, v_desconto, v_motivo, v_taxa, v_subtotal - v_desconto + coalesce(v_taxa, 0),
    nullif((p->>'total')::numeric, 'NaN'),
    case when v_fechado.id is null then '' else upper(left(p->>'chave', 4)) end,
    v_novo.telefone, v_novo.telefone <> '' and coalesce(p->>'aceita_promo', '') = 'true', v_novo.indicado_por, v_cupom_id, v_nota)
  on conflict (chave) do update set
    data = excluded.data, nome = excluded.nome, modo = excluded.modo, bairro = excluded.bairro, rua = excluded.rua,
    numero = excluded.numero, complemento = excluded.complemento, km = excluded.km, pagamento = excluded.pagamento,
    troco = excluded.troco, obs = excluded.obs, itens = excluded.itens, subtotal = excluded.subtotal,
    desconto = excluded.desconto, motivo_desconto = excluded.motivo_desconto, taxa = excluded.taxa,
    total = excluded.total, total_visto = excluded.total_visto, mudou_em = now(),
    telefone = excluded.telefone, aceita_promo = excluded.aceita_promo, indicado_por = excluded.indicado_por,
    cupom_id = excluded.cupom_id, nota = excluded.nota
  where pedidos.situacao = 'novo';
  -- Confirmado neste exato instante: a página tenta de novo e cai no caminho da correção.
  if not found then raise exception 'O pedido mudou de situação, envie de novo'; end if;
end;
$$;
