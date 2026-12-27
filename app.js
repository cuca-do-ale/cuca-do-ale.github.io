import { carregarCardapio, conferirCupom, criarPedido, lerAgenda, urlDaFoto } from './banco.js';
import { acharKm, agoraEmBrasilia, cabem, descontoDe, erroNaData, lerTelefone, mensagem, mostrarTelefone, noPrazo, porExtenso, precoDaEntrega, precoDe, primeiraData, primeiraLivre, reais, taxaDeEntrega, telefoneDeFora, ultimaData } from './pedido.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const MAX = 20;
const plural = (n) => `${n} ${n === 1 ? 'cuca' : 'cucas'}`;
const hoje = () => agoraEmBrasilia().dia;

const BAIRROS = ['Annes', 'Boqueirão', 'Centro', 'Cruzeiro', 'Integração', 'José Alexandre Zachia', 'Lucas Araújo',
  'Nenê Graeff', 'Petrópolis', 'Planaltina', 'Roselândia', 'Santa Marta', 'São Cristóvão', 'São José', 'São Luiz Gonzaga',
  'Valinhos', 'Vera Cruz', 'Victor Issler', 'Vila Luíza', 'Vila Mattos', 'Vila Rodrigues', 'Vila Santa Maria'];

// Identifica o último pedido enviado, para uma correção não virar outro pedido no histórico.
let chave = null, mudou = true;
try { chave = JSON.parse(localStorage.getItem('enviado')); } catch { /* sem armazenamento */ }
const jaEnviou = () => !!chave && Date.now() - chave.em < 72e5;

// Dias com limite de cucas. Se a consulta falhar vale a anterior, e o banco marca o pedido que passar.
let agenda = [];
const atualizarAgenda = () => lerAgenda(jaEnviou() ? chave.id : null).then((a) => { agenda = a; }, () => {});

const abertaEm = Date.now();
const [{ loja, sabores }] = await Promise.all([carregarCardapio(), atualizarAgenda()]);
const zap = `https://wa.me/${loja.whatsapp}`;

let pedido = {};
try {
  const salvo = JSON.parse(localStorage.getItem('pedido')) ?? {};
  for (const s of sabores) if (salvo[s.nome] > 0) pedido[s.nome] = Math.min(MAX, Math.trunc(salvo[s.nome]));
} catch { /* sem armazenamento: o pedido só vale nesta visita */ }

// ---------- Cardápio ----------
function ficha(s) {
  return `
    ${s.foto ? `<img class="foto" src="${urlDaFoto(s.foto)}" alt="Cuca de ${esc(s.nome)}" loading="lazy">` : ''}
    ${s.descricao ? `<p>${esc(s.descricao)}</p>` : ''}
    <p><strong>Massa:</strong> ${esc(loja.massa)}.</p>
    ${s.recheio ? `<p><strong>Recheio:</strong> ${esc(s.recheio)}.</p>` : ''}
    <p>${s.cobertura ? `<strong>Cobertura:</strong> ${esc(s.cobertura)}.` : `<strong>Farofa:</strong> ${esc(loja.farofa)}.`}</p>
    <p><strong>Alérgicos: contém trigo, ovo, leite${s.alergicos ? `, ${esc(s.alergicos)}` : ''} e derivados.${s.pode_conter ? ` Pode conter ${esc(s.pode_conter)}.` : ''} Contém glúten. Contém lactose.</strong></p>
    ${s.kcal ? `<p>Uma fatia de 100 g tem cerca de ${s.kcal} kcal.</p>` : ''}`;
}

function promocao(s) {
  if (precoDe(s, hoje()) === s.preco) return '';
  const ate = s.promo_ate ? ` até ${s.promo_ate.slice(8)}/${s.promo_ate.slice(5, 7)}` : '';
  return `<span class="promo"><s>${reais(s.preco)}</s> <strong>${reais(s.promo_preco)}</strong>${ate}</span>`;
}

