# Passagem do projeto Primavista (para o sócio continuar)

Escrito em 2026-12-09, no fim da conversa que criou a **segunda demo (Maison Aurea)**.
Este arquivo substitui a conversa: com ele e o código, qualquer pessoa (ou um Claude novo) continua de onde paramos.
**Nada aqui contém senha, token ou chave.** Segredos ficam só no Railway (Variables). Nunca cole segredo em chat nem em arquivo.

Para um Claude novo: leia este arquivo, depois o `README.md` e o `LEIA-ME-SEGUNDO-DEMO.md` (histórico e identidade da marca).

---

## 1. O que é

- **Primavista**: cardápio digital com **pratos em 3D, realidade aumentada ("ver na mesa"), pedido, Pix e acompanhamento**. Vendido a restaurantes pela **Assessoria Lax** (Matheus).
- **Duas demos, dois layouts**, no mesmo código:
  1. **Lax Burguer**: hamburgueria, layout **Reels** (feed de vídeos em tela cheia). É o padrão.
  2. **Maison Aurea**: restaurante premium, layout **Carta** (lista editorial com abas, tema claro de verão, prato destaque em foto grande).
- Tudo é **fictício** (pratos, preços, chave Pix de mentira com botão "Simular pagamento"). Nenhum dinheiro real.

## 2. Onde está cada coisa (links e repositórios)

| O quê | Onde |
|---|---|
| Código de trabalho (esta conversa) | github.com/matheuslr3005/cardapiodemo2, branch `claude/keen-dirac-067697` (repositório **público**) |
| Código em produção | github.com/matheuslr3005/primavista-piloto, branch `main` (repositório **privado**) |
| Site completo, com pedido e Pix de demonstração | https://primavista-piloto-production.up.railway.app/?r=maison-aurea (e `?r=lax-burguer`) |
| Painel do lojista | https://primavista-piloto-production.up.railway.app/painel/ |
| Versão só do cardápio (sem pedido), GitHub Pages | https://matheuslr3005.github.io/cardapiodemo2/?r=maison-aurea |
| Vitrine com as demos | `.../demo.html` (no Pages e no Railway) |

- **Um push na `main` do `primavista-piloto` redeploya o Railway sozinho** (usa o `Dockerfile`). O Pages publica a branch do `cardapiodemo2`.
- O conteúdo dos dois repositórios é o mesmo código (a `main` de produção recebeu a mesma mudança em um único commit, `85bd684`).

### O que o Matheus precisa liberar para o sócio

1. **GitHub**: adicionar o sócio como colaborador em `primavista-piloto` (Settings → Collaborators). Sem isso ele não vê o repositório privado.
2. **Railway**: convidar o sócio para o projeto (Project → Settings → Members), se ele for mexer em variáveis ou ver logs.
3. **Claude do sócio**: a conversa **não** é transferida. Ele começa uma conversa nova, aponta para o repositório e cola o texto da seção 9.

## 3. Estrutura do código

```
index.html               página única do cardápio (entrada, lista/feed, prato, sacola)
css/style.css            base do tema (Reels). css/carta.css = layout Carta
js/app.js                casca do layout Reels
js/layouts/carta.js      casca do layout Carta
js/core/                 base, nav, ar-ui, dish, order: partes iguais nos dois layouts
js/viewer.js             3D do prato (Three.js 0.160). js/ar.js = realidade aumentada (model-viewer 3.5.0)
restaurantes/<slug>/     um restaurante: menu.json, loja.json (só servidor), tema.css, pedido.css,
                         marca/, fotos/, videos/, models/
                         -> lax-burguer e maison-aurea (as pastas casa-do-sabor e cantinho-da-bia são antigas, usadas só na vitrine)
painel/                  painel do lojista
pedido/                  tela de acompanhamento do pedido (clara; cada restaurante pode ter pedido.css)
server/                  Node 22 sem dependências, SQLite embutido. server.js, seed.js, lib/, test/
ferramentas/prato-lab    gera por código os pratos 3D (modelo .glb, foto, vídeo). Usa Playwright + ffmpeg
ferramentas/burger-lab, ar-lab   geradores do Lax (3D/USDZ)
demo.html                vitrine das demos
```

Comandos (Node 22):

```bash
npm start      # servidor em http://localhost:5180  (?r=maison-aurea ou ?r=lax-burguer)
npm test       # 25 testes, devem passar
```

## 4. Como funcionam as coisas que mais se mexe

- **Qual layout um restaurante usa:** campo `restaurant.layout` no `menu.json` (`"carta"`); sem ele vale o Reels.
- **Cores e fontes:** `restaurantes/<slug>/tema.css` (variáveis `--cream`, `--ink`, `--primary`, `--secondary`, `--stage-*`, `--table-color`…). Maison: marfim, azul-petróleo, coral e água-marinha, fontes Gloock (títulos, só peso normal, sem itálico) + Karla (texto). O `css/carta.css` aceita `--peso-forte`, `--peso-titulo`, `--peso-leve` e `--estilo-enfase` para fontes de peso único.
- **Tela de acompanhamento do pedido:** `restaurantes/<slug>/pedido.css` (visual) e `restaurant.acompanhamento` no `menu.json` (palavras de cada etapa).
- **Pratos:** lista `items` no `menu.json` (nome, descrição, preço, `photo`, `video`, `view` com o `.glb`, `ar`, `harmonizacao`).
- **Dado importante (pegadinha):** o servidor serve o cardápio **a partir do banco**, não do arquivo. Depois de editar `menu.json`:
  - **local**: apague `server/dados/*.sqlite*` e rode `npm start` de novo;
  - **produção**: ao subir, o servidor sincroniza categorias/pratos novos e a marca, mas **não mexe em preços já cadastrados nem no estado da loja** (isso é mexido no painel).
