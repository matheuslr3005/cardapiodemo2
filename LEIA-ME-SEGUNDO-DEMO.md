# Pacote para criar o segundo cardápio de demonstração (outro layout, outro link)

Gerado em 2026-12-03 a partir da conversa de construção do piloto **Primavista / Lax Burguer**.
Este arquivo + o código que vem no zip bastam para começar uma conversa nova sem perder contexto.
**Não vão no zip, de propósito:** a transcrição da conversa, senhas, tokens, o banco de dados, QR codes e conteúdo de terceiros
(fotos do Wish). Se algum segredo aparecer em algum lugar, troque-o: nenhum deve estar em arquivo.

---

## 1. O que o usuário quer agora

- **Hoje existe 1 demo:** a hamburgueria fictícia **Lax Burguer** (layout "Reels": feed de vídeos em tela cheia, tema claro).
- **Quer 2 demos para mostrar a clientes**, com **2 layouts diferentes**, cada uma em **um link próprio**:
  1. Demo A (já pronta): hamburgueria, layout Reels.
  2. Demo B (a criar): **não precisa ser hamburgueria**. Pode ser um restaurante qualquer (sugestões abaixo), com um **layout diferente** do Reels.
- Ambas mostram o produto completo: vídeo do prato, 3D, realidade aumentada ("Ver na mesa"), carrinho, pedido, Pix simulado, acompanhamento do pedido e painel do lojista.
- O usuário gosta de **passo a passo**, não escreve código, e quer "o mais foda que der" (palavras dele). Responda em português do Brasil, direto.

## 2. Quem é quem

- **Matheus**, da **Assessoria Lax**. Vende o produto **Primavista** (cardápio 3D com pedido) a restaurantes. Tem uma Sony ZV-E10 e domínio no Registro.br.
- **Primavista** = nome do produto (uma palavra, maiúscula só na primeira letra). Assinatura nos cardápios: "Cardápio por [olho] PRIMAVISTA".
- Cada restaurante tem a **própria marca**; a Primavista aparece só como assinatura discreta e no painel/acompanhamento.
- Identidade Primavista (manual de marca v1.0): Laranja Prima `#FF5B1F`, Preto Brasa `#0E0C0B`, Osso `#F4F1EC`, Laranja Queimado `#E2470F` (sobre claro), Carvão `#2A2522`, Fumaça `#8C847C`; proporção 60/25/10; fonte **Archivo** (largura 62–125); símbolo = olho com o prato como íris (`marca/primavista-simbolo*.svg`, `primavista-horizontal*.svg`; a versão `-claro` tem texto escuro, para fundo claro). Elementos: visor (cantos), pedestal laranja, régua de tamanho real, etiqueta/pílula.

## 3. Estado em produção (2026-12-03)

- **Endereço fixo (Railway):** https://primavista-piloto-production.up.railway.app  (painel em `/painel/`, acompanhamento em `/pedido/?t=TOKEN`).
- **Repositório privado:** github.com/matheuslr3005/primavista-piloto. **Um push em `main` redeploya sozinho** (o Railway usa o `Dockerfile`).
- **Volume** do Railway montado em `/data` (banco SQLite + backups). O banco persiste entre deploys.
- Variáveis de ambiente no Railway (só os NOMES; valores ficam lá, nunca no chat nem no código): `DATA_DIR=/data`, `COOKIE_SECURE=1`, `TRUST_PROXY=1`, `SESSION_SECRET`, `RESTAURANTE_PADRAO=lax-burguer`, `LOJISTA_EMAIL`, `LOJISTA_NOME`, `LOJISTA_SENHA`, `SEM_ACESSOS_DEMO=1`. Opcionais, ainda desligadas: `GOOGLE_CLIENT_ID`, `PIX_SIMULADO`, `PIX_WEBHOOK_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `WEBHOOK_URL`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_TEMPLATE`, `PUBLIC_URL`.
- O Railway **rejeita a instrução `VOLUME` no Dockerfile** (já removida). Crédito de teste do Railway é limitado.
- **Fictício:** preços, pratos, restaurante, chave Pix (BR Code válido com chave de mentira e botão "Simular pagamento"), tudo. **Nada de dinheiro real.**

