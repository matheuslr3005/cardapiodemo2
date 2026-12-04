// Acompanhamento do pedido: status ao vivo, Pix e resumo. O endereço da página traz um código secreto (?t=...).
const params = new URLSearchParams(location.search);
const token = params.get('t') ?? '';
const $ = (id) => document.getElementById(id);
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

const FLUXO = {
  mesa: ['novo', 'preparando', 'pronto', 'entregue'],
  retirada: ['novo', 'preparando', 'pronto', 'entregue'],
  delivery: ['novo', 'preparando', 'pronto', 'saiu_entrega', 'entregue']
};
const ROTULO = { aguardando_pagamento: 'Aguardando o Pix', novo: 'Recebido', preparando: 'Na chapa', pronto: 'Pronto', saiu_entrega: 'Saiu para entrega', entregue: 'Entregue', cancelado: 'Cancelado' };

// Cada restaurante pode ter o seu visual (restaurantes/<slug>/pedido.css) e as suas palavras
// (restaurant.acompanhamento no menu.json: { etapa: { rotulo, titulo, apoio } }, com *destaque* no título).
let textos = {};
const rotulo = (status) => textos[status]?.rotulo ?? ROTULO[status];
const escapar = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enfase = (t) => escapar(t).replace(/\*([^*]+)\*/g, '<em>$1</em>');

let temaAplicado = '';
const aplicarTema = (slug) => {
  if (!slug || slug === temaAplicado || !/^[a-z0-9-]+$/.test(slug)) return;
  temaAplicado = slug;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `../restaurantes/${slug}/pedido.css`;
  document.head.append(link); // se o restaurante não tem pedido.css, nada muda
};
aplicarTema(params.get('r'));

// A frase de cada etapa, no tom da marca: curta, concreta, sem enfeite.
const frases = (p) => textos[p.status]?.titulo ? [enfase(textos[p.status].titulo), textos[p.status].apoio ?? padrao(p)[1]] : padrao(p);
const padrao = (p) => ({
  aguardando_pagamento: ['Pague o Pix para <em>enviar à cozinha.</em>', 'Assim que o pagamento for confirmado, o pedido entra na fila.'],
  novo: ['Pedido <em>recebido.</em>', `A cozinha começa em instantes. Previsão: cerca de ${p.tempoEstimadoMin} minutos.`],
  preparando: ['Na chapa <em>agora.</em>', 'Seu pedido está sendo preparado.'],
  pronto: p.modo === 'mesa' ? ['Pronto. <em>Já vai para a mesa.</em>', `Mesa ${p.mesa}. É só aguardar a equipe.`]
    : p.modo === 'retirada' ? ['Pronto para <em>retirar.</em>', 'Pode vir ao balcão e falar o código do pedido.']
      : ['Pronto. <em>Aguardando o entregador.</em>', 'Ele já vai sair com o seu pedido.'],
  saiu_entrega: ['Saiu para <em>entrega.</em>', 'Fique de olho no celular e na porta.'],
  entregue: ['Bom <em>apetite.</em>', 'Obrigado por pedir com a gente.'],
  cancelado: ['Pedido <em>cancelado.</em>', 'Se você já pagou, o restaurante devolve o valor. Fale com a equipe abaixo.']
}[p.status]);

let atual = null;
let temporizador = null;

const desenharQr = (texto) => {
  const canvas = $('pix-qr');
  if (!window.qrcode) return;
  const qr = window.qrcode(0, 'M');
  qr.addData(texto);
  qr.make();
  const n = qr.getModuleCount();
  const ctx = canvas.getContext('2d');
  const celula = Math.floor(canvas.width / n);
  const margem = Math.floor((canvas.width - celula * n) / 2);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#0e0c0b';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect(margem + c * celula, margem + r * celula, celula, celula);
};

const contagem = () => {
  clearInterval(temporizador);
  const pix = atual?.pagamento?.pix;
  if (!pix) return;
  const tick = () => {
    const resta = Date.parse(pix.expiraEm) - Date.now();
    if (resta <= 0) { $('expira').textContent = 'O prazo do Pix acabou.'; clearInterval(temporizador); return; }
    const m = Math.floor(resta / 60000), s = Math.floor((resta % 60000) / 1000);
    $('expira').textContent = `Vale por ${m}:${String(s).padStart(2, '0')} min`;
  };
  tick();
  temporizador = setInterval(tick, 1000);
};

const desenharEtapas = (p) => {
  const lista = $('etapas');
  const fluxo = p.status === 'aguardando_pagamento' || p.pagamento.tipo === 'pix' ? ['aguardando_pagamento', ...FLUXO[p.modo]] : FLUXO[p.modo];
  const feitoEm = Object.fromEntries(p.eventos.map((e) => [e.status, e.em]));
  const idx = fluxo.indexOf(p.status);
  const itens = fluxo.map((status, i) => {
    const li = document.createElement('li');
    const classe = p.status === 'cancelado' ? (feitoEm[status] ? 'feito' : '') : i < idx || (status === 'entregue' && p.status === 'entregue') ? 'feito' : i === idx ? 'agora' : '';
    if (classe) li.className = classe;
    const ponto = Object.assign(document.createElement('span'), { className: 'ponto' });
    const nome = Object.assign(document.createElement('span'), { className: 'nome', textContent: status === 'aguardando_pagamento' ? 'Pix pago' : rotulo(status) });
    const h = Object.assign(document.createElement('span'), { className: 'hora', textContent: status === 'aguardando_pagamento' ? (p.pagoEm ? hora(p.pagoEm) : '') : (feitoEm[status] ? hora(feitoEm[status]) : '') });
    li.append(ponto, nome, h);
    return li;
  });
  if (p.status === 'cancelado') {
    const li = document.createElement('li');
    li.className = 'cancelado';
    li.append(Object.assign(document.createElement('span'), { className: 'ponto' }), Object.assign(document.createElement('span'), { className: 'nome', textContent: 'Cancelado' }), Object.assign(document.createElement('span'), { className: 'hora', textContent: feitoEm.cancelado ? hora(feitoEm.cancelado) : '' }));
    itens.push(li);
  }
  lista.replaceChildren(...itens);
};

