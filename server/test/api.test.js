// Testes do servidor: node --disable-warning=ExperimentalWarning --test server/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { abrirBanco } from '../lib/db.js';
import { garantirLojistas, semear } from '../seed.js';
import { criarServidor } from '../server.js';
import { hashSenha } from '../lib/auth.js';
import { crc16, montarPix } from '../lib/pix.js';
import { agora } from '../lib/util.js';
import http from 'node:http';
import crypto from 'node:crypto';
import { verificarIdToken } from '../lib/google.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('CRC16 do Pix bate com o vetor padrão', () => {
  assert.equal(crc16('123456789'), '29B1');
});

test('BR Code tem valor, cidade e CRC válidos', () => {
  const codigo = montarPix({ chave: 'a@b.com', valorCentavos: 3490, nome: 'Lax Burguer', cidade: 'Canoas', identificador: 'PVABCD1' });
  assert.match(codigo, /^000201/);
  assert.ok(codigo.includes('540534.90'.slice(0, 0) + '5405' + '34.90'));
  assert.ok(codigo.includes('5911LAX BURGUER'));
  assert.ok(codigo.includes('6006CANOAS'));
  assert.equal(codigo.slice(-4), crc16(codigo.slice(0, -4)));
});

// ---------- servidor de teste ----------
const montar = async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-'));
  const db = abrirBanco(':memory:');
  semear(db, RAIZ, pasta);
  // um segundo restaurante, para provar o isolamento
  db.prepare('INSERT INTO restaurantes (slug, nome, config, criado_em) VALUES (?, ?, ?, ?)').run('outro', 'Outro Lugar', JSON.stringify({ modos: ['mesa'], pagamentos: { balcao: true }, marca: {} }), agora());
  const outroId = db.prepare("SELECT id FROM restaurantes WHERE slug = 'outro'").get().id;
  db.prepare('INSERT INTO usuarios (restaurante_id, email, nome, papel, senha_hash) VALUES (?, ?, ?, ?, ?)').run(outroId, 'dono@outro.test', 'Dono Outro', 'dono', hashSenha('senha-outro-1'));
  const donoRest = db.prepare("SELECT id FROM restaurantes WHERE slug = 'lax-burguer'").get().id;
  db.prepare('UPDATE usuarios SET senha_hash = ? WHERE email = ?').run(hashSenha('senha-dono-1'), 'dono@laxburguer.demo');
  db.prepare('UPDATE usuarios SET senha_hash = ? WHERE email = ?').run(hashSenha('senha-cozinha-1'), 'cozinha@laxburguer.demo');

  const servidor = criarServidor({ db, segredo: 'segredo-de-teste', limites: { pedidos: 1000, login: 1000 } });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${servidor.address().port}`;

  const chamar = async (caminho, { metodo = 'GET', corpo, cookie, painel = false } = {}) => {
    const r = await fetch(base + caminho, {
      method: metodo,
      headers: { ...(corpo ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(painel ? { 'X-Requested-With': 'primavista' } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined
    });
    const texto = await r.text();
    let dados; try { dados = JSON.parse(texto); } catch { dados = texto; }
    return { status: r.status, dados, cabecalhos: r.headers };
  };
  const entrar = async (email, senha) => {
    const r = await chamar('/api/painel/login', { metodo: 'POST', corpo: { email, senha } });
    return r.cabecalhos.get('set-cookie')?.split(';')[0];
  };
  return { db, servidor, chamar, entrar, donoRest, fechar: () => { servidor.closeAllConnections(); servidor.close(); } };
};

const pedidoMesa = (extra = {}) => ({ modo: 'mesa', mesa: '7', nome: 'Maria', pagamento: 'balcao', itens: [{ id: 'x-bacon', qtd: 2 }], ...extra });

test('cardápio público vem do banco e esconde dados internos', async () => {
  const t = await montar();
  const { dados } = await t.chamar('/restaurantes/lax-burguer/menu.json');
  assert.equal(dados.items.length, 7);
  assert.equal(dados.restaurant.pedido.api, true);
  assert.ok(!JSON.stringify(dados).includes('00000000-0000-4000'), 'a chave Pix não pode vazar');
  assert.equal((await t.chamar('/restaurantes/lax-burguer/loja.json')).status, 404);
  t.fechar();
});

test('o servidor calcula o total: preço enviado pelo cliente é ignorado', async () => {
  const t = await montar();
  const r = await t.chamar('/api/r/lax-burguer/pedidos', { metodo: 'POST', corpo: pedidoMesa({ itens: [{ id: 'x-bacon', qtd: 2, preco: 0.01 }], total: 0.01 }) });
  assert.equal(r.status, 201);
  assert.equal(r.dados.pedido.total, 69.8);
  assert.equal(r.dados.pedido.status, 'novo');
  assert.equal(r.dados.pedido.pagamento.status, 'no_balcao');
  t.fechar();
});

test('Maison Aurea (layout "carta"): o cardápio traz layout e campos próprios, e o total sai do preço do servidor', async () => {
  const t = await montar();
  const { dados } = await t.chamar('/restaurantes/maison-aurea/menu.json');
  assert.equal(dados.restaurant.layout, 'carta');
  assert.equal(dados.items.length, 9);
  const file = dados.items.find((i) => i.id === 'file-mignon-trufado');
  assert.equal(file.destaque, true);
  assert.equal(file.harmonizacao, 'Cabernet Sauvignon reserva');
  assert.ok(!JSON.stringify(dados).includes('00000000-0000-4000'), 'a chave Pix não pode vazar');
  assert.equal((await t.chamar('/restaurantes/maison-aurea/loja.json')).status, 404);

  const r = await t.chamar('/api/r/maison-aurea/pedidos', { metodo: 'POST', corpo: pedidoMesa({ itens: [{ id: 'file-mignon-trufado', qtd: 2, preco: 1 }, { id: 'negroni-da-casa', qtd: 1 }] }) });
  assert.equal(r.status, 201);
  assert.equal(r.dados.pedido.total, 350, '2 × 148 + 54');
  assert.equal(r.dados.pedido.restaurante.acompanhamento.preparando.rotulo, 'Em preparo', 'a tela de acompanhamento usa as palavras do restaurante');
  // um prato de outro restaurante não entra no pedido
  const errado = await t.chamar('/api/r/maison-aurea/pedidos', { metodo: 'POST', corpo: pedidoMesa({ itens: [{ id: 'x-bacon', qtd: 1 }] }) });
  assert.equal(errado.status, 400);
  t.fechar();
});

test('todo restaurante com servidor tem os arquivos que o cardápio aponta (foto, vídeo, modelo 3D, logo)', () => {
  const pasta = path.join(RAIZ, 'restaurantes');
  for (const slug of fs.readdirSync(pasta)) {
    const dir = path.join(pasta, slug);
    if (!fs.existsSync(path.join(dir, 'menu.json')) || !fs.existsSync(path.join(dir, 'loja.json'))) continue;
    const menu = JSON.parse(fs.readFileSync(path.join(dir, 'menu.json'), 'utf8'));
    const arquivos = [menu.restaurant.logo, menu.restaurant.favicon];
    for (const item of menu.items) arquivos.push(item.photo, item.video, item.view?.src, item.ar?.iosSrc);
    for (const arq of arquivos.filter(Boolean)) assert.ok(fs.existsSync(path.join(dir, arq)), `${slug}: falta ${arq}`);
    assert.ok(fs.existsSync(path.join(dir, 'tema.css')), `${slug}: falta tema.css`);
    const cats = new Set(menu.categories.map((c) => c.id));
    for (const item of menu.items) assert.ok(cats.has(item.category), `${slug}: ${item.id} aponta para categoria que não existe`);
  }
});

test('validações do pedido', async () => {
  const t = await montar();
  const post = (corpo) => t.chamar('/api/r/lax-burguer/pedidos', { metodo: 'POST', corpo });
  assert.equal((await post(pedidoMesa({ itens: [] }))).status, 400);
  assert.equal((await post(pedidoMesa({ itens: [{ id: 'nao-existe', qtd: 1 }] }))).status, 400);
  assert.equal((await post(pedidoMesa({ itens: [{ id: 'x-bacon', qtd: 99 }] }))).status, 400);
  assert.equal((await post(pedidoMesa({ nome: '' }))).status, 400);
  assert.equal((await post(pedidoMesa({ mesa: '' }))).status, 400);
  assert.equal((await post(pedidoMesa({ website: 'http://spam' }))).status, 400, 'campo-isca');
  assert.equal((await post(pedidoMesa({ pagamento: 'entrega', formaEntrega: 'Dinheiro' }))).status, 400, 'pagar na entrega só vale no delivery');
  const delivery = { modo: 'delivery', nome: 'João', telefone: '51999990000', endereco: 'Rua das Flores, 123', bairro: 'Centro', pagamento: 'entrega', formaEntrega: 'Dinheiro' };
  assert.equal((await post({ ...delivery, itens: [{ id: 'crispy-chicken', qtd: 1 }] })).status, 400, 'abaixo do pedido mínimo de R$ 40');
  const ok = await post({ ...delivery, itens: [{ id: 'crispy-chicken', qtd: 2 }] });
  assert.equal(ok.status, 201);
  assert.equal(ok.dados.pedido.taxa, 6);
  assert.equal(ok.dados.pedido.total, 71.8);
  assert.equal((await post({ ...delivery, bairro: 'Lua', itens: [{ id: 'crispy-chicken', qtd: 2 }] })).status, 400);
  t.fechar();
});

test('Pix: pedido espera o pagamento, depois entra na fila', async () => {
  const t = await montar();
  const cozinha = await t.entrar('cozinha@laxburguer.demo', 'senha-cozinha-1');
  const r = await t.chamar('/api/r/lax-burguer/pedidos', { metodo: 'POST', corpo: pedidoMesa({ pagamento: 'pix' }) });
  assert.equal(r.dados.pedido.status, 'aguardando_pagamento');
  assert.ok(r.dados.pedido.pagamento.pix.copiaECola.startsWith('000201'));
  const antes = await t.chamar('/api/painel/pedidos', { cookie: cozinha });
  assert.equal(antes.dados.pedidos[0].status, 'aguardando_pagamento');

  const pago = await t.chamar(`/api/pedidos/${r.dados.token}/pix/simular`, { metodo: 'POST' });
  assert.equal(pago.status, 200);
  assert.equal(pago.dados.status, 'novo');
  assert.equal(pago.dados.pagamento.status, 'pago');
  assert.equal((await t.chamar(`/api/pedidos/${r.dados.token}/pix/simular`, { metodo: 'POST' })).status, 409, 'não paga duas vezes');
  t.fechar();
});

test('painel: login, etapas na ordem e cancelamento', async () => {
  const t = await montar();
  assert.equal((await t.chamar('/api/painel/pedidos')).status, 401);
  assert.equal((await t.chamar('/api/painel/login', { metodo: 'POST', corpo: { email: 'dono@laxburguer.demo', senha: 'errada' } })).status, 401);

  const dono = await t.entrar('dono@laxburguer.demo', 'senha-dono-1');
  assert.ok(dono?.startsWith('pv_sessao='));
  const criado = await t.chamar('/api/r/lax-burguer/pedidos', { metodo: 'POST', corpo: pedidoMesa() });
  const id = (await t.chamar('/api/painel/pedidos', { cookie: dono })).dados.pedidos[0].id;

  // sem o cabeçalho próprio, a ação é recusada (proteção contra site malicioso)
  assert.equal((await t.chamar(`/api/painel/pedidos/${id}/status`, { metodo: 'POST', corpo: { status: 'preparando' }, cookie: dono })).status, 403);
  assert.equal((await t.chamar(`/api/painel/pedidos/${id}/status`, { metodo: 'POST', corpo: { status: 'pronto' }, cookie: dono, painel: true })).status, 409, 'não pula etapa');
  assert.equal((await t.chamar(`/api/painel/pedidos/${id}/status`, { metodo: 'POST', corpo: { status: 'preparando' }, cookie: dono, painel: true })).status, 200);
  assert.equal((await t.chamar(`/api/painel/pedidos/${id}/status`, { metodo: 'POST', corpo: { status: 'pronto' }, cookie: dono, painel: true })).status, 200);
  const doPainel = (await t.chamar('/api/painel/pedidos', { cookie: dono })).dados.pedidos[0];
  assert.equal(doPainel.token, criado.dados.token, 'o painel recebe o código de acompanhamento');
  const visto = await t.chamar(`/api/pedidos/${criado.dados.token}`);
  assert.equal(visto.dados.status, 'pronto');
  assert.deepEqual(visto.dados.eventos.map((e) => e.status), ['novo', 'preparando', 'pronto']);
  assert.ok(!('telefone' in visto.dados) && !('token' in visto.dados), 'a tela pública não mostra telefone nem token');
  const entregue = await t.chamar(`/api/painel/pedidos/${id}/status`, { metodo: 'POST', corpo: { status: 'entregue' }, cookie: dono, painel: true });
  assert.equal(entregue.dados.status, 'entregue');
  assert.equal((await t.chamar(`/api/painel/pedidos/${id}/cancelar`, { metodo: 'POST', corpo: {}, cookie: dono, painel: true })).status, 409, 'pedido encerrado não cancela');
  t.fechar();
});

test('papéis: cozinha não edita cardápio nem vê faturamento', async () => {
  const t = await montar();
  const cozinha = await t.entrar('cozinha@laxburguer.demo', 'senha-cozinha-1');
  assert.equal((await t.chamar('/api/painel/metricas', { cookie: cozinha })).status, 403);
  assert.equal((await t.chamar('/api/painel/cardapio/x-bacon', { metodo: 'PATCH', corpo: { preco: 1 }, cookie: cozinha, painel: true })).status, 403);
  // a cozinha pode pausar a loja quando está cheia
  assert.equal((await t.chamar('/api/painel/loja', { metodo: 'PATCH', corpo: { aberta: false }, cookie: cozinha, painel: true })).status, 200);
  const fechada = await t.chamar('/api/r/lax-burguer/pedidos', { metodo: 'POST', corpo: pedidoMesa() });
  assert.equal(fechada.status, 409);
  assert.equal((await t.chamar('/api/painel/loja', { metodo: 'PATCH', corpo: { tempoPreparoMin: 40 }, cookie: cozinha, painel: true })).status, 403);
  t.fechar();
});

test('dono: preço e "esgotado" mudam o cardápio e os pedidos', async () => {
  const t = await montar();
  const dono = await t.entrar('dono@laxburguer.demo', 'senha-dono-1');
  assert.equal((await t.chamar('/api/painel/cardapio/x-bacon', { metodo: 'PATCH', corpo: { preco: 36.5 }, cookie: dono, painel: true })).status, 200);
  const novo = await t.chamar('/api/r/lax-burguer/pedidos', { metodo: 'POST', corpo: pedidoMesa({ itens: [{ id: 'x-bacon', qtd: 1 }] }) });
  assert.equal(novo.dados.pedido.total, 36.5);
  await t.chamar('/api/painel/cardapio/x-bacon', { metodo: 'PATCH', corpo: { disponivel: false }, cookie: dono, painel: true });
  assert.equal((await t.chamar('/api/r/lax-burguer/pedidos', { metodo: 'POST', corpo: pedidoMesa() })).status, 409);
  const m = await t.chamar('/api/painel/metricas', { cookie: dono });
  assert.equal(m.dados.pedidos, 1);
  assert.equal(m.dados.faturamento, 36.5);
  t.fechar();
});

test('isolamento: um restaurante nunca vê pedido de outro', async () => {
  const t = await montar();
  const dono = await t.entrar('dono@laxburguer.demo', 'senha-dono-1');
  const outro = await t.entrar('dono@outro.test', 'senha-outro-1');
  await t.chamar('/api/r/lax-burguer/pedidos', { metodo: 'POST', corpo: pedidoMesa() });
  assert.equal((await t.chamar('/api/painel/pedidos', { cookie: dono })).dados.pedidos.length, 1);
  assert.equal((await t.chamar('/api/painel/pedidos', { cookie: outro })).dados.pedidos.length, 0);
  const id = (await t.chamar('/api/painel/pedidos', { cookie: dono })).dados.pedidos[0].id;
  assert.equal((await t.chamar(`/api/painel/pedidos/${id}/status`, { metodo: 'POST', corpo: { status: 'preparando' }, cookie: outro, painel: true })).status, 404);
  t.fechar();
});

test('webhook do Pix exige segredo e valor certo', async () => {
  const t = await montar();
  const r = await t.chamar('/api/r/lax-burguer/pedidos', { metodo: 'POST', corpo: pedidoMesa({ pagamento: 'pix' }) });
  const codigo = r.dados.pedido.codigo;
  assert.equal((await t.chamar('/api/webhooks/pix/lax-burguer', { metodo: 'POST', corpo: { codigo, valor: 69.8 } })).status, 503, 'sem segredo configurado');
  process.env.PIX_WEBHOOK_SECRET = 'segredo-webhook';
  try {
    const chamar = (corpo, segredo) => fetch(`${t.servidor.address() ? `http://127.0.0.1:${t.servidor.address().port}` : ''}/api/webhooks/pix/lax-burguer`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Primavista-Segredo': segredo }, body: JSON.stringify(corpo)
    });
    assert.equal((await chamar({ codigo, valor: 69.8 }, 'errado')).status, 401);
    assert.equal((await chamar({ codigo, valor: 10 }, 'segredo-webhook')).status, 409);
    assert.equal((await chamar({ codigo, valor: 69.8 }, 'segredo-webhook')).status, 200);
    assert.equal((await t.chamar(`/api/pedidos/${r.dados.token}`)).dados.status, 'novo');
  } finally { delete process.env.PIX_WEBHOOK_SECRET; }
  t.fechar();
});

test('arquivos internos não são servidos', async () => {
  const t = await montar();
  for (const caminho of ['/server/server.js', '/server/dados/primavista.sqlite', '/.gitignore', '/restaurantes/lax-burguer/loja.json', '/README.md']) {
    assert.equal((await t.chamar(caminho)).status, 404, caminho);
  }
  t.fechar();
});

test('limite de pedidos por IP', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-'));
  const db = abrirBanco(':memory:');
  semear(db, RAIZ, pasta);
  const servidor = criarServidor({ db, segredo: 's', limites: { pedidos: 2 } });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${servidor.address().port}/api/r/lax-burguer/pedidos`;
  const enviar = () => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pedidoMesa()) }).then((r) => r.status);
  assert.deepEqual([await enviar(), await enviar(), await enviar()], [201, 201, 429]);
  servidor.closeAllConnections(); servidor.close();
});