## 4. Mapa do código

```
index.html            tela de entrada + feed + prato + carrinho (uma página só)
css/style.css         estrutura base (escura) do cardápio; cada restaurante sobrepõe com tema.css
js/app.js             ~950 linhas: slug, tema, entrada, feed, AR (cache e pré-carga), carrinho, pedido, histórico
js/ar.js              "Ver na minha mesa" com <model-viewer> 3.5.0 (WebXR / Scene Viewer / Quick Look)
js/viewer.js          3D do prato (Three.js 0.160 via importmap, carregado só ao abrir o prato)
js/pedido.js          carrinho (createCart) e montagem da mensagem de WhatsApp; js/demo-dishes.js = pratos 3D de demonstração (viewer)
restaurantes/<slug>/  menu.json, loja.json (servidor lê, nunca é servido), tema.css, marca/, fotos/, videos/, models/, ar/, qrcodes/
marca/                símbolos, logos e primavista.css (tokens da marca; `html.claro` = variante clara)
painel/               painel do lojista (login, pedidos em colunas, cardápio/preço/esgotado, hoje, teste de WhatsApp)
pedido/               acompanhamento do pedido pelo cliente (Pix, etapas, resumo)
server/               Node 22 sem dependências, SQLite embutido (node:sqlite)
  server.js           rotas, CSP com hash de scripts inline, sessões, SSE, arquivos estáticos
  seed.js             cria o restaurante e sincroniza categorias/pratos novos (ver seção 8)
  lib/                db.js, pedidos.js, pix.js, auth.js, google.js, notify.js (Telegram/webhook), whatsapp.js, events.js, util.js
  test/api.test.js    20 testes (`npm test`)
  LEIA-ME.md, PUBLICAR.md   guias (Railway passo a passo, WhatsApp, Pix real, LGPD)
scripts/              abrir-tunel.sh, otimizar-usdz.sh, preparar-publicacao.sh, video-para-360.sh, normalizar-glb.py, servidor-local.py
ferramentas/          burger-lab (gera 3D/capa/vídeo), ar-lab (gera USDZ), receptor.js (grava arquivos das ferramentas, só em 127.0.0.1)
```

Comandos: `npm start` (porta 5180), `npm test`, `npm run backup`, `npm run usuarios`, `node ferramentas/receptor.js`. Node 22 (`.nvmrc`, `mise.toml`).
Dev local: `http://localhost:5180/?mesa=5` (a página padrão vem de `RESTAURANTE_PADRAO` ou `?r=slug`).

## 5. Como um restaurante é definido

**`restaurantes/<slug>/menu.json`** (o front lê; no servidor, o `/restaurantes/<slug>/menu.json` vem do **banco**, não do arquivo):
- `restaurant`: `name`, `brandName` (com `*destaque*`), `sub`, `logo`, `logoInverse`, `favicon`, `themeColor`, `eyebrow`, `heroTitle` (com `*destaque*`), `tagline`, `chamada`, `assinatura: "primavista"`, `inicio: "feed"` (abre direto no feed, sem tela de categorias; **o Lax não usa mais**: abre pela tela de entrada).
- `categories`: `{ id, name, emoji }`.
- `items`: `{ id, category, name, description, price, photo, photoPosition, video, view: {type:"glb", src}, ar: {larguraCm, nota, iosSrc} }`. `view.type` pode ser `glb`, `spin` (fotos 360°), `photo`, `demo`.
**`loja.json`** (só servidor): `aberta`, `modos` (mesa/retirada/delivery), `mesas`, `bairros` com taxa, `pedidoMinimoDelivery`, `pagamentos` (pix/balcao/entrega + formas), `tempoPreparoMin`, `whatsapp`, `pix {chave, nome, cidade, demo}`.
**`tema.css`**: variáveis (`--cream`, `--primary`, `--ink`, `--font-display`...) e sobreposições. O tema claro do Lax é o modelo (osso + cartões brancos + cantos de 22–32 px + sombra suave + texto em frase normal, títulos Archivo 800).

