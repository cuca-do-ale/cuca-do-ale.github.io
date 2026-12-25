import { bairros, base, grupos, loja } from './cardapio.js';
import { acharKm, agoraEmBrasilia, erroNaData, mensagem, precoDaEntrega, primeiraData, reais, taxaDeEntrega } from './pedido.js';

const $ = (s) => document.querySelector(s);
const MAX = 20;
const sabores = grupos.flatMap((g) => g.sabores.map((s) => ({ ...s, preco: g.preco })));
const plural = (n) => `${n} ${n === 1 ? 'cuca' : 'cucas'}`;

let pedido = {};
try {
  const salvo = JSON.parse(localStorage.getItem('pedido')) ?? {};
  for (const s of sabores) if (salvo[s.nome] > 0) pedido[s.nome] = Math.min(MAX, Math.trunc(salvo[s.nome]));
} catch { /* sem armazenamento: o pedido só vale nesta visita */ }

// ---------- Cardápio ----------
function ficha(s) {
  return `
    <p><strong>Massa:</strong> ${base.MASSA}.</p>
    ${s.recheio ? `<p><strong>Recheio:</strong> ${s.recheio}.</p>` : ''}
    <p>${s.cobertura ? `<strong>Cobertura:</strong> ${s.cobertura}.` : `<strong>Farofa:</strong> ${base.FAROFA}.`}</p>
    <p><strong>Alérgicos: contém trigo, ovo, leite${s.alergicos ? `, ${s.alergicos}` : ''} e derivados.${s.podeConter ? ` Pode conter ${s.podeConter}.` : ''} Contém glúten. Contém lactose.</strong></p>
    ${s.kcal ? `<p>Uma fatia de 100 g tem cerca de ${s.kcal} kcal.</p>` : ''}`;
}

const botoes = (nome) => `
  <div class="botoes" data-nome="${nome}">
    <button type="button" class="redondo" data-muda="-1" aria-label="Tirar uma cuca: ${nome}">−</button>
    <span class="qtd" aria-live="polite"></span>
    <button type="button" class="redondo mais" data-muda="1" aria-label="Adicionar ao pedido: ${nome}">+</button>
  </div>`;

$('#cardapio').innerHTML = grupos.map((g) => `
  <section class="grupo" id="p${g.preco}" aria-labelledby="t${g.preco}">
    <header><h2 class="fita" id="t${g.preco}">${reais(g.preco)}</h2><img src="img/fatia-${g.fatia}.webp" alt="" width="124" height="112" loading="lazy" style="object-fit:contain"></header>
    <ul class="sabores">${g.sabores.map((s) => `
      <li class="sabor">
        <details>
          <summary>
            <h3>${s.nome}${s.novo ? ' <span class="selo">Novo</span>' : ''}</h3>
            ${s.de ? `<span class="de" lang="de">${s.de}</span>` : ''}
            ${s.salgada ? '<span class="aviso-sabor">Salgada</span>' : ''}
            <span class="ver"></span>
          </summary>
          <div class="ficha">${ficha(s)}</div>
        </details>
        ${botoes(s.nome)}
      </li>`).join('')}
    </ul>
  </section>`).join('');
$('#atalhos').innerHTML = grupos.map((g) => `<li><a href="#p${g.preco}" aria-label="Cucas de ${reais(g.preco)}">R$ ${g.preco}</a></li>`).join('');

// ---------- Pedido ----------
const form = $('form'), janela = $('dialog'), campo = form.elements;
const itens = () => sabores.filter((s) => pedido[s.nome]).map((s) => ({ nome: s.nome, preco: s.preco, qtd: pedido[s.nome] }));
let enderecos = null, carregando = null, dataEscolhida = '';

campo.bairro.insertAdjacentHTML('beforeend', bairros.map((b) => `<option>${b}</option>`).join('') + '<option value="Outro bairro">Outro (taxa a combinar)</option>');

function entrega() {
  const { bairro, rua, numero } = campo;
  if (campo.modo.value !== 'entrega') return { km: null, taxa: 0 };
  if (!bairro.value || !rua.value.trim() || !numero.value.trim()) return { km: null, taxa: null, falta: true };
  const km = acharKm(enderecos, bairro.value, rua.value, numero.value);
  return { km, taxa: taxaDeEntrega(km, loja.tele) };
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
  $('#t-subtotal').textContent = reais(soma);
  $('#linha-taxa').hidden = !ehEntrega;
  $('#t-taxa').textContent = falta ? 'informe o endereço' : taxa === null ? 'a combinar' : `${precoDaEntrega(taxa)} (${String(km).replace('.', ',')} km)`;
  $('#t-total').textContent = reais(soma + (taxa ?? 0)) + (ehEntrega && taxa === null ? ' + entrega' : '');
  $('#dica-taxa').hidden = !ehEntrega;
}