const botoes = (nome) => `
  <div class="botoes" data-nome="${esc(nome)}">
    <button type="button" class="redondo" data-muda="-1" aria-label="Tirar uma cuca: ${esc(nome)}">−</button>
    <span class="qtd" aria-live="polite"></span>
    <button type="button" class="redondo mais" data-muda="1" aria-label="Adicionar ao pedido: ${esc(nome)}">+</button>
  </div>`;

const precos = [...new Set(sabores.map((s) => s.preco))].sort((a, b) => a - b);
const idDo = (preco) => 'p' + String(preco).replace('.', '-');
$('#cardapio').innerHTML = precos.map((preco) => {
  const grupo = sabores.filter((s) => s.preco === preco);
  return `
  <section class="grupo" id="${idDo(preco)}" aria-labelledby="t${idDo(preco)}">
    <header><h2 class="fita" id="t${idDo(preco)}">${reais(preco)}</h2><img src="img/fatia-${esc(grupo[0].fatia)}.webp" alt="" width="124" height="112" loading="lazy" style="object-fit:contain"></header>
    <ul class="sabores">${grupo.map((s) => `
      <li class="sabor">
        <details>
          <summary>
            ${s.foto ? `<img class="mini" src="${urlDaFoto(s.foto)}" alt="" width="72" height="72" loading="lazy">` : ''}
            <div>
              <h3>${esc(s.nome)}${s.novo ? ' <span class="selo">Novo</span>' : ''}</h3>
              ${promocao(s)}
              ${s.em_alemao ? `<span class="de" lang="de">${esc(s.em_alemao)}</span>` : ''}
              ${s.salgada ? '<span class="aviso-sabor">Salgada</span>' : ''}
              <span class="ver"></span>
            </div>
          </summary>
          <div class="ficha">${ficha(s)}</div>
        </details>
        ${botoes(s.nome)}
      </li>`).join('')}
    </ul>
  </section>`;
}).join('') || '<p class="nota">Nenhum sabor disponível agora. Fale com a gente pelo WhatsApp.</p>';
$('#atalhos').innerHTML = precos.map((p) => `<li><a href="#${idDo(p)}" aria-label="Cucas de ${reais(p)}">${reais(p).replace(',00', '')}</a></li>`).join('');

const avisos = [];
if (loja.aviso && noPrazo(loja.aviso_de, loja.aviso_ate, hoje())) avisos.push(loja.aviso);
if (loja.desconto_a_partir) avisos.push(`Levando ${loja.desconto_a_partir} cucas ou mais, você ganha ${loja.desconto_percentual}% de desconto.`);
$('#avisos').replaceChildren(...avisos.map((t) => Object.assign(document.createElement('p'), { textContent: t })));
$('#avisos').hidden = !avisos.length;

// ---------- Pedido ----------
const form = $('form'), janela = $('dialog'), campo = form.elements;
const itens = () => sabores.filter((s) => pedido[s.nome]).map((s) => ({ id: s.id, nome: s.nome, preco: precoDe(s, hoje()), qtd: pedido[s.nome] }));
const quantas = () => itens().reduce((t, i) => t + i.qtd, 0);
const vagas = () => Object.fromEntries(agenda.map((d) => [d.dia, jaEnviou() && campo.reenvio.value !== 'outro' ? d.corrigindo : d.livres]));
const problemaNaData = () => erroNaData(campo.data.value, agoraEmBrasilia(), loja.hora_limite, vagas(), quantas());
let enderecos = null, carregando = null, dataEscolhida = '';
let cupom = null; // { codigo, percentual, uma_cuca } já conferido
const codigo = () => chave.id.slice(0, 4).toUpperCase();

campo.bairro.insertAdjacentHTML('beforeend', BAIRROS.map((b) => `<option>${b}</option>`).join('') + '<option value="Outro bairro">Outro (taxa a combinar)</option>');

