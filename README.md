# Cuca do Alê

Cardápio digital com pedido pelo WhatsApp: https://cuca-do-ale.github.io/

- **Mudar sabores, fotos, preços, promoções, taxa de entrega ou horário, e ver os pedidos:** https://cuca-do-ale.github.io/painel/
- **Banco (Supabase):** tabelas, regras de acesso e cálculo do pedido em `supabase/migrations`; dados iniciais em `supabase/seed.sql`. O desconto e a taxa são calculados em `pedido.js` (tela) e em `privado.criar_pedido` (banco): mude os dois juntos.
- **Clientes, fidelidade e indicação:** o cliente e os prêmios nascem quando o pedido é marcado como entregue (`privado.ao_mudar_situacao`). O envio de promoções abre o WhatsApp cliente por cliente; não há envio automático.
- **Cópia de segurança do cardápio:** `copia.json` entra no ar se o banco não responder. O workflow `copia.yml` atualiza o arquivo a cada 6 horas, o que também evita a pausa do plano gratuito por falta de uso.
- **Agenda:** a tabela `dias` guarda o limite de cucas por dia (0 fecha o dia; dia fora da tabela não tem limite). Quem confere é `privado.receber_pedido`, em `20261227120000_agenda.sql`.
- **Aviso de pedido:** o banco (`20261226030000_avisos.sql`) chama a função `supabase/functions/avisar`, que manda a notificação aos aparelhos ligados no painel. Mudou a função? Publique com `supabase functions deploy avisar --no-verify-jwt`; ela confere um token próprio e cria as chaves sozinha no primeiro uso.
- **Liberar um administrador:** crie o usuário em Authentication, no Supabase, e rode `insert into privado.admins select id from auth.users where email = '...'`.
- **Mudar o endereço de onde saem as entregas:** `python ferramentas/gerar-enderecos.py LATITUDE LONGITUDE` recria `enderecos.json`. Sem esse arquivo, a página mostra a taxa como "a combinar".
- **Testar:** `node --test`
- **Ver no computador:** `python -m http.server` e abra http://localhost:8000

Distâncias: IBGE (CNEFE, Censo 2022), © colaboradores do OpenStreetMap (ODbL) e OSRM.