test('aviso de pedido novo chega ao Telegram (servidor de mentira)', async () => {
  const recebidos = [];
  const falso = http.createServer((req, res) => {
    let corpo = '';
    req.on('data', (c) => { corpo += c; });
    req.on('end', () => { recebidos.push({ url: req.url, corpo: JSON.parse(corpo) }); res.end('{"ok":true}'); });
  });
  await new Promise((ok) => falso.listen(0, '127.0.0.1', ok));
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: 'TOKEN123', TELEGRAM_CHAT_ID: '-100', TELEGRAM_API: `http://127.0.0.1:${falso.address().port}` });
  const t = await montar();
  try {
    const r = await t.chamar('/api/r/lax-burguer/pedidos', { metodo: 'POST', corpo: pedidoMesa() });
    for (let i = 0; i < 40 && !recebidos.length; i++) await new Promise((ok) => setTimeout(ok, 50));
    assert.equal(recebidos.length, 1);
    assert.equal(recebidos[0].url, '/botTOKEN123/sendMessage');
    assert.ok(recebidos[0].corpo.text.includes(`#${r.dados.pedido.codigo}`));
    assert.ok(recebidos[0].corpo.text.includes('2x X-Bacon'));
    // pedido com Pix só avisa depois de pago
    recebidos.length = 0;
    const pix = await t.chamar('/api/r/lax-burguer/pedidos', { metodo: 'POST', corpo: pedidoMesa({ pagamento: 'pix' }) });
    await new Promise((ok) => setTimeout(ok, 200));
    assert.equal(recebidos.length, 0, 'Pix pendente não avisa a cozinha');
    await t.chamar(`/api/pedidos/${pix.dados.token}/pix/simular`, { metodo: 'POST' });
    for (let i = 0; i < 40 && !recebidos.length; i++) await new Promise((ok) => setTimeout(ok, 50));
    assert.equal(recebidos.length, 1);
  } finally {
    for (const k of ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'TELEGRAM_API']) delete process.env[k];
    t.fechar(); falso.closeAllConnections(); falso.close();
  }
});