function entrega() {
  const { bairro, rua, numero } = campo;
  if (campo.modo.value !== 'entrega') return { km: null, taxa: 0 };
  if (!bairro.value || !rua.value.trim() || !numero.value.trim()) return { km: null, taxa: null, falta: true };
  const km = acharKm(enderecos, bairro.value, rua.value, numero.value);
  return { km, taxa: taxaDeEntrega(km, loja) };
}

// O banco confere se é mesmo a primeira compra; aqui não dá para saber sem expor quem é cliente.
function descontoAmigo() {
  const quem = lerTelefone(campo.indicado_por.value);
  return quem && quem !== lerTelefone(campo.telefone.value) ? loja.amigo_percentual : null;
}

function mostrar() {
  const lista = itens(), qtd = lista.reduce((t, i) => t + i.qtd, 0), soma = lista.reduce((t, i) => t + i.qtd * i.preco, 0);
  document.querySelectorAll('.botoes').forEach((el) => {
    const n = pedido[el.dataset.nome] ?? 0;
    el.children[0].hidden = el.children[1].hidden = !n;
    el.children[1].textContent = n;
    el.children[2].disabled = n >= MAX;
  });
  $('.barra').hidden = !qtd;
  document.body.classList.toggle('com-pedido', qtd > 0);
  $('.barra p').innerHTML = `${plural(qtd)}<b>${reais(soma)}</b>`;

  const ehEntrega = campo.modo.value === 'entrega', { km, taxa, falta } = entrega();
  $('#endereco').hidden = !ehEntrega;
  $('#endereco').disabled = !ehEntrega;
  $('#retirada').hidden = ehEntrega;
  $('#campo-troco').hidden = campo.pagamento.value !== 'Dinheiro';
  const desconto = descontoDe(lista, loja, cupom, descontoAmigo());
  $('#t-subtotal').textContent = reais(soma);
  $('#linha-desconto').hidden = !desconto.valor;
  $('#t-desconto').textContent = `-${reais(desconto.valor)} (${desconto.motivo})`;
  $('#linha-taxa').hidden = !ehEntrega;
  $('#t-taxa').textContent = falta ? 'informe o endereço' : taxa === null ? 'a combinar' : `${precoDaEntrega(taxa)} (${String(km).replace('.', ',')} km)`;
  $('#t-total').textContent = reais(soma - desconto.valor + (taxa ?? 0)) + (ehEntrega && taxa === null ? ' + entrega' : '');
  $('#dica-taxa').hidden = !ehEntrega;
  $('#cupom-ok').hidden = !cupom;
  if (cupom) $('#cupom-ok').textContent = desconto.motivo.startsWith('cupom')
    ? `Cupom aplicado: ${cupom.percentual}% de desconto${cupom.uma_cuca ? ' em uma cuca, a de menor preço' : ''}.` : 'Você já tem um desconto igual ou maior neste pedido. Vale só o maior.';
  $('#ja-enviado').hidden = !(jaEnviou() && mudou);
  if (jaEnviou()) $('#codigo').textContent = codigo();
  const livres = cabem(vagas(), campo.data.value);
  $('#dica-data').hidden = livres === Infinity || !$('#erro-data').hidden;
  $('#dica-data').textContent = `Ainda dá para encomendar ${plural(livres)} para este dia.`;
}

function listarItens() {
  $('.itens').innerHTML = itens().map((i) => `<li><span>${esc(i.nome)}<small>${reais(i.preco)} cada</small></span>${botoes(i.nome)}</li>`).join('');
}