function listarItens() {
  $('.itens').innerHTML = itens().map((i) => `<li><span>${i.nome}<small>${reais(i.preco)} cada</small></span>${botoes(i.nome)}</li>`).join('');
}

function ajustarData() {
  const agora = agoraEmBrasilia(), min = primeiraData(agora, loja.horaLimite);
  campo.data.min = min;
  campo.data.value = erroNaData(dataEscolhida, agora, loja.horaLimite) ? min : dataEscolhida;
  marcar(campo.data, '');
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-muda]');
  if (!b) return;
  const { nome } = b.parentElement.dataset;
  pedido[nome] = Math.min(MAX, Math.max(0, (pedido[nome] ?? 0) + Number(b.dataset.muda)));
  if (!pedido[nome]) delete pedido[nome];
  try { localStorage.setItem('pedido', JSON.stringify(pedido)); } catch { /* idem */ }
  $('#enviado').hidden = true;
  if (janela.open && !pedido[nome]) {
    listarItens();
    if (itens().length) $('.itens button:not([hidden])').focus(); else janela.close();
  }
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
  if (campo.modo.value === 'entrega') carregarEnderecos();
  janela.showModal();
  janela.scrollTop = 0;
});
$('.fechar').addEventListener('click', () => janela.close());

form.addEventListener('input', (e) => {
  marcar(e.target, '');
  $('#enviado').hidden = true;
  if (e.target.name === 'data') dataEscolhida = campo.data.value;
  if (e.target.name === 'modo' && campo.modo.value === 'entrega') carregarEnderecos();
  if (e.target.name === 'bairro') listarRuas();
  mostrar();
});

function marcar(el, texto) {
  const erro = document.getElementById('erro-' + el.name);
  if (!erro) return;
  erro.textContent = texto;
  erro.hidden = !texto;
  if (texto) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const ehEntrega = campo.modo.value === 'entrega';
  const erros = [
    [campo.data, erroNaData(campo.data.value, agoraEmBrasilia(), loja.horaLimite)],
    [campo.bairro, ehEntrega && !campo.bairro.value && 'Escolha o bairro.'],
    [campo.rua, ehEntrega && !campo.rua.value.trim() && 'Informe a rua.'],
    [campo.numero, ehEntrega && !campo.numero.value.trim() && 'Informe o número.'],
    [campo.nome, !campo.nome.value.trim() && 'Informe seu nome.'],
  ];
  erros.forEach(([el, t]) => marcar(el, t || ''));
  const primeiro = erros.find(([, t]) => t);
  if (primeiro) return primeiro[0].focus();

  const v = (n) => campo[n].value.trim();
  const texto = mensagem({
    itens: itens(), ...entrega(), modo: campo.modo.value, data: campo.data.value, nome: v('nome'), bairro: v('bairro'), rua: v('rua'),
    numero: v('numero'), complemento: v('complemento'), pagamento: campo.pagamento.value,
    troco: campo.pagamento.value === 'Dinheiro' ? v('troco') : '', obs: v('obs'),
  });
  const url = `https://wa.me/${loja.whatsapp}?text=${encodeURIComponent(texto)}`;
  $('#enviado a').href = url;
  $('#enviado').hidden = false;
  if (!window.open(url, '_blank')) location.href = url;
});

$('#limpar').addEventListener('click', () => {
  pedido = {};
  try { localStorage.removeItem('pedido'); } catch { /* idem */ }
  janela.close();
  mostrar();
  focarCardapio();
});

// ---------- Prazo no topo ----------
function mostrarPrazo() {
  $('.prazo').textContent = agoraEmBrasilia().hora < loja.horaLimite
    ? `Peça até as ${loja.horaLimite}h e receba hoje, por volta ${loja.horaEntrega}.`
    : `Pedidos feitos agora são para amanhã, por volta ${loja.horaEntrega}.`;
}
mostrarPrazo();
document.addEventListener('visibilitychange', mostrarPrazo);
document.querySelectorAll('.limite').forEach((el) => { el.textContent = `${loja.horaLimite}h`; });
$('#hora-entrega').textContent = loja.horaEntrega;
const t = loja.tele;
$('#regra-taxa').textContent = `Grátis até ${t.gratisAte} km. Acima disso, ${reais(t.minimo)} até ${t.gratisAte + 1} km e mais ${reais(t.porKm)} a cada km seguinte. Acima de ${t.maxKm} km, combinamos pelo WhatsApp.`;
$('#retirada').textContent = `Retirada sem taxa. ${loja.retirada} Combine o horário por lá também.`;
$('#onde-retirar').textContent = `Sem taxa. ${loja.retirada}`;
mostrar();
