-- Correções da revisão: pedido corrigido depois de confirmado, limite por rede, item em falta e valores inválidos.

alter table public.loja add constraint loja_aviso_prazo check (aviso_ate >= aviso_de);
alter table public.pedidos
  add column mudou_em timestamptz not null default now(), -- o painel só altera a versão que está na tela
  add column correcao_de text not null default '',        -- código do pedido que o cliente mudou depois de confirmado
  add constraint pedidos_total_visto_check check (total_visto <> 'NaN');

-- Rede de quem enviou, guardada só para o limite por hora.
create table privado.envios (rede inet, em timestamptz not null default now());
alter table privado.envios enable row level security;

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
  v_pct_cupom smallint := privado.percentual_do_cupom(p->>'cupom');
  v_pct smallint := 0;
  v_motivo text := '';
  v_desconto numeric;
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
         count(*), sum(i.qtd), sum(i.qtd * coalesce(s.valor, 0))
    into v_itens, v_quantos, v_cucas, v_subtotal
  from jsonb_to_recordset(p->'itens') as i (id bigint, qtd integer, nome text)
  left join lateral (
    select *, case when promo_preco is not null and v_hoje between coalesce(promo_de, v_hoje) and coalesce(promo_ate, v_hoje)
                   then promo_preco else preco end as valor
    from public.sabores where id = i.id
  ) s on true
  where i.qtd between 1 and 20;
  if v_quantos <> jsonb_array_length(p->'itens') then raise exception 'Quantidade inválida'; end if;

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

  -- Enquanto o pedido é novo, reenviar corrige o mesmo. Depois disso, a correção entra como outro pedido, ligado ao primeiro.
  select * into v_velho from public.pedidos where chave = v_chave;
  while v_velho.id is not null and v_velho.situacao <> 'novo' loop
    v_fechado := v_velho;
    v_chave := md5(v_chave::text)::uuid;
    select * into v_velho from public.pedidos where chave = v_chave;
  end loop;
  if v_velho.id is null then
    -- Reenvio idêntico de um pedido já tratado: nada a fazer.
    if (v_fechado.data, v_fechado.nome, v_fechado.modo, v_fechado.bairro, v_fechado.rua, v_fechado.numero, v_fechado.complemento,
        v_fechado.pagamento, v_fechado.troco, v_fechado.obs, v_fechado.itens)
     = (v_novo.data, v_novo.nome, v_novo.modo, v_novo.bairro, v_novo.rua, v_novo.numero, v_novo.complemento,
        v_novo.pagamento, v_novo.troco, v_novo.obs, v_itens) then return; end if;
    delete from privado.envios where em < now() - interval '1 hour';
    if (select count(*) from privado.envios where rede = v_rede) >= 15 or (select count(*) from privado.envios) >= 200 then
      raise exception 'Muitos pedidos na última hora';
    end if;
    insert into privado.envios (rede) values (v_rede);
  end if;

  insert into public.pedidos (chave, data, nome, modo, bairro, rua, numero, complemento, km, pagamento, troco, obs,
    itens, subtotal, desconto, motivo_desconto, taxa, total, total_visto, correcao_de)
  values (v_chave, v_novo.data, v_novo.nome, v_novo.modo, v_novo.bairro, v_novo.rua, v_novo.numero, v_novo.complemento,
    case when v_entrega and v_km between 0 and 999 then v_km end, v_novo.pagamento, v_novo.troco, v_novo.obs,
    v_itens, v_subtotal, v_desconto, v_motivo, v_taxa, v_subtotal - v_desconto + coalesce(v_taxa, 0),
    nullif((p->>'total')::numeric, 'NaN'),
    case when v_fechado.id is null then '' else upper(left(p->>'chave', 4)) end)
  on conflict (chave) do update set
    data = excluded.data, nome = excluded.nome, modo = excluded.modo, bairro = excluded.bairro, rua = excluded.rua,
    numero = excluded.numero, complemento = excluded.complemento, km = excluded.km, pagamento = excluded.pagamento,
    troco = excluded.troco, obs = excluded.obs, itens = excluded.itens, subtotal = excluded.subtotal,
    desconto = excluded.desconto, motivo_desconto = excluded.motivo_desconto, taxa = excluded.taxa,
    total = excluded.total, total_visto = excluded.total_visto, mudou_em = now()
  where pedidos.situacao = 'novo';
  -- Confirmado neste exato instante: a página tenta de novo e cai no caminho da correção.
  if not found then raise exception 'O pedido mudou de situação, envie de novo'; end if;
end;
$$;