function ajustarData() {
  const agora = agoraEmBrasilia(), min = primeiraData(agora, loja.hora_limite);
  campo.data.min = min;
  campo.data.max = ultimaData(agora);
  if (!dataEscolhida || erroNaData(dataEscolhida, agora, loja.hora_limite)) {
    dataEscolhida = '';
    campo.data.value = primeiraLivre(agora, loja.hora_limite, vagas(), quantas()) ?? min;
  }
  marcar(campo.data, problemaNaData());
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-muda]');
  if (!b) return;
  const { nome } = b.parentElement.dataset;
  pedido[nome] = Math.min(MAX, Math.max(0, (pedido[nome] ?? 0) + Number(b.dataset.muda)));
  if (!pedido[nome]) delete pedido[nome];
  try { localStorage.setItem('pedido', JSON.stringify(pedido)); } catch { /* idem */ }
  mudou = true;
  $('#enviado').hidden = true;
  if (janela.open && !pedido[nome]) {
    listarItens();
    if (itens().length) $('.itens button:not([hidden])').focus(); else janela.close();
  }
  if (janela.open) marcar(campo.data, problemaNaData());
  mostrar();
  if (!itens().length && !b.isConnected) focarCardapio();
  else if (b.hidden) b.parentElement.querySelector('.mais').focus();
});
// A barra some com o pedido vazio e levaria o foco junto.
const focarCardapio = () => $('#cardapio .mais').focus({ preventScroll: true });

function carregarEnderecos() {
  carregando ??= fetch('enderecos.json').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => {
    enderecos = d;
    if (!d) carregando = null; // tenta de novo na próxima vez
    listarRuas();
    mostrar();
  });
  return carregando;
}
function listarRuas() {
  $('#ruas').replaceChildren(...Object.keys(enderecos?.ruas ?? {}).filter((r) => enderecos.ruas[r][campo.bairro.value]).map((r) => new Option(r, r)));
}

$('#abrir').addEventListener('click', () => {
  mostrarPrazo();
  $('#enviado').hidden = true;
  listarItens();
  ajustarData();
  mostrar();
  atualizarAgenda().then(() => { mostrarPrazo(); ajustarData(); mostrar(); });
  if (campo.modo.value === 'entrega') carregarEnderecos();
  janela.showModal();
  janela.scrollTop = 0;
});
$('.fechar').addEventListener('click', () => janela.close());

form.addEventListener('input', (e) => {
  marcar(e.target, '');
  $('#enviado').hidden = true;
  if (e.target.name === 'cupom') cupom = null;
  if (e.target.name !== 'reenvio') mudou = true;
  if (e.target.name === 'data') dataEscolhida = campo.data.value;
  if (e.target.name === 'data' || e.target.name === 'reenvio') marcar(campo.data, problemaNaData());
  if (e.target.name === 'modo' && campo.modo.value === 'entrega') carregarEnderecos();
  if (e.target.name === 'bairro') listarRuas();
  mostrar();
});

async function aplicarCupom() {
  const codigo = campo.cupom.value.trim().toUpperCase();
  if (!codigo) return marcar(campo.cupom, 'Digite o código do cupom.');
  $('#aplicar').disabled = true;
  try {
    const valido = await conferirCupom(codigo, jaEnviou() ? chave.id : null);
    if (campo.cupom.value.trim().toUpperCase() !== codigo) return; // mudou enquanto conferia
    cupom = valido && { codigo, ...valido };
    marcar(campo.cupom, valido ? '' : 'Este cupom não existe, já venceu ou já foi usado.');
    $('#enviado').hidden = true;
    mostrar();
  } catch {
    marcar(campo.cupom, 'Não deu para conferir o cupom agora. Tente de novo.');
  } finally {
    $('#aplicar').disabled = false;
  }
}
$('#aplicar').addEventListener('click', aplicarCupom);
campo.cupom.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); aplicarCupom(); } });

function marcar(el, texto) {
  const erro = document.getElementById('erro-' + el.name);
  if (!erro) return;
  erro.textContent = texto;
  erro.hidden = !texto;
  if (texto) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
}

