// Regras do pedido: criar, pagar, mudar de etapa, cancelar, listar e medir.
// O servidor é quem calcula preço e total: nunca confiamos no valor que vem do celular do cliente.
import { transacao } from './db.js';
import { ErroHttp, agora, aleatorio, centavos, codigoCurto, reais } from './util.js';
import { montarPix } from './pix.js';
import { publicar } from './events.js';
import { avisarPedidoNovo } from './notify.js';
import { avisarCliente } from './whatsapp.js';

export const FLUXO = {
  mesa: ['novo', 'preparando', 'pronto', 'entregue'],
  retirada: ['novo', 'preparando', 'pronto', 'entregue'],
  delivery: ['novo', 'preparando', 'pronto', 'saiu_entrega', 'entregue']
};
export const ATIVOS = ['aguardando_pagamento', 'novo', 'preparando', 'pronto', 'saiu_entrega'];
const FINAIS = ['entregue', 'cancelado'];
const PIX_VALIDADE_MIN = 30;

export const ROTULO_PAGAMENTO = { pix: 'Pix', balcao: 'Pagar no balcão', entrega: 'Pagar na entrega' };

// ---------- restaurante e cardápio ----------
export const buscarRestaurante = (db, slug) => {
  const linha = db.prepare('SELECT * FROM restaurantes WHERE slug = ?').get(String(slug));
  return linha ? { ...linha, config: JSON.parse(linha.config) } : null;
};

export const salvarConfig = (db, rest, config) => {
  db.prepare('UPDATE restaurantes SET config = ? WHERE id = ?').run(JSON.stringify(config), rest.id);
  rest.config = config;
};

// Dados que o cliente pode ver da operação (sem a chave Pix e sem nada interno).
export const lojaPublica = (rest) => {
  const c = rest.config;
  return {
    aberta: c.aberta !== false,
    modos: c.modos,
    mesas: c.mesas ?? null,
    bairros: (c.bairros ?? []).map((b) => ({ nome: b.nome, taxa: b.taxa })),
    pedidoMinimoDelivery: c.pedidoMinimoDelivery ?? 0,
    pagamentos: { pix: c.pagamentos?.pix !== false, balcao: c.pagamentos?.balcao !== false, entrega: c.pagamentos?.entrega ?? [] },
    tempoPreparoMin: c.tempoPreparoMin ?? 25,
    whatsapp: c.whatsapp ?? null,
    pixDemo: Boolean(c.pix?.demo)
  };
};

export const cardapioPublico = (db, rest) => {
  const categorias = db.prepare('SELECT id, nome, emoji FROM categorias WHERE restaurante_id = ? ORDER BY posicao').all(rest.id).map((c) => ({ id: c.id, name: c.nome, emoji: c.emoji }));
  const itens = db.prepare('SELECT * FROM itens WHERE restaurante_id = ? ORDER BY posicao').all(rest.id).map((i) => {
    const midia = JSON.parse(i.midia);
    return {
      id: i.id, category: i.categoria, name: i.nome, description: i.descricao, price: reais(i.preco_centavos),
      available: Boolean(i.disponivel), ...midia
    };
  });
  return {
    restaurant: { ...rest.config.marca, name: rest.nome, pedido: { api: true, ...lojaPublica(rest) } },
    categories: categorias,
    items: itens
  };
};

// ---------- serialização ----------
const dadosDoPedido = (db, row) => ({
  itens: db.prepare('SELECT item_id, nome, preco_centavos, quantidade FROM pedido_itens WHERE pedido_id = ?').all(row.id),
  eventos: db.prepare('SELECT status, em, nota FROM pedido_eventos WHERE pedido_id = ? ORDER BY id').all(row.id)
});

