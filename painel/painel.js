import { CHAVE, URL_BANCO, urlDaFoto } from '../banco.js';
import { agoraEmBrasilia, mostrarTelefone, noPrazo, porExtenso, reais } from '../pedido.js';

const db = window.supabase.createClient(URL_BANCO, CHAVE);
// Saiu (nesta ou em outra aba) ou a sessão venceu: recarrega para tirar da tela os dados dos clientes.
db.auth.onAuthStateChange((evento) => { if (evento === 'SIGNED_OUT') location.reload(); });
const $ = (s) => document.querySelector(s);
const hoje = () => agoraEmBrasilia().dia;
const diasAtras = (n) => new Date(Date.parse(hoje()) - n * 864e5).toISOString().slice(0, 10);
const dataCurta = (d) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const LIMITE = 1000; // máximo de linhas que o banco devolve por consulta

// Tudo que vem de cliente entra como texto, nunca como HTML.
function el(tag, props = {}, ...filhos) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...filhos.filter((f) => f !== null && f !== ''));
  return e;
}

let sumir;
function recado(texto, erro) {
  const r = $('#recado');
  r.textContent = texto;
  r.classList.toggle('erro-recado', !!erro);
  r.hidePopover(); r.showPopover(); // volta para cima do editor aberto
  clearTimeout(sumir);
  sumir = setTimeout(() => r.hidePopover(), erro ? 8000 : 3500);
}

const ERROS = {
  sabores_nome_key: 'Já existe um sabor com esse nome.',
  cupons_codigo_key: 'Já existe um cupom com esse código.',
  sabores_check: 'O preço promocional precisa ser menor que o preço normal. Se mudou o preço, ajuste a promoção antes.',
  sabores_check1: 'A data final da promoção é anterior à inicial.',
  loja_check1: 'Preencha os dois campos do desconto, ou deixe os dois vazios.',
  loja_whatsapp_check: 'Confira o WhatsApp: DDD e número, só com dígitos.',
  loja_fidelidade_par: 'Preencha os dois campos da fidelidade, ou deixe os dois vazios.',
  loja_indicacao_par: 'Preencha a quantidade de amigos e o desconto de quem indicou, ou deixe os dois vazios.',
  loja_amigo_precisa_indicacao: 'Para dar desconto ao amigo, preencha também os dois campos de quem indicou.',
  loja_aviso_prazo: 'A data final do aviso é anterior à inicial.',
  loja_check: 'A distância "a combinar" não pode ser menor que a grátis.',
};
function explicar(e) {
  if (/Failed to fetch|Load failed|NetworkError/.test(e?.message) || e?.name === 'AuthRetryableFetchError') return 'Sem conexão. Tente de novo; se estava salvando, confira antes se já ficou salvo.';
  if (e?.code === 'invalid_credentials') return 'E-mail ou senha incorretos.';
  if (e?.code === 'same_password') return 'A nova senha precisa ser diferente da atual.';
  if (e?.code === 'weak_password') return 'Senha fraca. Use uma mais longa, com letras e números.';
  if (e?.code === 'PGRST116' || e?.code === 'PGRST301' || e?.code === '42501') return 'Sua sessão expirou ou o item não existe mais. Recarregue a página.';
  const regra = Object.keys(ERROS).find((k) => e?.message?.includes(`"${k}"`));
  return regra ? ERROS[regra] : `Não foi possível concluir: ${e?.message ?? 'erro desconhecido'}`;
}
// Desembrulha a resposta do Supabase; erro vira exceção para o tratamento único de `tentar`.
const ok = async (consulta) => { const { data, error } = await consulta; if (error) throw error; return data; };
async function tentar(botao, fazer) {
  if (botao) botao.disabled = true;
  try { await fazer(); } catch (e) { console.error(e); recado(explicar(e), true); } finally { if (botao) botao.disabled = false; }
}
function aoEnviar(seletor, fazer) {
  $(seletor).addEventListener('submit', (e) => {
    e.preventDefault();
    tentar(e.submitter, () => fazer(e.target));
  });
}
// Lê os campos do formulário; número e data vazios viram null.
function valores(form) {
  const v = {};
  for (const c of form.elements) {
    if (!c.name || c.type === 'file') continue;
    if (c.type === 'checkbox') v[c.name] = c.checked;
    else if (c.type === 'number') v[c.name] = c.value === '' ? null : Number(c.value);
    else if (c.type === 'date') v[c.name] = c.value || null;
    else v[c.name] = c.value.trim();
  }
  return v;
}
function preencher(form, dados) {
  for (const c of form.elements) {
    if (!c.name || c.type === 'file' || !(c.name in dados)) continue;
    if (c.type === 'checkbox') c.checked = dados[c.name]; else c.value = dados[c.name] ?? '';
  }
}
// Primeiro toque pede confirmação, segundo apaga.
function botaoApagar(botao, fazer) {
  const texto = botao.textContent;
  let certeza;
  botao.addEventListener('click', () => {
    if (!botao.classList.contains('certeza')) {
      botao.classList.add('certeza');
      botao.textContent = 'Toque de novo para apagar';
      certeza = setTimeout(voltar, 4000);
      return;
    }
    clearTimeout(certeza);
    voltar();
    tentar(botao, fazer);
  });
  const voltar = () => { botao.classList.remove('certeza'); botao.textContent = texto; };
  return botao;
}
const novoBotaoApagar = (rotulo, fazer) => botaoApagar(el('button', { type: 'button', className: 'apagar', textContent: 'Apagar', ariaLabel: rotulo }), fazer);