Fluxo de pedido: carrinho → `POST /api/r/<slug>/pedidos` (**o servidor recalcula preços**, ignora o do cliente) → `/pedido/?t=TOKEN`. Etapas: `aguardando_pagamento` → `novo` → `preparando` → `pronto` → (`saiu_entrega`) → `entregue` | `cancelado`. Painel recebe em tempo real (SSE). A cada etapa o cliente recebe WhatsApp (**em simulação** até configurar a API da Meta).

## 6. Como o layout é decidido hoje (e como ter um segundo)

Hoje **todos os restaurantes usam o mesmo `index.html` + `app.js`**; só `tema.css` muda cores/fontes/cantos. O Reels (feed vertical com vídeo) é o layout único; o `inicio: "feed"` só pula a tela de categorias.
Para um **segundo layout de verdade** (estrutura diferente, não só cor), duas opções. **Recomendação: B.**

- **A. Campo `restaurant.layout` dentro de `app.js`** (`"reels"` | `"carta"`) e funções de render alternativas. Rápido, mas `app.js` já tem ~950 linhas e vira bagunça.
- **B. Extrair e reaproveitar.** (1) Separar de `app.js` os módulos que **não dependem de layout**: carrinho + pedido (`setupOrder`, `sendOrderApi`, pagamentos), AR (cache/pré-carga/cortina), tela do prato (viewer), histórico (`pushView`/popstate). (2) Cada layout vira uma "casca" que só desenha lista/entrada e chama esses módulos. (3) Entrada nova por layout: `carta/index.html` (ou `index.html` escolhe a casca pelo `layout` do `menu.json`).
  Lições que valem para qualquer casca: o botão voltar do celular precisa de **estado-base no histórico** (`replaceState({view:'reels'})`), senão fechar prato/carrinho volta para a tela errada; o CSP do servidor faz hash dos scripts inline por página (`cspPara(html)`), então scripts inline novos funcionam sem mexer, mas **scripts externos só de cdnjs/jsdelivr já liberados**; o servidor atende `Range` (iOS precisa para vídeo). CSP: `style-src` libera Google Fonts; `connect-src` só jsdelivr e o próprio site (nova fonte/CDN exige ajustar `cspPara` em `server/server.js`).

**O "link próprio" de cada demo** (já funciona sem código novo): `https://primavista-piloto-production.up.railway.app/?r=<slug>`. Cada demo = uma pasta em `restaurantes/<slug>/`. Domínio próprio fica para depois (Registro.br + Railway "Custom Domain"). **Atenção:** o servidor só sabe fazer pedidos/painel de restaurantes que existem **no banco** (seção 8).

## 7. Proposta para a Demo B (o usuário ainda não escolheu; perguntar em UMA rodada curta)

Escolher **tipo de restaurante** e **layout**. Sugestões que contrastam com o Reels:

| Layout | Ideia | Combina com |
|---|---|---|
| **"Carta"** (recomendado) | Estilo cardápio editorial: cabeçalho do restaurante, **abas de seção fixas** no topo, **lista de pratos com foto quadrada à direita**, preço em destaque, botão "3D" e "Na mesa" em cada linha, prato abre em **folha inferior** com o 3D grande. Tema **escuro e quente** (carvão + dourado ou vinho), tipografia com serifa nos títulos. Calmo e elegante, oposto ao Reels. | pizzaria, italiano, japonês, steakhouse |
| **"Vitrine"** | Grade de cartões grandes (2 colunas) com vídeo em loop no cartão, filtro por chips, carrinho flutuante. Mais "loja online". | açaí, cafeteria, doceria, sorveteria |
| **"Mesa"** | Uma categoria por tela, carrossel horizontal de pratos grandes com o 3D girando no próprio cartão, indicador de página. | restaurante a la carte, bar |

