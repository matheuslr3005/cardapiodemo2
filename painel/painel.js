// Painel do restaurante: pedidos ao vivo, cardápio e números do dia.
const $ = (id) => document.getElementById(id);
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const horaDe = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const semMovimento = matchMedia('(prefers-reduced-motion: reduce)');

// ícones fixos do painel (texto próprio, nunca vindo do cliente)
const ICONE = {
  sino: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9a6 6 0 1 1 12 0c0 6 2 7.5 2 7.5H4S6 15 6 9Z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
  mudo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9a6 6 0 0 1 9.5-4.9M18 9c0 3 .6 4.9 1.3 6M4 16.5S6 15 6 9M10 20a2 2 0 0 0 4 0M3 3l18 18"/></svg>',
  lua: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z"/></svg>',
  sol: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  sair: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>',
  zap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2-5.4A8.5 8.5 0 1 1 21 11.5Z"/></svg>',
  imprimir: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6M6 18H4a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2"/><rect x="6" y="14" width="12" height="7" rx="1"/></svg>',
  fechar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 10 17.5 19 7"/></svg>',
  alerta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16.5h.01"/></svg>',
  nota: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/></svg>'
};
const icone = (nome) => { const s = document.createElement('span'); s.innerHTML = ICONE[nome]; s.style.display = 'contents'; return s; };

// monta elementos sem nunca interpretar texto do cliente como HTML
const h = (tag, props = {}, ...filhos) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...filhos.flat().filter((f) => f != null && f !== false));
  return el;
};

const estado = { eu: null, pedidos: new Map(), aba: 'pedidos', som: false, chegou: new Set(), vistos: new Set(), cancelando: null, primeira: true };
let audio = null;

// ---------- rede ----------
const api = async (caminho, { metodo = 'GET', corpo } = {}) => {
  const r = await fetch(`/api/painel${caminho}`, {
    method: metodo,
    headers: { 'X-Requested-With': 'primavista', ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
    credentials: 'same-origin'
  });
  const dados = await r.json().catch(() => ({}));
  if (r.status === 401) { mostrarLogin(); throw new Error('Sessão encerrada. Entre de novo.'); }
  if (!r.ok) throw new Error(dados.erro ?? 'Algo deu errado.');
  return dados;
};

// ---------- avisos ----------
const aviso = (texto, ruim = false) => {
  const caixa = $('avisos');
  const el = h('div', { class: `aviso${ruim ? ' ruim' : ''}` }, icone(ruim ? 'alerta' : 'ok'), h('span', { text: texto }));
  caixa.append(el);
  while (caixa.children.length > 3) caixa.firstChild.remove();
  setTimeout(() => { el.classList.add('sai'); setTimeout(() => el.remove(), 320); }, 3800);
};
const falha = (e) => aviso(e.message, true);

// ---------- tema, som e loja ----------
const pintarTema = () => { $('tema').replaceChildren(icone(document.documentElement.dataset.tema === 'escuro' ? 'sol' : 'lua')); };
$('tema').addEventListener('click', () => {
  const novo = document.documentElement.dataset.tema === 'escuro' ? 'claro' : 'escuro';
  document.documentElement.dataset.tema = novo;
  try { localStorage.setItem('pv_tema', novo); } catch { /* sem armazenamento: vale só nesta visita */ }
  pintarTema();
});
pintarTema();

const bip = (vezes = 2) => {
  if (!estado.som || !audio) return;
  for (let i = 0; i < vezes; i++) {
    const t = audio.currentTime + i * 0.28;
    const osc = audio.createOscillator();
    const ganho = audio.createGain();
    osc.type = 'triangle';
    osc.frequency.value = i % 2 ? 660 : 880;
    ganho.gain.setValueAtTime(0.0001, t);
    ganho.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
    ganho.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    osc.connect(ganho).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 0.26);
  }
};
const pintarSom = () => {
  $('som').replaceChildren(icone(estado.som ? 'sino' : 'mudo'));
  $('som').classList.toggle('ligado', estado.som);
  const texto = estado.som ? 'Som dos avisos ligado' : 'Ligar o som dos avisos';
  $('som').title = texto;
  $('som').setAttribute('aria-label', texto);
};
$('som').addEventListener('click', () => {
  estado.som = !estado.som;
  if (estado.som) { audio ??= new (window.AudioContext || window.webkitAudioContext)(); audio.resume?.(); bip(2); aviso('Som ligado: você vai ouvir quando chegar pedido.'); }
  pintarSom();
});
// lembrete: enquanto houver pedido novo sem aceitar, repete o aviso a cada 25 segundos
setInterval(() => { if ([...estado.pedidos.values()].some((p) => p.status === 'novo')) bip(2); }, 25000);