// ---------- Entrada ----------
let loja, sabores = [], cupons = [];

aoEnviar('#entrar', async (f) => {
  await ok(db.auth.signInWithPassword({ email: f.email.value.trim(), password: f.senha.value }));
  f.reset();
  await abrir();
});
document.querySelectorAll('.sair').forEach((b) => b.addEventListener('click', () => tentar(b, async () => {
  await desligarAvisos().catch(console.error); // aparelho sem login não recebe nome de cliente
  await ok(db.auth.signOut({ scope: 'local' }).then(({ error }) => ({ error })));
})));

async function abrir() {
  const { data: { session } } = await db.auth.getSession();
  loja = session && await ok(db.from('loja').select().maybeSingle());
  $('#carregando').hidden = true;
  $('#entrar').hidden = !!session;
  $('#sem-acesso').hidden = !session || !!loja;
  $('#painel').hidden = !loja;
  (loja ? mostrarAvisos(true) : inscricao().then((s) => s?.unsubscribe())).catch(console.error);
  if (loja) await irPara(Object.keys(ABAS).find((a) => '#' + a === location.hash) ?? 'pedidos');
}

const ABAS = { pedidos: verPedidos, agenda: verAgenda, clientes: verClientes, sabores: verSabores, promocoes: verPromocoes, loja: verLoja };
async function irPara(aba) {
  document.querySelectorAll('[data-aba]').forEach((b) => (b.dataset.aba === aba ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  $('[aria-current]').scrollIntoView({ block: 'nearest', inline: 'nearest' });
  history.replaceState(null, '', '#' + aba);
  // A aba só aparece carregada: formulário vazio salvo por engano apagaria o que está no ar.
  for (const a in ABAS) $('#' + a).hidden = true;
  const estado = $('#estado'), atual = () => '#' + aba === location.hash;
  estado.hidden = false;
  estado.textContent = 'Carregando...';
  try {
    await ABAS[aba]();
    if (atual()) { $('#' + aba).hidden = false; estado.hidden = true; }
  } catch (e) {
    console.error(e);
    if (atual()) estado.textContent = `${explicar(e)} Para carregar outra vez, toque na aba.`;
  }
}
document.querySelectorAll('[data-aba]').forEach((b) => b.addEventListener('click', () => tentar(null, async () => { scrollTo(0, 0); await irPara(b.dataset.aba); })));

// ---------- Aviso de pedido ----------
const temAvisos = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const inscricao = async () => (await navigator.serviceWorker?.getRegistration('./'))?.pushManager?.getSubscription();
const guardarAparelho = async (s) => {
  const { endpoint, keys } = s.toJSON(), { data: { session } } = await db.auth.getSession();
  await ok(db.from('aparelhos').upsert({ endpoint, p256dh: keys.p256dh, auth: keys.auth, user_id: session.user.id }));
};

async function mostrarAvisos(sincronizar) {
  const s = temAvisos && Notification.permission === 'granted' ? await inscricao() : null;
  if (s && sincronizar) await guardarAparelho(s);
  const iphone = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1), negado = temAvisos && Notification.permission === 'denied';
  document.querySelectorAll('.ligar-avisos').forEach((b) => { b.hidden = !!s || !temAvisos || negado; });
  $('#avisos-ligados').hidden = !s;
  $('#estado-avisos').textContent = s ? 'Ligado neste aparelho. O aviso chega mesmo com o painel fechado.'
    : !temAvisos ? (iphone ? 'No iPhone ou iPad, toque em Compartilhar, depois em Adicionar à Tela de Início, e abra o painel pelo ícone novo. O botão para ligar aparece lá.' : 'Este navegador não recebe avisos. Abra o painel no Chrome.')
      : negado ? 'Os avisos estão bloqueados. Libere as notificações deste site nas configurações do navegador e recarregue a página.'
        : 'Desligado neste aparelho.';
}
async function ligarAvisos() {
  if (await Notification.requestPermission() !== 'granted') { // antes de tudo: o iPhone só pergunta logo após o toque
    await mostrarAvisos();
    throw new Error('as notificações não foram permitidas neste aparelho.');
  }
  const r = await fetch(`${URL_BANCO}/functions/v1/avisar`, { headers: { apikey: CHAVE } });
  if (!r.ok) throw new Error(`o serviço de avisos não respondeu (${r.status}).`);
  const { publica } = await r.json();
  await navigator.serviceWorker.register('sw.js', { scope: './' });
  const { pushManager } = await navigator.serviceWorker.ready;
  const applicationServerKey = Uint8Array.from(atob(publica.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  await guardarAparelho(await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey }));
  await mostrarAvisos();
  await ok(db.rpc('testar_aviso'));
  recado('Avisos ligados. Um teste deve chegar em instantes.');
}
async function desligarAvisos() {
  const s = await inscricao();
  if (!s) return;
  await s.unsubscribe(); // primeiro: sem internet, já basta para o aparelho não receber mais
  await ok(db.from('aparelhos').delete().eq('endpoint', s.endpoint));
  await mostrarAvisos();
}
document.querySelectorAll('.ligar-avisos').forEach((b) => b.addEventListener('click', () => tentar(b, ligarAvisos)));
$('#desligar-avisos').addEventListener('click', (e) => tentar(e.currentTarget, async () => { await desligarAvisos(); recado('Avisos desligados neste aparelho.'); }));
$('#testar-aviso').addEventListener('click', (e) => tentar(e.currentTarget, async () => { await ok(db.rpc('testar_aviso')); recado('Teste enviado. Deve chegar em instantes.'); }));
navigator.serviceWorker?.addEventListener('message', ({ data }) => {
  if (!loja) return;
  if (data === 'pedidos') tentar(null, () => irPara('pedidos'));
  else if ($('#pedidos').hidden) return;
  else if ($('#lista-pedidos :is(:focus, :disabled, .certeza)')) recado('Há pedido novo ou mudado. Toque em Atualizar para ver.'); // não redesenha a lista em uso
  else tentar(null, verPedidos);
});

// ---------- Pedidos ----------
const SITUACOES = { novo: 'Novo', confirmado: 'Confirmado', entregue: 'Entregue', cancelado: 'Cancelado' };
let buscaAtual = 0;

async function verPedidos() {
  const busca = ++buscaAtual, periodo = $('#periodo').value;
  let q = db.from('pedidos').select().limit(LIMITE);
  if (periodo === 'abertos') q = q.in('situacao', ['novo', 'confirmado']).order('data').order('id');
  else {
    if (periodo === 'hoje') q = q.eq('data', hoje());
    else if (periodo !== 'tudo') q = q.gte('data', diasAtras(Number(periodo) - 1)).lte('data', hoje());
    q = q.order('data', { ascending: false }).order('id', { ascending: false });
  }
  const lista = await ok(q);
  if (busca !== buscaAtual) return; // trocou o período enquanto carregava
  const resumir = () => {
    const valem = lista.filter((p) => p.situacao !== 'cancelado');
    $('#resumo').textContent = !lista.length ? 'Nenhum pedido aqui.'
      : `${valem.length} ${valem.length === 1 ? 'pedido' : 'pedidos'}, ${reais(valem.reduce((t, p) => t + p.total, 0))}`
        + (lista.length > valem.length ? ` (sem contar ${lista.length - valem.length} cancelado${lista.length - valem.length > 1 ? 's' : ''})` : '')
        + (lista.length === LIMITE ? `. Mostrando só os ${LIMITE} primeiros.` : '');
  };
  resumir();
  $('#lista-pedidos').replaceChildren(...lista.map((p) => {
    const situacao = el('select', {}, ...Object.entries(SITUACOES).map(([v, t]) => new Option(t, v, false, v === p.situacao)));
    const selo = el('small', { textContent: SITUACOES[p.situacao], className: p.situacao });
    situacao.addEventListener('change', () => tentar(situacao, async () => {
      try {
        const [novo] = await ok(db.from('pedidos').update({ situacao: situacao.value }).eq('id', p.id).eq('mudou_em', p.mudou_em).select('id'));
        if (!novo) {
          recado('O cliente mudou este pedido (ou ele foi apagado). A lista foi atualizada; confira antes de mudar a situação.', true);
          return await verPedidos();
        }
        p.situacao = selo.className = situacao.value;
        selo.textContent = SITUACOES[p.situacao];
        resumir();
        const premios = p.situacao === 'entregue' ? await ok(lerPremios()) : [];
        recado(`Pedido de ${p.nome}: ${selo.textContent.toLowerCase()}.${premios.some((c) => !c.avisado) ? ' Há prêmio para avisar na aba Clientes.' : ''}`);
      } finally { situacao.value = p.situacao; }
    }));
    const li = el('li', { className: 'pedido' },
      el('header', {}, el('h2', { textContent: `${p.nome} #${p.correcao_de || p.chave.slice(0, 4).toUpperCase()}` }), selo),
      p.correcao_de ? el('p', { className: 'erro', textContent: 'Correção: o cliente mudou este pedido depois que você tratou o primeiro. Vale este; cancele o anterior.' }) : null,
      p.acima_do_limite && p.situacao === 'novo' ? el('p', { className: 'erro', textContent: 'Passou do limite deste dia: combine com o cliente antes de confirmar.' }) : null,
      el('p', { textContent: `${porExtenso(p.data)}, ${p.modo === 'entrega' ? 'entrega' : 'retirada'}` }),
      el('ul', {}, ...p.itens.map((i) => el('li', { textContent: `${i.qtd}x ${i.nome} (${reais(i.preco)} cada)${i.falta ? ' FORA DO CARDÁPIO, combine com o cliente' : ''}` }))),
      p.modo === 'entrega' ? el('p', { textContent: `${p.rua}, ${p.numero}${p.complemento ? ` (${p.complemento})` : ''}, ${p.bairro}` }) : null,
      el('p', { textContent: [
        p.desconto ? `Desconto ${reais(p.desconto)} (${p.motivo_desconto})` : '',
        p.modo === 'entrega' ? (p.taxa === null ? 'Taxa a combinar' : `Taxa ${reais(p.taxa)}`) : '',
        `${p.pagamento}${p.troco ? `, troco para ${p.troco}` : ''}`,
      ].filter(Boolean).join('. ') + '.' }),
      p.telefone ? el('p', { textContent: `WhatsApp ${mostrarTelefone(p.telefone)}${p.indicado_por ? `, indicação de ${mostrarTelefone(p.indicado_por)}` : ''}` }) : null,
      p.obs ? el('p', { textContent: `Observação: ${p.obs}` }) : null,
      el('p', {}, el('strong', { textContent: `Total ${reais(p.total)}${p.modo === 'entrega' && p.taxa === null ? ' + entrega' : ''}` })),
      p.total_visto !== null && p.total_visto !== p.total ? el('p', { className: 'erro', textContent: `Atenção: na mensagem do cliente o total era ${reais(p.total_visto)}. O valor certo pelo cardápio é o de cima.${p.nota ? ` ${p.nota}` : ''}` }) : null,
      el('div', { className: 'acoes' },
        el('label', { className: 'campo', textContent: 'Situação' }, situacao),
        novoBotaoApagar(`Apagar pedido de ${p.nome}`, async () => {
          await ok(db.from('pedidos').delete().eq('id', p.id).select('id').single());
          lista.splice(lista.indexOf(p), 1);
          li.remove();
          resumir();
          recado('Pedido apagado.');
        })));
    return li;
  }));
}
$('#periodo').addEventListener('change', () => tentar(null, verPedidos));
$('#atualizar').addEventListener('click', (e) => tentar(e.currentTarget, verPedidos));
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !loja) return;
  if (!$('#pedidos').hidden) tentar(null, verPedidos);
  if (!$('#agenda').hidden && !$('#agenda :focus')) tentar(null, verAgenda);
});

