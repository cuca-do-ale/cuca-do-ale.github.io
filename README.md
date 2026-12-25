# Cuca do Alê

Cardápio digital com pedido pelo WhatsApp: https://cuca-do-ale.github.io/

- **Mudar sabores, preços, taxa de entrega ou horário:** edite `cardapio.js`.
- **Mudar o endereço de onde saem as entregas:** `python ferramentas/gerar-enderecos.py LATITUDE LONGITUDE` recria `enderecos.json`. Sem esse arquivo, a página mostra a taxa como "a combinar".
- **Testar:** `node --test`
- **Ver no computador:** `python -m http.server` e abra http://localhost:8000

Distâncias: IBGE (CNEFE, Censo 2022), © colaboradores do OpenStreetMap (ODbL) e OSRM.