test('WhatsApp: simulação registra a mensagem sem enviar; com credenciais chama a API (servidor de mentira)', async () => {
  const t = await montar();
  try {
    // sem credenciais: simulado
    const r = await t.chamar('/api/r/lax-burguer/pedidos', { metodo: 'POST', corpo: pedidoMesa({ modo: 'retirada', mesa: undefined, telefone: '(51) 99999-0000' }) });
    assert.equal(r.status, 201);
    await new Promise((ok) => setTimeout(ok, 100));
    const sim = t.db.prepare('SELECT para, tipo, estado FROM mensagens').all();
    assert.deepEqual(sim.map((m) => [m.para, m.tipo, m.estado]), [['5551999990000', 'novo', 'simulado']]);

    // com credenciais: chama a API oficial (falsa), uma mensagem por etapa
    const recebidos = [];
    const falso = http.createServer((req, res) => {
      let corpo = '';
      req.on('data', (c) => { corpo += c; });
      req.on('end', () => { recebidos.push({ url: req.url, auth: req.headers.authorization, corpo: JSON.parse(corpo) }); res.end('{"messages":[{"id":"wamid.X"}]}'); });
    });
    await new Promise((ok) => falso.listen(0, '127.0.0.1', ok));
    Object.assign(process.env, { WHATSAPP_TOKEN: 'TKN', WHATSAPP_PHONE_ID: '111', WHATSAPP_API: `http://127.0.0.1:${falso.address().port}`, PUBLIC_URL: 'https://exemplo.test' });
    try {
      const ped = await t.chamar('/api/r/lax-burguer/pedidos', { metodo: 'POST', corpo: pedidoMesa({ modo: 'retirada', mesa: undefined, telefone: '51988887777' }) });
      const cookie = await t.entrar('dono@laxburguer.demo', 'senha-dono-1');
      const id = t.db.prepare('SELECT id FROM pedidos WHERE token = ?').get(ped.dados.token).id;
      await t.chamar(`/api/painel/pedidos/${id}/status`, { metodo: 'POST', corpo: { status: 'preparando' }, cookie, painel: true });
      for (let i = 0; i < 40 && recebidos.length < 2; i++) await new Promise((ok) => setTimeout(ok, 50));
      assert.equal(recebidos.length, 2);
      assert.equal(recebidos[0].url, '/111/messages');
      assert.equal(recebidos[0].auth, 'Bearer TKN');
      assert.equal(recebidos[0].corpo.to, '5551988887777');
      assert.equal(recebidos[0].corpo.type, 'text');
      assert.ok(recebidos[0].corpo.text.body.includes(`https://exemplo.test/pedido/?t=${ped.dados.token}`));
      assert.ok(recebidos[1].corpo.text.body.includes('está sendo preparado'));
      const estados = t.db.prepare('SELECT estado FROM mensagens WHERE pedido_id = ?').all(id).map((m) => m.estado);
      assert.deepEqual(estados, ['enviado', 'enviado']);

      // modelo aprovado: vai como template com 5 variáveis
      process.env.WHATSAPP_TEMPLATE = 'pedido_atualizacao';
      recebidos.length = 0;
      await t.chamar(`/api/painel/pedidos/${id}/status`, { metodo: 'POST', corpo: { status: 'pronto' }, cookie, painel: true });
      for (let i = 0; i < 40 && !recebidos.length; i++) await new Promise((ok) => setTimeout(ok, 50));
      assert.equal(recebidos[0].corpo.type, 'template');
      assert.equal(recebidos[0].corpo.template.components[0].parameters.length, 5);

      // teste do painel: só o dono
      const teste = await t.chamar('/api/painel/whatsapp/teste', { metodo: 'POST', corpo: { telefone: '51988887777' }, cookie, painel: true });
      assert.equal(teste.dados.estado, 'enviado');
      const ruim = await t.chamar('/api/painel/whatsapp/teste', { metodo: 'POST', corpo: { telefone: '123' }, cookie, painel: true });
      assert.equal(ruim.status, 400);
    } finally {
      for (const k of ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID', 'WHATSAPP_API', 'PUBLIC_URL', 'WHATSAPP_TEMPLATE']) delete process.env[k];
      falso.closeAllConnections(); falso.close();
    }
  } finally { t.fechar(); }
});

test('cardápio novo no menu.json chega ao banco já existente sem mexer em preço do lojista', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-'));
  const db = abrirBanco(':memory:');
  semear(db, RAIZ, pasta);
  db.prepare("UPDATE itens SET preco_centavos = 4200 WHERE id = 'x-bacon'").run();
  db.prepare("DELETE FROM itens WHERE id = 'milkshake-chocolate'").run();
  db.prepare("DELETE FROM categorias WHERE id = 'bebidas'").run();
  db.prepare("DELETE FROM itens WHERE categoria = 'bebidas'").run();
  semear(db, RAIZ, pasta); // reinício do servidor
  const cats = db.prepare("SELECT c.id FROM categorias c JOIN restaurantes r ON r.id = c.restaurante_id WHERE r.slug = 'lax-burguer' ORDER BY c.posicao").all().map((c) => c.id);
  assert.deepEqual(cats, ['hamburgueres', 'porcoes', 'bebidas']);
  assert.ok(db.prepare("SELECT 1 FROM itens WHERE id = 'milkshake-chocolate'").get());
  assert.equal(db.prepare("SELECT preco_centavos AS p FROM itens WHERE id = 'x-bacon'").get().p, 4200);
});