// ---------- Agenda ----------
const cucasDe = (p) => p.itens.reduce((t, i) => t + i.qtd, 0);
const plural = (n) => `${n} ${n === 1 ? 'cuca' : 'cucas'}`;

function linhaDoDia(dia, limite, pedidas) {
  const texto = el('p');
  const escolha = el('select', { ariaLabel: `Limite de ${porExtenso(dia)}` }, new Option('Sem limite', ''), new Option('Não faço cucas', 0),
    ...Array.from({ length: Math.max(40, limite ?? 0) }, (_, i) => new Option(`Até ${plural(i + 1)}`, i + 1)));
  const pintar = () => {
    escolha.value = limite ?? '';
    texto.className = limite !== null && pedidas > limite ? 'erro' : '';
    texto.textContent = limite === null ? (pedidas ? `${plural(pedidas)} em pedidos` : 'Nenhum pedido')
      : limite === 0 ? (pedidas ? `Fechado, mas já há ${plural(pedidas)} em pedidos` : 'Fechado para encomendas')
        : pedidas > limite ? `${plural(pedidas)} em pedidos, ${pedidas - limite} acima do limite`
          : `${plural(pedidas)} em pedidos, ${pedidas === limite ? 'dia lotado' : `${pedidas === limite - 1 ? 'cabe' : 'cabem'} mais ${limite - pedidas}`}`;
  };
  escolha.addEventListener('change', () => tentar(escolha, async () => {
    const novo = escolha.value === '' ? null : Number(escolha.value);
    try {
      await ok(novo === null ? db.from('dias').delete().eq('dia', dia) : db.from('dias').upsert({ dia, limite: novo }));
      limite = novo;
      recado(`${porExtenso(dia)}: ${escolha.selectedOptions[0].text.toLowerCase()}.`);
    } finally { pintar(); }
  }));
  pintar();
  return el('li', { className: 'dia', id: 'dia-' + dia }, el('div', {}, el('h2', { textContent: `${porExtenso(dia)}${dia === hoje() ? ' (hoje)' : ''}` }), texto), el('div', { className: 'campo' }, escolha));
}