function erroNaIndicacao() {
  const texto = campo.indicado_por.value.trim(), quem = lerTelefone(texto);
  if (!texto) return '';
  if (!quem) return 'Confira o número, com DDD, ou deixe em branco.';
  return quem === lerTelefone(campo.telefone.value) ? 'Informe o WhatsApp de quem indicou, não o seu.' : '';
}
// Mostra o número como foi entendido, para o cliente conferir o DDD.
for (const el of [campo.telefone, campo.indicado_por]) el.addEventListener('change', () => { const t = lerTelefone(el.value); if (t) el.value = mostrarTelefone(t); });

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const ehEntrega = campo.modo.value === 'entrega';
  const correcao = jaEnviou() && mudou && campo.reenvio.value === 'corrigir';
  const mesmo = jaEnviou() && (correcao || !mudou);
  const erros = [
    [campo.data, problemaNaData()],
    [campo.bairro, ehEntrega && !campo.bairro.value && 'Escolha o bairro.'],
    [campo.rua, ehEntrega && !campo.rua.value.trim() && 'Informe a rua.'],
    [campo.numero, ehEntrega && !campo.numero.value.trim() && 'Informe o número.'],
    [campo.nome, !campo.nome.value.trim() && 'Informe seu nome.'],
    [campo.telefone, !lerTelefone(campo.telefone.value) && !telefoneDeFora(campo.telefone.value) && 'Confira seu WhatsApp: DDD e número completo.'],
    [campo.indicado_por, erroNaIndicacao()],
    [campo.cupom, campo.cupom.value.trim() && !cupom && 'Toque em Aplicar para usar o cupom, ou apague o código.'],
    [campo.cupom, (!jaEnviou() || campo.reenvio.value === 'outro') && cupom?.uma_cuca && chave?.cupom === cupom.codigo && 'Este cupom vale uma vez e já está no seu pedido anterior. Apague o código.'],
    [campo.reenvio[0], jaEnviou() && mudou && !campo.reenvio.value && 'Diga se é uma correção ou outro pedido.'],
  ];
  erros.forEach(([el]) => marcar(el, ''));
  erros.filter(([, t]) => t).forEach(([el, t]) => marcar(el, t));
  const primeiro = erros.find(([, t]) => t);
  if (primeiro) return primeiro[0].focus();

  const v = (n) => campo[n].value.trim();
  const anterior = chave;
  chave = { id: mesmo ? chave.id : crypto.randomUUID(), em: Date.now() };
  const lista = itens(), desconto = descontoDe(lista, loja, cupom, descontoAmigo()), { km, taxa } = entrega();
  const p = {
    nome: v('nome'), telefone: lerTelefone(v('telefone')), aceita_promo: campo.aceita_promo.checked, indicado_por: lerTelefone(v('indicado_por')), data: campo.data.value, modo: campo.modo.value, bairro: v('bairro'), rua: v('rua'), numero: v('numero'),
    complemento: v('complemento'), km, pagamento: campo.pagamento.value, troco: campo.pagamento.value === 'Dinheiro' ? v('troco') : '', obs: v('obs'),
  };
  if (cupom && desconto.motivo.startsWith('cupom')) chave.cupom = cupom.codigo;
  const texto = mensagem({ ...p, telefoneDigitado: v('telefone'), itens: lista, desconto, taxa, codigo: codigo(), correcao });
  const total = lista.reduce((t, i) => t + i.qtd * i.preco, 0) - desconto.valor + (taxa ?? 0);
  const guardar = (espera) => criarPedido({ ...p, espera, chave: chave.id, cupom: cupom?.codigo, total, itens: lista.map(({ id, nome, qtd }) => ({ id, nome, qtd })) });
  const insistir = () => guardar().catch(() => setTimeout(() => guardar().catch(() => {}), 3000));
  mudou = false;
  if (cabem(vagas(), p.data) === Infinity) insistir(); // sem esperar: o WhatsApp precisa abrir no toque
  else { // dia com limite: garante o lugar antes de abrir o WhatsApp
    const botao = $('form > .principal');
    botao.disabled = true;
    try {
      await Promise.race([guardar(true), new Promise((_, falhar) => setTimeout(falhar, 4000, new Error('demorou')))]);
    } catch (erro) {
      if (erro.message === 'sem_vaga') {
        chave = anterior;
        mudou = true;
        await atualizarAgenda();
        marcar(campo.data, problemaNaData() || 'Este dia acabou de lotar. Escolha outra data.');
        mostrar();
        return campo.data.focus();
      }
      insistir(); // sem resposta: o pedido segue pela conversa
    } finally { botao.disabled = false; }
    atualizarAgenda();
  }
  try { localStorage.setItem('enviado', JSON.stringify(chave)); } catch { /* idem */ }
  const url = `${zap}?text=${encodeURIComponent(texto)}`;
  $('#enviado a').href = url;
  $('#enviado').hidden = false;
  campo.reenvio.forEach((r) => { r.checked = false; });
  mostrar();
  if (!window.open(url, '_blank')) location.href = url;
});

