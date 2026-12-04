// Casca "Carta": cardápio editorial para restaurantes de ticket alto. Uma única página que rola, com a marca no topo,
// a "assinatura da casa" em destaque, abas de seção fixas e os pratos em lista, como uma carta impressa.
// Só desenha a página; prato em 3D, realidade aumentada, sacola, pedido e histórico vêm de ../core/.
import { AR_ICON, CUBE_ICON, PLUS_ICON, asset, brl, el, emphasize, makeEl, makeImg, reduceMotion } from '../core/base.js';
import { aquecerAR, resolveAR } from '../core/ar-ui.js';
import { abrirNaMesa, dishHooks, openDish } from '../core/dish.js';
import { bindCartFab, onItemChange, order, voarParaCarrinho } from '../core/order.js';
import { formatPrice } from '../pedido.js';

let menu;
let page;        // a rolagem da carta
let cartFab;
let sections = [];

// Um prato pode ter o controle de pedido em dois lugares (lista e folha do prato). O pedido só guarda um avisador
// por prato, então a casca registra um só e repassa a todos os controles abertos.
const controls = new Map();
const watchItem = (itemId, refresh) => {
  if (!controls.has(itemId)) {
    const fns = new Set();
    controls.set(itemId, fns);
    onItemChange(itemId, () => fns.forEach((fn) => fn()));
  }
  controls.get(itemId).add(refresh);
  refresh();
  return () => controls.get(itemId).delete(refresh);
};

const motivoIndisponivel = (item) => (item.available === false ? 'Esgotado' : order.config?.aberta === false ? 'Loja fechada' : '');

const pill = (icone, texto) => {
  const p = makeEl('span', 'carta-pill');
  p.innerHTML = icone;
  p.append(texto);
  return p;
};

const cartaIcon = (svg) => {
  const s = makeEl('span', 'carta-ic');
  s.innerHTML = svg;
  return s;
};

// ---------- Controle de pedido ----------
// Botão redondo "+" (na lista) que vira "− 2 +" quando o prato já está no pedido.
const makeMiniOrder = (item) => {
  const { cart } = order;
  const wrap = makeEl('div', 'carta-mini');
  const add = makeEl('button', 'carta-add');
  add.type = 'button';
  add.innerHTML = PLUS_ICON;
  add.setAttribute('aria-label', `Adicionar ${item.name} ao pedido`);
  add.addEventListener('click', (e) => { e.stopPropagation(); voarParaCarrinho(add, cartFab); cart.set(item.id, 1); });

  const qty = makeEl('div', 'carta-qty');
  const minus = makeEl('button', 'carta-qbtn', '−');
  const plus = makeEl('button', 'carta-qbtn', '+');
  const label = makeEl('span', 'carta-qlabel');
  minus.type = plus.type = 'button';
  minus.setAttribute('aria-label', `Tirar um ${item.name}`);
  plus.setAttribute('aria-label', `Colocar mais um ${item.name}`);
  minus.addEventListener('click', (e) => { e.stopPropagation(); cart.set(item.id, cart.quantity(item.id) - 1); });
  plus.addEventListener('click', (e) => { e.stopPropagation(); voarParaCarrinho(plus, cartFab); cart.set(item.id, cart.quantity(item.id) + 1); });
  qty.append(minus, label, plus);

  watchItem(item.id, () => {
    const n = cart.quantity(item.id);
    add.hidden = n > 0;
    qty.hidden = n === 0;
    add.disabled = Boolean(motivoIndisponivel(item));
    label.textContent = String(n);
  });
  wrap.append(add, qty);
  return wrap;
};