let diasExtras = [];
async function verAgenda() {
  const [dias, pedidos] = await Promise.all([
    ok(db.from('dias').select().gte('dia', hoje()).limit(LIMITE)),
    ok(db.from('pedidos').select('data,itens').neq('situacao', 'cancelado').gte('data', hoje()).limit(LIMITE)),
  ]);
  const proximos = Array.from({ length: 14 }, (_, i) => diasAtras(-i));
  const mostrar = [...new Set([...proximos, ...dias.map((d) => d.dia), ...pedidos.map((p) => p.data), ...diasExtras])].filter((d) => d >= hoje()).sort();
  $('#lista-dias').replaceChildren(...mostrar.map((dia) => linhaDoDia(dia, dias.find((d) => d.dia === dia)?.limite ?? null,
    pedidos.filter((p) => p.data === dia).reduce((t, p) => t + cucasDe(p), 0))));
  $('#f-dia').dia.min = hoje();
  $('#f-dia').dia.max = diasAtras(-366);
}
aoEnviar('#f-dia', async (f) => {
  const dia = f.dia.value;
  diasExtras.push(dia);
  await verAgenda();
  f.reset();
  $(`#dia-${dia} select`).focus();
});

// ---------- Clientes ----------
let clientes = [];
const lerPremios = () => db.from('cupons').select().not('telefone', 'is', null).eq('usado', false).or(`valido_ate.is.null,valido_ate.gte.${hoje()}`).order('avisado').order('id');
const SITE = 'https://cuca-do-ale.github.io/';
const abrirZap = (telefone, nome, texto) => window.open(`https://wa.me/${telefone}?text=${encodeURIComponent(texto.replaceAll('{nome}', nome.split(' ')[0]))}`, '_blank', 'noopener');
const mensagemDe = (oferta) => `Oi, {nome}! Aqui é da Cuca do Alê. ${oferta}\n\nPeça pelo site: ${SITE}\n\nSe não quiser mais receber promoções, é só me avisar.`;
const ofertaDoCupom = (c) => `Use o cupom ${c.codigo} e ganhe ${c.percentual}% de desconto${c.valido_ate ? ` até ${dataCurta(c.valido_ate)}` : ''}.`;
const ofertaDoSabor = (s) => `A cuca de ${s.nome} ${s.promo_de > hoje() ? `entra em promoção em ${dataCurta(s.promo_de)}` : 'está em promoção'}: de ${reais(s.preco)} por ${reais(s.promo_preco)}${s.promo_ate ? `, até ${dataCurta(s.promo_ate)}` : ''}.`;
let divulgar = ''; // escolhido na aba Promoções
// Rascunho: o celular pode descartar esta página enquanto o WhatsApp está aberto.
let rascunho = { texto: '', gerado: '', oferta: '', escolha: '' };
try { rascunho = JSON.parse(sessionStorage.getItem('promo')) ?? rascunho; } catch { /* sem armazenamento: vale só nesta visita */ }
function guardarRascunho(muda) {
  Object.assign(rascunho, muda);
  try { sessionStorage.setItem('promo', JSON.stringify(rascunho)); } catch { /* idem */ }
}
$('#texto-promo').addEventListener('input', (e) => guardarRascunho({ texto: e.target.value }));

