# Cardápio 3D

Cardápio virtual para restaurantes. O cliente escaneia o QR code da mesa, abre o cardápio no celular, toca em um prato e vê o prato em 3D: gira, aproxima ou inclina.

É um site estático (HTML + JavaScript), sem servidor e sem banco de dados. Dá para publicar de graça. **Um mesmo código atende vários restaurantes**: cada um tem a própria pasta com marca, cores, fotos e pratos.

## Restaurantes de exemplo

| Pasta | Restaurante | Endereço local |
|---|---|---|
| `restaurantes/lax-burguer/` | Lax Burguer (hamburgueria, layout **Reels**, tema claro) | `http://localhost:5180/?r=lax-burguer` |
| `restaurantes/maison-aurea/` | Maison Aurea (restaurante premium fictício, layout **Carta**, tema claro de verão) | `http://localhost:5180/?r=maison-aurea` |
| `restaurantes/casa-do-sabor/` | Casa do Sabor (exemplo para mostrar a clientes) | `http://localhost:5173/?r=casa-do-sabor` |
| `restaurantes/cantinho-da-bia/` | Cantinho da Bia (hamburgueria) | `http://localhost:5173/?r=cantinho-da-bia` |
| `restaurantes/wish-burger/` | Wish Burguer (hamburgueria e bar, Canoas) | `http://localhost:5173/?r=wish-burger` |

`demo.html` é uma vitrine com todos os exemplos, boa para apresentar a um novo cliente.
A pasta `_backup/` guarda uma cópia completa da versão original da Casa do Sabor (não edite).

## Rodar no seu computador

O navegador bloqueia arquivos abertos com duplo clique, então use um servidor local (este não guarda cache, então o celular sempre vê a versão mais nova):

```bash
cd "Cardápio 3D"
python3 scripts/servidor-local.py
```

Abra http://localhost:5173/demo.html. Para testar no celular, conecte-o no mesmo Wi-Fi e abra `http://IP-DO-SEU-MAC:5173/?r=nome-do-restaurante`.

## Criar o cardápio de um novo restaurante

1. Copie uma pasta de exemplo: `restaurantes/casa-do-sabor/` → `restaurantes/nome-do-cliente/` (só letras minúsculas, números e hífen).
2. Troque a logo em `marca/` e ajuste `menu.json` (nome, textos, categorias e pratos).
3. Edite `tema.css`: as cores e fontes da marca ficam no bloco `:root` (veja os comentários em `css/style.css` e o tema da Bia como modelo).
4. Para aparecer na vitrine, adicione o nome da pasta na lista `RESTAURANTES` de `demo.html`.
5. Abra `http://localhost:5173/?r=nome-do-cliente`.

### O que cada restaurante configura
- **`menu.json`**: `restaurant` (nome, `brandName` com `*destaque*`, subtítulo, `logo`, `logoInverse` opcional para fundo escuro, `eyebrow`, `heroTitle` e `tagline` da tela inicial, `chamada` = frase acima das categorias), `categories` e `items`.
- **`tema.css`**: cores (`--primary`, `--cream`, `--ink`…), fontes, e cenário 3D (`--table-color`, `--fog-color`).
- **`marca/`**, **`fotos/`**, **`models/`**, **`qrcodes/`**: arquivos do cliente.

## Dois layouts: Reels e Carta

O mesmo código tem duas "cascas" (layouts). Quem escolhe é o campo `restaurant.layout` do `menu.json`; sem ele, vale `reels`.

| Layout | Para quem | Como é |
|---|---|---|
| `reels` (padrão) | hamburgueria, pizzaria, casual | tela de categorias + feed de pratos em tela cheia com vídeo, como nos Reels |
| `carta` | restaurante premium, ticket alto | uma página só, editorial: marca no topo, "assinatura da casa" em destaque, abas de seção fixas, pratos em lista com foto em arco, serifa e dourado |

O prato em 3D, a realidade aumentada, a sacola, o pedido, o Pix e o botão "voltar" são **iguais nos dois** (ficam em `js/core/`). Cada layout só desenha a lista: `js/layouts/reels.js` (+ `css/style.css`) e `js/layouts/carta.js` (+ `css/carta.css`). Para criar um terceiro layout, copie `carta.js`, registre-o em `LAYOUTS` no `js/app.js` e escreva o CSS com as variáveis do tema.

**Campos extras que a Carta usa** (qualquer campo extra do item chega ao front):
- `restaurant.eyebrow`, `heroTitle` (com `*destaque*`), `tagline`, `rodape`, `themeColor`, `assinatura: "primavista"`.
- `categories[].nota`: linha pequena sob o título da seção.
- `items[].destaque: true`: o prato vira a "Assinatura da casa" no topo (use em um só).
- `items[].harmonizacao`: aparece como "Harmoniza com…" na folha do prato.

