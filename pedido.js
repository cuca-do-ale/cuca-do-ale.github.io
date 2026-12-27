// Regras do pedido, sem tela. Testes: node --test
export const reais = (v) => 'R$ ' + v.toFixed(2).replace('.', ',');

export const precoDaEntrega = (v) => (v === 0 ? 'Grátis' : reais(v));

export const normalizar = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const unico = (l) => (l.length === 1 ? l[0] : undefined);
const TIPOS = /^(rua|r|avenida|av|travessa|tv|estrada|rodovia|beco) /;

export function agoraEmBrasilia(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour) };
}

const utc = (dia) => new Date(dia + 'T00:00:00Z');
const somar = (dia, n) => new Date(utc(dia).getTime() + n * 864e5).toISOString().slice(0, 10);
export const porExtenso = (dia) => utc(dia).toLocaleDateString('pt-BR', { timeZone: 'UTC', weekday: 'long', day: '2-digit', month: '2-digit' });

export const primeiraData = ({ dia, hora }, horaLimite) => (hora < horaLimite ? dia : somar(dia, 1));

export const ultimaData = ({ dia }) => somar(dia, 366);

// vagas: { dia: cucas que ainda cabem }. Dia fora da lista não tem limite.
export const cabem = (vagas, dia) => vagas[dia] ?? Infinity;
export function primeiraLivre(agora, horaLimite, vagas, qtd = 1) {
  for (let d = primeiraData(agora, horaLimite); d <= ultimaData(agora); d = somar(d, 1)) if (cabem(vagas, d) >= qtd) return d;
}

export function erroNaData(data, agora, horaLimite, vagas = {}, qtd = 1) {
  if (!data) return 'Escolha a data.';
  if (data < primeiraData(agora, horaLimite)) {
    return data === agora.dia ? `Pedidos para hoje vão até as ${horaLimite}h. Escolha a partir de amanhã.` : 'Escolha uma data que ainda não passou.';
  }
  if (data > ultimaData(agora)) return 'Confira o ano da data.';
  const livres = cabem(vagas, data);
  if (livres >= qtd) return '';
  const proxima = primeiraLivre(agora, horaLimite, vagas, qtd), dia = porExtenso(data);
  return (livres ? `Para ${dia}, só dá para encomendar mais ${livres} ${livres === 1 ? 'cuca' : 'cucas'}. Diminua o pedido ou escolha outra data.` : `Não há mais encomendas para ${dia}.`)
    + (proxima ? ` A data mais próxima${livres ? ` para ${qtd} cucas` : ''} é ${porExtenso(proxima)}.` : '');
}

// Distância até o endereço: pelo número na rua, ou pelo bairro quando a rua não está na lista.
export function acharKm(dados, bairro, rua, numero) {
  const doBairro = dados?.bairros[bairro];
  if (doBairro === undefined) return null;
  const alvo = normalizar(rua), semTipo = (s) => s.replace(TIPOS, '');
  const nomes = Object.keys(dados.ruas).filter((r) => dados.ruas[r][bairro]);
  const nome = nomes.find((r) => normalizar(r) === alvo) ?? nomes.find((r) => semTipo(normalizar(r)) === semTipo(alvo))
    ?? unico(nomes.filter((r) => normalizar(r).startsWith(alvo + ' '))); // "Avenida Brasil" → "Avenida Brasil Oeste"
  const n = parseInt(numero.replace(/\.(?=\d{3})/g, ''), 10);
  if (!nome || !(n > 0)) return doBairro;
  const trechos = dados.ruas[nome][bairro];
  return (trechos.findLast(([inicio]) => inicio <= n) ?? trechos[0])[1];
}

// As três contas abaixo se repetem no banco (privado.criar_pedido), que é quem vale no histórico. Mudou uma, mude a outra.
export function taxaDeEntrega(km, loja) { // null = a combinar
  if (km === null || km > loja.max_km) return null;
  return km <= loja.gratis_ate ? 0 : loja.minimo + loja.por_km * (Math.ceil(km) - loja.gratis_ate - 1);
}

export const noPrazo = (de, ate, dia) => (!de || de <= dia) && (!ate || dia <= ate);
export const precoDe = (s, dia) => (s.promo_preco && noPrazo(s.promo_de, s.promo_ate, dia) ? s.promo_preco : s.preco);