async function verClientes() {
  const [lista, premios] = await Promise.all([ok(db.rpc('listar_clientes')), ok(lerPremios()), lerCupons(), lerSabores()]);
  clientes = lista;
  const ofertas = [
    ...sabores.filter((s) => s.promo_preco && s.disponivel && !(s.promo_ate && s.promo_ate < hoje())).map((s) => [`s${s.id}`, `Promoção: ${s.nome}`, ofertaDoSabor(s)]),
    ...cupons.filter((c) => c.ativo && !(c.valido_ate && c.valido_ate < hoje())).map((c) => [`c${c.id}`, `Cupom ${c.codigo}`, ofertaDoCupom(c)]),
  ];
  const campo = $('#divulgar'), antes = divulgar || rascunho.escolha;
  campo.replaceChildren(new Option('Mensagem livre', ''), ...ofertas.map(([v, t]) => new Option(t, v)));
  const oferta = () => ofertas.find(([v]) => v === campo.value)?.[2] ?? '';
  campo.onchange = () => {
    const texto = mensagemDe(oferta());
    $('#texto-promo').value = texto;
    guardarRascunho({ texto, gerado: texto, oferta: oferta(), escolha: campo.value });
  };
  if (ofertas.some(([v]) => v === antes)) campo.value = antes;
  if (divulgar || !rascunho.texto || rascunho.texto === rascunho.gerado) campo.onchange();
  else {
    $('#texto-promo').value = rascunho.texto;
    if (oferta() !== rascunho.oferta) recado('A promoção desta mensagem mudou ou acabou. Confira o texto antes de enviar.', true);
    guardarRascunho({ oferta: oferta(), escolha: campo.value });
  }
  divulgar = '';

  $('#premios').hidden = !premios.length;
  $('#lista-premios').replaceChildren(...premios.map((c) => {
    const cliente = clientes.find((x) => x.telefone === c.telefone), indicou = c.origem.startsWith('indicacao');
    const b = el('button', { type: 'button', className: 'secundario', textContent: c.avisado ? 'Avisar de novo' : 'Avisar', ariaLabel: `Avisar ${cliente.nome}` });
    b.addEventListener('click', () => {
      abrirZap(c.telefone, cliente.nome, `Oi, {nome}! Aqui é da Cuca do Alê. ${indicou ? 'Obrigado por indicar seus amigos!' : 'Obrigado por comprar com a gente este mês!'} Você ganhou ${c.percentual}% de desconto em uma cuca do próximo pedido.\n\nSeu cupom: *${c.codigo}* (vale uma vez, até ${dataCurta(c.valido_ate)})\n\nPeça pelo site: ${SITE}`);
      tentar(b, async () => {
        await ok(db.from('cupons').update({ avisado: true }).eq('id', c.id).select('id').single());
        b.textContent = 'Avisar de novo';
      });
    });
    return el('li', { className: 'premio acoes' }, el('div', {}, el('strong', { textContent: cliente.nome }),
      el('p', { textContent: `${c.percentual}% em uma cuca, ${indicou ? 'por indicar amigos' : 'pela fidelidade'}, até ${dataCurta(c.valido_ate)}. Cupom ${c.codigo}.${cliente.aceita_promo ? '' : ' Não aceitou promoções.'}` })), b);
  }));
  listarClientes();
}