const desenhar = (p) => {
  const mudou = atual && atual.status !== p.status;
  atual = p;
  textos = p.restaurante.acompanhamento ?? {};
  aplicarTema(p.restaurante.slug);
  $('carregando').hidden = true;
  $('erro').hidden = true;
  $('pedido').hidden = false;

  $('restaurante').textContent = p.restaurante.nome;
  $('codigo').textContent = `#${p.codigo}`;
  const [titulo, apoio] = frases(p);
  $('situacao').innerHTML = titulo; // texto fixo definido aqui, sem dado do cliente
  $('apoio').textContent = apoio;
  document.title = `#${p.codigo} · ${rotulo(p.status)} · ${p.restaurante.nome}`;

  const pix = p.pagamento.pix;
  $('pix').hidden = !pix;
  if (pix) {
    $('pix-valor').textContent = brl.format(p.total);
    $('pix-codigo').value = pix.copiaECola;
    desenharQr(pix.copiaECola);
    $('demo').hidden = !pix.demo;
    contagem();
  } else {
    clearInterval(temporizador);
  }

  desenharEtapas(p);

  $('itens').replaceChildren(...p.itens.map((i) => {
    const li = document.createElement('li');
    const nome = document.createElement('span');
    nome.append(Object.assign(document.createElement('span'), { className: 'qtd', textContent: `${i.quantidade}x` }), document.createTextNode(i.nome));
    li.append(nome, Object.assign(document.createElement('span'), { textContent: brl.format(i.preco * i.quantidade) }));
    return li;
  }));
  const linha = (rotulo, valor, classe) => {
    const d = document.createElement('div');
    if (classe) d.className = classe;
    d.append(Object.assign(document.createElement('dt'), { textContent: rotulo }), Object.assign(document.createElement('dd'), { textContent: valor }));
    return d;
  };
  $('totais').replaceChildren(
    linha('Subtotal', brl.format(p.subtotal)),
    ...(p.taxa ? [linha('Entrega', brl.format(p.taxa))] : []),
    linha('Total', brl.format(p.total), 'total')
  );
  const onde = p.modo === 'mesa' ? `Mesa ${p.mesa}` : p.modo === 'retirada' ? 'Retirada no balcão' : `Entrega: ${p.endereco}, ${p.bairro}`;
  const como = p.pagamento.tipo === 'pix' ? (p.pagamento.status === 'pago' ? 'Pix pago' : 'Pix pendente') : `${p.pagamento.rotulo}${p.pagamento.forma ? ` (${p.pagamento.forma})` : ''}`;
  $('detalhe').textContent = `${onde} · ${como}`;
  $('obs').hidden = !p.observacao;
  if (p.observacao) $('obs').textContent = `Observação: ${p.observacao}`;

  const zap = String(p.restaurante.whatsapp ?? '').replace(/\D/g, '');
  $('falar').hidden = !zap;
  if (zap) $('falar').href = `https://wa.me/${zap}?text=${encodeURIComponent(`Oi! Sobre o pedido #${p.codigo}`)}`;

  if (mudou && navigator.vibrate) navigator.vibrate(120);
};

const buscar = async () => {
  const r = await fetch(`/api/pedidos/${encodeURIComponent(token)}`);
  if (!r.ok) throw new Error(String(r.status));
  desenhar(await r.json());
};

const falhou = () => { $('carregando').hidden = true; $('pedido').hidden = true; $('erro').hidden = false; };

$('copiar').addEventListener('click', async () => {
  const campo = $('pix-codigo');
  try { await navigator.clipboard.writeText(campo.value); } catch { campo.select(); document.execCommand?.('copy'); }
  $('copiar').textContent = 'Código copiado';
  setTimeout(() => { $('copiar').textContent = 'Copiar código'; }, 2000);
});

$('simular').addEventListener('click', async () => {
  $('simular').disabled = true;
  try {
    const r = await fetch(`/api/pedidos/${encodeURIComponent(token)}/pix/simular`, { method: 'POST' });
    if (r.ok) desenhar(await r.json());
  } finally { $('simular').disabled = false; }
});

if (!/^[\w-]{20,60}$/.test(token)) {
  falhou();
} else {
  buscar().then(() => {
    // tempo real; se a conexão cair, o navegador tenta de novo sozinho, e a cada 15 s conferimos por garantia
    const fonte = new EventSource(`/api/pedidos/${encodeURIComponent(token)}/eventos`);
    fonte.addEventListener('pedido', (e) => desenhar(JSON.parse(e.data)));
    setInterval(() => buscar().catch(() => {}), 15000);
  }).catch(falhou);
}