$('#limpar').addEventListener('click', () => {
  pedido = {};
  chave = cupom = null;
  campo.cupom.value = '';
  try { localStorage.removeItem('pedido'); localStorage.removeItem('enviado'); } catch { /* idem */ }
  janela.close();
  mostrar();
  focarCardapio();
});

// ---------- Prazo no topo ----------
function mostrarPrazo() {
  const agora = agoraEmBrasilia(), dia = primeiraLivre(agora, loja.hora_limite, vagas());
  $('.prazo').textContent = dia === agora.dia ? `Peça até as ${loja.hora_limite}h e receba hoje, por volta ${loja.hora_entrega}.`
    : dia && dia === primeiraData(agora, loja.hora_limite) ? `Pedidos feitos agora são para amanhã, por volta ${loja.hora_entrega}.`
      : dia ? `Pedidos feitos agora são a partir de ${porExtenso(dia)}, por volta ${loja.hora_entrega}.` : 'Sem datas livres para encomendas no momento.';
}
mostrarPrazo();
document.addEventListener('visibilitychange', () => {
  mostrarPrazo();
  if (!document.hidden) atualizarAgenda().then(mostrarPrazo);
  // Aba esquecida aberta: recarrega para não mostrar preço antigo.
  if (!document.hidden && !janela.open && Date.now() - abertaEm > 18e5) location.reload();
});
document.querySelectorAll('.limite').forEach((el) => { el.textContent = `${loja.hora_limite}h`; });
$('#hora-entrega').textContent = loja.hora_entrega;
$('#regra-taxa').textContent = `Grátis até ${loja.gratis_ate} km. Acima disso, ${reais(loja.minimo)} até ${loja.gratis_ate + 1} km e mais ${reais(loja.por_km)} a cada km seguinte. Acima de ${loja.max_km} km, combinamos pelo WhatsApp.`;
document.querySelectorAll('.zap').forEach((el) => { el.href = zap; el.textContent = `WhatsApp ${mostrarTelefone(loja.whatsapp)}`; });
$('#retirada').textContent = `Retirada sem taxa. ${loja.retirada} Combine o horário por lá também.`;
$('#onde-retirar').textContent = `Sem taxa. ${loja.retirada}`;
function explicarPrograma(classe, texto) {
  document.querySelectorAll(classe).forEach((el) => { el.hidden = false; });
  $('dd' + classe).textContent = texto;
}
if (loja.fidelidade_cucas) explicarPrograma('.fidelidade', `Levou ${plural(loja.fidelidade_cucas)} no mês? Você ganha um cupom de ${loja.fidelidade_percentual}% em uma cuca do próximo pedido.`);
if (loja.indicacao_amigos) {
  const n = loja.indicacao_amigos;
  explicarPrograma('.indicacao', `A cada ${n === 1 ? 'amigo que comprar' : `${n} amigos que comprarem`} e informar${n === 1 ? '' : 'em'} o seu WhatsApp, você ganha um cupom de ${loja.indicacao_percentual}% em uma cuca.${loja.amigo_percentual ? ` Cada amigo ganha ${loja.amigo_percentual}% em uma cuca na primeira compra.` : ''}`);
  $('#quem-indicou').hidden = false;
  $('#dica-amigo').textContent = loja.amigo_percentual ? `Na sua primeira compra, você ganha ${loja.amigo_percentual}% de desconto em uma cuca.` : 'Quem te indicou fica mais perto de ganhar um desconto.';
}
mostrar();