const FILTROS = {
  todos: [null, null, () => true],
  mes: ['Quantas ou mais', 2, (c, n) => c.cucas_mes >= n],
  sumidos: ['Há quantos dias', 30, (c, n) => !!c.ultima && c.ultima <= diasAtras(n)],
  indicaram: ['Quantos amigos ou mais', 1, (c, n) => c.amigos >= n],
};
function listarClientes() {
  const [rotulo, , passa] = FILTROS[$('#filtro').value], n = Number($('#filtro-n').value) || 1;
  $('#campo-n').hidden = !rotulo;
  $('#rotulo-n').textContent = rotulo ?? '';
  const lista = clientes.filter((c) => passa(c, n)), aceitam = lista.filter((c) => c.aceita_promo).length;
  $('#resumo-clientes').textContent = !clientes.length ? 'Nenhum cliente ainda. Eles entram aqui quando você marca um pedido como entregue.'
    : `${lista.length} ${lista.length === 1 ? 'cliente' : 'clientes'}, ${aceitam} ${aceitam === 1 ? 'aceita' : 'aceitam'} promoções.${clientes.length === LIMITE ? ` Mostrando só os ${LIMITE} primeiros.` : ''}`;
  $('#lista-clientes').replaceChildren(...lista.map(cartaoDoCliente));
}
function cartaoDoCliente(c) {
  const enviar = el('button', { type: 'button', className: 'secundario', textContent: 'Enviar', ariaLabel: `Enviar para ${c.nome}`, hidden: !c.aceita_promo });
  const ultimo = el('p', {});
  const mostrarUltimo = () => { ultimo.textContent = !c.aceita_promo ? 'Não aceita promoções.' : c.avisado_em ? `Última promoção em ${dataCurta(agoraEmBrasilia(new Date(c.avisado_em)).dia)}.` : 'Nenhuma promoção enviada.'; };
  mostrarUltimo();
  enviar.addEventListener('click', () => {
    const texto = $('#texto-promo').value.trim();
    if (!texto || texto === mensagemDe('').trim()) return recado('Escolha o que divulgar ou escreva a mensagem antes de enviar.', true);
    abrirZap(c.telefone, c.nome, texto);
    tentar(enviar, async () => {
      const agora = new Date().toISOString();
      await ok(db.from('clientes').update({ avisado_em: agora }).eq('telefone', c.telefone).select('telefone').single());
      c.avisado_em = agora;
      mostrarUltimo();
      enviar.textContent = 'Enviar de novo';
    });
  });
  const aceita = el('input', { type: 'checkbox', checked: c.aceita_promo });
  aceita.addEventListener('change', () => tentar(aceita, async () => {
    try {
      await ok(db.from('clientes').update({ aceita_promo: aceita.checked }).eq('telefone', c.telefone).select('telefone').single());
      c.aceita_promo = aceita.checked;
      enviar.hidden = !c.aceita_promo;
      mostrarUltimo();
    } finally { aceita.checked = c.aceita_promo; }
  }));
  return el('li', { className: 'cliente' },
    el('div', { className: 'acoes' }, el('div', {}, el('strong', { textContent: c.nome }), el('p', { textContent: mostrarTelefone(c.telefone) })), enviar),
    el('p', { textContent: `${c.cucas_mes} no mês, ${c.cucas_total} no total.${c.ultima ? ` Última compra em ${dataCurta(c.ultima)}.` : ''}${c.amigos ? ` Indicou ${c.amigos}.` : ''}` }), ultimo,
    el('div', { className: 'acoes' }, el('label', { className: 'marca' }, aceita, 'Aceita promoções'),
      novoBotaoApagar(`Apagar cliente ${c.nome}`, async () => {
        await ok(db.rpc('apagar_cliente', { telefone: c.telefone }));
        recado('Cliente apagado, com os cupons dele. Os pedidos continuam, sem o WhatsApp.');
        await verClientes();
      })));
}
$('#filtro').addEventListener('change', () => { $('#filtro-n').value = FILTROS[$('#filtro').value][1] ?? ''; listarClientes(); });
$('#filtro-n').addEventListener('input', listarClientes);
const botaoDivulgar = (valor, rotulo) => {
  const b = el('button', { type: 'button', className: 'avisar', textContent: 'Enviar aos clientes', ariaLabel: `Enviar aos clientes: ${rotulo}` });
  b.addEventListener('click', () => tentar(b, async () => { divulgar = valor; scrollTo(0, 0); await irPara('clientes'); }));
  return b;
};

// ---------- Sabores ----------
let editor = {}; // o que está aberto; quem espera a rede guarda o seu, para não gravar no sabor errado
const lerSabores = async () => { sabores = await ok(db.from('sabores').select().order('preco').order('ordem').order('id')); };
const miniatura = (s) => (s.foto ? el('img', { src: urlDaFoto(s.foto), alt: '' }) : el('img', { src: `../img/fatia-${s.fatia}.webp`, alt: '', className: 'desenho' }));