// Faixa larga de pedido, dentro da folha do prato.
const makeSheetOrder = (item) => {
  const { cart } = order;
  const wrap = makeEl('div', 'carta-sheet-order');
  const add = makeEl('button', 'carta-sheet-add');
  add.type = 'button';
  const addText = makeEl('span');
  add.innerHTML = PLUS_ICON;
  add.append(addText);
  add.addEventListener('click', (e) => { voarParaCarrinho(e.currentTarget, cartFab); cart.set(item.id, 1); });

  const qty = makeEl('div', 'carta-sheet-qty');
  const minus = makeEl('button', 'carta-qbtn', '−');
  const plus = makeEl('button', 'carta-qbtn', '+');
  const label = makeEl('span', 'carta-qlabel');
  minus.type = plus.type = 'button';
  minus.setAttribute('aria-label', 'Tirar um');
  plus.setAttribute('aria-label', 'Colocar mais um');
  minus.addEventListener('click', () => cart.set(item.id, cart.quantity(item.id) - 1));
  plus.addEventListener('click', (e) => { voarParaCarrinho(e.currentTarget, cartFab); cart.set(item.id, cart.quantity(item.id) + 1); });
  qty.append(minus, label, plus);

  const stop = watchItem(item.id, () => {
    const n = cart.quantity(item.id);
    const motivo = motivoIndisponivel(item);
    add.hidden = n > 0;
    qty.hidden = n === 0;
    add.disabled = Boolean(motivo);
    addText.textContent = motivo || `Adicionar ao pedido · ${formatPrice(item.price)}`;
    label.textContent = `${n} no pedido · ${formatPrice(n * item.price)}`;
  });
  wrap.append(add, qty);
  return { wrap, stop };
};

// ---------- Folha do prato: harmonização + pedido ----------
let stopSheet = null;
dishHooks.decorate = (item) => {
  const extra = el('sheet-extra');
  if (item.harmonizacao) {
    const h = makeEl('div', 'carta-harmo');
    h.append(makeEl('span', 'carta-harmo-rot', 'Harmoniza com'), makeEl('span', 'carta-harmo-txt', item.harmonizacao));
    extra.append(h);
  }
  if (order.config) {
    const { wrap, stop } = makeSheetOrder(item);
    stopSheet = stop;
    extra.append(wrap);
  }
};
dishHooks.onHide = () => { stopSheet?.(); stopSheet = null; };

// ---------- Página ----------
const renderTop = () => {
  const r = menu.restaurant;
  document.title = `${r.name} · Cardápio`;
  if (r.favicon) el('favicon').href = asset(r.favicon);
  if (r.themeColor) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', r.themeColor);

  const top = makeEl('header', 'carta-top');
  const marca = makeEl('div', 'carta-marca');
  if (r.logo) {
    const logo = makeImg(asset(r.logo), 'carta-logo');
    logo.width = logo.height = 34;
    logo.alt = r.name;
    marca.append(logo);
  }
  marca.append(makeEl('span', 'carta-marca-nome', r.name));
  top.append(marca);

  if (order.config) {
    cartFab = makeEl('button', 'cart-fab carta-fab');
    cartFab.type = 'button';
    cartFab.setAttribute('aria-label', 'Ver meu pedido');
    top.append(cartFab);
    bindCartFab(cartFab);
  }
  return top;
};

const renderHero = () => {
  const r = menu.restaurant;
  const hero = makeEl('section', 'carta-hero');
  hero.append(makeEl('span', 'carta-eyebrow', r.eyebrow ?? 'Cardápio'));
  const title = makeEl('h1', 'carta-title');
  emphasize(title, r.heroTitle ?? r.name);
  hero.append(title);
  if (r.tagline) hero.append(makeEl('p', 'carta-tagline', r.tagline));
  hero.append(makeEl('span', 'carta-filete'));
  return hero;
};

const abrir = (item) => openDish(item);

const makeVideo = (item) => {
  const video = document.createElement('video');
  video.className = 'carta-feat-img';
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.disablePictureInPicture = true;
  video.preload = 'metadata';
  video.src = asset(item.video);
  if (item.photo) video.poster = asset(item.photo);
  video.style.objectPosition = item.photoPosition ?? '50% 50%';
  // o vídeo só toca enquanto está na tela
  if (!reduceMotion.matches) {
    new IntersectionObserver(([e]) => { if (e.isIntersecting) video.play().catch(() => {}); else video.pause(); }, { threshold: 0.4 }).observe(video);
  }
  return video;
};

