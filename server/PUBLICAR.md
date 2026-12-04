# Roteiro para publicar o piloto Primavista

Ordem pensada para você nunca expor nada antes da hora. Cada fase termina com algo que você consegue conferir.

## Passo a passo: publicar no Railway (endereço fixo)

O código já está no GitHub, em um repositório **privado**: https://github.com/matheuslr3005/primavista-piloto. Falta a hospedagem. Os nomes dos menus do Railway podem mudar um pouco; procure o equivalente.

**1. Conta.** Entre em railway.com com o GitHub. Para rodar com disco (volume), o plano pago é necessário; confira o valor na página de preços deles antes de assinar.

**2. Novo projeto.** "New Project" → "Deploy from GitHub repo" → autorize o Railway a ver **só** o repositório `primavista-piloto` → escolha-o. Ele começa a construir sozinho. O projeto já traz `package.json` com `npm start` e pede Node 22 (`engines`, `.nvmrc` e `mise.toml`). Se o Railway usar um Node mais velho e o build falhar, adicione a variável `RAILPACK_NODE_VERSION=22`.

**3. Volume (o disco do banco).** No serviço, crie um **Volume** e monte em `/data`. Sem ele, o banco some a cada atualização.

**4. Variáveis** (aba Variables do serviço):

| Variável | Valor |
|---|---|
| `DATA_DIR` | `/data` |
| `COOKIE_SECURE` | `1` |
| `TRUST_PROXY` | `1` |
| `SESSION_SECRET` | um texto longo e aleatório (gere no terminal: `openssl rand -base64 48`) |
| `RESTAURANTE_PADRAO` | `lax-burguer` |
| `LOJISTA_EMAIL` | o e-mail do dono (use o mesmo da conta Google, se for entrar com Google) |
| `LOJISTA_NOME` | o nome dele |
| `LOJISTA_SENHA` | uma senha de **10 caracteres ou mais** (opcional; sem ela, só entra pelo Google) |
| `SEM_ACESSOS_DEMO` | `1` (desliga os acessos de demonstração dono@ e cozinha@) |

**Vários restaurantes no mesmo serviço.** Toda pasta de `restaurantes/` que tem `menu.json` e `loja.json` entra no banco sozinha no próximo boot (a `maison-aurea` é a segunda demo). O e-mail do dono é único no sistema inteiro, então cada restaurante precisa do seu: `LOJISTA_EMAIL` vale para o `RESTAURANTE_PADRAO` e, para os outros, use `LOJISTA_EMAIL_<SLUG>` (o nome da pasta em maiúsculas, com `_` no lugar do hífen), mais `LOJISTA_NOME_<SLUG>` e `LOJISTA_SENHA_<SLUG>`. Exemplo para a Maison Aurea: `LOJISTA_EMAIL_MAISON_AUREA`. Sem essas variáveis, o restaurante novo fica só com os acessos de demonstração (`dono@…demo`), que o `SEM_ACESSOS_DEMO=1` desliga. O link de cada um é `https://SEU-ENDERECO/?r=<pasta>`.

O Railway já informa a porta sozinho (`PORT`); o servidor lê isso. Não coloque senhas no GitHub: elas ficam só aqui, nas variáveis.

**5. Endereço.** Na aba Networking do serviço, "Generate Domain". Sai um endereço `https://...up.railway.app`, **fixo**. Teste `https://SEU-ENDERECO/api/saude` (deve responder `{"ok":true,...}`), depois `/` (cardápio) e `/lojista` (painel).

**6. Domínio próprio (depois).** Em "Custom Domain", informe `lax.seudominio.com.br`; o Railway mostra um registro CNAME para criar no registro.br (ou no Cloudflare). O HTTPS vem automático.

**7. Cópia do banco.** O banco fica no volume. Agende `npm run backup` e copie para fora de vez em quando (Fase 5).

**Sobre o Pix na internet:** continua **simulado** (aparece o botão "Simular pagamento"), porque ainda não há provedor real. Como o endereço é público, qualquer pessoa pode fazer pedidos de teste; use só para demonstração. Quando ligar o Pix real, defina `PIX_SIMULADO=0` para desligar o botão.

## WhatsApp automático (aviso ao cliente a cada etapa do pedido)