export const serializar = (db, rest, row, { painel = false } = {}) => {
  const { itens, eventos } = dadosDoPedido(db, row);
  const cfg = rest.config;
  const saida = {
    codigo: row.codigo,
    status: row.status,
    modo: row.modo,
    mesa: row.mesa,
    nome: row.cliente_nome,
    observacao: row.observacao,
    endereco: row.endereco,
    bairro: row.bairro,
    itens: itens.map((i) => ({ id: i.item_id, nome: i.nome, preco: reais(i.preco_centavos), quantidade: i.quantidade })),
    subtotal: reais(row.subtotal_centavos),
    taxa: reais(row.taxa_centavos),
    total: reais(row.total_centavos),
    pagamento: {
      tipo: row.pagamento, status: row.pagamento_status, rotulo: ROTULO_PAGAMENTO[row.pagamento], forma: row.forma_entrega
    },
    criadoEm: row.criado_em,
    atualizadoEm: row.atualizado_em,
    pagoEm: row.pago_em,
    eventos: eventos.map((e) => ({ status: e.status, em: e.em, ...(painel && e.nota ? { nota: e.nota } : {}) })),
    restaurante: { nome: rest.nome, slug: rest.slug, whatsapp: cfg.whatsapp ?? null, acompanhamento: cfg.marca?.acompanhamento ?? null },
    tempoEstimadoMin: cfg.tempoPreparoMin ?? 25
  };
  if (row.pagamento_status === 'pendente' && cfg.pix?.chave) {
    saida.pagamento.pix = {
      copiaECola: montarPix({
        chave: cfg.pix.chave, valorCentavos: row.total_centavos, nome: cfg.pix.nome ?? rest.nome, cidade: cfg.pix.cidade ?? 'BRASIL',
        identificador: `PV${row.codigo}${row.id}`, descricao: `Pedido ${row.codigo}`
      }),
      demo: Boolean(cfg.pix.demo) && process.env.PIX_SIMULADO !== '0',
      expiraEm: new Date(Date.parse(row.criado_em) + PIX_VALIDADE_MIN * 60_000).toISOString()
    };
  }
  if (painel) {
    saida.id = row.id; saida.telefone = row.telefone; saida.token = row.token;
    saida.whatsapp = db.prepare('SELECT tipo, estado, detalhe, em FROM mensagens WHERE pedido_id = ? ORDER BY id').all(row.id);
  }
  return saida;
};