// ---------- vários restaurantes ----------
const criarRaizFalsa = (slugs) => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-raiz-'));
  for (const slug of slugs) {
    const pasta = path.join(raiz, 'restaurantes', slug);
    fs.mkdirSync(pasta, { recursive: true });
    fs.writeFileSync(path.join(pasta, 'menu.json'), JSON.stringify({
      restaurant: { name: `Casa ${slug}`, layout: 'carta' },
      categories: [{ id: 'pratos', name: 'Pratos' }],
      items: [{ id: `prato-${slug}`, category: 'pratos', name: 'Prato', description: 'Bom', price: 50 }]
    }));
    fs.writeFileSync(path.join(pasta, 'loja.json'), JSON.stringify({ aberta: true, modos: ['mesa'], mesas: 5, pagamentos: { balcao: true }, tempoPreparoMin: 20 }));
  }
  // exemplo estático, sem loja.json: não entra no banco
  fs.mkdirSync(path.join(raiz, 'restaurantes', 'so-vitrine'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'restaurantes', 'so-vitrine', 'menu.json'), JSON.stringify({ restaurant: { name: 'Vitrine' }, categories: [], items: [] }));
  return raiz;
};

test('semear cria todo restaurante que tem menu.json e loja.json, com acessos próprios, e ignora vitrines estáticas', () => {
  const raiz = criarRaizFalsa(['casa-a', 'casa-b']);
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-'));
  const db = abrirBanco(':memory:');
  assert.equal(semear(db, raiz, pasta), true);
  assert.deepEqual(db.prepare('SELECT slug FROM restaurantes ORDER BY slug').all().map((r) => r.slug), ['casa-a', 'casa-b']);
  const emails = db.prepare('SELECT email FROM usuarios ORDER BY email').all().map((u) => u.email);
  assert.deepEqual(emails, ['cozinha@casaa.demo', 'cozinha@casab.demo', 'dono@casaa.demo', 'dono@casab.demo']);
  const arquivo = fs.readFileSync(path.join(pasta, 'credenciais-demo.txt'), 'utf8');
  assert.match(arquivo, /Casa casa-a[\s\S]*dono@casaa\.demo/);
  assert.match(arquivo, /Casa casa-b[\s\S]*dono@casab\.demo/);
  // reiniciar não duplica nem cria de novo
  assert.equal(semear(db, raiz, pasta), false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM restaurantes').get().n, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM itens').get().n, 2);
});

