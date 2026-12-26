// Envia ao aparelho do administrador os avisos que o banco deixou em privado.avisos.
// GET devolve a chave pública, que o painel usa para se inscrever. POST só vale com o token do banco.
import { generateVAPIDKeys, sendNotification } from 'npm:web-push@4.0.0';

const chaveDoBanco = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'apikey, content-type' };

async function banco(funcao: string, dados: unknown) {
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${funcao}`, {
    method: 'POST', headers: { apikey: chaveDoBanco, 'Content-Type': 'application/json' }, body: JSON.stringify(dados),
  });
  if (!r.ok) throw new Error(`${funcao}: HTTP ${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method === 'GET') {
    let publica = await banco('chave_de_aviso', {});
    if (!publica) {
      const novas = generateVAPIDKeys();
      publica = await banco('chave_de_aviso', { publica: novas.publicKey, privada: novas.privateKey });
    }
    return Response.json({ publica }, { headers: cors });
  }

  const token = req.headers.get('x-token') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(token)) return new Response('sem acesso', { status: 401 });
  const dados = await banco('pegar_avisos', { token });
  if (!dados) return new Response('sem acesso', { status: 401 });

  const opcoes = {
    vapidDetails: { subject: 'https://cuca-do-ale.github.io', publicKey: dados.publica, privateKey: dados.privada },
    TTL: 86400, urgency: 'high' as const, timeout: 8000,
  };
  const mortos = new Set<string>();
  let enviados = 0;
  await Promise.all(dados.avisos.flatMap((aviso: unknown) => dados.aparelhos.map(async (aparelho: { endpoint: string }) => {
    for (const espera of [0, 1500]) {
      await new Promise((r) => setTimeout(r, espera));
      try {
        await sendNotification(aparelho as never, JSON.stringify(aviso), opcoes);
        enviados++;
        return;
      } catch (e) {
        const codigo = (e as { statusCode?: number }).statusCode;
        if (codigo === 404 || codigo === 410) { mortos.add(aparelho.endpoint); return; }
        console.error('falha ao avisar', codigo, (e as Error).message);
      }
    }
  })));
  if (mortos.size) await banco('esquecer_aparelhos', { endpoints: [...mortos] });
  return Response.json({ avisos: dados.avisos.length, enviados });
});