Conteúdo da Demo B (fictício, 6 a 8 pratos em 3 categorias, ex.: pizzaria "Forno & Fogo": Pizzas, Massas, Bebidas/Sobremesas). Preços fictícios. Cada prato com `photo`, `video`, GLB e USDZ gerados pelo laboratório (seção 9).

## 8. O que precisa mudar no servidor para ter mais de um restaurante de verdade

Hoje o servidor só cria **um** restaurante no banco. Pontos exatos:
- `server/seed.js`: `semear()` tem `const slug = 'lax-burguer'` fixo e `garantirLojistas(db, slug = 'lax-burguer')`. **Generalizar:** varrer `restaurantes/*/` que tenham `menu.json` **e** `loja.json`; criar cada um; para existentes, só `config.marca` + `sincronizarCardapio` (já existe: acrescenta categorias/pratos novos e atualiza só a `midia`, **nunca** preço/nome/disponibilidade que o lojista mexeu).
- Usuários do painel: tabela `usuarios` com `restaurante_id`, e-mail único global. A demo B precisa de **outro e-mail** de dono (ou usar `LOJISTA_EMAIL` para os dois não funciona: e-mail é único). Sugestão: variável `LOJISTA_EMAIL_<SLUG>` ou criar via `npm run usuarios` (CLI) / script no boot.
- `RESTAURANTE_PADRAO` define quem aparece em `/` sem `?r=`; manter `lax-burguer`.
- `server/server.js` usa `slug` na URL (`/api/r/:slug/...`) e o isolamento por restaurante já está testado (`isolamento: um restaurante nunca vê pedido de outro`). Os testes montam um segundo restaurante `outro`; manter.
- `server/test/api.test.js` conta itens do Lax (hoje **7**); se mexer no menu do Lax, ajustar.
- Wish Burguer / Casa do Sabor / Cantinho da Bia **não estão no banco** (são do período estático, só servem como exemplos de tema); `wish-burger` não vai no zip (fotos de terceiros).

## 9. Como gerar os conteúdos 3D da Demo B (pipeline que funciona)

Tudo **procedural, estilizado** (não é escaneamento nem foto real; avisar o cliente de que o piloto usa modelos de demonstração).
1. **`ferramentas/burger-lab/lab.js`**: peças geométricas com cores por vértice (`paint`, `noise`, `lathe`, `mix`, `merge`). Cada prato é uma função em `BURGERS[id]` que devolve `{width, height}`; o estúdio (fundo preto, luz lateral, pedestal laranja, câmera ¾) é compartilhado. Já tem: hambúrgueres, batata, anéis de cebola, milkshake, lata. Para pizza/massa/sobremesa: criar funções novas (disco com bordas e coberturas, nest de espaguete com `TubeGeometry`, taça com `LatheGeometry`...). **Dica:** vértices precisam existir onde a cor varia (a cor interpola entre vértices; uma lata com 2 vértices no corpo sai toda cinza: subdivida o perfil).
2. Servir o projeto (`python3 -m http.server 5181 --bind 127.0.0.1`) + `node ferramentas/receptor.js` e abrir `/ferramentas/burger-lab/index.html`. No console: `await lab.gerar('id-do-prato')` grava GLB (`models/`), capa (`fotos/`) e 150 quadros em `_trabalho/frames/<id>/`.
3. Vídeo: `ffmpeg -framerate 25 -i _trabalho/frames/<id>/%04d.jpg -c:v libx264 -profile:v high -pix_fmt yuv420p -crf 27 -preset slow -movflags +faststart -an restaurantes/<slug>/videos/<id>.mp4` (720×960, ~6 s em loop, 0,1 a 0,8 MB).
4. USDZ para o iPhone: abrir `/ferramentas/ar-lab/index.html?r=<slug>`, tocar **Gerar USDZ**; depois `scripts/otimizar-usdz.sh <slug>` (converte para binário e valida com `usdchecker --arkit`; as ferramentas USD já vêm no macOS). Depois ligar `ar.iosSrc: "ar/<id>.usdz"` no `menu.json`.
5. `ar.larguraCm` = largura real do prato (a AR escala o modelo para isso).

