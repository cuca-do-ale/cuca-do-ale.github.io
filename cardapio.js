// Tudo o que muda no dia a dia fica aqui: sabores, preços, taxa de entrega e horários.
// Para tirar um sabor do cardápio, apague a linha dele.

export const loja = {
  whatsapp: '5554996595252',
  horaLimite: 17, // até esta hora o pedido sai no mesmo dia
  horaEntrega: 'das 20h às 20h30',
  retirada: 'O endereço é enviado pelo WhatsApp.',
  // Entrega grátis até "gratisAte" km. Passou disso, cobra "minimo" no primeiro km e soma "porKm" a cada km seguinte.
  // Conta só a ida, arredondada para cima. Acima de "maxKm" fica a combinar.
  tele: { gratisAte: 5, minimo: 6, porKm: 1.5, maxKm: 10 },
};

const MASSA = 'farinha de trigo, açúcar, ovo, leite, manteiga e fermento';
const FAROFA = 'farinha de trigo, açúcar e manteiga';

// alergicos: o que o sabor tem além de trigo, ovo e leite, que estão em todas.
// podeConter: depende da marca usada; confira no rótulo.
// kcal: estimativa por 100 g. novo: mostra o selo.
export const grupos = [
  { preco: 15, fatia: 'simples', sabores: [
    { nome: 'Sem recheio', de: 'Streuselkuchen', recheio: '', kcal: 390 },
  ] },
  { preco: 20, fatia: 'nata', sabores: [
    { nome: 'Nata', de: 'Sahne', recheio: 'coco com leite condensado', cobertura: 'nata com açúcar' },
  ] },
  { preco: 25, fatia: 'chocolate', sabores: [
    { nome: 'Uva', de: 'Traube', recheio: 'uva', kcal: 280 },
    { nome: 'Maçã', de: 'Apfel', recheio: 'maçã', kcal: 280 },
    { nome: 'Goiabada', de: 'Guave', recheio: 'goiabada', kcal: 360 },
    { nome: 'Doce de leite', recheio: 'doce de leite', kcal: 370 },
    { nome: 'Chocolate', de: 'Schokolade', recheio: 'chocolate', podeConter: 'soja', kcal: 470 },
    { nome: 'Banana com açúcar e canela', de: 'Banane mit Zimt', recheio: 'banana, açúcar e canela', kcal: 310 },
  ] },
  { preco: 30, fatia: 'farofa', sabores: [
    { nome: 'Abacaxi', de: 'Ananas', recheio: 'abacaxi', kcal: 270 },
    { nome: 'Banoffie', recheio: 'banana com doce de leite', kcal: 330 },
    { nome: 'Romeu e Julieta', recheio: 'requeijão com goiabada', kcal: 360 },
    { nome: 'Coco com leite condensado', de: 'Kokos', recheio: 'coco com leite condensado', kcal: 400 },
    { nome: 'Coco com doce de leite', de: 'Kokos', recheio: 'coco com doce de leite', kcal: 400 },
    { nome: 'Amendoim com doce de leite', de: 'Erdnuss', recheio: 'amendoim com doce de leite', alergicos: 'amendoim', kcal: 410 },
  ] },
  { preco: 35, fatia: 'farofa', sabores: [
    { nome: 'Prestígio', de: 'Kokos und Schokolade', recheio: 'coco com chocolate preto', podeConter: 'soja', kcal: 420 },
    { nome: 'Abacaxi com coco', de: 'Ananas und Kokos', recheio: 'abacaxi com coco', kcal: 320 },
    { nome: 'Morango com chocolate branco', de: 'Erdbeere', recheio: 'morango com chocolate branco', podeConter: 'soja', kcal: 370 },
    { nome: 'Morango com chocolate preto', de: 'Erdbeere', recheio: 'morango com chocolate preto', podeConter: 'soja', kcal: 350 },
    { nome: 'Salame com requeijão', de: 'Salami', recheio: 'salame com requeijão', podeConter: 'soja', salgada: true, novo: true, kcal: 380 },
  ] },
  { preco: 40, fatia: 'california', sabores: [
    { nome: 'Califórnia', de: 'Feige, Ananas und Pfirsich', recheio: 'figo, abacaxi e pêssego', novo: true, kcal: 280 },
    { nome: 'Calabresa com requeijão', de: 'Wurst', recheio: 'calabresa com requeijão', podeConter: 'soja', salgada: true, novo: true, kcal: 360 },
  ] },
  { preco: 45, fatia: 'farofa', sabores: [
    { nome: 'Morango com Nutella', de: 'Erdbeere', recheio: 'morango com Nutella', alergicos: 'avelã, soja', kcal: 370 },
  ] },
];

export const base = { MASSA, FAROFA };

export const bairros = ['Annes', 'Boqueirão', 'Centro', 'Cruzeiro', 'Integração', 'José Alexandre Zachia', 'Lucas Araújo',
  'Nenê Graeff', 'Petrópolis', 'Planaltina', 'Roselândia', 'Santa Marta', 'São Cristóvão', 'São José', 'São Luiz Gonzaga',
  'Valinhos', 'Vera Cruz', 'Victor Issler', 'Vila Luíza', 'Vila Mattos', 'Vila Rodrigues', 'Vila Santa Maria'];