// Vale o maior desconto em reais; eles não se somam. A mesma conta está em privado.criar_pedido, no banco.
// cupom: { codigo, percentual, uma_cuca }; amigo: percentual da indicação, na cuca mais barata.
export function descontoDe(itens, loja, cupom, amigo) {
  const qtd = itens.reduce((t, i) => t + i.qtd, 0), precos = itens.map((i) => Math.round(i.preco * 100));
  const tudo = itens.reduce((t, i, n) => t + i.qtd * precos[n], 0), uma = itens.length ? Math.min(...precos) : 0;
  const opcoes = [];
  if (loja.desconto_a_partir && qtd >= loja.desconto_a_partir) opcoes.push([tudo, loja.desconto_percentual, `${loja.desconto_a_partir} cucas ou mais`]);
  if (cupom) opcoes.push([cupom.uma_cuca ? uma : tudo, cupom.percentual, `cupom ${cupom.codigo}${cupom.uma_cuca ? ' em uma cuca' : ''}`]);
  if (amigo) opcoes.push([uma, amigo, 'indicação, em uma cuca']);
  return opcoes.reduce((melhor, [base, pct, motivo]) => {
    const valor = Math.round((base * pct) / 100) / 100;
    return valor > melhor.valor ? { valor, motivo } : melhor;
  }, { valor: 0, motivo: '' });
}

// WhatsApp brasileiro só com dígitos (55 + DDD + número), ou '' se não der para entender. Sem DDD, vale o 54.
export function lerTelefone(texto) {
  let n = texto.replace(/\D/g, '').replace(/^0+/, '');
  if (n.length >= 12 && n.startsWith('55')) n = n.slice(2);
  if (n.length === 8 || n.length === 9) n = '54' + n;
  return /^[1-9]{2}(9\d{8}|[2-5]\d{7})$/.test(n) ? '55' + n : '';
}
// Número de outro país: aceito para falar com o cliente, mas fora da fidelidade e das indicações.
export const telefoneDeFora = (texto) => /^\s*\+(?!\s*55)/.test(texto) && /^\d{8,15}$/.test(texto.replace(/\D/g, ''));
export const mostrarTelefone = (t) => t.replace(/^55(\d\d)(\d+)(\d{4})$/, '($1) $2-$3');

export function mensagem(p) {
  const l = [`*${p.correcao ? 'Correção do pedido' : 'Pedido'} Cuca do Alê* #${p.codigo}`, ''];
  for (const i of p.itens) l.push(`${i.qtd}x ${i.nome}: ${reais(i.qtd * i.preco)}`);
  if (p.desconto.valor) l.push(`Desconto (${p.desconto.motivo}): -${reais(p.desconto.valor)}`);
  l.push('', `*Nome:* ${p.nome}`, `*WhatsApp:* ${p.telefone ? mostrarTelefone(p.telefone) : p.telefoneDigitado}`);
  if (p.indicado_por) l.push(`*Indicação de:* ${mostrarTelefone(p.indicado_por)}`);
  l.push(`*Data:* ${porExtenso(p.data)}`);
  if (p.modo === 'entrega') {
    l.push(`*Entrega:* ${p.rua}, ${p.numero}${p.complemento ? ` (${p.complemento})` : ''}, ${p.bairro}`);
    l.push(`*Taxa de entrega:* ${p.taxa === null ? 'a combinar' : `${precoDaEntrega(p.taxa)} (${String(p.km).replace('.', ',')} km, estimativa)`}`);
  } else l.push('*Retirada* no local');
  l.push(`*Pagamento:* ${p.pagamento}${p.troco ? `, troco para ${p.troco}` : ''}`);
  if (p.obs) l.push(`*Observações:* ${p.obs}`);
  const soma = p.itens.reduce((t, i) => t + i.qtd * i.preco, 0) - p.desconto.valor;
  l.push('', `*Total: ${reais(soma + (p.modo === 'entrega' ? p.taxa ?? 0 : 0))}*${p.modo === 'entrega' && p.taxa === null ? ' + entrega' : ''}`);
  return l.join('\n');
}