test('restaurante novo entra em banco já existente sem mexer no que já estava lá', () => {
  const raiz = criarRaizFalsa(['casa-a']);
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-'));
  const db = abrirBanco(':memory:');
  semear(db, raiz, pasta);
  db.prepare("UPDATE itens SET preco_centavos = 7700 WHERE id = 'prato-casa-a'").run();
  const pastaNova = path.join(raiz, 'restaurantes', 'casa-c');
  fs.cpSync(path.join(raiz, 'restaurantes', 'casa-a'), pastaNova, { recursive: true });
  assert.equal(semear(db, raiz, pasta), true, 'a nova foi criada');
  assert.deepEqual(db.prepare('SELECT slug FROM restaurantes ORDER BY slug').all().map((r) => r.slug), ['casa-a', 'casa-c']);
  assert.equal(db.prepare("SELECT preco_centavos AS p FROM itens WHERE id = 'prato-casa-a'").get().p, 7700, 'preço do lojista preservado');
});

test('lojista por variável de ambiente: LOJISTA_EMAIL vai para o padrão e LOJISTA_EMAIL_<SLUG> para os outros', () => {
  const raiz = criarRaizFalsa(['lax-burguer', 'maison-aurea']);
  const db = abrirBanco(':memory:');
  semear(db, raiz, fs.mkdtempSync(path.join(os.tmpdir(), 'pv-')));
  Object.assign(process.env, { LOJISTA_EMAIL: 'lax@exemplo.com', LOJISTA_EMAIL_MAISON_AUREA: 'maison@exemplo.com', LOJISTA_NOME_MAISON_AUREA: 'Chef Aurea', SEM_ACESSOS_DEMO: '1' });
  try {
    garantirLojistas(db);
    garantirLojistas(db); // reiniciar não duplica
    const dono = (email) => db.prepare('SELECT r.slug, u.papel, u.nome FROM usuarios u JOIN restaurantes r ON r.id = u.restaurante_id WHERE u.email = ?').all(email).map((l) => ({ ...l }));
    assert.deepEqual(dono('lax@exemplo.com'), [{ slug: 'lax-burguer', papel: 'dono', nome: 'lax' }]);
    assert.deepEqual(dono('maison@exemplo.com'), [{ slug: 'maison-aurea', papel: 'dono', nome: 'Chef Aurea' }]);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE email LIKE '%.demo' AND ativo = 1").get().n, 0, 'demo desativado em todos');
  } finally {
    for (const k of ['LOJISTA_EMAIL', 'LOJISTA_EMAIL_MAISON_AUREA', 'LOJISTA_NOME_MAISON_AUREA', 'SEM_ACESSOS_DEMO']) delete process.env[k];
  }
});