const pintarLoja = () => {
  const aberta = estado.eu.restaurante.aberta;
  $('loja').setAttribute('aria-checked', String(aberta));
  $('loja-texto').textContent = aberta ? 'Loja aberta' : 'Loja pausada';
};
$('loja').addEventListener('click', async () => {
  try {
    const r = await api('/loja', { metodo: 'PATCH', corpo: { aberta: !estado.eu.restaurante.aberta } });
    Object.assign(estado.eu.restaurante, r);
    pintarLoja();
    aviso(r.aberta ? 'Loja aberta: os clientes já podem pedir.' : 'Loja pausada: ninguém consegue fazer pedido novo.');
  } catch (e) { falha(e); }
});
$('sair').replaceChildren(icone('sair'));

// ---------- entrada ----------
let googleIniciado = false;
let fonte = null;
const prepararGoogle = async () => {
  if (googleIniciado) return;
  try {
    const { googleClientId } = await (await fetch('/api/painel/config')).json();
    if (!googleClientId) return;
    await new Promise((ok, falhou) => {
      const tag = document.createElement('script');
      tag.src = 'https://accounts.google.com/gsi/client';
      tag.async = true;
      tag.onload = ok;
      tag.onerror = falhou;
      document.head.append(tag);
    });
    window.google.accounts.id.initialize({
      client_id: googleClientId,
      callback: async ({ credential }) => {
        $('erro-login').hidden = true;
        try {
          const r = await fetch('/api/painel/login-google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential }) });
          const dados = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(dados.erro ?? 'Não foi possível entrar com o Google.');
          await iniciar();
        } catch (err) {
          $('erro-login').textContent = err.message;
          $('erro-login').hidden = false;
        }
      }
    });
    window.google.accounts.id.renderButton($('google-botao'), { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', locale: 'pt-BR', width: 320 });
    $('google-bloco').hidden = false;
    googleIniciado = true;
  } catch {
    // sem internet ou bloqueado: o login por e-mail e senha continua valendo
  }
};

const mostrarLogin = () => { $('app').hidden = true; $('entrada').hidden = false; fonte?.close(); prepararGoogle(); };

$('form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  $('erro-login').hidden = true;
  $('entrar').disabled = true;
  try {
    const r = await fetch('/api/painel/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: form.get('email'), senha: form.get('senha') }) });
    const dados = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(dados.erro ?? 'Não foi possível entrar.');
    e.target.reset();
    await iniciar();
  } catch (err) {
    $('erro-login').textContent = err.message;
    $('erro-login').hidden = false;
  } finally { $('entrar').disabled = false; }
});

$('sair').addEventListener('click', async () => {
  await fetch('/api/painel/logout', { method: 'POST', headers: { 'X-Requested-With': 'primavista' } });
  estado.pedidos.clear();
  estado.vistos.clear();
  estado.primeira = true;
  mostrarLogin();
});

// ---------- pedidos ----------
const MODO = { mesa: 'Mesa', retirada: 'Retirada', delivery: 'Delivery' };
const FLUXO = { mesa: ['novo', 'preparando', 'pronto', 'entregue'], retirada: ['novo', 'preparando', 'pronto', 'entregue'], delivery: ['novo', 'preparando', 'pronto', 'saiu_entrega', 'entregue'] };
const PROXIMO = {
  novo: ['preparando', 'Aceitar e preparar'],
  preparando: ['pronto', 'Marcar como pronto'],
  pronto: { mesa: ['entregue', 'Entregue na mesa'], retirada: ['entregue', 'Cliente retirou'], delivery: ['saiu_entrega', 'Saiu para entrega'] },
  saiu_entrega: ['entregue', 'Marcar como entregue']
};

const desde = (p) => {
  const e = [...p.eventos].reverse().find((x) => x.status === p.status);
  return Date.parse(e?.em ?? p.criadoEm);
};
const minutos = (p) => Math.max(0, Math.floor((Date.now() - desde(p)) / 60000));
const haQuanto = (p) => { const m = minutos(p); return m === 0 ? 'agora' : m < 60 ? `há ${m} min` : `há ${Math.floor(m / 60)} h ${m % 60} min`; };

const mudarStatus = async (p, status) => { try { upsert(await api(`/pedidos/${p.id}/status`, { metodo: 'POST', corpo: { status } })); } catch (e) { falha(e); } };
const confirmarPix = async (p) => { try { upsert(await api(`/pedidos/${p.id}/pago`, { metodo: 'POST' })); aviso(`Pix do pedido #${p.codigo} confirmado.`); } catch (e) { falha(e); } };
const cancelar = async (p, motivo) => {
  try { estado.cancelando = null; upsert(await api(`/pedidos/${p.id}/cancelar`, { metodo: 'POST', corpo: { motivo } })); aviso(`Pedido #${p.codigo} cancelado.`); } catch (e) { falha(e); }
};
const restauranteNome = () => estado.eu?.restaurante?.nome ?? '';

const imprimir = (p) => {
  const linhas = [
    h('h1', { text: `#${p.codigo}` }),
    h('p', { text: `${restauranteNome()} · ${horaDe(p.criadoEm)}` }),
    h('p', { text: p.modo === 'mesa' ? `MESA ${p.mesa}` : MODO[p.modo].toUpperCase() }),
    h('p', { text: p.nome }),
    p.telefone ? h('p', { text: p.telefone }) : null,
    h('hr'),
    ...p.itens.map((i) => h('div', { class: 'item-t' }, h('span', { text: `${i.quantidade}x ${i.nome}` }), h('span', { text: brl.format(i.preco * i.quantidade) }))),
    p.observacao ? h('p', { class: 'obs', text: `OBS: ${p.observacao}` }) : null,
    h('hr'),
    p.taxa ? h('div', { class: 'item-t' }, h('span', { text: 'Entrega' }), h('span', { text: brl.format(p.taxa) })) : null,
    h('p', { class: 'total', text: `TOTAL ${brl.format(p.total)}` }),
    h('p', { text: `${p.pagamento.rotulo}${p.pagamento.forma ? ` (${p.pagamento.forma})` : ''} · ${p.pagamento.status === 'pago' ? 'PAGO' : 'A RECEBER'}` }),
    p.modo === 'delivery' ? h('p', { text: `${p.endereco}, ${p.bairro}` }) : null
  ];
  $('ticket').replaceChildren(...linhas.filter(Boolean));
  window.print();
};

// Mensagem pronta para o restaurante avisar o cliente no WhatsApp (abre o WhatsApp; quem envia é a equipe).
const mensagemParaCliente = (p) => {
  const link = `${location.origin}/pedido/?t=${p.token}`;
  const quando = {
    novo: `Recebemos o seu pedido #${p.codigo}. Previsão: cerca de ${p.tempoEstimadoMin} minutos.`,
    preparando: `Seu pedido #${p.codigo} já está na chapa.`,
    pronto: p.modo === 'mesa' ? `Seu pedido #${p.codigo} está pronto e já vai para a mesa ${p.mesa}.`
      : p.modo === 'retirada' ? `Seu pedido #${p.codigo} está pronto para retirar no balcão.` : `Seu pedido #${p.codigo} está pronto e o entregador já vai sair.`,
    saiu_entrega: `Seu pedido #${p.codigo} saiu para entrega.`
  }[p.status];
  return quando ? `Olá, ${p.nome}! ${p.restaurante.nome}: ${quando} Acompanhe aqui: ${link}` : null;
};
const linkWhatsApp = (p) => {
  const texto = mensagemParaCliente(p);
  const digitos = String(p.telefone ?? '').replace(/\D/g, '');
  if (!texto || !digitos) return null;
  const numero = digitos.length <= 11 ? `55${digitos}` : digitos;
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
};

const COR_ETAPA = { novo: 'var(--laranja)', preparando: '#e67e22', pronto: 'var(--verde)', saiu_entrega: '#3b82c4', entregue: 'var(--verde)' };

const chipWhatsapp = (p) => {
  const ultima = p.whatsapp?.at(-1);
  if (!ultima) return null;
  const texto = { enviado: 'WhatsApp enviado ao cliente', simulado: 'WhatsApp simulado (nada enviado)', erro: 'WhatsApp não foi enviado' }[ultima.estado];
  return h('p', { class: 'cartao-zap' }, h('span', { class: `chip ${ultima.estado === 'enviado' ? 'ok' : ultima.estado === 'erro' ? 'espera' : ''}`, title: ultima.detalhe || '', text: texto }));
};

const cartao = (p, indice) => {
  const pg = p.pagamento;
  const proximo = p.status === 'pronto' ? PROXIMO.pronto[p.modo] : PROXIMO[p.status];
  const atrasado = ['novo', 'preparando'].includes(p.status) && minutos(p) >= 15;
  const fluxo = FLUXO[p.modo];
  const posicao = fluxo.indexOf(p.status);
  const novoNaTela = !estado.vistos.has(p.id);
  estado.vistos.add(p.id);

  const mini = [];
  const zap = linkWhatsApp(p);
  if (zap) mini.push(h('a', { class: 'mini', href: zap, target: '_blank', rel: 'noopener', title: 'Avisar o cliente no WhatsApp' }, icone('zap'), 'Avisar'));
  mini.push(h('button', { class: 'mini', type: 'button', title: 'Imprimir a comanda', onclick: () => imprimir(p) }, icone('imprimir'), 'Imprimir'));
  mini.push(h('button', { class: 'mini perigo', type: 'button', title: 'Cancelar o pedido', onclick: () => { estado.cancelando = estado.cancelando === p.id ? null : p.id; desenhar(); } }, icone('fechar'), 'Cancelar'));

  const principal = p.status === 'aguardando_pagamento'
    ? h('button', { class: 'botao', type: 'button', text: 'Confirmar Pix recebido', onclick: () => confirmarPix(p) })
    : proximo ? h('button', { class: 'botao', type: 'button', text: proximo[1], onclick: () => mudarStatus(p, proximo[0]) }) : null;

  const form = estado.cancelando === p.id ? h('form', { class: 'cancelar-form', onsubmit: (e) => { e.preventDefault(); cancelar(p, new FormData(e.target).get('motivo')); } },
    h('input', { name: 'motivo', placeholder: 'Por que está cancelando? (fica no histórico)', maxlength: '120', autofocus: true }),
    pg.status === 'pago' ? h('p', { class: 'cartao-obs' }, icone('alerta'), 'Este Pix já foi pago: lembre de devolver o valor.') : null,
    h('button', { class: 'botao', type: 'submit', text: 'Confirmar cancelamento' })) : null;

  const card = h('article', { class: `cartao${atrasado ? ' atrasado' : ''}${estado.chegou.has(p.id) ? ' chegou' : ''}${novoNaTela && estado.primeira ? ' entra' : ''}`, 'data-id': p.id },
    h('div', { class: 'cartao-topo' },
      h('div', {},
        h('p', { class: 'codigo', text: `#${p.codigo}` }),
        h('div', { class: 'cartao-onde' },
          h('span', { class: 'chip modo', text: p.modo === 'mesa' ? `Mesa ${p.mesa}` : MODO[p.modo] }),
          pg.status === 'pago' ? h('span', { class: 'chip ok' }, icone('ok'), 'Pix pago')
            : pg.tipo === 'pix' ? h('span', { class: 'chip espera', text: 'Pix pendente' })
              : h('span', { class: 'chip', text: pg.forma ? `${pg.rotulo} · ${pg.forma}` : pg.rotulo }))),
      h('span', { class: 'tempo', text: atrasado ? `Demorando · ${haQuanto(p)}` : haQuanto(p) })),
    posicao >= 0 ? h('div', { class: 'etapas-mini', style: `--cor-etapa:${COR_ETAPA[p.status] ?? 'var(--laranja)'}` }, fluxo.map((_, i) => h('i', { class: i <= posicao ? 'f' : '' }))) : null,
    h('p', { class: 'cartao-cliente' }, h('strong', { text: p.nome }), p.telefone ? [' · ', h('a', { href: `tel:${p.telefone}`, text: p.telefone })] : null),
    p.modo === 'delivery' ? h('p', { class: 'cartao-cliente', text: `Entrega: ${p.endereco}, ${p.bairro}` }) : null,
    chipWhatsapp(p),
    h('ul', { class: 'cartao-itens' }, p.itens.map((i) => h('li', {}, h('b', { text: `${i.quantidade}×` }), i.nome))),
    p.observacao ? h('p', { class: 'cartao-obs' }, icone('nota'), p.observacao) : null,
    h('div', { class: 'cartao-pagto' }, h('span', { class: 'suave', text: 'Total' }), h('strong', { text: brl.format(p.total) })),
    h('div', { class: 'cartao-acoes' }, principal, h('div', { class: 'mais' }, mini)),
    form);
  card.style.setProperty('--i', String(indice));
  card.style.viewTransitionName = `p${p.id}`;
  return card;
};

const COLUNAS = [
  { id: 'aguardando_pagamento', nome: 'Aguardando Pix', classe: 'espera', se: (r) => r.pagamentos?.pix },
  { id: 'novo', nome: 'Novos', classe: 'novos' },
  { id: 'preparando', nome: 'Na chapa', classe: 'chapa' },
  { id: 'pronto', nome: 'Prontos', classe: 'prontos' },
  { id: 'saiu_entrega', nome: 'Saiu para entrega', classe: 'saiu', se: (r) => r.modos?.includes('delivery') }
];

const desenhar = () => {
  const todos = [...estado.pedidos.values()];
  const ativos = todos.filter((p) => !['entregue', 'cancelado'].includes(p.status));
  const finais = todos.filter((p) => ['entregue', 'cancelado'].includes(p.status)).sort((a, b) => Date.parse(b.atualizadoEm) - Date.parse(a.atualizadoEm));
  const r = estado.eu.restaurante;

  const novos = ativos.filter((p) => p.status === 'novo').length;
  const naChapa = ativos.filter((p) => p.status === 'preparando').length;
  $('resumo-fila').replaceChildren(
    h('h2', { text: ativos.length === 0 ? 'Fila vazia' : `${ativos.length} ${ativos.length === 1 ? 'pedido na fila' : 'pedidos na fila'}` }),
    ativos.length ? h('p', { text: [novos ? `${novos} ${novos === 1 ? 'novo' : 'novos'}` : null, naChapa ? `${naChapa} na chapa` : null].filter(Boolean).join(' · ') || 'Tudo em andamento' }) : null);

  $('quadro').hidden = ativos.length === 0 && finais.length === 0 && todos.length === 0;
  $('quadro').replaceChildren(...COLUNAS.filter((c) => !c.se || c.se(r) || ativos.some((p) => p.status === c.id)).map((c) => {
    const doGrupo = ativos.filter((p) => p.status === c.id).sort((a, b) => desde(a) - desde(b));
    return h('section', { class: `coluna ${c.classe}` },
      h('div', { class: 'coluna-topo' }, h('h3', { text: c.nome }), h('span', { text: String(doGrupo.length) })),
      h('div', { class: 'coluna-lista' }, doGrupo.length ? doGrupo.map(cartao) : [h('p', { class: 'coluna-vazia', text: 'Nenhum pedido aqui' })]));
  }));
  estado.primeira = false;

  $('vazio').hidden = todos.length > 0;
  $('finalizados').hidden = finais.length === 0;
  $('finalizados-n').textContent = String(finais.length);
  $('lista-final').replaceChildren(...finais.map((p) => h('div', { class: 'linha-final' },
    h('span', { text: `#${p.codigo} · ${p.modo === 'mesa' ? `Mesa ${p.mesa}` : MODO[p.modo]} · ${p.nome}` }),
    h('span', { class: p.status === 'cancelado' ? 'cancelado' : '', text: p.status === 'cancelado' ? 'Cancelado' : brl.format(p.total) }))));

  const contador = $('contador');
  const antes = contador.textContent;
  contador.hidden = novos === 0;
  contador.textContent = String(novos);
  if (novos > 0 && String(novos) !== antes) { contador.classList.remove('bate'); void contador.offsetWidth; contador.classList.add('bate'); }
  document.title = `${novos ? `(${novos}) ` : ''}Painel · ${r.nome}`;
};

// com suporte do navegador, o pedido "desliza" de uma coluna para outra
const redesenhar = () => {
  if (document.startViewTransition && !semMovimento.matches && estado.aba === 'pedidos') document.startViewTransition(desenhar);
  else desenhar();
};
const upsert = (p) => { estado.pedidos.set(p.id, p); redesenhar(); };

const carregarPedidos = async () => {
  const { pedidos } = await api('/pedidos');
  estado.pedidos = new Map(pedidos.map((p) => [p.id, p]));
  desenhar();
};

// ---------- tempo real ----------
const conectar = () => {
  fonte?.close();
  fonte = new EventSource('/api/painel/stream');
  const marcar = (on) => { $('conexao').className = `aovivo ${on ? 'on' : 'off'}`; $('conexao-texto').textContent = on ? 'Ao vivo' : 'Sem conexão'; };
  fonte.addEventListener('pronto', () => { marcar(true); carregarPedidos().catch(() => {}); });
  fonte.onerror = () => marcar(false);
  fonte.addEventListener('pedido_novo', (e) => {
    const p = JSON.parse(e.data);
    estado.chegou.add(p.id);
    setTimeout(() => { estado.chegou.delete(p.id); }, 6000);
    upsert(p);
    bip(3);
    aviso(`Novo pedido #${p.codigo} · ${p.modo === 'mesa' ? `Mesa ${p.mesa}` : MODO[p.modo]} · ${brl.format(p.total)}`);
  });
  fonte.addEventListener('pedido_atualizado', (e) => upsert(JSON.parse(e.data)));
};
// o "há X min" de cada cartão anda sozinho
setInterval(() => { if (estado.eu && estado.aba === 'pedidos' && !document.hidden && !estado.cancelando) desenhar(); }, 30000);

// ---------- abas ----------
const posicionarAba = () => {
  const ativa = document.querySelector('#abas button[aria-selected="true"]');
  if (!ativa || ativa.offsetWidth === 0) return;
  $('aba-fundo').style.width = `${ativa.offsetWidth}px`;
  $('aba-fundo').style.transform = `translateX(${ativa.offsetLeft}px)`;
};
const abrirAba = (aba) => {
  estado.aba = aba;
  document.querySelectorAll('#abas button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.aba === aba)));
  for (const a of ['pedidos', 'cardapio', 'hoje']) $(`aba-${a}`).hidden = a !== aba;
  posicionarAba();
  if (aba === 'cardapio') carregarCardapio().catch(falha);
  if (aba === 'hoje') carregarHoje().catch(falha);
};
$('abas').addEventListener('click', (e) => { const b = e.target.closest('button[data-aba]'); if (b) abrirAba(b.dataset.aba); });
addEventListener('resize', posicionarAba);

// ---------- cardápio ----------
const carregarCardapio = async () => {
  const { itens } = await api('/cardapio');
  $('tempo-preparo').value = estado.eu.restaurante.tempoPreparoMin;
  mostrarZap();
  $('itens-cardapio').replaceChildren(...itens.map((i, ordem) => {
    const foto = i.photo ? `/restaurantes/${estado.eu.restaurante.slug}/${i.photo}` : null;
    const campoPreco = h('input', { type: 'number', min: '0', max: '9999', step: '0.10', value: String(i.price), 'aria-label': `Preço de ${i.name}` });
    const caixaPreco = h('label', { class: 'preco-campo' }, h('span', { text: 'R$' }), campoPreco);
    // o preço é salvo sozinho ao sair do campo ou apertar Enter
    campoPreco.addEventListener('change', async () => {
      try {
        await api(`/cardapio/${i.id}`, { metodo: 'PATCH', corpo: { preco: Number(campoPreco.value) } });
        caixaPreco.classList.add('salvo');
        setTimeout(() => caixaPreco.classList.remove('salvo'), 1600);
        aviso(`Preço de ${i.name} atualizado.`);
      } catch (e) { falha(e); }
    });
    const chave = h('button', { class: 'chave', type: 'button', role: 'switch', 'aria-checked': String(i.available) },
      h('span', { class: 'trilho' }, h('i')), h('span', { text: i.available ? 'No cardápio' : 'Pausado' }));
    chave.addEventListener('click', async () => {
      const novo = chave.getAttribute('aria-checked') !== 'true';
      try {
        await api(`/cardapio/${i.id}`, { metodo: 'PATCH', corpo: { disponivel: novo } });
        chave.setAttribute('aria-checked', String(novo));
        chave.lastChild.textContent = novo ? 'No cardápio' : 'Pausado';
        card.classList.toggle('esgotado', !novo);
        estado_.textContent = novo ? 'Disponível para pedido' : 'Pausado: o cliente não consegue pedir';
      } catch (e) { falha(e); }
    });
    const estado_ = h('p', { class: 'item-estado', text: i.available ? 'Disponível para pedido' : 'Pausado: o cliente não consegue pedir' });
    const card = h('article', { class: `item${i.available ? '' : ' esgotado'}`, style: `animation: sobe .5s cubic-bezier(.2,.85,.2,1) both; animation-delay: ${ordem * 70}ms` },
      foto ? h('img', { src: foto, alt: '' }) : h('div'),
      h('div', {}, h('h3', { text: i.name }), estado_, h('div', { class: 'item-linha' }, caixaPreco, chave)));
    return card;
  }));
};
const mostrarZap = () => {
  $('zap-estado').textContent = estado.eu.whatsapp === 'real'
    ? 'Ativo: o cliente recebe uma mensagem a cada etapa do pedido (recebido, preparando, pronto, saiu, entregue).'
    : 'Em simulação: as mensagens são montadas e registradas em cada pedido, mas nada é enviado. Para enviar de verdade, conecte o número na API do WhatsApp (veja o guia de publicação).';
};
$('zap-teste').addEventListener('submit', async (e) => {
  e.preventDefault();
  const botao = $('zap-enviar');
  botao.disabled = true;
  try {
    const r = await api('/whatsapp/teste', { metodo: 'POST', corpo: { telefone: $('zap-numero').value } });
    if (r.estado === 'enviado') aviso('Mensagem de teste enviada. Confira o seu WhatsApp.');
    else if (r.estado === 'simulado') aviso('Simulação: nada foi enviado porque o número da API ainda não está conectado.');
    else aviso(`O WhatsApp recusou o teste: ${r.detalhe || 'erro desconhecido'}`, true);
  } catch (err) { falha(err); } finally { botao.disabled = false; }
});
$('tempo-preparo').addEventListener('change', async () => {
  try {
    const r = await api('/loja', { metodo: 'PATCH', corpo: { tempoPreparoMin: Number($('tempo-preparo').value) } });
    estado.eu.restaurante.tempoPreparoMin = r.tempoPreparoMin;
    aviso('Tempo de preparo atualizado.');
  } catch (e) { falha(e); }
});

// ---------- hoje ----------
const hojeTexto = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const contar = (el, destino, formatar) => {
  if (semMovimento.matches) { el.textContent = formatar(destino); return; }
  const inicio = performance.now(), duracao = 800;
  const passo = (t) => {
    const k = Math.min(1, (t - inicio) / duracao);
    el.textContent = formatar(destino * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
};
const carregarHoje = async () => {
  $('dia').value ||= hojeTexto();
  const m = await api(`/metricas?dia=${$('dia').value}`);
  $('dia-texto').textContent = new Date(`${m.dia}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const cartoes = [
    ['Faturamento', m.faturamento, (v) => brl.format(v), true],
    ['Pedidos', m.pedidos, (v) => String(Math.round(v))],
    ['Ticket médio', m.ticketMedio, (v) => brl.format(v)],
    ['Preparo médio', m.tempoMedioPreparoMin, (v) => `${(Math.round(v * 10) / 10).toString().replace('.', ',')} min`],
    ['Cancelados', m.cancelados, (v) => String(Math.round(v))]
  ];
  $('numeros').replaceChildren(...cartoes.map(([rotulo, valor, formato, destaque], i) => {
    const b = h('b', { text: valor == null ? '—' : formato(0) });
    if (valor != null) contar(b, valor, formato);
    return h('div', { class: `numero${destaque ? ' destaque' : ''}`, style: `--i:${i}` }, h('span', { text: rotulo }), b);
  }));

  const comPedido = m.porHora.map((n, hora) => (n ? hora : null)).filter((x) => x != null);
  const de = Math.min(11, ...comPedido), ate = Math.max(23, ...comPedido);
  const maximo = Math.max(1, ...m.porHora);
  $('barras').replaceChildren(...Array.from({ length: ate - de + 1 }, (_, i) => {
    const hora = de + i, n = m.porHora[hora];
    const barra = h('div', { class: n ? 'tem' : '', 'data-n': `${n} ${n === 1 ? 'pedido' : 'pedidos'} às ${hora}h`, style: `--i:${i}` }, h('small', { text: i % 2 === 0 ? `${hora}h` : '' }));
    barra.style.height = `${Math.max(5, (n / maximo) * 100)}%`;
    return barra;
  }));
  const topo = Math.max(1, ...m.maisVendidos.map((v) => v.quantidade));
  $('ranking').replaceChildren(...(m.maisVendidos.length ? m.maisVendidos.map((v, i) => {
    const barra = h('div', { class: 'barra' }, h('i'));
    barra.firstChild.style.width = `${(v.quantidade / topo) * 100}%`;
    return h('li', {}, h('div', { class: 'linha' }, h('span', {}, h('span', { class: 'n', text: String(i + 1) }), v.nome), h('b', { text: `${v.quantidade}×` })), barra);
  }) : [h('li', { class: 'suave', text: 'Nenhum pedido neste dia ainda.' })]));
};
$('dia').addEventListener('change', () => carregarHoje().catch(falha));

// ---------- início ----------
const saudacaoDaHora = () => { const hora = new Date().getHours(); return hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite'; };
const iniciar = async () => {
  const eu = await api('/eu');
  estado.eu = eu;
  $('entrada').hidden = true;
  $('app').hidden = false;
  $('nome-loja').textContent = eu.restaurante.nome;
  $('saudacao').textContent = `${saudacaoDaHora()}, ${eu.usuario.nome.split(' ')[0]}`;
  $('logo').src = `/restaurantes/${eu.restaurante.slug}/marca/logo.svg`;
  document.querySelectorAll('[data-dono]').forEach((el) => { el.hidden = eu.usuario.papel !== 'dono'; });
  pintarLoja();
  pintarSom();
  abrirAba('pedidos');
  await carregarPedidos();
  conectar();
  requestAnimationFrame(posicionarAba);
};

iniciar().catch(() => { $('entrada').hidden = false; prepararGoogle(); });
