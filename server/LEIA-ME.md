# Piloto Primavista: servidor, pedido, Pix e painel

Um servidor só (Node 22, sem instalar nada) entrega o cardápio do cliente, recebe os pedidos, gera o Pix e serve o painel do restaurante.

## Rodar no seu Mac

```bash
npm start
```

- Cardápio do cliente: <http://localhost:5180/>  (por mesa: `/?mesa=7`)
- Painel do restaurante: <http://localhost:5180/painel/>
- Acompanhamento do pedido: o cliente cai nele depois de finalizar (`/pedido/?t=...`)
- Atalho fácil de lembrar para o lojista: `/lojista` (leva ao painel). Cadastro e senhas: `npm run usuarios`. Login com Google: veja o PUBLICAR.md (Fase 2b).
- Acessos do painel: arquivo `server/dados/credenciais-demo.txt`, criado na primeira vez. Há um acesso **dono** (vê tudo) e um **cozinha** (só pedidos, e pode pausar a loja).
- Para começar do zero: apague a pasta `server/dados/` e rode de novo (as senhas mudam).
- Testes: `npm test` (14 testes: preço, Pix, login, permissões, isolamento entre restaurantes, limite de pedidos, aviso no Telegram).

## Ver no celular (e testar a realidade aumentada)

No mesmo Wi-Fi, abra `http://IP-DO-MAC:5180/` no celular (o IP aparece em Ajustes de Rede). **A câmera de realidade aumentada não funciona assim**, porque exige HTTPS. Para testar de verdade, abra um túnel seguro temporário:

```bash
brew install cloudflared
cloudflared tunnel --url http://localhost:5180
```

Ele imprime um endereço `https://...trycloudflare.com`: abra no celular. Enquanto o comando estiver rodando, qualquer pessoa com esse endereço consegue acessar o seu servidor local. Use só para testar e feche depois.

## O que é de demonstração (e o que é de verdade)

| Parte | Estado |
|---|---|
| Pedido, total, etapas, painel, tempo real, métricas, impressão da comanda | Funcionam de verdade |
| Preço calculado no servidor (o valor do celular é ignorado) | Funciona |
| **Pix** | **Simulado.** O código "copia e cola" é um BR Code válido, mas a chave é de mentira (`demo: true` em `restaurantes/lax-burguer/loja.json`) e há um botão "Simular pagamento". Nenhum dinheiro se move. |
| Confirmação automática do Pix | O servidor já aceita o aviso de um provedor em `POST /api/webhooks/pix/lax-burguer` (cabeçalho `X-Primavista-Segredo`, variável `PIX_WEBHOOK_SECRET`). **Falta ligar a um provedor** (Mercado Pago, Asaas, Efí), com conta em nome do restaurante. |
| Aviso de pedido novo no Telegram | Pronto e testado contra um servidor de mentira; **nunca enviado a um Telegram real**. Variáveis `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`. |
| Modelos 3D, vídeos e capas dos hambúrgueres | **Gerados por nós** (`ferramentas/burger-lab`), estilizados. Não são fotos nem escaneamento dos pratos reais. |
| Realidade aumentada na câmera | Não testada em celular de verdade. |
| Preços, bairros, taxas, nome "Lax Burguer" | Fictícios |

## Para colocar na internet

O passo a passo completo, em fases, está em [PUBLICAR.md](PUBLICAR.md). Resumo:

O servidor precisa rodar o tempo todo e guardar o banco em disco. O envio por `.zip` do Cloudflare Pages **não serve para isto** (não roda servidor). Opções que rodam Node com disco persistente: um servidor pequeno (VPS), Fly.io, Render ou Railway. Em qualquer uma:

1. Node 22 ou mais novo, comando `npm start`.
2. Disco persistente apontado por `DATA_DIR` (o banco SQLite e as senhas ficam lá). **Faça cópia desse disco com frequência.**
3. Variáveis: `COOKIE_SECURE=1` (site em HTTPS), `TRUST_PROXY=1` (se houver proxy na frente, para o limite de pedidos usar o IP real), `SESSION_SECRET` (um texto longo aleatório), `RESTAURANTE_PADRAO=lax-burguer`.
4. Troque as senhas de demonstração do painel e apague `credenciais-demo.txt`.
5. Aponte o domínio (por exemplo `lax.primavista.com.br`) para o servidor.

Limites desta versão: um único servidor (não escala para várias máquinas), SQLite (ótimo para um ou poucos restaurantes; para muitos, troque por Postgres), e não há cadastro de novos restaurantes pela tela (hoje é por arquivo/seed).

## Segurança já feita

Senha com scrypt; sessão em cookie assinado, `HttpOnly` e `SameSite=Strict`; proteção contra pedido forjado por outro site (cabeçalho próprio + origem); limite de tentativas de login e de pedidos por IP; campo-isca contra robôs; textos do cliente nunca viram HTML; cada restaurante só enxerga os próprios dados; Content-Security-Policy; arquivos internos (`server/`, `loja.json`, pastas ocultas) não são servidos.

Ainda falta, antes de abrir ao público: teste anti-robô (Turnstile), confirmação do telefone, política de privacidade e prazo de guarda dos dados (LGPD), e revisão por alguém de segurança.

## Como o código está organizado

- `server/server.js`: rotas, arquivos estáticos (com suporte a vídeo no iPhone), segurança.
- `server/lib/pedidos.js`: regras do pedido (criar, pagar, etapas, cancelar, métricas).
- `server/lib/pix.js`: BR Code do Pix.
- `server/lib/{db,auth,events,notify,util}.js`: banco, login, tempo real, avisos, utilidades.
- `server/seed.js`: cria o restaurante do piloto a partir de `restaurantes/lax-burguer/{menu,loja}.json`.
- `painel/` e `pedido/`: telas do restaurante e do acompanhamento do cliente.
- `js/app.js` + `js/pedido.js`: cardápio do cliente (o mesmo para todos os restaurantes; com `pedido.api` usa este servidor, sem isso usa o WhatsApp).
- `marca/`: símbolo do olho, assinaturas e `primavista.css`.
- `ferramentas/burger-lab/`: gera os hambúrgueres em 3D (GLB), a capa e os quadros do vídeo. `ferramentas/receptor.js` recebe os arquivos.

## Regenerar os hambúrgueres

```bash
npm run receptor            # em um terminal
# abra http://localhost:5173/ferramentas/burger-lab/ e clique em "Gerar tudo"
# depois, para cada hambúrguer:
ffmpeg -framerate 25 -i _trabalho/frames/x-bacon/%04d.jpg -c:v libx264 -crf 25 -pix_fmt yuv420p -movflags +faststart -an restaurantes/lax-burguer/videos/x-bacon.mp4
```

(O `5173` é o servidor simples antigo: `python3 scripts/servidor-local.py 5173`.)
