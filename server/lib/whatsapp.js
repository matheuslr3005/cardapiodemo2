// Avisos automáticos ao cliente pelo WhatsApp (API oficial da Meta, a WhatsApp Cloud API).
// Cada mudança de etapa do pedido manda uma mensagem para o número que o cliente digitou no carrinho.
//
// Variáveis de ambiente (nada fica no código):
//   WHATSAPP_TOKEN      token de acesso permanente (Meta for Developers > WhatsApp > API Setup)
//   WHATSAPP_PHONE_ID   "Phone number ID" do número que envia
//   WHATSAPP_TEMPLATE   (opcional) nome do modelo aprovado. Com ele a mensagem vai como modelo, que a Meta exige
//                       para falar com quem não escreveu nas últimas 24 h. Corpo sugerido, 5 variáveis:
//                       "Olá, {{1}}! Seu pedido {{2}} no {{3}}: {{4}} Acompanhe: {{5}}"
//   WHATSAPP_IDIOMA     idioma do modelo (padrão pt_BR)
//   WHATSAPP_API        (opcional) endereço base da API; usado nos testes com um servidor de mentira
//   PUBLIC_URL          endereço público do cardápio (no Railway, vem de RAILWAY_PUBLIC_DOMAIN)
//
// Sem WHATSAPP_TOKEN e WHATSAPP_PHONE_ID o sistema roda em SIMULAÇÃO: monta e registra a mensagem
// (aparece no painel como "simulado"), mas não envia nada para ninguém.
const LIMITE_POR_NUMERO_24H = 15;
const TEMPO_MAX_MS = 8000;

export const modoWhatsapp = () => (process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID ? 'real' : 'simulado');

// número digitado pelo cliente -> formato internacional (55 + DDD + número); null se não parecer um celular/fixo do Brasil
export const normalizarTelefone = (bruto) => {
  const d = String(bruto ?? '').replace(/\D/g, '');
  if (/^\d{10,11}$/.test(d)) return `55${d}`;
  if (/^55\d{10,11}$/.test(d)) return d;
  return null;
};

export const enderecoPublico = () => {
  const base = process.env.PUBLIC_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : '');
  return base.replace(/\/+$/, '');
};

const dinheiro = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// texto de cada etapa; devolve null quando a etapa não merece aviso
export const mensagemDaEtapa = (p, link) => {
  const total = dinheiro(p.total_centavos / 100);
  const etapa = {
    novo: `recebido e já está na fila da cozinha. Total ${total}.`,
    preparando: 'está sendo preparado agora.',
    pronto: { mesa: 'está pronto e já vai para a sua mesa.', retirada: 'está pronto! Pode retirar no balcão.', delivery: 'está pronto e aguarda o entregador.' }[p.modo],
    saiu_entrega: 'saiu para entrega. Já já chega aí!',
    entregue: 'foi entregue. Bom apetite! 🧡',
    cancelado: p.pagamento_status === 'pago' ? 'foi cancelado. Como o Pix já estava pago, o restaurante vai devolver o valor.' : 'foi cancelado.'
  }[p.status];
  return etapa ? { etapa, texto: `Seu pedido ${p.codigo} ${etapa}${link ? `\nAcompanhe: ${link}` : ''}` } : null;
};

const chamar = async (url, token, corpo) => {
  const controle = new AbortController();
  const tempo = setTimeout(() => controle.abort(), TEMPO_MAX_MS);
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(corpo),
      signal: controle.signal
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, detalhe: `${r.status} ${json?.error?.message ?? ''}`.trim().slice(0, 240) };
    return { ok: true, detalhe: json?.messages?.[0]?.id ?? '' };
  } catch (e) {
    return { ok: false, detalhe: e.name === 'AbortError' ? 'tempo esgotado' : String(e.message).slice(0, 240) };
  } finally {
    clearTimeout(tempo);
  }
};

// Envia (ou simula) uma mensagem. Devolve { ok, estado, detalhe }.
export const enviarWhatsapp = async ({ para, texto, modelo }) => {
  if (modoWhatsapp() === 'simulado') return { ok: true, estado: 'simulado', detalhe: 'sem credenciais: nada foi enviado' };
  const base = process.env.WHATSAPP_API ?? 'https://graph.facebook.com/v21.0';
  const nomeModelo = process.env.WHATSAPP_TEMPLATE;
  const corpo = nomeModelo && modelo
    ? {
        messaging_product: 'whatsapp', to: para, type: 'template',
        template: {
          name: nomeModelo, language: { code: process.env.WHATSAPP_IDIOMA ?? 'pt_BR' },
          components: [{ type: 'body', parameters: modelo.map((t) => ({ type: 'text', text: String(t).replace(/[\n\t]+/g, ' ').slice(0, 300) })) }]
        }
      }
    : { messaging_product: 'whatsapp', to: para, type: 'text', text: { preview_url: true, body: texto } };
  const r = await chamar(`${base}/${process.env.WHATSAPP_PHONE_ID}/messages`, process.env.WHATSAPP_TOKEN, corpo);
  return { ok: r.ok, estado: r.ok ? 'enviado' : 'erro', detalhe: r.detalhe };
};

const registrar = (db, pedidoId, para, tipo, r) => {
  try {
    db.prepare('INSERT INTO mensagens (pedido_id, para, tipo, estado, detalhe, em) VALUES (?, ?, ?, ?, ?, ?)')
      .run(pedidoId, para, tipo, r.estado, r.detalhe ?? '', new Date().toISOString());
  } catch { /* banco fechado (encerramento do servidor ou teste): o registro é só informativo */ }
};

// Chamado a cada mudança de etapa. Nunca lança erro: um aviso que falha não pode atrapalhar o pedido.
export const avisarCliente = async (db, rest, row) => {
  try {
    if (rest.config?.whatsappAvisos === false) return;
    const para = normalizarTelefone(row.telefone);
    if (!para) return;
    const base = enderecoPublico();
    const link = base ? `${base}/pedido/?t=${row.token}` : '';
    const msg = mensagemDaEtapa(row, link);
    if (!msg) return;

    const recentes = db.prepare("SELECT COUNT(*) AS n FROM mensagens WHERE para = ? AND em > ?").get(para, new Date(Date.now() - 86_400_000).toISOString()).n;
    if (recentes >= LIMITE_POR_NUMERO_24H) { registrar(db, row.id, para, row.status, { estado: 'erro', detalhe: 'limite diário por número' }); return; }

    const r = await enviarWhatsapp({
      para, texto: `*${rest.nome}*\n${msg.texto}`,
      modelo: [row.cliente_nome.split(' ')[0], row.codigo, rest.nome, msg.etapa, link || 'no cardápio']
    });
    if (!r.ok) console.warn(`[whatsapp] pedido ${row.codigo}: ${r.detalhe}`);
    registrar(db, row.id, para, row.status, r);
  } catch (e) {
    console.warn(`[whatsapp] falha inesperada: ${e.message}`);
  }
};