**Tema:** a Carta lê as mesmas variáveis (`--cream`, `--paper`, `--line`, `--primary`, `--primary-deep`, `--ink`, `--muted`, fontes) mais `--on-primary` (cor do texto sobre o dourado) e `--table-rough` (brilho da mesa do 3D). Veja `restaurantes/maison-aurea/tema.css` (claro, marfim, coral e água-marinha) como modelo.

**Acompanhamento do pedido:** cada restaurante pode ter `restaurantes/<slug>/pedido.css` (troca cores e fontes da tela `/pedido/`, que o cardápio abre com `&r=<slug>`) e `restaurant.acompanhamento` no `menu.json` (palavras de cada etapa: `{ "preparando": { "rotulo": "Em preparo", "titulo": "No ponto, *agora.*", "apoio": "…" } }`). Sem isso vale o visual e o texto padrão da Primavista.

### Pratos 3D de demonstração (`ferramentas/prato-lab/`)

A Maison Aurea não tem fotos reais: os 9 pratos são modelos 3D **gerados por código** (`ferramentas/prato-lab/lab.js`), só para demonstração. Para regenerar GLB, capas e quadros dos vídeos:

```bash
python3 -m http.server 5181 --bind 127.0.0.1 &      # serve a pasta do projeto
node ferramentas/receptor.js &                       # recebe os arquivos gerados (porta 5199)
# em outro script Playwright: abrir http://127.0.0.1:5181/ferramentas/prato-lab/index.html e chamar window.lab.gerar('<id>')
ffmpeg -framerate 30 -i _trabalho/frames/<id>/%04d.jpg -c:v libx264 -crf 24 -pix_fmt yuv420p -an restaurantes/maison-aurea/videos/<id>.mp4
```

Para um restaurante de verdade, troque por fotos, vídeos e modelos do próprio prato (veja "Modelo 3D (`glb`)" abaixo). Os pratos de demonstração não têm arquivo `.usdz` do iPhone: o iOS converte na hora pelo `model-viewer`, o que ainda precisa ser testado em aparelho real.

## Como cada prato aparece em 3D

O campo `view` de cada item em `menu.json` define o tipo (os caminhos são relativos à pasta do restaurante):

| Tipo | Como é feito | Esforço |
|---|---|---|
| `photo` | Uma foto só, que inclina em 3D ao arrastar (não gira 360°) | Nenhum, serve de prévia |
| `spin` | 24–36 fotos do prato num prato giratório; o cliente arrasta para girar | **Baixo**, fica fotorrealista |
| `glb` | Modelo 3D real (escaneado com Polycam, Luma ou KIRI Engine) | Médio |
| `demo` | Prato desenhado por código (só demonstração) | Nenhum |

Exemplos:

```json
"view": { "type": "photo", "src": "fotos/prato.jpg" }
"view": { "type": "spin", "folder": "spin/prato", "frames": 36, "ext": "jpg" }
"view": { "type": "glb", "src": "models/prato.glb", "plate": true, "scale": 1 }
```

### Fotos 360° (`spin`), do vídeo ao cardápio
O jeito mais rápido: filme **uma volta completa** do prato numa base giratória e converta com o script (precisa do ffmpeg):

```bash
scripts/video-para-360.sh <restaurante> <id-do-prato> <video> [--inicio S] [--fim S] [--quadros 36] [--largura 1000]
```

Ele salva as fotos em `restaurantes/<restaurante>/spin/<id-do-prato>/` e mostra o trecho do `menu.json` para colar. Use `--inicio` e `--fim` para cortar o começo e o fim parados do vídeo.

Passo a passo manual, se preferir tirar fotos:
1. Coloque o prato numa base giratória, com fundo limpo e luz suave; fixe o celular num tripé.
2. Gire um pouco por vez e tire de 24 a 36 fotos com a mesma luz.
3. Nomeie `01.jpg`, `02.jpg`… e coloque em `restaurantes/<cliente>/spin/<prato>/`.
4. Reduza para cerca de 1000 px de largura (squoosh.app) para o cardápio abrir rápido.

### Modelo 3D (`glb`)
Escaneie com **Polycam**, **Luma AI** ou **KIRI Engine**, exporte em GLB (de preferência abaixo de 5 MB) e salve em `models/`. O modelo escaneado já inclui o prato; para modelos soltos use `"plate": true`.

## Piloto Primavista (pedido, Pix e painel)