- **Novo restaurante:** crie `restaurantes/<slug>/` com `menu.json` e `loja.json`; o servidor cria sozinho ao subir.

## 5. Variáveis do Railway (só os nomes)

`DATA_DIR`, `COOKIE_SECURE`, `TRUST_PROXY`, `SESSION_SECRET`, `RESTAURANTE_PADRAO` (= `lax-burguer`), `LOJISTA_EMAIL`, `LOJISTA_NOME`, `LOJISTA_SENHA`, `SEM_ACESSOS_DEMO=1`.
Para dar painel a um restaurante novo: `LOJISTA_EMAIL_<SLUG>` (e opcionalmente `LOJISTA_NOME_<SLUG>`, `LOJISTA_SENHA_<SLUG>`); o slug vai em maiúsculas e `-` vira `_` (Maison: `LOJISTA_EMAIL_MAISON_AUREA`). **O e-mail é único no sistema inteiro.** Depois, reiniciar o serviço.
Guia completo: `server/PUBLICAR.md`.

## 6. Estado atual (09/12/2026)

Feito e no ar:
- Layout Carta, Maison Aurea com 9 pratos 3D (modelos gerados por código), tema claro de verão, destaque do primeiro prato em foto grande com botão "Gire em 3D".
- Acompanhamento do pedido combinando com a Maison, com palavras próprias ("Recebido / Em preparo / Pronto / Servido").
- Servidor aceita vários restaurantes. Produção atualizada no Railway.
- Testado: navegador em 390×844 e desktop, 25 testes. **Realidade aumentada funcionou no celular do Matheus** (pelo link do Pages; aparelho não informado).

## 7. O que NÃO foi testado ou tem limite

- Os **pratos 3D são estilizados, gerados por código**. Para um cliente real, usar fotos/modelos do prato dele.
- Os pratos da Maison **não têm `.usdz`**: o iPhone depende da conversão automática do model-viewer (o Matheus disse que a realidade aumentada funcionou no celular dele, sem dizer o modelo; vale conferir em iPhone e Android).
- **WhatsApp, Pix real e login Google**: não testados. O Pix é simulado.
- **Pedido completo na produção**: não foi feito um pedido de teste lá (para não deixar pedido falso no painel). Falta testar de ponta a ponta no celular.
- **Painel da Maison**: sem dono cadastrado até alguém criar `LOJISTA_EMAIL_MAISON_AUREA` no Railway.
- O **painel/cozinha** ainda mostra "Na chapa" (texto de hamburgueria) para a equipe da Maison.
- O link do **GitHub Pages** é só o cardápio estático (sem sacola, pedido ou Pix).
- Fontes do Google Fonts não carregaram no ambiente de teste da conversa, então o visual foi visto com fonte reserva; no celular real fica mais refinado.

## 8. Próximos passos sugeridos

1. Testar o pedido completo na Maison no celular (pedir → Pix de demonstração → acompanhamento).
2. Criar o dono do painel da Maison (seção 5) e conferir o painel.
3. Trocar "Na chapa" no painel para a Maison.
4. Se o iPhone falhar na realidade aumentada: gerar `.usdz` dos pratos (`scripts/otimizar-usdz.sh`, `ferramentas/ar-lab`).
5. Para cliente real: substituir os pratos por fotos/modelos reais e definir Pix/WhatsApp de verdade.

## 9. Como trabalhar sem quebrar a produção

1. Clone e crie uma branch própria (nunca trabalhe direto na `main`):
   ```bash
   git clone https://github.com/matheuslr3005/primavista-piloto.git
   cd primavista-piloto
   git checkout -b minha-alteracao
   npm start
   ```
2. Teste local (`?r=maison-aurea`, 390×844 no celular/emulador) e rode `npm test`.
3. **Só avise o Matheus antes de subir para a `main`**: isso redeploya o site que está sendo mostrado a clientes.
4. Ao mexer em cor ou layout da Maison, edite apenas `restaurantes/maison-aurea/` e `css/carta.css` / `js/layouts/carta.js`; o Lax não deve mudar (compare as telas antes e depois).

### Texto para colar numa conversa nova do Claude (do sócio)

> Estou continuando o projeto Primavista (cardápio 3D com realidade aumentada e pedido) da Assessoria Lax. O código está em `matheuslr3005/primavista-piloto` (privado, produção no Railway) e o trabalho recente em `matheuslr3005/cardapiodemo2`, branch `claude/keen-dirac-067697`. Leia o arquivo `PASSAGEM-SOCIO.md`, o `README.md` e o `LEIA-ME-SEGUNDO-DEMO.md` antes de qualquer coisa. Trabalhe em uma branch, nunca suba para a `main` sem me perguntar, e nunca peça nem escreva senhas ou tokens. Responda em português do Brasil, direto, passo a passo. A tarefa de hoje é: ______.

## 10. Preferências de quem pediu o projeto

- Português do Brasil, respostas diretas, **passo a passo**. Não escreve código.
- Gosta de ver no celular antes de aprovar. Pede ajustes de visual por feedback ("muito escuro", "não gostei dessa janela").
- Quer o visual da Maison **claro e de verão**, não escuro.
- Ser franco sobre o que não foi testado. Perguntar antes de ações que afetam o que está no ar.
