#!/usr/bin/env node
// Servidor do piloto Primavista: cardápio do cliente + pedidos + Pix + painel do restaurante, tudo em um processo.
// Sem dependências: só o Node 22. Uso: node --disable-warning=ExperimentalWarning server/server.js
// Variáveis (todas opcionais): PORT, HOST, DATA_DIR, RESTAURANTE_PADRAO, SESSION_SECRET, COOKIE_SECURE=1, TRUST_PROXY=1,
// PIX_WEBHOOK_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, WEBHOOK_URL.
process.env.TZ ??= 'America/Sao_Paulo';

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { abrirBanco } from './lib/db.js';
import { garantirLojistas, semear } from './seed.js';
import { ErroHttp, MIME, agora, comparar, criarLimite, ipDe, json, lerCookies, lerJson, reais } from './lib/util.js';
import { NOME_COOKIE, carregarSegredo, conferirSenha, cookieSaida, cookieSessao, criarSessao, lerSessao } from './lib/auth.js';
import { assinar } from './lib/events.js';
import { verificarIdToken } from './lib/google.js';
import { enviarWhatsapp, modoWhatsapp, normalizarTelefone } from './lib/whatsapp.js';
import {
  buscarRestaurante, cancelar, cardapioPublico, confirmarPagamento, criarPedido, expirarPixAntigos, listarPedidos,
  lojaPublica, metricas, mudarStatus, salvarConfig, serializar
} from './lib/pedidos.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(aqui, '..');
const PASTA_DADOS = path.resolve(process.env.DATA_DIR ?? path.join(aqui, 'dados'));
const PORTA = Number(process.env.PORT ?? 5180);