const renderFeature = (item) => {
  const card = makeEl('article', 'carta-feat');
  const arco = makeEl('div', 'carta-feat-arco');
  arco.append(item.video ? makeVideo(item) : makeImg(asset(item.photo), 'carta-feat-img', item.photoPosition));
  arco.addEventListener('click', () => abrir(item));

  const selo = makeEl('span', 'carta-feat-selo', item.destaque === true ? 'Assinatura da casa' : item.destaque);
  const nome = makeEl('h2', 'carta-feat-nome', item.name);
  const desc = makeEl('p', 'carta-feat-desc', item.description);
  const preco = makeEl('span', 'carta-preco', brl.format(item.price));

  const acoes = makeEl('div', 'carta-feat-acoes');
  const ver = makeEl('button', 'carta-btn primario');
  ver.type = 'button';
  ver.innerHTML = CUBE_ICON;
  ver.append('Ver em 3D');
  ver.addEventListener('click', () => abrir(item));
  acoes.append(ver);
  if (resolveAR(item)) {
    const mesa = makeEl('button', 'carta-btn');
    mesa.type = 'button';
    mesa.innerHTML = AR_ICON;
    mesa.append('Na minha mesa');
    mesa.addEventListener('click', () => abrirNaMesa(item, mesa));
    acoes.append(mesa);
  }

  const texto = makeEl('div', 'carta-feat-texto');
  texto.append(selo, nome, desc, preco, acoes);
  card.append(arco, texto);
  return card;
};

const renderRow = (item) => {
  const row = makeEl('article', 'carta-item');
  row.dataset.id = item.id;
  if (item.available === false) row.classList.add('esgotado');

  const texto = makeEl('div', 'carta-item-texto');
  const nome = makeEl('h3', 'carta-item-nome', item.name);
  const desc = makeEl('p', 'carta-item-desc', item.description);
  const rodape = makeEl('div', 'carta-item-rodape');
  rodape.append(makeEl('span', 'carta-preco', brl.format(item.price)));
  const pills = makeEl('div', 'carta-pills');
  if (item.view) pills.append(pill(CUBE_ICON, '3D'));
  if (resolveAR(item)) pills.append(pill(AR_ICON, 'Na mesa'));
  rodape.append(pills);
  texto.append(nome, desc, rodape);

  const midia = makeEl('div', 'carta-item-midia');
  const arco = makeEl('div', 'carta-item-arco');
  if (item.photo) arco.append(makeImg(asset(item.photo), 'carta-item-img', item.photoPosition));
  midia.append(arco);
  if (order.config) midia.append(makeMiniOrder(item));

  row.append(texto, midia);
  // a linha inteira abre o prato; o botão de pedir fica de fora
  row.addEventListener('click', () => abrir(item));
  row.tabIndex = 0;
  row.setAttribute('role', 'button');
  row.setAttribute('aria-label', `${item.name}, ${brl.format(item.price)}. Ver em 3D`);
  row.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === row) abrir(item); });
  return row;
};

const renderSection = (cat, items) => {
  const sec = makeEl('section', 'carta-sec');
  sec.id = `sec-${cat.id}`;
  const head = makeEl('header', 'carta-sec-cab');
  head.append(makeEl('h2', 'carta-sec-nome', cat.name));
  if (cat.nota) head.append(makeEl('p', 'carta-sec-nota', cat.nota));
  sec.append(head, ...items.map(renderRow));
  return sec;
};

const renderTabs = (lista) => {
  const nav = makeEl('nav', 'carta-abas');
  nav.setAttribute('aria-label', 'Seções da carta');
  const scroller = makeEl('div', 'carta-abas-in');
  lista.forEach((cat) => {
    const b = makeEl('button', 'carta-aba', cat.name);
    b.type = 'button';
    b.dataset.id = cat.id;
    b.addEventListener('click', () => irPara(cat.id));
    scroller.append(b);
  });
  nav.append(scroller);
  return nav;
};