async function verSabores() {
  await lerSabores();
  $('#lista-sabores').replaceChildren(...sabores.map((s) => {
    const b = el('button', { type: 'button', className: 'item' }, miniatura(s),
      el('span', {}, el('strong', { textContent: s.nome }), s.disponivel ? null : el('small', { className: 'fora', textContent: 'Fora do cardápio' })),
      el('span', { textContent: reais(s.preco) }));
    b.addEventListener('click', () => editar(s));
    return el('li', {}, b);
  }));
}
function mostrarPrevia(src) {
  $('#previa').hidden = $('#tirar-foto').hidden = !src;
  if (src) $('#previa').src = src; else $('#previa').removeAttribute('src');
}
function editar(s) {
  const f = $('#f-sabor');
  editor = { sabor: s, foto: null, tirar: false };
  f.reset();
  preencher(f, s ?? { disponivel: true, novo: true, fatia: 'farofa' });
  mostrarPrevia(s?.foto ? urlDaFoto(s.foto) : null);
  $('#t-editor').textContent = s ? s.nome : 'Novo sabor';
  $('#apagar-sabor').hidden = !s;
  $('#editor').showModal();
  $('#editor').scrollTop = 0;
}
$('#novo-sabor').addEventListener('click', () => editar(null));
$('#editor .fechar').addEventListener('click', () => $('#editor').close());

// Foto de celular tem vários MB; reduz antes de enviar.
async function reduzir(arquivo) {
  const img = await createImageBitmap(arquivo).catch(() => { throw new Error('não consegui abrir essa foto. Tente outra, em JPG ou PNG.'); });
  const escala = Math.min(1, 1200 / Math.max(img.width, img.height));
  const tela = el('canvas', { width: Math.round(img.width * escala), height: Math.round(img.height * escala) });
  const c = tela.getContext('2d');
  c.fillStyle = '#fdeccd'; c.fillRect(0, 0, tela.width, tela.height);
  c.drawImage(img, 0, 0, tela.width, tela.height);
  const gerar = (tipo) => new Promise((r) => tela.toBlob(r, tipo, 0.82));
  const webp = await gerar('image/webp');
  return webp?.type === 'image/webp' ? webp : gerar('image/jpeg'); // Safari não gera WebP
}
$('#f-sabor').arquivo.addEventListener('change', (e) => tentar($('#f-sabor .principal'), async () => {
  const arquivo = e.target.files[0];
  if (!arquivo) return;
  const este = editor;
  let foto;
  try { foto = await reduzir(arquivo); } catch (erro) { if (este === editor) e.target.value = ''; throw erro; }
  if (este !== editor) return;
  Object.assign(este, { foto, tirar: false });
  mostrarPrevia(URL.createObjectURL(foto));
}));
$('#tirar-foto').addEventListener('click', () => { Object.assign(editor, { foto: null, tirar: true }); $('#f-sabor').arquivo.value = ''; mostrarPrevia(null); });

const fotos = db.storage.from('fotos');
const apagarFoto = (nome) => fotos.remove([nome]).then(({ error }) => error && console.error(error)); // sobra de foto não atrapalha o cardápio

aoEnviar('#f-sabor', async (f) => {
  const este = editor, { sabor, foto, tirar } = este, dados = valores(f), antiga = sabor?.foto;
  let enviada = null;
  if (foto) {
    enviada = `${crypto.randomUUID()}.${foto.type === 'image/webp' ? 'webp' : 'jpg'}`;
    await ok(fotos.upload(enviada, foto, { contentType: foto.type, cacheControl: '31536000' }));
    dados.foto = enviada;
  } else if (tirar) dados.foto = null;
  try {
    if (sabor) await ok(db.from('sabores').update(dados).eq('id', sabor.id).select('id').single());
    else await ok(db.from('sabores').insert({ ...dados, ordem: Math.max(0, ...sabores.map((s) => s.ordem)) + 10 }).select('id').single());
  } catch (e) {
    if (enviada && e.code) await apagarFoto(enviada); // sem código foi a rede: o sabor pode ter sido salvo com esta foto
    throw e;
  }
  if (antiga && 'foto' in dados) await apagarFoto(antiga);
  if (este === editor) $('#editor').close();
  recado('Sabor salvo. Já está no cardápio.');
  await verSabores();
});
botaoApagar($('#apagar-sabor'), async () => {
  const este = editor, s = este.sabor;
  await ok(db.from('sabores').delete().eq('id', s.id).select('id').single());
  if (s.foto) await apagarFoto(s.foto);
  if (este === editor) $('#editor').close();
  recado(`${s.nome} saiu do cardápio.`);
  await verSabores();
});

// ---------- Promoções ----------
async function salvarLoja(dados, texto) {
  loja = await ok(db.from('loja').update(dados).eq('id', 1).select().single());
  recado(texto);
}
const prazo = (de, ate) => [de && `de ${dataCurta(de)}`, ate && `até ${dataCurta(ate)}`].filter(Boolean).join(' ') || 'sem prazo';

// Os cupons pessoais ficam na aba Clientes.
const lerCupons = async () => { cupons = await ok(db.from('cupons').select().is('telefone', null).order('codigo')); };

