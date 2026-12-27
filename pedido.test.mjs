import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { acharKm, agoraEmBrasilia, descontoDe, erroNaData, lerTelefone, mensagem, precoDe, primeiraData, primeiraLivre, taxaDeEntrega, telefoneDeFora } from './pedido.js';

test('hora de Brasília, inclusive na virada do dia', () => {
  assert.deepEqual(agoraEmBrasilia(new Date('2026-12-26T02:30:00Z')), { dia: '2026-12-25', hora: 23 });
  assert.deepEqual(agoraEmBrasilia(new Date('2026-12-26T03:05:00Z')), { dia: '2026-12-26', hora: 0 });
});

test('agenda: dia fechado, com limite e sem limite', () => {
  const agora = { dia: '2026-12-25', hora: 9 }, vagas = { '2026-12-25': 0, '2026-12-26': 2 };
  assert.equal(primeiraLivre(agora, 17, vagas), '2026-12-26');
  assert.equal(primeiraLivre(agora, 17, vagas, 3), '2026-12-27');
  assert.match(erroNaData('2026-12-25', agora, 17, vagas, 1), /Não há mais encomendas.*26\/12/);
  assert.equal(erroNaData('2026-12-26', agora, 17, vagas, 2), '');
  assert.match(erroNaData('2026-12-26', agora, 17, vagas, 3), /mais 2 cucas.*para 3 cucas é.*27\/12/);
  assert.equal(erroNaData('2026-12-27', agora, 17, vagas, 99), '');
});

test('pedido até as 17h sai hoje; depois, amanhã', () => {
  const sexta = (hora) => ({ dia: '2026-12-25', hora });
  assert.equal(primeiraData(sexta(16), 17), '2026-12-25');
  assert.equal(primeiraData(sexta(17), 17), '2026-12-26');
  assert.equal(primeiraData({ dia: '2026-12-31', hora: 20 }, 17), '2027-01-01');
  assert.match(erroNaData('2026-12-25', sexta(17), 17), /amanhã/);
  assert.match(erroNaData('2026-12-24', sexta(9), 17), /passou/);
  assert.equal(erroNaData('2026-12-28', sexta(18), 17), '');
  assert.ok(erroNaData('', sexta(9), 17));
});

test('taxa: grátis até 5 km, R$ 6 no sexto, R$ 1,50 por km seguinte, a combinar acima de 10 km', () => {
  const t = { gratis_ate: 5, minimo: 6, por_km: 1.5, max_km: 10 };
  assert.deepEqual([1, 5, 5.1, 6, 6.1, 9.3, 10, 10.1, null].map((k) => taxaDeEntrega(k, t)), [0, 0, 6, 6, 7.5, 12, 12, null, null]);
});

test('distância pela rua e número, com o bairro como reserva', () => {
  const d = { bairros: { Centro: 1, Petrópolis: 4 }, ruas: { 'Rua Morom': { Centro: [[100, 1.2], [900, 2.4]], Petrópolis: [[41, 4.4]] } } };
  assert.equal(acharKm(d, 'Centro', 'Rua Morom', '899'), 1.2);
  assert.equal(acharKm(d, 'Centro', 'r. môrom', '900'), 2.4);
  assert.equal(acharKm(d, 'Centro', 'Morom', '5'), 1.2);
  assert.equal(acharKm(d, 'Petrópolis', 'Rua Morom', '900'), 4.4);
  assert.equal(acharKm(d, 'Petrópolis', 'Rua Nova', '10'), 4);
  assert.equal(acharKm(d, 'Centro', 'Rua Morom', 's/n'), 1);
  assert.equal(acharKm(d, 'Centro', 'Rua Morom', '1.300'), 2.4);
  assert.equal(acharKm({ bairros: { A: 9 }, ruas: { 'Avenida Brasil Oeste': { A: [[1, 2]] }, 'Avenida Brasil Leste': { B: [[1, 5]] } } }, 'A', 'Avenida Brasil', '50'), 2);
  assert.equal(acharKm(d, 'Outro', 'Rua Morom', '10'), null);
  assert.equal(acharKm(null, 'Centro', 'Rua Morom', '10'), null);
});