// ---------- criar pedido ----------
const limparTexto = (valor, max) => String(valor ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

const lerItens = (db, rest, bruto) => {
  if (!Array.isArray(bruto) || !bruto.length) throw new ErroHttp(400, 'Adicione ao menos um item ao pedido.', 'itens');
  if (bruto.length > 30) throw new ErroHttp(400, 'Pedido com itens demais.', 'itens');
  const somados = new Map();
  for (const linha of bruto) {
    const id = String(linha?.id ?? '');
    const qtd = Number(linha?.qtd);
    if (!/^[a-z0-9-]{1,60}$/.test(id) || !Number.isInteger(qtd) || qtd < 1 || qtd > 20) throw new ErroHttp(400, 'Item inválido no pedido.', 'itens');
    somados.set(id, (somados.get(id) ?? 0) + qtd);
  }
  return [...somados].map(([id, qtd]) => {
    const item = db.prepare('SELECT * FROM itens WHERE restaurante_id = ? AND id = ?').get(rest.id, id);
    if (!item) throw new ErroHttp(400, 'Um item do pedido não existe mais.', 'itens');
    if (!item.disponivel) throw new ErroHttp(409, `${item.nome} está esgotado no momento.`, 'itens');
    if (qtd > 20) throw new ErroHttp(400, 'Quantidade grande demais.', 'itens');
    return { item, qtd };
  });
};

const gerarCodigo = (db, rest) => {
  const inicio = new Date(); inicio.setHours(0, 0, 0, 0);
  for (let i = 0; i < 20; i++) {
    const codigo = codigoCurto(4);
    const existe = db.prepare('SELECT 1 FROM pedidos WHERE restaurante_id = ? AND codigo = ? AND criado_em >= ?').get(rest.id, codigo, inicio.toISOString());
    if (!existe) return codigo;
  }
  throw new ErroHttp(503, 'Tente novamente em instantes.');
};

export const criarPedido = (db, rest, corpo) => {
  const cfg = rest.config;
  if (corpo.website) throw new ErroHttp(400, 'Pedido inválido.'); // campo-isca: só robôs preenchem
  if (cfg.aberta === false) throw new ErroHttp(409, 'A loja está fechada no momento. Volte em breve.');

  const modo = String(corpo.modo ?? '');
  if (!(cfg.modos ?? []).includes(modo)) throw new ErroHttp(400, 'Escolha como quer receber o pedido.', 'modo');

  const nome = limparTexto(corpo.nome, 60);
  if (nome.length < 2) throw new ErroHttp(400, 'Informe o seu nome.', 'nome');

  const telefone = String(corpo.telefone ?? '').replace(/\D/g, '');
  if (telefone && !/^\d{10,13}$/.test(telefone)) throw new ErroHttp(400, 'Informe o WhatsApp com DDD, só números.', 'telefone');
  if (modo !== 'mesa' && !telefone) throw new ErroHttp(400, 'Informe o seu WhatsApp para avisarmos do pedido.', 'telefone');

  let mesa = null;
  if (modo === 'mesa') {
    mesa = limparTexto(corpo.mesa, 6);
    if (!/^[A-Za-z0-9-]{1,6}$/.test(mesa)) throw new ErroHttp(400, 'Informe o número da mesa.', 'mesa');
  }

  let endereco = null, bairro = null, taxa = 0;
  if (modo === 'delivery') {
    endereco = limparTexto(corpo.endereco, 200);
    if (endereco.length < 8) throw new ErroHttp(400, 'Informe o endereço de entrega com rua e número.', 'endereco');
    const achado = (cfg.bairros ?? []).find((b) => b.nome === corpo.bairro);
    if (!achado) throw new ErroHttp(400, 'Escolha o bairro de entrega.', 'bairro');
    bairro = achado.nome;
    taxa = centavos(achado.taxa);
  }

  const pagamento = String(corpo.pagamento ?? '');
  const pg = cfg.pagamentos ?? {};
  const permitido = (pagamento === 'pix' && pg.pix !== false)
    || (pagamento === 'balcao' && modo !== 'delivery' && pg.balcao !== false)
    || (pagamento === 'entrega' && modo === 'delivery' && (pg.entrega ?? []).length > 0);
  if (!permitido) throw new ErroHttp(400, 'Escolha uma forma de pagamento disponível.', 'pagamento');
  let formaEntrega = null;
  if (pagamento === 'entrega') {
    formaEntrega = limparTexto(corpo.formaEntrega, 40);
    if (!pg.entrega.includes(formaEntrega)) throw new ErroHttp(400, 'Escolha como vai pagar na entrega.', 'formaEntrega');
  }

  const linhas = lerItens(db, rest, corpo.itens);
  const subtotal = linhas.reduce((s, { item, qtd }) => s + item.preco_centavos * qtd, 0);
  if (modo === 'delivery' && subtotal < centavos(cfg.pedidoMinimoDelivery ?? 0)) {
    throw new ErroHttp(400, `O pedido mínimo para delivery é ${reais(centavos(cfg.pedidoMinimoDelivery)).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.`, 'itens');
  }
  const total = subtotal + taxa;
  const observacao = limparTexto(corpo.obs, 200) || null;

  const agoraIso = agora();
  const aguardaPix = pagamento === 'pix';
  const id = transacao(db, () => {
    const codigo = gerarCodigo(db, rest);
    const r = db.prepare(`INSERT INTO pedidos (restaurante_id, codigo, token, modo, mesa, cliente_nome, telefone, endereco, bairro, pagamento, forma_entrega,
      pagamento_status, status, observacao, subtotal_centavos, taxa_centavos, total_centavos, criado_em, atualizado_em)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      rest.id, codigo, aleatorio(24), modo, mesa, nome, telefone || null, endereco, bairro, pagamento, formaEntrega,
      aguardaPix ? 'pendente' : pagamento === 'balcao' ? 'no_balcao' : 'na_entrega',
      aguardaPix ? 'aguardando_pagamento' : 'novo', observacao, subtotal, taxa, total, agoraIso, agoraIso
    );
    const pedidoId = Number(r.lastInsertRowid);
    const insereItem = db.prepare('INSERT INTO pedido_itens (pedido_id, item_id, nome, preco_centavos, quantidade) VALUES (?, ?, ?, ?, ?)');
    for (const { item, qtd } of linhas) insereItem.run(pedidoId, item.id, item.nome, item.preco_centavos, qtd);
    db.prepare('INSERT INTO pedido_eventos (pedido_id, status, em) VALUES (?, ?, ?)').run(pedidoId, aguardaPix ? 'aguardando_pagamento' : 'novo', agoraIso);
    return pedidoId;
  });

  const row = db.prepare('SELECT * FROM pedidos WHERE id = ?').get(id);
  if (!aguardaPix) anunciarNovo(db, rest, row);
  else publicar(`painel:${rest.id}`, 'pedido_atualizado', serializar(db, rest, row, { painel: true })); // aparece em "Aguardando Pix", sem apitar
  return row;
};

// ---------- eventos e avisos ----------
const anunciarAtualizacao = (db, rest, row) => {
  publicar(`pedido:${row.token}`, 'pedido', serializar(db, rest, row));
  publicar(`painel:${rest.id}`, 'pedido_atualizado', serializar(db, rest, row, { painel: true }));
  avisarCliente(db, rest, row);
};

const anunciarNovo = (db, rest, row) => {
  const painel = serializar(db, rest, row, { painel: true });
  publicar(`painel:${rest.id}`, 'pedido_novo', painel);
  publicar(`pedido:${row.token}`, 'pedido', serializar(db, rest, row));
  avisarPedidoNovo(painel).catch(() => {});
  avisarCliente(db, rest, row);
};

const registrar = (db, row, status, usuarioId, nota) => {
  const em = agora();
  db.prepare('INSERT INTO pedido_eventos (pedido_id, status, em, usuario_id, nota) VALUES (?, ?, ?, ?, ?)').run(row.id, status, em, usuarioId ?? null, nota ?? null);
  return em;
};

// ---------- pagamento ----------
export const confirmarPagamento = (db, rest, row, { usuarioId = null, nota = 'Pix confirmado' } = {}) => {
  if (row.pagamento_status !== 'pendente' || row.status !== 'aguardando_pagamento') {
    throw new ErroHttp(409, 'Este pagamento já foi confirmado ou encerrado.');
  }
  const em = transacao(db, () => {
    const t = registrar(db, row, 'novo', usuarioId, nota);
    db.prepare("UPDATE pedidos SET status = 'novo', pagamento_status = 'pago', pago_em = ?, atualizado_em = ? WHERE id = ?").run(t, t, row.id);
    return t;
  });
  const novo = db.prepare('SELECT * FROM pedidos WHERE id = ?').get(row.id);
  anunciarNovo(db, rest, novo);
  return novo;
};

// ---------- etapas ----------
export const mudarStatus = (db, rest, row, destino, usuarioId) => {
  if (FINAIS.includes(row.status) || row.status === 'aguardando_pagamento') throw new ErroHttp(409, 'Este pedido não pode mais mudar de etapa.');
  const fluxo = FLUXO[row.modo];
  const atual = fluxo.indexOf(row.status);
  if (fluxo[atual + 1] !== destino) throw new ErroHttp(409, 'Etapa inválida para este pedido.');
  const t = transacao(db, () => {
    const em = registrar(db, row, destino, usuarioId);
    db.prepare('UPDATE pedidos SET status = ?, atualizado_em = ? WHERE id = ?').run(destino, em, row.id);
    return em;
  });
  const novo = db.prepare('SELECT * FROM pedidos WHERE id = ?').get(row.id);
  anunciarAtualizacao(db, rest, novo);
  return novo;
};

export const cancelar = (db, rest, row, motivo, usuarioId) => {
  if (FINAIS.includes(row.status)) throw new ErroHttp(409, 'Este pedido já foi encerrado.');
  const nota = limparTexto(motivo, 120) || 'Cancelado pelo restaurante';
  const pagoPix = row.pagamento_status === 'pago';
  transacao(db, () => {
    const em = registrar(db, row, 'cancelado', usuarioId, pagoPix ? `${nota} (Pix já pago: devolver o valor)` : nota);
    db.prepare("UPDATE pedidos SET status = 'cancelado', atualizado_em = ?, pagamento_status = CASE WHEN pagamento_status = 'pendente' THEN 'expirado' ELSE pagamento_status END WHERE id = ?").run(em, row.id);
  });
  const novo = db.prepare('SELECT * FROM pedidos WHERE id = ?').get(row.id);
  anunciarAtualizacao(db, rest, novo);
  return novo;
};

export const expirarPixAntigos = (db) => {
  const limite = new Date(Date.now() - PIX_VALIDADE_MIN * 60_000).toISOString();
  const vencidos = db.prepare("SELECT * FROM pedidos WHERE status = 'aguardando_pagamento' AND criado_em < ?").all(limite);
  for (const row of vencidos) {
    const rest = db.prepare('SELECT * FROM restaurantes WHERE id = ?').get(row.restaurante_id);
    cancelar(db, { ...rest, config: JSON.parse(rest.config) }, row, 'O Pix não foi pago a tempo', null);
  }
  return vencidos.length;
};

// ---------- listagens e números do dia ----------
export const limitesDoDia = (dia) => {
  const base = dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? new Date(`${dia}T00:00:00`) : new Date(new Date().setHours(0, 0, 0, 0));
  if (Number.isNaN(base.getTime())) throw new ErroHttp(400, 'Data inválida.');
  const fim = new Date(base); fim.setDate(fim.getDate() + 1);
  return { inicio: base.toISOString(), fim: fim.toISOString(), dia: `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}` };
};

export const listarPedidos = (db, rest, dia) => {
  const { inicio, fim } = limitesDoDia(dia);
  const marcadores = ATIVOS.map(() => '?').join(',');
  const linhas = db.prepare(`SELECT * FROM pedidos WHERE restaurante_id = ? AND ((criado_em >= ? AND criado_em < ?) OR status IN (${marcadores})) ORDER BY criado_em DESC`)
    .all(rest.id, inicio, fim, ...ATIVOS);
  return linhas.map((l) => serializar(db, rest, l, { painel: true }));
};

export const metricas = (db, rest, dia) => {
  const { inicio, fim, dia: diaTexto } = limitesDoDia(dia);
  const pedidos = db.prepare('SELECT * FROM pedidos WHERE restaurante_id = ? AND criado_em >= ? AND criado_em < ?').all(rest.id, inicio, fim);
  const validos = pedidos.filter((p) => !['cancelado', 'aguardando_pagamento'].includes(p.status));
  const receita = validos.reduce((s, p) => s + p.total_centavos, 0);

  const tempos = db.prepare(`SELECT p.id, MIN(CASE WHEN e.status = 'novo' THEN e.em END) AS novo, MIN(CASE WHEN e.status = 'pronto' THEN e.em END) AS pronto
    FROM pedidos p JOIN pedido_eventos e ON e.pedido_id = p.id WHERE p.restaurante_id = ? AND p.criado_em >= ? AND p.criado_em < ? GROUP BY p.id`).all(rest.id, inicio, fim)
    .filter((t) => t.novo && t.pronto).map((t) => (Date.parse(t.pronto) - Date.parse(t.novo)) / 60_000);

  const porHora = Array.from({ length: 24 }, () => 0);
  for (const p of validos) porHora[new Date(p.criado_em).getHours()] += 1;

  const vendidos = db.prepare(`SELECT i.item_id AS id, i.nome, SUM(i.quantidade) AS quantidade, SUM(i.quantidade * i.preco_centavos) AS receita
    FROM pedido_itens i JOIN pedidos p ON p.id = i.pedido_id
    WHERE p.restaurante_id = ? AND p.criado_em >= ? AND p.criado_em < ? AND p.status NOT IN ('cancelado', 'aguardando_pagamento')
    GROUP BY i.item_id, i.nome ORDER BY quantidade DESC`).all(rest.id, inicio, fim);

  const modos = { mesa: 0, retirada: 0, delivery: 0 };
  for (const p of validos) modos[p.modo] += 1;

  return {
    dia: diaTexto,
    pedidos: validos.length,
    cancelados: pedidos.filter((p) => p.status === 'cancelado').length,
    faturamento: reais(receita),
    ticketMedio: validos.length ? reais(receita / validos.length) : 0,
    tempoMedioPreparoMin: tempos.length ? Math.round(tempos.reduce((a, b) => a + b, 0) / tempos.length * 10) / 10 : null,
    porHora,
    modos,
    maisVendidos: vendidos.map((v) => ({ id: v.id, nome: v.nome, quantidade: v.quantidade, receita: reais(v.receita) }))
  };
};
