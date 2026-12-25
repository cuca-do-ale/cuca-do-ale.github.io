// Grava copia.json com o cardápio que está no banco. Roda sozinho pelo GitHub (.github/workflows/copia.yml).
import { writeFileSync } from 'node:fs';
import { CHAVE, URL_BANCO } from '../banco.js';

const ler = async (caminho) => {
  const r = await fetch(`${URL_BANCO}/rest/v1/${caminho}`, { headers: { apikey: CHAVE } });
  if (!r.ok) throw new Error(`${caminho}: HTTP ${r.status}`);
  return r.json();
};
const [[loja], sabores] = await Promise.all([ler('loja?select=*'), ler('sabores?select=*&order=preco,ordem,id')]);
if (!loja || !sabores.length) throw new Error('O banco respondeu vazio; a cópia antiga foi mantida.');
writeFileSync(new URL('../copia.json', import.meta.url), JSON.stringify({ loja, sabores }, null, 1) + '\n');
console.log(`${sabores.length} sabores copiados`);
