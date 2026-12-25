import test from 'node:test';
import assert from 'node:assert/strict';
import { acharKm, agoraEmBrasilia, erroNaData, mensagem, primeiraData, taxaDeEntrega } from './pedido.js';
import { bairros, grupos, loja } from './cardapio.js';

test('hora de Brasília, inclusive na virada do dia', () => {
  assert.deepEqual(agoraEmBrasilia(new Date('2026-12-26T02:30:00Z')), { dia: '2026-12-25', hora: 23 });
  assert.deepEqual(agoraEmBrasilia(new Date('2026-12-26T03:05:00Z')), { dia: '2026-12-26', hora: 0 });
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
  const t = { gratisAte: 5, minimo: 6, porKm: 1.5, maxKm: 10 };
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
  const p = { itens: [{ nome: 'Uva', qtd: 2, preco: 25 }], nome: 'Ana', data: '2026-12-26', modo: 'entrega', rua: 'Rua Morom', numero: '10',
    bairro: 'Centro', km: 3.4, taxa: 10, pagamento: 'Dinheiro', troco: 'R$ 100' };
  const m = mensagem(p);
  for (const s of ['2x Uva: R$ 50,00', 'sábado', 'R$ 10,00 (3,4 km', 'troco para R$ 100', '*Total: R$ 60,00*']) assert.ok(m.includes(s), s + '\n' + m);
  assert.ok(mensagem({ ...p, taxa: 0 }).includes('Grátis (3,4 km'));
  assert.ok(mensagem({ ...p, km: null, taxa: null }).endsWith('*Total: R$ 50,00* + entrega'));
  assert.ok(mensagem({ ...p, modo: 'retirada' }).endsWith('*Total: R$ 50,00*'));
});

test('cardápio igual ao cartaz: 22 sabores, 7 preços, nomes sem repetir', () => {
  const nomes = grupos.flatMap((g) => g.sabores.map((s) => s.nome));
  assert.deepEqual(grupos.map((g) => g.preco), [15, 20, 25, 30, 35, 40, 45]);
  assert.equal(new Set(nomes).size, nomes.length);
  assert.equal(nomes.length, 22);
  assert.match(loja.whatsapp, /^55\d{11}$/);
  assert.equal(bairros.length, 22);
});