`npm start` sobe um servidor com o cardápio da **Lax Burguer**, o pedido com Pix, o acompanhamento do cliente e o painel do restaurante com login. Tudo explicado em [server/LEIA-ME.md](server/LEIA-ME.md), incluindo o que é demonstração (o Pix é simulado) e como colocar online. A identidade visual está em [marca/](marca/) e no manual da Primavista.

## Como o cardápio funciona (estilo Reels)

1. **Tela inicial:** logo, mensagem de boas-vindas ("Faça seu pedido") e as categorias embaixo, com as fotos dos pratos passando ao fundo.
2. **Categoria:** abre um feed em tela cheia. O cliente desliza para baixo e cada prato ocupa a tela, como nos Reels. Os botões no alto trocam de categoria e a seta volta ao início.
3. **Prato:** "Ver em 3D" (ou "Ver de perto" / "Girar o prato", conforme o tipo) abre o visualizador, e "Ver na minha mesa" abre a realidade aumentada quando o prato tem `ar`.

**Vídeo do prato:** em cada item, `"video": "videos/arquivo.mp4"` troca a foto do feed por um vídeo curto (toca sozinho, sem som, em repetição, só no prato que está na tela; um toque pausa). A `photo` vira a capa enquanto o vídeo carrega. Grave na vertical, 5 a 10 segundos, MP4 de até 720 px de largura. Sem `video`, o feed mostra a foto.

**Botões:** "Ver de perto" abre o que estiver em `view` (3D `glb`, fotos 360° `spin` ou foto com inclinação); "Ver na mesa" abre a realidade aumentada e só aparece se o item tiver `ar`.

O botão "voltar" do celular fecha o prato, depois o feed. A versão anterior (lista com cartões) está em `_backup/`.

## Pedido pelo cardápio (WhatsApp)

Para ligar o pedido em um restaurante, adicione `pedido` dentro de `restaurant` no `menu.json`:

```json
"pedido": {
  "whatsapp": "5551999999999",
  "modos": ["mesa", "retirada", "delivery"],
  "taxaEntrega": 6,
  "pagamentos": ["Pix", "Cartão na entrega", "Dinheiro"]
}
```

- `whatsapp`: número do restaurante com 55 + DDD, só dígitos. **Vazio abre o WhatsApp para a pessoa escolher o contato** (serve só para demonstração).
- `modos`: o que o cliente pode escolher. `mesa` pede o número da mesa, `delivery` pede endereço e forma de pagamento.
- `taxaEntrega`: valor fixo somado no delivery (opcional).
- Sem o campo `pedido`, o cardápio funciona só como vitrine, sem botão de pedido.

**Como funciona:** o cliente toca em "Adicionar ao pedido" em cada prato, abre a sacola no alto da tela, escolhe como quer receber, preenche e toca em "Enviar pedido pelo WhatsApp". Abre o WhatsApp do restaurante com a mensagem pronta (código do pedido, itens, total, mesa ou endereço). A sacola fica guardada no celular, então não se perde ao recarregar.

**QR por mesa:** acrescente `&mesa=12` ao endereço do QR (`?r=wish-burger&mesa=12`). O número da mesa já vem preenchido.

**Limite desta versão:** o pedido só existe na conversa do WhatsApp; não fica gravado em nenhum painel. Guardar o pedido (para não se perder com muito movimento) pede um servidor, e o envio por `.zip` do Cloudflare Pages não roda servidor: precisa publicar pelo GitHub ou pelo `wrangler`.

## Ver na minha mesa (realidade aumentada)

Em pratos com modelo 3D (`glb`), o cliente pode projetar o prato na mesa pela câmera do celular, **em tamanho real**, e andar em volta dele. Para ativar, adicione `ar` ao item, ao lado de `view`:

```json
"view": { "type": "glb", "src": "models/pizza.glb", "plate": true },
"ar":   { "larguraCm": 30 }
```

- `larguraCm`: a maior medida do prato na horizontal (diâmetro da pizza, largura do lanche, do prato). O cardápio ajusta o modelo para essa medida, então não importa em que unidade o arquivo foi criado.
- **Modelo baixado da internet? Normalize antes:** `python3 scripts/normalizar-glb.py modelo.glb 12` deixa o `.glb` com 12 cm de largura, centralizado e com a base na mesa. Arquivos que vêm enormes ou deslocados do centro aparecem minúsculos e fora de posição na câmera (foi o que aconteceu no Wish).
- `src` (opcional): outro `.glb` só para a realidade aumentada. Sem ele, usa o do `view`.
- `iosSrc` (opcional): um `.usdz` já em tamanho real para o iPhone. Sem ele, o iPhone gera o arquivo sozinho.
- `nota` (opcional): texto abaixo do botão no lugar de "Aponte a câmera para a mesa". Útil para avisar "modelo de demonstração".

