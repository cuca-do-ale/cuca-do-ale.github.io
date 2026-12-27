// Conexão com o Supabase. A chave é pública por natureza: quem protege os dados são as regras do banco.
export const URL_BANCO = 'https://pgxqnjvweecxgojwgtpi.supabase.co';
export const CHAVE = 'sb_publishable_TU2RL3iLZL_PElqD7On1gw_Wa7SmtKj';

const cabecalho = { apikey: CHAVE, 'Content-Type': 'application/json' };
const json = async (r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
const prazo = (ms) => AbortSignal.timeout?.(ms); // iPhone com iOS 15 não tem: segue sem prazo
const ler = (caminho) => fetch(`${URL_BANCO}/rest/v1/${caminho}`, { headers: cabecalho, signal: prazo(5000) }).then(json);

// Se o banco não responder, vale a última cópia publicada (atualizada por .github/workflows/copia.yml).
export async function carregarCardapio() {
  try {
    const [[loja], sabores] = await Promise.all([ler('loja?select=*'), ler('sabores?select=*&order=preco,ordem,id')]);
    if (!loja) throw new Error('loja vazia');
    return { loja, sabores };
  } catch {
    return fetch('copia.json').then(json);
  }
}

// { percentual, uma_cuca }, ou null se não valer.
export const conferirCupom = (codigo, chave) => fetch(`${URL_BANCO}/rest/v1/rpc/ver_cupom`, {
  method: 'POST', headers: cabecalho, body: JSON.stringify({ codigo, chave }), signal: prazo(8000),
}).then(json);

// Dias com limite: [{ dia, livres, corrigindo }]. corrigindo conta o lugar que o pedido da chave já tem.
export const lerAgenda = (chave) => fetch(`${URL_BANCO}/rest/v1/rpc/agenda`, {
  method: 'POST', headers: cabecalho, body: JSON.stringify({ chave }), signal: prazo(5000),
}).then(json);

// keepalive: termina de enviar mesmo com a página trocando para o WhatsApp.
export const criarPedido = (p) => fetch(`${URL_BANCO}/rest/v1/rpc/criar_pedido`, {
  method: 'POST', headers: cabecalho, body: JSON.stringify({ p }), keepalive: true,
}).then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => null))?.message ?? `HTTP ${r.status}`); });

export const urlDaFoto = (nome) => `${URL_BANCO}/storage/v1/object/public/fotos/${encodeURIComponent(nome)}`;
