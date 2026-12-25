import { CHAVE, URL_BANCO, urlDaFoto } from '../banco.js';
import { agoraEmBrasilia, noPrazo, porExtenso, reais } from '../pedido.js';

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
  await ok(db.auth.signOut({ scope: 'local' }).then(({ error }) => ({ error })));
})));

async function abrir() {
  const { data: { session } } = await db.auth.getSession();
  loja = session && await ok(db.from('loja').select().maybeSingle());
  $('#carregando').hidden = true;
  $('#entrar').hidden = !!session;
  $('#sem-acesso').hidden = !session || !!loja;
  $('#painel').hidden = !loja;
  if (loja) await irPara(['pedidos', 'sabores', 'promocoes', 'loja'].find((a) => '#' + a === location.hash) ?? 'pedidos');
}

const ABAS = { pedidos: verPedidos, sabores: verSabores, promocoes: verPromocoes, loja: verLoja };
async function irPara(aba) {
  document.querySelectorAll('[data-aba]').forEach((b) => (b.dataset.aba === aba ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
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
        recado(`Pedido de ${p.nome}: ${selo.textContent.toLowerCase()}.`);
      } finally { situacao.value = p.situacao; }
    }));
    const li = el('li', { className: 'pedido' },
      el('header', {}, el('h2', { textContent: `${p.nome} #${p.correcao_de || p.chave.slice(0, 4).toUpperCase()}` }), selo),
      p.correcao_de ? el('p', { className: 'erro', textContent: 'Correção: o cliente mudou este pedido depois que você tratou o primeiro. Vale este; cancele o anterior.' }) : null,
      el('p', { textContent: `${porExtenso(p.data)}, ${p.modo === 'entrega' ? 'entrega' : 'retirada'}` }),
      el('ul', {}, ...p.itens.map((i) => el('li', { textContent: `${i.qtd}x ${i.nome} (${reais(i.preco)} cada)${i.falta ? ' FORA DO CARDÁPIO, combine com o cliente' : ''}` }))),
      p.modo === 'entrega' ? el('p', { textContent: `${p.rua}, ${p.numero}${p.complemento ? ` (${p.complemento})` : ''}, ${p.bairro}` }) : null,
      el('p', { textContent: [
        p.desconto ? `Desconto ${reais(p.desconto)} (${p.motivo_desconto})` : '',
        p.modo === 'entrega' ? (p.taxa === null ? 'Taxa a combinar' : `Taxa ${reais(p.taxa)}`) : '',
        `${p.pagamento}${p.troco ? `, troco para ${p.troco}` : ''}`,
      ].filter(Boolean).join('. ') + '.' }),
      p.obs ? el('p', { textContent: `Observação: ${p.obs}` }) : null,
      el('p', {}, el('strong', { textContent: `Total ${reais(p.total)}${p.modo === 'entrega' && p.taxa === null ? ' + entrega' : ''}` })),
      p.total_visto !== null && p.total_visto !== p.total ? el('p', { className: 'erro', textContent: `Atenção: na mensagem do cliente o total era ${reais(p.total_visto)}. O valor certo pelo cardápio é o de cima.` }) : null,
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
  if (!document.hidden && loja && !$('#pedidos').hidden) tentar(null, verPedidos);
});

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

async function verPromocoes() {
  [loja] = await Promise.all([ok(db.from('loja').select().single()), listarPromocoes()]);
  preencher($('#f-aviso'), loja);
  preencher($('#f-quantidade'), loja);
}
// Só as listas: atualizar os formulários aqui apagaria um aviso ainda não salvo.
async function listarPromocoes() {
  [cupons] = await Promise.all([ok(db.from('cupons').select().order('codigo')), lerSabores()]);
  $('#f-promo').elements.id.replaceChildren(...sabores.map((s) => new Option(`${s.nome} (${reais(s.preco)})`, s.id)));
  $('#lista-promos').replaceChildren(...sabores.filter((s) => s.promo_preco).map((s) => el('li', { className: 'item sem-foto' },
    el('span', {}, el('strong', { textContent: s.nome }),
      el('small', { textContent: `${reais(s.preco)} por ${reais(s.promo_preco)}, ${prazo(s.promo_de, s.promo_ate)}` }),
      noPrazo(s.promo_de, s.promo_ate, hoje()) ? null : el('small', { className: 'fora', textContent: s.promo_ate && s.promo_ate < hoje() ? 'Encerrada' : 'Ainda não começou' })),
    novoBotaoApagar(`Apagar promoção de ${s.nome}`, async () => {
      await ok(db.from('sabores').update({ promo_preco: null, promo_de: null, promo_ate: null }).eq('id', s.id).select('id').single());
      recado('Promoção apagada.');
      await listarPromocoes();
    }))));
  $('#lista-cupons').replaceChildren(...cupons.map((c) => {
    const ativo = el('input', { type: 'checkbox', checked: c.ativo });
    ativo.addEventListener('change', () => tentar(ativo, async () => {
      try {
        await ok(db.from('cupons').update({ ativo: ativo.checked }).eq('id', c.id).select('id').single());
        c.ativo = ativo.checked;
        recado(`Cupom ${c.codigo} ${c.ativo ? 'ligado' : 'desligado'}.`);
      } finally { ativo.checked = c.ativo; }
    }));
    return el('li', { className: 'item sem-foto' },
      el('span', {}, el('strong', { textContent: `${c.codigo}: ${c.percentual}%` }), el('small', { textContent: prazo(null, c.valido_ate) }),
        c.valido_ate && c.valido_ate < hoje() ? el('small', { className: 'fora', textContent: 'Vencido' }) : null,
        el('label', { className: 'marca' }, ativo, 'Ligado')),
      novoBotaoApagar(`Apagar cupom ${c.codigo}`, async () => {
        await ok(db.from('cupons').delete().eq('id', c.id).select('id').single());
        recado('Cupom apagado.');
        await listarPromocoes();
      }));
  }));
}
aoEnviar('#f-aviso', (f) => salvarLoja(valores(f), 'Aviso salvo.'));
aoEnviar('#f-quantidade', (f) => salvarLoja(valores(f), 'Desconto salvo.'));
aoEnviar('#f-promo', async (f) => {
  const { id, ...promo } = valores(f);
  await ok(db.from('sabores').update(promo).eq('id', id).select('id').single());
  f.reset();
  recado('Promoção salva.');
  await listarPromocoes();
});
aoEnviar('#f-cupom', async (f) => {
  const dados = valores(f);
  await ok(db.from('cupons').insert({ ...dados, codigo: dados.codigo.toUpperCase() }).select('id').single());
  f.reset();
  recado('Cupom criado.');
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
  recado('Senha trocada.');
});

abrir().catch((e) => { $('#carregando').textContent = explicar(e); });