// ---------- login com Google ----------
const jwtDeTeste = (claims, { kid = 'k1', chavePrivada } = {}) => {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const corpo = `${b({ alg: 'RS256', kid, typ: 'JWT' })}.${b(claims)}`;
  return `${corpo}.${crypto.sign('RSA-SHA256', Buffer.from(corpo), chavePrivada).toString('base64url')}`;
};

test('Google: confere assinatura, emissor, destinatário, validade e e-mail verificado', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const outra = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const buscarChaves = async () => [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }];
  const base = { iss: 'https://accounts.google.com', aud: 'meu-id.apps.googleusercontent.com', exp: Math.floor(Date.now() / 1000) + 600, email: 'Dono@Gmail.com', email_verified: true, name: 'Dono' };
  const verificar = (claims, opcoes = {}) => verificarIdToken(jwtDeTeste(claims, { chavePrivada: privateKey, ...opcoes }), { clientId: 'meu-id.apps.googleusercontent.com', buscarChaves });

  assert.deepEqual(await verificar(base), { email: 'dono@gmail.com', nome: 'Dono' });
  await assert.rejects(verificar({ ...base, aud: 'outro-app' }), /outro aplicativo/);
  await assert.rejects(verificar({ ...base, iss: 'https://evil.example' }), /inválido/);
  await assert.rejects(verificar({ ...base, exp: Math.floor(Date.now() / 1000) - 5 }), /expirou/);
  await assert.rejects(verificar({ ...base, email_verified: false }), /verificado/);
  await assert.rejects(verificar(base, { chavePrivada: outra.privateKey }), /inválido/, 'assinatura de outra chave');
  await assert.rejects(verificar(base, { kid: 'desconhecida' }), /inválido/);
  await assert.rejects(verificarIdToken('lixo', { clientId: 'x', buscarChaves }), /inválido/);
  await assert.rejects(verificarIdToken(jwtDeTeste(base, { chavePrivada: privateKey }), { buscarChaves }), /não configurado/);
});