## 10. Realidade aumentada: o que foi feito e o que NÃO foi testado

- **Feito (2026-12-03):** a biblioteca do model-viewer baixa em segundo plano; o prato da tela e o próximo já carregam o modelo; o botão "Na mesa" do feed abre a câmera em **1 toque**; cortina "Abrindo a câmera…"; USDZ já pronto para o iPhone. Testado **só no navegador do Mac** (com `activateAR` simulado).
- **NUNCA testado em celular real.** Pergunta aberta ao usuário: que celular ele usou na demo (iPhone ou Android) e **que cor o lanche aparecia na AR**.
- **Risco conhecido:** o USDZ do model-viewer tem material **branco** e a cor só em `primvars:displayColor`; o Quick Look do iPhone pode mostrar o prato **branco**. Se for o caso: assar as cores (separar a malha por clusters de cor com material de cor constante; ou textura com UV). O `usdchecker --arkit` só aceita `UsdPrimvarReader_float2` (nada de leitor de cor por vértice).
- O tempo que o aparelho leva para "ler a mesa" é rastreamento nativo (ARKit/ARCore); o código só pode esconder a espera (cortina) e preparar tudo antes. No Android a ordem dos modos é `webxr scene-viewer quick-look`; testar `scene-viewer` primeiro se o WebXR for lento.

## 11. Regras de trabalho combinadas com o usuário

- **Credenciais e senhas ficam fora do chat.** Contas, pagamentos, cadastros e logins reais são do usuário. Peça que ele coloque tokens direto no Railway.
- **Pedir permissão** antes de publicar, fazer push (o push redeploya a produção), baixar arquivos ou qualquer coisa externa.
- **Dizer com franqueza o que não foi testado** (celular real, WhatsApp real, Pix real, Google login real: nenhum testado).
- Verificar no navegador do app (viewport 390×844) antes de dizer que ficou pronto; rodar `npm test` (20 passam).
- Backups das versões anteriores ficam em `_backup/` (não vai no zip).

## 12. Pendências abertas do projeto (fora do segundo demo)

WhatsApp real (criar app na Meta: número de teste, token permanente, modelo `pedido_atualizacao`; passo a passo em `server/PUBLICAR.md`) · Google login (nunca testado) · Pix real (provedor) · domínio próprio e QR definitivos (reimprimir só no domínio final) · AR em celular real · preço do pitch (R$1.500 / R$149 / R$249, chute meu) diverge do deck (R$799 + R$189/mês) · conteúdo real (pratos filmados/escaneados).

## 13. Como começar a conversa nova (sugestão)

1. Descompactar o zip numa pasta (`npm start` roda sem instalar nada, precisa de Node 22).
2. Primeira mensagem: "Leia o `LEIA-ME-SEGUNDO-DEMO.md`. Quero criar a Demo B: [tipo de restaurante] com o layout [Carta/Vitrine/Mesa], em `?r=<slug>`."
3. Ordem sugerida de trabalho: (a) generalizar `seed.js` para vários restaurantes; (b) extrair módulos compartilhados de `app.js`; (c) construir a casca do novo layout + `tema.css`; (d) gerar os pratos 3D/vídeos/USDZ; (e) testes (`npm test`) e verificação no navegador em 390×844; (f) **pedir** permissão para commit/push e conferir `?r=<slug>` em produção; (g) atualizar `demo.html`/pitch com os dois links.