test('mensagem soma a taxa, ou avisa que falta combinar', () => {
  const p = { codigo: 'A3F9', desconto: { valor: 0, motivo: '' }, itens: [{ nome: 'Uva', qtd: 2, preco: 25 }], nome: 'Ana', telefone: '5554996595252', data: '2026-12-26', modo: 'entrega', rua: 'Rua Morom', numero: '10',
    bairro: 'Centro', km: 3.4, taxa: 10, pagamento: 'Dinheiro', troco: 'R$ 100' };
  const m = mensagem(p);
  for (const s of ['#A3F9', '(54) 99659-5252', '2x Uva: R$ 50,00', 'sábado', 'R$ 10,00 (3,4 km', 'troco para R$ 100', '*Total: R$ 60,00*']) assert.ok(m.includes(s), s + '\n' + m);
  const comDesconto = mensagem({ ...p, desconto: { valor: 5, motivo: 'cupom X' } });
  assert.ok(comDesconto.includes('Desconto (cupom X): -R$ 5,00') && comDesconto.includes('*Total: R$ 55,00*'));
  assert.ok(mensagem({ ...p, taxa: 0 }).includes('Grátis (3,4 km'));
  assert.ok(mensagem({ ...p, km: null, taxa: null }).endsWith('*Total: R$ 50,00* + entrega'));
  assert.ok(mensagem({ ...p, modo: 'retirada' }).endsWith('*Total: R$ 50,00*'));
});

test('preço promocional só vale dentro do período', () => {
  const s = { preco: 30, promo_preco: 25, promo_de: '2026-12-20', promo_ate: '2026-12-25' };
  assert.deepEqual(['2026-12-19', '2026-12-20', '2026-12-25', '2026-12-26'].map((d) => precoDe(s, d)), [30, 25, 25, 30]);
  assert.equal(precoDe({ ...s, promo_de: null, promo_ate: null }, '2030-01-01'), 25);
  assert.equal(precoDe({ preco: 30, promo_preco: null }, '2026-12-25'), 30);
});

test('vale o maior desconto, sem somar', () => {
  const loja = { desconto_a_partir: 3, desconto_percentual: 10 }, itens = (qtd) => [{ qtd, preco: 25.5 }];
  assert.deepEqual(descontoDe(itens(2), loja), { valor: 0, motivo: '' });
  assert.equal(descontoDe(itens(3), loja).valor, 7.65);
  assert.deepEqual(descontoDe(itens(3), loja, { codigo: 'CUCA20', percentual: 20 }), { valor: 15.3, motivo: 'cupom CUCA20' });
  assert.equal(descontoDe(itens(3), loja, { codigo: 'X', percentual: 5 }).valor, 7.65);
  assert.equal(descontoDe(itens(9), { desconto_a_partir: null }).valor, 0);
  const varios = [{ qtd: 2, preco: 25 }, { qtd: 1, preco: 20 }], premio = { codigo: 'P', percentual: 50, uma_cuca: true };
  assert.deepEqual(descontoDe(varios, {}, premio), { valor: 10, motivo: 'cupom P em uma cuca' });
  assert.deepEqual(descontoDe(varios, {}, null, 20), { valor: 4, motivo: 'indicação, em uma cuca' });
  assert.equal(descontoDe(varios, loja, { ...premio, percentual: 30 }, 20).motivo, '3 cucas ou mais');
  assert.equal(descontoDe([], {}, premio, 20).valor, 0);
});

test('a cópia de segurança do cardápio está completa', () => {
  const { loja, sabores } = JSON.parse(readFileSync(new URL('./copia.json', import.meta.url)));
  assert.match(loja.whatsapp, /^55\d{10,11}$/);
  assert.ok(sabores.length && sabores.every((s) => s.id && s.nome && s.preco > 0));
});

test('data com o ano errado é recusada, como no banco', () => {
  assert.equal(erroNaData('2027-10-03', { dia: '2026-10-02', hora: 10 }, 17), '');
  assert.notEqual(erroNaData('2028-10-02', { dia: '2026-10-02', hora: 10 }, 17), '');
});

test('WhatsApp digitado de vários jeitos vira o mesmo número', () => {
  for (const t of ['(54) 99659-5252', '54996595252', '+55 54 99659-5252', '054 99659 5252', '99659-5252']) assert.equal(lerTelefone(t), '5554996595252', t);
  assert.equal(lerTelefone('54 3311-2233'), '555433112233');
  assert.ok(telefoneDeFora('+595 981 123456') && !telefoneDeFora('+55 54 99659-525') && !telefoneDeFora('595981123456'));
  assert.equal(lerTelefone('(55) 99999-1234'), '5555999991234'); // DDD 55, de Santa Maria
  for (const t of ['', '123', 'abc', '5499999123', '9659-5252', '+595 981 123456', '54 1234-5678', '1234567890123456']) assert.equal(lerTelefone(t), '', t);
});