const irPara = (catId) => {
  const sec = document.getElementById(`sec-${catId}`);
  if (!sec) return;
  const abas = page.querySelector('.carta-abas');
  const topo = sec.offsetTop - (abas?.offsetHeight ?? 0) - 4;
  page.scrollTo({ top: topo, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
};

// a aba da seção que está sob o topo fica marcada
const acompanharRolagem = () => {
  const abas = page.querySelector('.carta-abas');
  const botoes = [...abas.querySelectorAll('.carta-aba')];
  let ocupado = false;
  let ultimo = null;
  const atualizar = () => {
    ocupado = false;
    const limite = page.scrollTop + abas.offsetHeight + 40;
    let atual = sections[0]?.id;
    for (const sec of sections) if (sec.offsetTop <= limite) atual = sec.id;
    if (page.scrollTop + page.clientHeight >= page.scrollHeight - 4) atual = sections.at(-1)?.id;
    if (atual === ultimo) return;
    ultimo = atual;
    const faixa = abas.firstElementChild;
    botoes.forEach((b) => {
      const on = `sec-${b.dataset.id}` === atual;
      b.setAttribute('aria-current', String(on));
      // centraliza a aba só dentro da faixa de abas (scrollIntoView rolaria a página inteira)
      if (on) faixa.scrollTo({ left: b.offsetLeft - (faixa.clientWidth - b.offsetWidth) / 2, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    });
  };
  page.addEventListener('scroll', () => { if (!ocupado) { ocupado = true; requestAnimationFrame(atualizar); } }, { passive: true });
  atualizar();
};

// as fotos entram devagar conforme a página rola
const revelar = () => {
  if (reduceMotion.matches) return;
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('visivel'); io.unobserve(e.target); } });
  }, { root: page, rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  page.querySelectorAll('.carta-item, .carta-sec-cab, .carta-feat').forEach((n) => { n.classList.add('entra'); io.observe(n); });
};

export const mount = ({ menu: cardapio, linked }) => {
  menu = cardapio;
  el('welcome').hidden = true;

  const itens = menu.items;
  const destaque = itens.find((i) => i.destaque);
  const categorias = menu.categories.filter((c) => itens.some((i) => i.category === c.id));

  const raiz = makeEl('main', 'screen carta');
  raiz.id = 'carta';
  raiz.append(renderTop());
  page = makeEl('div', 'carta-pagina');
  page.id = 'carta-pagina';
  raiz.append(page);

  page.append(renderHero());
  if (destaque) page.append(renderFeature(destaque));
  page.append(renderTabs(categorias));
  sections = categorias.map((cat) => renderSection(cat, itens.filter((i) => i.category === cat.id)));
  page.append(...sections);

  const rodape = makeEl('footer', 'carta-rodape');
  if (menu.restaurant.sub) rodape.append(makeEl('p', 'carta-rodape-sub', menu.restaurant.sub));
  if (menu.restaurant.rodape) rodape.append(makeEl('p', 'carta-rodape-nota', menu.restaurant.rodape));
  if (menu.restaurant.assinatura === 'primavista') {
    const a = makeEl('a', 'carta-assinatura');
    a.href = 'https://primavista.com.br';
    a.setAttribute('aria-label', 'Cardápio por Primavista');
    a.append(makeEl('span', '', 'Cardápio por'));
    const logo = makeImg('marca/primavista-horizontal.svg', '');
    logo.alt = 'Primavista';
    logo.height = 16;
    a.append(logo);
    rodape.append(a);
  }
  page.append(rodape);

  document.body.append(raiz);
  acompanharRolagem();
  revelar();

  // esquenta o modelo de realidade aumentada dos pratos que aparecem na tela
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      const i = itens.findIndex((it) => it.id === e.target.dataset.id);
      if (i >= 0) aquecerAR(itens, i);
    });
  }, { root: page, threshold: 0.6 });
  page.querySelectorAll('.carta-item').forEach((n) => io.observe(n));

  if (linked) {
    document.getElementById(`sec-${linked.category}`) && irPara(linked.category);
    openDish(linked);
  }
};