Com `src` no `ar`, o prato pode continuar mostrando a foto real no `view` e abrir outro modelo 3D só na realidade aumentada.

**O que precisa para funcionar**
- **Modelo 3D (`.glb`) do prato.** Pratos feitos só com foto ou fotos 360° (`photo`, `spin`) **não** têm realidade aumentada, porque ela precisa de um objeto 3D de verdade. Escaneie com Polycam, KIRI Engine ou Luma e exporte em GLB (no iPhone, o Polycam e o Apple Object Capture também funcionam).
- **Endereço com HTTPS.** O Android baixa o modelo de um endereço público, e o navegador só libera a câmera em sites seguros. Pelo Wi-Fi local (`http://192.168...`) a realidade aumentada **não funciona**; teste depois de publicar no Netlify ou Cloudflare Pages (que já são HTTPS).
- **Celular compatível:** iPhone (Safari, AR Quick Look) ou Android com ARCore (Chrome). No computador, o botão aparece desativado com a mensagem "abra pelo celular".

Os modelos de exemplo (Quaternius) são desenhos simplificados, só para demonstrar o recurso. O resultado com escaneamento de comida real depende do prato: lanches e pizzas foscos escaneiam melhor; molhos brilhantes, queijo derretido e copos costumam falhar.

## Link direto para um item

`/?r=nome-do-cliente#prato=id-do-item` abre o item direto. Dá para gerar um QR por item.

## Publicar e gerar o QR code

0. **Monte a pasta do cliente** com `scripts/preparar-publicacao.sh <restaurante>`: ela cria `_publicar/<restaurante>/` só com o necessário (sem outros clientes, backup ou material de vendas), já abrindo direto no restaurante. Use `--indexar` na versão final, para o Google poder listar o site.
1. Envie o `.zip` gerado (`_publicar/<restaurante>.zip`) ou a pasta. No Cloudflare Pages, prefira o `.zip`: ao arrastar uma pasta, o site fica numa subpasta e o endereço principal dá 404. Opções gratuitas: **Netlify Drop** (arraste a pasta em app.netlify.com/drop), **Cloudflare Pages** ou **GitHub Pages**.
2. **Um site por cliente (recomendado):** publique uma cópia do projeto contendo só a pasta do cliente em `restaurantes/` e troque `content="casa-do-sabor"` em `<meta name="restaurante-padrao">` no `index.html`. O endereço fica limpo, sem `?r=`.
3. Abra `qr.html?r=nome-do-cliente`, confira o endereço, baixe o PNG e imprima nas mesas.

## Identidade visual da Casa do Sabor

`restaurantes/casa-do-sabor/identidade.html` mostra o manual da marca de exemplo (logo, cores, tipografia e display de mesa).

## Estrutura

```
index.html        cardápio (escolhe o restaurante por ?r=)
demo.html         vitrine dos exemplos
qr.html           gerador de QR code
css/style.css     visual base e variáveis de tema
js/app.js         entrada: carrega o menu.json e monta o layout escolhido
js/core/          partes comuns (prato em 3D, AR, sacola/pedido, histórico do botão voltar)
js/layouts/       reels.js · carta.js (cada um desenha só a sua lista)
css/carta.css     visual do layout Carta
ferramentas/prato-lab/  gerador dos pratos 3D de demonstração
js/viewer.js      cenário 3D (Three.js), fotos 360° e foto inclinável
js/ar.js          "Ver na minha mesa" (realidade aumentada, model-viewer)
scripts/          video-para-360.sh · preparar-publicacao.sh
_publicar/        pastas prontas para subir (geradas pelo script)
js/demo-dishes.js pratos de demonstração
restaurantes/
  casa-do-sabor/    menu.json · tema.css · marca/ · fotos/ · models/ · qrcodes/
  cantinho-da-bia/  menu.json · tema.css · marca/ · fotos/ · models/ · qrcodes/
  wish-burger/      menu.json · tema.css · marca/ · fotos/ · qrcodes/
  lax-burguer/      menu.json · loja.json · tema.css · marca/ · fotos/ · videos/ · models/ · ar/   (com servidor)
  maison-aurea/     menu.json · loja.json · tema.css · marca/ · fotos/ · videos/ · models/             (com servidor, layout carta)
_backup/          cópia da versão original da Casa do Sabor
```

## Ideias para a próxima versão

- Pedido pelo WhatsApp: botão "Adicionar" que monta a mensagem pronta.
- Painel para o dono editar preços sem mexer no JSON.
- Funcionar sem internet (PWA) para quando o Wi-Fi do restaurante falhar.