export const criarServidor = ({ db, segredo, raiz = RAIZ, limites = {}, verificarGoogle = verificarIdToken } = {}) => {
  const limitePedidos = criarLimite(limites.pedidos ?? 6, 10 * 60_000);
  const limiteLogin = criarLimite(limites.login ?? 8, 10 * 60_000);
  const limiteSimular = criarLimite(30, 10 * 60_000);
  const limiteConsulta = criarLimite(180, 60_000);
  const seguro = process.env.COOKIE_SECURE === '1';

  // ---------- estáticos ----------
  const PERMITIDOS = ['css/', 'js/', 'restaurantes/', 'painel/', 'pedido/', 'marca/'];
  const BLOQUEADOS = /(^|\/)(loja\.json|menu\.seed\.json)$|(^|\/)\./;

  const googleId = () => process.env.GOOGLE_CLIENT_ID || '';
  const cspPara = (html) => {
    const g = googleId() ? ' https://accounts.google.com' : '';
    // scripts embutidos (como o importmap do Three.js) só rodam se o hash deles estiver na política
    const hashes = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)]
      .map((m) => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`);
    return [
      "default-src 'self'",
      `script-src 'self' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com${g} ${hashes.join(' ')}`.trim(),
      `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com${g}`,
      `frame-src${g || " 'none'"}`,
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      `connect-src 'self' blob: data: https://cdn.jsdelivr.net${g}`,
      "worker-src 'self' blob:",
      "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'"
    ].join('; ');
  };

  const cabecalhosBase = (tipo, html) => ({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    ...(html !== undefined ? { 'Content-Security-Policy': cspPara(html) } : {})
  });

  const servirArquivo = (req, res, arquivo, { transformar } = {}) => {
    let st;
    try { st = fs.statSync(arquivo); } catch { return naoEncontrado(res); }
    if (!st.isFile()) return naoEncontrado(res);
    const ext = path.extname(arquivo).toLowerCase();
    const tipo = MIME[ext] ?? 'application/octet-stream';
    const etag = `"${st.size.toString(16)}-${Math.round(st.mtimeMs).toString(16)}"`;
    const midia = ['.mp4', '.webm', '.glb', '.jpg', '.jpeg', '.png', '.webp', '.svg', '.woff2'].includes(ext);
    const base = { 'Content-Type': tipo, ETag: etag, 'Cache-Control': midia ? 'public, max-age=3600' : 'no-cache' };

    if (ext === '.html' || transformar) {
      let texto = fs.readFileSync(arquivo, 'utf8');
      if (transformar) texto = transformar(texto);
      const { ETag: _etag, ...semEtag } = base;
      res.writeHead(200, { ...semEtag, ...cabecalhosBase(tipo, ext === '.html' ? texto : undefined), 'Cache-Control': 'no-cache', 'Content-Length': Buffer.byteLength(texto) });
      res.end(req.method === 'HEAD' ? undefined : texto);
      return;
    }
    Object.assign(base, cabecalhosBase(tipo));
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, base); res.end(); return; }

    // Range: o Safari do iPhone só toca vídeo se o servidor responder a pedidos parciais
    const faixa = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (faixa && (faixa[1] || faixa[2])) {
      let ini = faixa[1] === '' ? st.size - Number(faixa[2]) : Number(faixa[1]);
      let fim = faixa[1] === '' || faixa[2] === '' ? st.size - 1 : Math.min(Number(faixa[2]), st.size - 1);
      ini = Math.max(0, ini);
      if (ini > fim || ini >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return; }
      res.writeHead(206, { ...base, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${ini}-${fim}/${st.size}`, 'Content-Length': fim - ini + 1 });
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(arquivo, { start: ini, end: fim }).pipe(res);
      return;
    }
    res.writeHead(200, { ...base, 'Accept-Ranges': 'bytes', 'Content-Length': st.size });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(arquivo).pipe(res);
  };

  const naoEncontrado = (res) => { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Não encontrado'); };

  const servirEstatico = (req, res, caminho) => {
    let rel = decodeURIComponent(caminho);
    if (rel.includes('\0')) return naoEncontrado(res);
    if (rel.endsWith('/')) rel += 'index.html';
    rel = path.posix.normalize(rel).replace(/^\/+/, '');
    if (rel.startsWith('..') || BLOQUEADOS.test(rel) || !PERMITIDOS.some((p) => rel.startsWith(p))) return naoEncontrado(res);
    const arquivo = path.resolve(raiz, rel);
    if (!arquivo.startsWith(raiz + path.sep)) return naoEncontrado(res);
    servirArquivo(req, res, arquivo);
  };

  const paginaInicial = (req, res) => {
    const padrao = process.env.RESTAURANTE_PADRAO ?? 'lax-burguer';
    servirArquivo(req, res, path.join(raiz, 'index.html'), {
      transformar: (html) => html.replace(/(<meta name="restaurante-padrao" content=")[^"]*(")/, `$1${padrao.replace(/[^a-z0-9-]/g, '')}$2`)
    });
  };

  // ---------- painel: quem está logado ----------
  const usuarioAtual = (req) => {
    const id = lerSessao(segredo, lerCookies(req)[NOME_COOKIE]);
    if (!id) return null;
    const u = db.prepare('SELECT id, restaurante_id, email, nome, papel FROM usuarios WHERE id = ? AND ativo = 1').get(id);
    if (!u) return null;
    const restLinha = db.prepare('SELECT slug FROM restaurantes WHERE id = ?').get(u.restaurante_id);
    return { ...u, rest: buscarRestaurante(db, restLinha.slug) };
  };

  const exigirPainel = (req, { papel } = {}) => {
    const u = usuarioAtual(req);
    if (!u) throw new ErroHttp(401, 'Entre no painel para continuar.');
    if (papel && u.papel !== papel) throw new ErroHttp(403, 'Seu acesso não permite esta ação.');
    if (!['GET', 'HEAD'].includes(req.method)) {
      // proteção contra pedidos forjados por outros sites: cabeçalho próprio + origem igual
      if (req.headers['x-requested-with'] !== 'primavista') throw new ErroHttp(403, 'Requisição não autorizada.');
      const origem = req.headers.origin;
      if (origem && new URL(origem).host !== req.headers.host) throw new ErroHttp(403, 'Origem não autorizada.');
    }
    return u;
  };

  const pedidoDoPainel = (u, idTexto) => {
    const id = Number(idTexto);
    const row = Number.isInteger(id) ? db.prepare('SELECT * FROM pedidos WHERE id = ? AND restaurante_id = ?').get(id, u.rest.id) : null;
    if (!row) throw new ErroHttp(404, 'Pedido não encontrado.');
    return row;
  };

  const pedidoPorToken = (token) => {
    if (!/^[A-Za-z0-9_-]{20,60}$/.test(token)) throw new ErroHttp(404, 'Pedido não encontrado.');
    const row = db.prepare('SELECT * FROM pedidos WHERE token = ?').get(token);
    if (!row) throw new ErroHttp(404, 'Pedido não encontrado.');
    const restLinha = db.prepare('SELECT slug FROM restaurantes WHERE id = ?').get(row.restaurante_id);
    return { row, rest: buscarRestaurante(db, restLinha.slug) };
  };

  // ---------- rotas da API ----------
  const api = async (req, res, url) => {
    const { pathname: p } = url;
    const m = req.method;
    let r;

    if (m === 'GET' && p === '/api/saude') return json(res, 200, { ok: true, hora: agora() });

    // --- cliente: loja e pedidos ---
    if ((r = /^\/api\/r\/([a-z0-9-]+)\/loja$/.exec(p)) && m === 'GET') {
      const rest = buscarRestaurante(db, r[1]);
      if (!rest) throw new ErroHttp(404, 'Restaurante não encontrado.');
      return json(res, 200, lojaPublica(rest));
    }

    if ((r = /^\/api\/r\/([a-z0-9-]+)\/pedidos$/.exec(p)) && m === 'POST') {
      const rest = buscarRestaurante(db, r[1]);
      if (!rest) throw new ErroHttp(404, 'Restaurante não encontrado.');
      if (!limitePedidos.permitir(ipDe(req))) throw new ErroHttp(429, 'Muitos pedidos em pouco tempo. Aguarde alguns minutos.');
      const row = criarPedido(db, rest, await lerJson(req));
      return json(res, 201, { token: row.token, pedido: serializar(db, rest, row) });
    }

    if ((r = /^\/api\/pedidos\/([\w-]+)$/.exec(p)) && m === 'GET') {
      if (!limiteConsulta.permitir(ipDe(req))) throw new ErroHttp(429, 'Muitas consultas. Aguarde um instante.');
      const { row, rest } = pedidoPorToken(r[1]);
      return json(res, 200, serializar(db, rest, row));
    }

    if ((r = /^\/api\/pedidos\/([\w-]+)\/eventos$/.exec(p)) && m === 'GET') {
      const { row, rest } = pedidoPorToken(r[1]);
      assinar(res, `pedido:${row.token}`);
      res.write(`event: pedido\ndata: ${JSON.stringify(serializar(db, rest, row))}\n\n`);
      return undefined;
    }

    if ((r = /^\/api\/pedidos\/([\w-]+)\/pix\/simular$/.exec(p)) && m === 'POST') {
      if (!limiteSimular.permitir(ipDe(req))) throw new ErroHttp(429, 'Muitas tentativas.');
      const { row, rest } = pedidoPorToken(r[1]);
      if (!rest.config.pix?.demo || process.env.PIX_SIMULADO === '0') throw new ErroHttp(403, 'A simulação de pagamento só existe no modo de demonstração.');
      const novo = confirmarPagamento(db, rest, row, { nota: 'Pix simulado (demonstração)' });
      return json(res, 200, serializar(db, rest, novo));
    }

    // Aviso automático do provedor de Pix (Mercado Pago, Asaas, Efí...). Configure PIX_WEBHOOK_SECRET e aponte o provedor para cá.
    if ((r = /^\/api\/webhooks\/pix\/([a-z0-9-]+)$/.exec(p)) && m === 'POST') {
      const segredoWebhook = process.env.PIX_WEBHOOK_SECRET;
      if (!segredoWebhook) throw new ErroHttp(503, 'Webhook de Pix não configurado.');
      if (!comparar(req.headers['x-primavista-segredo'] ?? '', segredoWebhook)) throw new ErroHttp(401, 'Não autorizado.');
      const rest = buscarRestaurante(db, r[1]);
      if (!rest) throw new ErroHttp(404, 'Restaurante não encontrado.');
      const corpo = await lerJson(req);
      const row = db.prepare("SELECT * FROM pedidos WHERE restaurante_id = ? AND codigo = ? AND status = 'aguardando_pagamento' ORDER BY id DESC").get(rest.id, String(corpo.codigo ?? ''));
      if (!row) throw new ErroHttp(404, 'Pedido pendente não encontrado.');
      if (Math.round(Number(corpo.valor) * 100) !== row.total_centavos) throw new ErroHttp(409, 'Valor diferente do pedido.');
      confirmarPagamento(db, rest, row, { nota: 'Pix confirmado pelo provedor' });
      return json(res, 200, { ok: true });
    }

    // --- painel do restaurante ---
    if (m === 'POST' && p === '/api/painel/login') {
      const corpo = await lerJson(req);
      const email = String(corpo.email ?? '').trim().toLowerCase().slice(0, 120);
      const chave = `${ipDe(req)}|${email}`;
      if (!limiteLogin.permitir(chave)) throw new ErroHttp(429, 'Muitas tentativas. Aguarde alguns minutos.');
      const u = db.prepare('SELECT id, senha_hash FROM usuarios WHERE email = ? AND ativo = 1').get(email);
      // confere mesmo sem usuário, para o tempo de resposta não revelar se o e-mail existe
      const ok = conferirSenha(String(corpo.senha ?? ''), u?.senha_hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAA');
      if (!u || !ok) throw new ErroHttp(401, 'E-mail ou senha incorretos.');
      limiteLogin.zerar(chave);
      return json(res, 200, { ok: true }, { 'Set-Cookie': cookieSessao(criarSessao(segredo, u.id), { seguro }) });
    }

    // o painel pergunta se o "Entrar com Google" está ligado (só o ID público, nunca segredo)
    if (m === 'GET' && p === '/api/painel/config') return json(res, 200, { googleClientId: googleId() || null });

    if (m === 'POST' && p === '/api/painel/login-google') {
      if (!googleId()) throw new ErroHttp(503, 'O login com Google não está ligado neste servidor.');
      if (!limiteLogin.permitir(`${ipDe(req)}|google`)) throw new ErroHttp(429, 'Muitas tentativas. Aguarde alguns minutos.');
      const corpo = await lerJson(req);
      let conta;
      try { conta = await verificarGoogle(corpo.credential, { clientId: googleId() }); } catch (e) { throw new ErroHttp(401, e.message || 'Não foi possível entrar com o Google.'); }
      // só entra quem já foi cadastrado como lojista: o Google confirma quem é, o cadastro decide quem pode
      const u = db.prepare('SELECT id FROM usuarios WHERE email = ? AND ativo = 1').get(conta.email);
      if (!u) throw new ErroHttp(403, `O e-mail ${conta.email} não tem acesso ao painel. Peça para ser cadastrado.`);
      return json(res, 200, { ok: true }, { 'Set-Cookie': cookieSessao(criarSessao(segredo, u.id), { seguro }) });
    }

    if (m === 'POST' && p === '/api/painel/logout') {
      return json(res, 200, { ok: true }, { 'Set-Cookie': cookieSaida({ seguro }) });
    }

    if (p.startsWith('/api/painel/')) {
      const u = exigirPainel(req);
      const rest = u.rest;

      if (m === 'GET' && p === '/api/painel/eu') {
        return json(res, 200, {
          usuario: { nome: u.nome, email: u.email, papel: u.papel },
          restaurante: { nome: rest.nome, slug: rest.slug, ...lojaPublica(rest) },
          whatsapp: modoWhatsapp()
        });
      }

      // o dono confere se as credenciais do WhatsApp funcionam mandando uma mensagem de teste ao próprio celular
      if (m === 'POST' && p === '/api/painel/whatsapp/teste') {
        exigirPainel(req, { papel: 'dono' });
        const corpo = await lerJson(req);
        const para = normalizarTelefone(corpo.telefone);
        if (!para) throw new ErroHttp(400, 'Informe o WhatsApp com DDD, só números.');
        const r = await enviarWhatsapp({
          para, texto: `*${rest.nome}*\nTeste do aviso automático de pedidos. Se você recebeu isto, está tudo certo. ✅`,
          modelo: ['Teste', '0000', rest.nome, 'é só um teste do aviso automático.', 'no cardápio']
        });
        return json(res, 200, { modo: modoWhatsapp(), estado: r.estado, ok: r.ok, detalhe: r.detalhe });
      }

      if (m === 'GET' && p === '/api/painel/stream') {
        assinar(res, `painel:${rest.id}`);
        res.write('event: pronto\ndata: {}\n\n');
        return undefined;
      }

      if (m === 'GET' && p === '/api/painel/pedidos') return json(res, 200, { pedidos: listarPedidos(db, rest, url.searchParams.get('dia')) });

      if ((r = /^\/api\/painel\/pedidos\/(\d+)\/status$/.exec(p)) && m === 'POST') {
        const corpo = await lerJson(req);
        const novo = mudarStatus(db, rest, pedidoDoPainel(u, r[1]), String(corpo.status ?? ''), u.id);
        return json(res, 200, serializar(db, rest, novo, { painel: true }));
      }

      if ((r = /^\/api\/painel\/pedidos\/(\d+)\/cancelar$/.exec(p)) && m === 'POST') {
        const corpo = await lerJson(req);
        const novo = cancelar(db, rest, pedidoDoPainel(u, r[1]), corpo.motivo, u.id);
        return json(res, 200, serializar(db, rest, novo, { painel: true }));
      }

      if ((r = /^\/api\/painel\/pedidos\/(\d+)\/pago$/.exec(p)) && m === 'POST') {
        const novo = confirmarPagamento(db, rest, pedidoDoPainel(u, r[1]), { usuarioId: u.id, nota: `Pagamento confirmado por ${u.nome}` });
        return json(res, 200, serializar(db, rest, novo, { painel: true }));
      }

      if (m === 'GET' && p === '/api/painel/loja') return json(res, 200, lojaPublica(rest));

      if (m === 'PATCH' && p === '/api/painel/loja') {
        const corpo = await lerJson(req);
        const config = { ...rest.config };
        if (typeof corpo.aberta === 'boolean') config.aberta = corpo.aberta;
        if (corpo.tempoPreparoMin !== undefined) {
          exigirPainel(req, { papel: 'dono' });
          const t = Number(corpo.tempoPreparoMin);
          if (!Number.isInteger(t) || t < 5 || t > 180) throw new ErroHttp(400, 'Informe um tempo entre 5 e 180 minutos.');
          config.tempoPreparoMin = t;
        }
        salvarConfig(db, rest, config);
        return json(res, 200, lojaPublica(rest));
      }

      if (m === 'GET' && p === '/api/painel/cardapio') {
        exigirPainel(req, { papel: 'dono' });
        return json(res, 200, { itens: cardapioPublico(db, rest).items });
      }

      if ((r = /^\/api\/painel\/cardapio\/([a-z0-9-]+)$/.exec(p)) && m === 'PATCH') {
        exigirPainel(req, { papel: 'dono' });
        const corpo = await lerJson(req);
        const item = db.prepare('SELECT * FROM itens WHERE restaurante_id = ? AND id = ?').get(rest.id, r[1]);
        if (!item) throw new ErroHttp(404, 'Item não encontrado.');
        let preco = item.preco_centavos;
        if (corpo.preco !== undefined) {
          const v = Number(corpo.preco);
          if (!Number.isFinite(v) || v < 0 || v > 9999) throw new ErroHttp(400, 'Preço inválido.');
          preco = Math.round(v * 100);
        }
        const nome = corpo.nome !== undefined ? String(corpo.nome).trim().slice(0, 60) : item.nome;
        const descricao = corpo.descricao !== undefined ? String(corpo.descricao).trim().slice(0, 300) : item.descricao;
        if (!nome) throw new ErroHttp(400, 'O nome não pode ficar vazio.');
        const disponivel = typeof corpo.disponivel === 'boolean' ? Number(corpo.disponivel) : item.disponivel;
        db.prepare('UPDATE itens SET preco_centavos = ?, nome = ?, descricao = ?, disponivel = ? WHERE restaurante_id = ? AND id = ?').run(preco, nome, descricao, disponivel, rest.id, item.id);
        return json(res, 200, { ok: true });
      }

      if (m === 'GET' && p === '/api/painel/metricas') {
        exigirPainel(req, { papel: 'dono' });
        return json(res, 200, metricas(db, rest, url.searchParams.get('dia')));
      }
    }

    throw new ErroHttp(404, 'Rota não encontrada.');
  };

  // ---------- servidor ----------
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;

      if (p.startsWith('/api/')) {
        await api(req, res, url);
        return;
      }
      if (!['GET', 'HEAD'].includes(req.method)) throw new ErroHttp(405, 'Método não permitido.');

      if (p === '/' || p === '/index.html') return paginaInicial(req, res);
      if (p === '/painel' || p === '/pedido') { res.writeHead(301, { Location: `${p}/${url.search}` }); res.end(); return; }
      if (p === '/lojista' || p === '/lojista/') { res.writeHead(302, { Location: '/painel/' }); res.end(); return; }

      // o cardápio de um restaurante cadastrado vem do banco (preço e "esgotado" em tempo real)
      const mm = /^\/restaurantes\/([a-z0-9-]+)\/menu\.json$/.exec(p);
      if (mm) {
        const rest = buscarRestaurante(db, mm[1]);
        if (rest) return json(res, 200, cardapioPublico(db, rest));
      }
      servirEstatico(req, res, p);
    } catch (e) {
      if (res.headersSent) { res.end(); return; }
      if (e instanceof ErroHttp) return json(res, e.status, { erro: e.message, campo: e.campo });
      console.error('[erro]', e);
      json(res, 500, { erro: 'Algo deu errado. Tente de novo.' });
    }
  });
};

// ---------- início ----------
const ehPrincipal = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (ehPrincipal) {
  const db = abrirBanco(path.join(PASTA_DADOS, 'primavista.sqlite'));
  semear(db, RAIZ, PASTA_DADOS);
  garantirLojistas(db);
  const segredo = carregarSegredo(PASTA_DADOS);
  const servidor = criarServidor({ db, segredo });
  setInterval(() => { try { expirarPixAntigos(db); } catch (e) { console.error('[expirar]', e); } }, 60_000).unref();
  servidor.on('error', (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.error(`\nA porta ${PORTA} já está em uso. Provavelmente o servidor da Primavista já está rodando:\n  abra http://localhost:${PORTA}/\nPara parar o outro: pkill -f server/server.js   (ou use outra porta: PORT=5181 npm start)\n`);
    process.exit(1);
  });
  servidor.listen(PORTA, process.env.HOST ?? '0.0.0.0', () => {
    console.log(`Primavista no ar em http://localhost:${PORTA}/  ·  painel em http://localhost:${PORTA}/painel/`);
  });
}