O sistema já monta e registra a mensagem de cada etapa (recebido, preparando, pronto, saiu para entrega, entregue, cancelado)
e manda para o número que o cliente digitou no carrinho. **Sem credenciais ele roda em simulação**: nada é enviado, e o
cartão do pedido no painel mostra "WhatsApp simulado". Para enviar de verdade, é preciso a API oficial da Meta (WhatsApp Cloud API):

1. Em developers.facebook.com, crie um app do tipo **Empresa** e adicione o produto **WhatsApp**.
2. Em **WhatsApp > API Setup** a Meta entrega um **número de teste**, grátis. Anote o **Phone number ID**.
   Nesse número de teste você cadastra até 5 celulares destinatários (o seu e o do dono do restaurante, por exemplo). Serve para a demonstração.
3. Gere um **token permanente** (Configurações do negócio > Usuários do sistema > gerar token com a permissão `whatsapp_business_messaging`).
   O token de 24 h que aparece no API Setup serve só para um primeiro teste.
4. Crie um **modelo de mensagem** (categoria *Utilidade*, idioma Português do Brasil) chamado `pedido_atualizacao`, com este corpo de 5 variáveis:
   `Olá, {{1}}! Seu pedido {{2}} no {{3}}: {{4}} Acompanhe: {{5}}`
   A Meta exige modelo aprovado para falar com quem não escreveu para o número nas últimas 24 h. A aprovação costuma sair em minutos.
5. No Railway, em **Variables**, adicione (nunca no código, nunca no chat):
   - `WHATSAPP_TOKEN` = o token permanente
   - `WHATSAPP_PHONE_ID` = o Phone number ID
   - `WHATSAPP_TEMPLATE` = `pedido_atualizacao`
   - `PUBLIC_URL` = `https://primavista-piloto-production.up.railway.app` (o Railway também preenche sozinho pelo domínio gerado)
6. No painel, aba **Cardápio**, bloco **Aviso automático no WhatsApp**: digite o seu número e toque em **Enviar mensagem de teste**.

Regras que o sistema já segue: só avisa quem informou número; no máximo 15 mensagens por número a cada 24 h; uma falha de envio
nunca derruba o pedido (fica registrada no cartão). Para um número de verdade do restaurante (sem o limite de 5 destinatários),
a Meta pede verificação da empresa; custo por conversa de utilidade no Brasil fica em centavos, veja a tabela atual da Meta.

## Fase 0: decisões e contas (você)

| O que | Para quê | Observação |
|---|---|---|
| Nome do endereço | O piloto precisa de um endereço, por exemplo `lax.seudominio.com.br` | Um domínio neutro seu, um subdomínio por cliente. O `primavista.com.br` já consta como registrado; os `primavista3d`, `primavistamenu`, `primavistacardapio` e `primavistadigital` apareciam livres (confirme no registro.br). Registre no CNPJ da Assessoria Lax. |
| Marca no INPI | Evitar conflito | Pesquise "Primavista" antes de imprimir QR ou fazer material. |
| GitHub | Guardar o código e publicar a partir dele | Conta da Assessoria Lax. |
| Hospedagem com disco | Rodar o servidor e guardar o banco | Veja a Fase 2. |
| Conta de Pix em nome do restaurante | Receber o dinheiro | Fase 4. Sem isso o Pix continua simulado. |
| Bot do Telegram | Avisar a cozinha | Opcional, Fase 5. |

## Fase 1: testar no celular com HTTPS (hoje, de graça)

Resolve a dúvida que ficou aberta desde o começo: **a realidade aumentada funciona no celular de verdade?**

```bash
npm start
brew install cloudflared      # só na primeira vez
cloudflared tunnel --url http://localhost:5180
```

Abra o endereço `https://...trycloudflare.com` no celular (iPhone e, se puder, um Android). Confira, nesta ordem:

1. O cardápio abre e os vídeos tocam sozinhos.
2. "Ver de perto" gira o hambúrguer.
3. **"Ver na mesa" abre a câmera** e o lanche aparece do tamanho certo (12 a 14 cm), centralizado.
4. Faz um pedido com Pix, "Simular pagamento", e o pedido aparece no painel (abra o painel em outra aba ou no computador).
5. O aviso sonoro do painel toca (toque em "Som desligado" uma vez para liberar o som).