test('Google: só entra quem foi cadastrado; sem configuração, a rota recusa', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-'));
  const db = abrirBanco(':memory:');
  semear(db, RAIZ, pasta);
  const restId = db.prepare("SELECT id FROM restaurantes WHERE slug = 'lax-burguer'").get().id;
  db.prepare('INSERT INTO usuarios (restaurante_id, email, nome, papel, senha_hash) VALUES (?, ?, ?, ?, ?)').run(restId, 'lojista@gmail.com', 'Lojista', 'dono', hashSenha('qualquer-coisa-123'));
  const falso = async (credential) => {
    if (credential === 'valido') return { email: 'lojista@gmail.com', nome: 'Lojista' };
    if (credential === 'estranho') return { email: 'estranho@gmail.com', nome: 'Estranho' };
    throw new Error('Token inválido.');
  };
  const servidor = criarServidor({ db, segredo: 's', verificarGoogle: falso, limites: { login: 1000 } });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const entrar = (credential) => fetch(`${base}/api/painel/login-google`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential }) });
  try {
    assert.equal((await entrar('valido')).status, 503, 'desligado por padrão');
    process.env.GOOGLE_CLIENT_ID = 'meu-id.apps.googleusercontent.com';
    assert.equal((await (await fetch(`${base}/api/painel/config`)).json()).googleClientId, 'meu-id.apps.googleusercontent.com');
    const bom = await entrar('valido');
    assert.equal(bom.status, 200);
    const cookie = bom.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(`${base}/api/painel/eu`, { headers: { Cookie: cookie } })).status, 200, 'a sessão do Google abre o painel');
    assert.equal((await entrar('estranho')).status, 403, 'e-mail do Google que não foi cadastrado');
    assert.equal((await entrar('lixo')).status, 401);
    const csp = (await fetch(`${base}/painel/`)).headers.get('content-security-policy');
    assert.ok(csp.includes('https://accounts.google.com'), 'com Google ligado, a política libera o script do Google');
  } finally {
    delete process.env.GOOGLE_CLIENT_ID;
    servidor.closeAllConnections(); servidor.close();
  }
  const sem = criarServidor({ db, segredo: 's' });
  await new Promise((ok) => sem.listen(0, '127.0.0.1', ok));
  const cspSem = (await fetch(`http://127.0.0.1:${sem.address().port}/painel/`)).headers.get('content-security-policy');
  assert.ok(!cspSem.includes('accounts.google.com'), 'sem Google, a política não libera nada dele');
  sem.closeAllConnections(); sem.close();
});

