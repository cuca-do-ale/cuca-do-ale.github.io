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

export function erroNaData(data, agora, horaLimite) {
  if (!data) return 'Escolha a data.';
  if (data < primeiraData(agora, horaLimite)) {
    return data === agora.dia ? `Pedidos para hoje vão até as ${horaLimite}h. Escolha a partir de amanhã.` : 'Escolha uma data que ainda não passou.';
  }
  return '';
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

// null = a combinar
export function taxaDeEntrega(km, { gratisAte, minimo, porKm, maxKm }) {
  if (km === null || km > maxKm) return null;
  return km <= gratisAte ? 0 : minimo + porKm * (Math.ceil(km) - gratisAte - 1);
}

export function mensagem(p) {
  const l = ['*Pedido Cuca do Alê*', ''];
  for (const i of p.itens) l.push(`${i.qtd}x ${i.nome}: ${reais(i.qtd * i.preco)}`);
  l.push('', `*Nome:* ${p.nome}`, `*Data:* ${porExtenso(p.data)}`);
  if (p.modo === 'entrega') {
    l.push(`*Entrega:* ${p.rua}, ${p.numero}${p.complemento ? ` (${p.complemento})` : ''}, ${p.bairro}`);
    l.push(`*Taxa de entrega:* ${p.taxa === null ? 'a combinar' : `${precoDaEntrega(p.taxa)} (${String(p.km).replace('.', ',')} km, estimativa)`}`);
  } else l.push('*Retirada* no local');
  l.push(`*Pagamento:* ${p.pagamento}${p.troco ? `, troco para ${p.troco}` : ''}`);
  if (p.obs) l.push(`*Observações:* ${p.obs}`);
  const soma = p.itens.reduce((t, i) => t + i.qtd * i.preco, 0);
  l.push('', `*Total: ${reais(soma + (p.modo === 'entrega' ? p.taxa ?? 0 : 0))}*${p.modo === 'entrega' && p.taxa === null ? ' + entrega' : ''}`);
  return l.join('\n');
}