Feche o túnel quando terminar: enquanto ele roda, qualquer pessoa com o endereço acessa o seu Mac.

## Fase 2: colocar o servidor no ar

O servidor precisa ficar ligado e **guardar o banco em disco que não se apaga**. O envio por `.zip` do Cloudflare Pages não serve para isso.

| Opção | Como é | O que confirmei |
|---|---|---|
| **Railway** | Liga ao GitHub e publica sozinho; você cria um "volume" e define as variáveis na tela | Volume cobrado por uso, a [US$ 0,15 por GB ao mês](https://docs.railway.com/volumes/reference); o plano Hobby limita o volume a 5 GB. |
| **Fly.io** | Usa um terminal (`fly`) e o `Dockerfile` deste projeto | Volume a [US$ 0,15 por GB ao mês](https://fly.io/volumes/), cobrado pelo tamanho que você reserva; cada volume fica preso a uma máquina (serve para SQLite, que usa um servidor só). |
| **Render** | Parecido com o Railway | Não consegui confirmar o preço do disco; veja na página de preços deles antes. |
| **Servidor próprio (VPS)** | Você instala o Node e cuida de tudo | Mais barato em escala, mas é você quem cuida de segurança e atualização. |

Os valores de computação (a máquina em si) mudam e eu não os confirmei: veja a página de preços da escolhida antes de decidir. Para um restaurante só, o banco é minúsculo (o do piloto tem 68 KB), então o disco mínimo sobra.

**Recomendo começar pelo Railway** (menos comandos). O `Dockerfile` está pronto para Fly.io ou qualquer lugar com Docker, mas **não consegui testá-lo** porque o Docker não está instalado aqui.

Passos (valem para qualquer uma):
1. Suba o projeto no GitHub (sem a pasta `server/dados`, que já está no `.gitignore`).
2. Crie o serviço a partir do repositório. Comando de início: `npm start`. Node 22 ou mais novo.
3. Crie um disco/volume e monte em um caminho, por exemplo `/data`.
4. Variáveis de ambiente:
   - `DATA_DIR=/data`
   - `COOKIE_SECURE=1`
   - `TRUST_PROXY=1`
   - `SESSION_SECRET=` um texto longo e aleatório (gere com `openssl rand -base64 48`)
   - `RESTAURANTE_PADRAO=lax-burguer`
5. Abra o endereço que a hospedagem der e confira `/api/saude`.
6. Pegue as senhas do painel: o servidor cria o arquivo `credenciais-demo.txt` dentro de `/data` na primeira vez. Cadastre os lojistas de verdade (`npm run usuarios`, acima), **troque ou desative os acessos de demonstração** (`npm run usuarios -- desativar dono@laxburguer.demo`) e apague o arquivo.

## Fase 2b: login do lojista com o e-mail do Google

O painel aceita e-mail e senha **e**, se você ligar, o botão "Entrar com Google". O Google só confirma quem a pessoa é; **quem pode entrar é a lista de lojistas cadastrados**, então um e-mail do Google que não esteja na lista é recusado.

1. Cadastre o e-mail do lojista (o mesmo da conta Google dele):
   ```bash
   npm run usuarios -- adicionar voce@gmail.com "Seu Nome" dono
   npm run usuarios -- listar
   ```
   Sem `--senha`, a pessoa entra só pelo Google. Com `--senha`, também por senha. Para a cozinha use o papel `cozinha`.
2. Crie o **ID de cliente** no Google (de graça, uns 10 minutos): console.cloud.google.com → crie um projeto → "APIs e serviços" → "Tela de permissão OAuth" (tipo externo; nome do app e e-mail de suporte) → "Credenciais" → "Criar credenciais" → "ID do cliente OAuth" → tipo "Aplicativo da Web". Em **Origens JavaScript autorizadas** coloque o endereço do painel: `http://localhost` **e** `http://localhost:5180` (o Google pede os dois para testar no Mac) e, depois, `https://lax.seudominio.com.br` (fora do localhost tem de ser HTTPS, sem barra no final). Copie o ID do cliente (termina em `.apps.googleusercontent.com`). Não há "segredo" a guardar neste modo.
3. Ligue no servidor: variável `GOOGLE_CLIENT_ID=<o ID>` e reinicie. Na tela de entrada aparece o botão do Google.

Limites: o endereço do túnel de teste (`trycloudflare.com`) muda toda vez, então o Google não é prático por ele; teste em `http://localhost:5180/painel/` no Mac. **Eu testei o servidor com tokens simulados (assinatura, emissor, validade, e-mail não cadastrado), mas nunca com uma conta Google de verdade.**

## Fase 3: domínio e HTTPS

1. Na hospedagem, adicione o domínio personalizado (`lax.seudominio.com.br`). Ela mostra um registro CNAME.
2. No registro.br (ou no Cloudflare, se o DNS estiver lá), crie esse CNAME.
3. O HTTPS é emitido automaticamente em minutos.
4. Gere os QR das mesas com o gerador (`qr.html`): `https://lax.seudominio.com.br/?mesa=1`, `?mesa=2`... Um QR por mesa já preenche o número.

## Fase 4: Pix de verdade (o que falta construir)

Hoje o Pix é simulado. Para cobrar de verdade:

1. O restaurante abre conta em um provedor (Mercado Pago, Asaas ou Efí) **em nome dele**, para o dinheiro cair direto com ele. Você nunca segura o dinheiro.
2. Eu adapto o servidor para criar a **cobrança no provedor** (cada pedido com um identificador próprio) e receber o aviso de pagamento. O ponto de entrada do aviso já existe: `POST /api/webhooks/pix/lax-burguer`, com o segredo em `PIX_WEBHOOK_SECRET`. O que falta é a parte que cria a cobrança e conferir o formato do aviso do provedor escolhido.
3. Testar com o ambiente de teste (sandbox) do provedor, depois com R$ 1 real.
4. Desligar a simulação: `"demo": false` em `restaurantes/lax-burguer/loja.json` (ou na configuração do restaurante no banco).

Estimativa minha: 1 a 2 semanas de trabalho, dependendo do provedor. Valores das taxas do provedor: confira com ele.

## Fase 5: antes de abrir ao público

- [ ] Teste anti-robô no botão "Finalizar" (Cloudflare Turnstile, grátis).
- [ ] Política de privacidade (LGPD): o que se guarda (nome, telefone, endereço), por quê, por quanto tempo e como pedir exclusão. Peça a um advogado para revisar.
- [ ] Rotina de cópia do banco: `npm run backup` guarda as últimas 14 cópias em `DATA_DIR/backups`. Agende todo dia e **copie para fora do servidor**.
- [ ] Monitoramento: um serviço gratuito de "o site está no ar?" apontando para `/api/saude`, com aviso no seu WhatsApp ou e-mail.
- [ ] Aviso no Telegram: crie o bot no @BotFather, adicione ao grupo da cozinha, defina `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`. Teste com um pedido real.
- [ ] Revisão de segurança por alguém de fora, uma vez.
- [ ] Combinar o suporte: horário, canal e prazo de resposta.

## Fase 6: piloto com um restaurante de verdade

1. **Conteúdo real**: filmar os pratos (vídeo vertical, de 5 a 10 s), e escanear ou fotografar em 360° os que vão ter realidade aumentada. Os modelos do piloto são gerados por código e servem só de demonstração.
2. **Configuração**: cardápio e preços reais, bairros e taxas, horário, número de WhatsApp, chave Pix.
3. **Equipe**: um tablet Android sempre aberto no painel, de preferência ligado na tomada, com som ligado. Treino de 15 minutos. Impressora térmica de 80 mm, se tiverem (o painel imprime a comanda).
4. **Mesas**: QR em display de mesa, como no manual de marca.
5. **30 dias de uso**, com as metas combinadas: nenhum pedido perdido, parcela dos pedidos feita pelo cardápio, tempo até a cozinha ver o pedido, opinião da equipe e dos clientes.
6. Depois, decidir com os números: o que ajustar, quanto cobrar e o próximo restaurante.

## O que ainda não existe (para planejar)

- Tela para trocar senha, criar usuários e cadastrar restaurantes novos (hoje é por seed/banco).
- Pix real (Fase 4).
- Várias máquinas ao mesmo tempo (o SQLite pede um servidor só; para muitos restaurantes, trocar por Postgres).
- Relatórios por período além do dia.
- Realidade aumentada validada em celulares reais.