test('/lojista leva ao painel', async () => {
  const t = await montar();
  const r = await fetch(`http://127.0.0.1:${t.servidor.address().port}/lojista`, { redirect: 'manual' });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/painel/');
  t.fechar();
});

test('produção: lojista por variável de ambiente, acessos de demonstração desligados, Pix simulado desligável', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-'));
  const db = abrirBanco(':memory:');
  semear(db, RAIZ, pasta);
  Object.assign(process.env, { LOJISTA_EMAIL: 'Dono@Exemplo.com', LOJISTA_NOME: 'Dona Maria', SEM_ACESSOS_DEMO: '1' });
  try {
    garantirLojistas(db);
    garantirLojistas(db); // reiniciar não duplica
    const dono = db.prepare("SELECT papel, ativo, nome FROM usuarios WHERE email = 'dono@exemplo.com'").all();
    assert.equal(dono.length, 1);
    assert.deepEqual({ ...dono[0] }, { papel: 'dono', ativo: 1, nome: 'Dona Maria' });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE email LIKE '%@laxburguer.demo' AND ativo = 1").get().n, 0, 'demo desativado');

    process.env.LOJISTA_SENHA = 'curta';
    assert.throws(() => garantirLojistas(db), /pelo menos 10/);
    process.env.LOJISTA_SENHA = 'uma-senha-longa-123';
    garantirLojistas(db);
    const servidor = criarServidor({ db, segredo: 's', limites: { login: 1000 } });
    await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${servidor.address().port}`;
    const post = (caminho, corpo) => fetch(base + caminho, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    assert.equal((await post('/api/painel/login', { email: 'dono@exemplo.com', senha: 'uma-senha-longa-123' })).status, 200);
    assert.equal((await post('/api/painel/login', { email: 'dono@laxburguer.demo', senha: 'qualquer' })).status, 401);

    const pedido = await (await post('/api/r/lax-burguer/pedidos', { modo: 'mesa', mesa: '1', nome: 'Ana', pagamento: 'pix', itens: [{ id: 'x-bacon', qtd: 1 }] })).json();
    assert.equal(pedido.pedido.pagamento.pix.demo, true);
    process.env.PIX_SIMULADO = '0';
    assert.equal((await post(`/api/pedidos/${pedido.token}/pix/simular`, {})).status, 403, 'com PIX_SIMULADO=0 ninguém marca como pago');
    const depois = await (await fetch(`${base}/api/pedidos/${pedido.token}`)).json();
    assert.equal(depois.pagamento.pix.demo, false);
    servidor.closeAllConnections(); servidor.close();
  } finally {
    for (const k of ['LOJISTA_EMAIL', 'LOJISTA_NOME', 'LOJISTA_SENHA', 'SEM_ACESSOS_DEMO', 'PIX_SIMULADO']) delete process.env[k];
  }
});