async function verPromocoes() {
  [loja] = await Promise.all([ok(db.from('loja').select().single()), listarPromocoes()]);
  preencher($('#f-aviso'), loja);
  for (const f of ['#f-quantidade', '#f-fidelidade', '#f-indicacao']) preencher($(f), loja);
}
// Só as listas: atualizar os formulários aqui apagaria um aviso ainda não salvo.
async function listarPromocoes() {
  await Promise.all([lerCupons(), lerSabores()]);
  $('#f-promo').elements.id.replaceChildren(...sabores.map((s) => new Option(`${s.nome} (${reais(s.preco)})`, s.id)));
  $('#lista-promos').replaceChildren(...sabores.filter((s) => s.promo_preco).map((s) => el('li', { className: 'item sem-foto' },
    el('span', {}, el('strong', { textContent: s.nome }),
      el('small', { textContent: `${reais(s.preco)} por ${reais(s.promo_preco)}, ${prazo(s.promo_de, s.promo_ate)}` }),
      noPrazo(s.promo_de, s.promo_ate, hoje()) ? null : el('small', { className: 'fora', textContent: s.promo_ate && s.promo_ate < hoje() ? 'Encerrada' : 'Ainda não começou' }),
      !s.disponivel || (s.promo_ate && s.promo_ate < hoje()) ? null : botaoDivulgar(`s${s.id}`, `promoção de ${s.nome}`)),
    novoBotaoApagar(`Apagar promoção de ${s.nome}`, async () => {
      await ok(db.from('sabores').update({ promo_preco: null, promo_de: null, promo_ate: null }).eq('id', s.id).select('id').single());
      recado('Promoção apagada.');
      await listarPromocoes();
    }))));
  $('#lista-cupons').replaceChildren(...cupons.map((c) => {
    const ativo = el('input', { type: 'checkbox', checked: c.ativo }), divulga = botaoDivulgar(`c${c.id}`, `cupom ${c.codigo}`);
    divulga.hidden = !c.ativo;
    ativo.addEventListener('change', () => tentar(ativo, async () => {
      try {
        await ok(db.from('cupons').update({ ativo: ativo.checked }).eq('id', c.id).select('id').single());
        c.ativo = ativo.checked;
        divulga.hidden = !c.ativo;
        recado(`Cupom ${c.codigo} ${c.ativo ? 'ligado' : 'desligado'}.`);
      } finally { ativo.checked = c.ativo; }
    }));
    return el('li', { className: 'item sem-foto' },
      el('span', {}, el('strong', { textContent: `${c.codigo}: ${c.percentual}%` }), el('small', { textContent: prazo(null, c.valido_ate) }),
        c.valido_ate && c.valido_ate < hoje() ? el('small', { className: 'fora', textContent: 'Vencido' }) : null,
        el('label', { className: 'marca' }, ativo, 'Ligado'),
        c.valido_ate && c.valido_ate < hoje() ? null : divulga),
      novoBotaoApagar(`Apagar cupom ${c.codigo}`, async () => {
        await ok(db.from('cupons').delete().eq('id', c.id).select('id').single());
        recado('Cupom apagado.');
        await listarPromocoes();
      }));
  }));
}
aoEnviar('#f-aviso', (f) => salvarLoja(valores(f), 'Aviso salvo.'));
aoEnviar('#f-quantidade', (f) => salvarLoja(valores(f), 'Desconto salvo.'));
aoEnviar('#f-fidelidade', (f) => salvarLoja(valores(f), 'Fidelidade salva.'));
aoEnviar('#f-indicacao', (f) => salvarLoja(valores(f), 'Indicação salva.'));
aoEnviar('#f-promo', async (f) => {
  const { id, ...promo } = valores(f);
  await ok(db.from('sabores').update(promo).eq('id', id).select('id').single());
  f.reset();
  recado('Promoção salva. Toque em "Enviar aos clientes" para divulgar.');
  await listarPromocoes();
});
aoEnviar('#f-cupom', async (f) => {
  const dados = valores(f);
  await ok(db.from('cupons').insert({ ...dados, codigo: dados.codigo.toUpperCase() }).select('id').single());
  f.reset();
  recado('Cupom criado. Toque em "Enviar aos clientes" para divulgar.');
  await listarPromocoes();
});

// ---------- Loja ----------
async function verLoja() {
  loja = await ok(db.from('loja').select().single());
  preencher($('#f-loja'), { ...loja, whatsapp: loja.whatsapp.slice(2) });
}
aoEnviar('#f-loja', async (f) => {
  const dados = valores(f), numero = dados.whatsapp.replace(/\D/g, '');
  await salvarLoja({ ...dados, whatsapp: numero.length > 11 ? numero : '55' + numero }, 'Dados da loja salvos.');
  await verLoja();
});
aoEnviar('#f-senha', async (f) => {
  await ok(db.auth.updateUser({ password: f.senha.value }));
  f.reset();
  // A troca desconecta os outros aparelhos; os avisos deles param junto.
  const { data: { session } } = await db.auth.getSession();
  await ok(db.from('aparelhos').delete().eq('user_id', session.user.id).neq('endpoint', (await inscricao())?.endpoint ?? ''));
  recado('Senha trocada. Os outros aparelhos precisam entrar de novo.');
});

abrir().catch((e) => { $('#carregando').textContent = explicar(e); });
