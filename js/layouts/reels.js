// Casca "Reels": tela de entrada com categorias + feed vertical de pratos em tela cheia, com vídeo.
// Só desenha a lista e a entrada; carrinho, prato, AR e histórico vêm de ../core/.
import { AR_ICON, CUBE_ICON, PLAY_ICON, PLUS_ICON, asset, brl, el, emphasize, makeEl, makeImg, reduceMotion } from '../core/base.js';
import { aquecerAR, resolveAR } from '../core/ar-ui.js';
import { abrirNaMesa, openDish } from '../core/dish.js';
import { goBackFrom, pushView, registerLayer } from '../core/nav.js';
import { bindCartFab, clearItemControls, onItemChange, order, voarParaCarrinho } from '../core/order.js';
import { formatPrice } from '../pedido.js';

const welcome = el('welcome');
const reels = el('reels');
const feed = el('reels-feed');
const reelsHint = el('reels-hint');
const reelsDots = el('reels-dots');

// texto curto das etiquetas de cada prato
const TAGS = { demo: '3D · gire 360°', glb: '3D · gire 360°', spin: '360° · gire' };

let menu;
let emojiByCategory = {};

const itemsOf = (categoryId) => (categoryId === 'all' ? menu.items : menu.items.filter((i) => i.category === categoryId));
// "inicio": "feed" no menu.json abre direto no feed de vídeos, sem a tela de categorias (como abrir um Reels)
const abreNoFeed = () => menu.restaurant.inicio === 'feed';
const coverOf = (categoryId) => itemsOf(categoryId).find((i) => i.photo);

// ---------- Tela 1: boas-vindas ----------
const renderBrand = () => {
  const r = menu.restaurant;
  document.title = `${r.name} · Cardápio 3D`;
  if (r.favicon) el('favicon').href = asset(r.favicon);

  el('brand-logo').src = asset(r.logoInverse ?? r.logo);
  emphasize(el('brand-name'), r.brandName ?? r.name);
  el('brand-sub').textContent = r.sub ?? '';

  el('hero-eyebrow').textContent = r.eyebrow ?? 'Cardápio em 3D';
  emphasize(el('hero-title'), r.heroTitle ?? 'Veja o prato *antes* de pedir');
  el('restaurant-tagline').textContent = r.tagline ?? '';
  el('welcome-call').textContent = r.chamada ?? 'Faça seu pedido · escolha uma categoria';
  el('pv-signature').hidden = r.assinatura !== 'primavista';
};

// fotos dos pratos passam devagar no fundo da tela inicial
const renderWelcomeBackground = () => {
  const photos = menu.categories.map((c) => coverOf(c.id)).filter(Boolean);
  const bg = el('welcome-bg');
  const slides = photos.map((i) => makeImg(asset(i.photo), '', i.photoPosition));
  bg.replaceChildren(...slides);
  if (!slides.length) return;

  let current = 0;
  slides[0].classList.add('on');
  if (slides.length < 2 || reduceMotion.matches) return;
  setInterval(() => {
    slides[current].classList.remove('on');
    current = (current + 1) % slides.length;
    slides[current].classList.add('on');
  }, 4500);
};

const renderCategories = () => {
  const tiles = menu.categories
    .filter((cat) => itemsOf(cat.id).length)
    .map((cat, i) => {
      const count = itemsOf(cat.id).length;
      const cover = coverOf(cat.id);
      const tile = makeEl('button', 'cat-tile');
      tile.type = 'button';
      tile.style.setProperty('--i', i);
      if (cover) tile.append(makeImg(asset(cover.photo), '', cover.photoPosition));
      tile.append(
        makeEl('span', 'cat-emoji', cat.emoji ?? '🍽️'),
        makeEl('span', 'cat-name', cat.name),
        makeEl('span', 'cat-count', `${count} ${count === 1 ? 'item' : 'itens'}`)
      );
      tile.addEventListener('click', () => openReels(cat.id));
      return tile;
    });
  el('cat-grid').replaceChildren(...tiles);
};

// ---------- Tela 2: feed de pratos ----------
// Pedido: controle de quantidade em cada prato
const makeOrderControl = (item) => {
  const { cart, config } = order;
  const wrap = makeEl('div', 'reel-order');

  const add = makeEl('button', 'reel-add');
  add.type = 'button';
  const addText = makeEl('span', '', 'Adicionar ao pedido');
  add.innerHTML = PLUS_ICON;
  add.append(addText);
  add.addEventListener('click', () => { voarParaCarrinho(add, fabDoFeed()); cart.set(item.id, 1); });

  const qty = makeEl('div', 'reel-qty');
  const minus = makeEl('button', 'qty-btn minus', '−');
  const plus = makeEl('button', 'qty-btn', '+');
  const label = makeEl('span', 'qty-label');
  minus.type = plus.type = 'button';
  minus.setAttribute('aria-label', 'Tirar um');
  plus.setAttribute('aria-label', 'Colocar mais um');
  minus.addEventListener('click', () => cart.set(item.id, cart.quantity(item.id) - 1));
  plus.addEventListener('click', () => { voarParaCarrinho(plus, fabDoFeed()); cart.set(item.id, cart.quantity(item.id) + 1); });
  qty.append(minus, label, plus);

  onItemChange(item.id, () => {
    const n = cart.quantity(item.id);
    const motivo = item.available === false ? 'Esgotado' : config.aberta === false ? 'Loja fechada' : '';
    add.hidden = n > 0;
    qty.hidden = n === 0;
    add.disabled = Boolean(motivo);
    addText.textContent = motivo || 'Adicionar ao pedido';
    label.textContent = `${n} no pedido · ${formatPrice(n * item.price)}`;
  });

  wrap.append(add, qty);
  return wrap;
};

const fabDoFeed = () => document.querySelector('.reels .cart-fab');

const makeVideo = (item) => {
  const wrap = makeEl('div', 'reel-video');
  const video = document.createElement('video');
  video.className = 'reel-img';
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.disablePictureInPicture = true;
  video.preload = 'metadata';
  video.src = asset(item.video);
  if (item.photo) video.poster = asset(item.photo);
  video.style.objectPosition = item.photoPosition ?? '50% 50%';

  const playMark = makeEl('span', 'reel-play');
  playMark.innerHTML = PLAY_ICON;
  playMark.hidden = true;

  // toque no vídeo pausa e volta a tocar, como nos Reels
  wrap.addEventListener('click', () => {
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  });
  video.addEventListener('play', () => { playMark.hidden = true; });
  video.addEventListener('pause', () => { playMark.hidden = false; });
  wrap.append(video, playMark);
  return wrap;
};

// cada elemento que entra animado recebe a ordem em que aparece (--d); o CSS escalona os tempos
const entra = (node, ordem) => { node.dataset.in = ''; node.style.setProperty('--d', String(ordem)); return node; };

const railBtn = (icone, rotulo, aria, onclick) => {
  const b = makeEl('button', 'rail-btn');
  b.type = 'button';
  b.setAttribute('aria-label', aria);
  const ic = makeEl('span', 'rail-ic');
  ic.innerHTML = icone;
  b.append(ic, makeEl('span', 'rail-lb', rotulo));
  b.addEventListener('click', onclick);
  return b;
};

const renderReel = (item) => {
  const slide = makeEl('article', 'reel');
  const type = item.view?.type;

  // A mídia do prato: vídeo curto (item.video), com a foto como capa; sem vídeo, só a foto.
  const photo = makeEl('div', 'reel-photo');
  if (item.photo) slide.append(makeImg(asset(item.photo), 'reel-bg'));
  if (item.video) {
    photo.append(makeVideo(item));
  } else if (item.photo) {
    photo.append(makeImg(asset(item.photo), 'reel-img', item.photoPosition ?? '50% 50%'));
  } else {
    photo.append(emojiByCategory[item.category] ?? '🍽️');
  }

  // camada de detalhes sobre a mídia: visor, etiquetas e régua de tamanho real
  const hud = makeEl('div', 'reel-hud');
  hud.append(makeEl('div', 'reel-visor'));
  const tags = makeEl('div', 'reel-tags');
  let ordemTag = 1;
  if (TAGS[type]) {
    const tag = entra(makeEl('span', 'reel-tag'), ordemTag++);
    tag.innerHTML = CUBE_ICON;
    tag.append(TAGS[type]);
    tags.append(tag);
  }
  if (resolveAR(item)) {
    const tag = entra(makeEl('span', 'reel-tag'), ordemTag++);
    tag.innerHTML = AR_ICON;
    tag.append('AR · na mesa');
    tags.append(tag);
  }
  hud.append(tags);
  if (item.ar?.larguraCm) {
    const ruler = entra(makeEl('div', 'reel-ruler'), 5);
    ruler.innerHTML = '<i></i><b></b><i></i>';
    ruler.querySelector('b').textContent = `${item.ar.larguraCm} cm`;
    ruler.title = 'Tamanho real';
    hud.append(ruler);
  }

  const head = makeEl('div', 'reel-head');
  head.append(entra(makeEl('h2', 'reel-title', item.name), 2), entra(makeEl('span', 'reel-price', brl.format(item.price)), 4));

  const info = makeEl('div', 'reel-info');

  // ações ao lado, como nos Reels: 3D e realidade aumentada
  const rail = makeEl('div', 'reel-rail');
  if (item.view) rail.append(entra(railBtn(CUBE_ICON, '3D', 'Ver de perto em 3D', () => openDish(item)), 3));
  if (resolveAR(item)) {
    const mesaBtn = railBtn(AR_ICON, 'Na mesa', 'Ver na minha mesa', () => abrirNaMesa(item, mesaBtn));
    mesaBtn.dataset.arItem = item.id;
    rail.append(entra(mesaBtn, 5));
  }
  if (rail.children.length) hud.append(rail);

  info.append(head, entra(makeEl('p', 'reel-desc', item.description), 5));
  if (order.config) info.append(entra(makeOrderControl(item), 6));
  else if (item.view) {
    const ver = entra(makeEl('button', 'reel-btn primary'), 6);
    ver.type = 'button';
    ver.innerHTML = CUBE_ICON;
    ver.append('Ver de perto');
    ver.addEventListener('click', () => openDish(item));
    info.append(makeEl('div', 'reel-actions', undefined));
    info.lastChild.append(ver);
  }

  slide.append(photo, hud, info);
  return slide;
};

let slideObserver = null;
let hintTimer = null;
let travado = false;     // enquanto a abertura da marca está na tela, o primeiro prato espera para animar
let pendente = 0;
let feedItems = [];

const setActiveSlide = (index) => {
  if (travado) { pendente = index; return; }
  [...feed.children].forEach((slide, i) => {
    slide.classList.toggle('active', i === index);
    const video = slide.querySelector('video');
    if (!video) return;
    if (i !== index) { video.pause(); video.currentTime = 0; }
    else if (!reduceMotion.matches) video.play().catch(() => {});
  });
  [...reelsDots.children].forEach((dot, i) => dot.classList.toggle('on', i === index));
  if (index > 0) reelsHint.classList.remove('show');
  aquecerAR(feedItems, index);
};

const renderFeed = (categoryId) => {
  const items = itemsOf(categoryId);
  feedItems = items;
  clearItemControls();
  feed.replaceChildren(...items.map(renderReel));
  feed.scrollTop = 0;

  reelsDots.replaceChildren(...items.map(() => document.createElement('i')));
  reelsDots.hidden = items.length < 2;

  [...el('reels-cats').children].forEach((chip) => chip.setAttribute('aria-selected', String(chip.dataset.id === categoryId)));
  el('reels-cats').querySelector('[aria-selected="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });

  slideObserver?.disconnect();
  slideObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) setActiveSlide([...feed.children].indexOf(entry.target));
    });
  }, { root: feed, threshold: 0.6 });
  [...feed.children].forEach((slide) => slideObserver.observe(slide));
  setActiveSlide(0);

  clearTimeout(hintTimer);
  reelsHint.classList.toggle('show', items.length > 1);
  hintTimer = setTimeout(() => reelsHint.classList.remove('show'), 4500);
};

// Movimento ligado à rolagem: a mídia e o texto andam em velocidades diferentes, dando profundidade.
let rolando = false;
feed.addEventListener('scroll', () => {
  if (rolando || reduceMotion.matches) return;
  rolando = true;
  requestAnimationFrame(() => {
    const altura = feed.clientHeight || 1;
    for (const slide of feed.children) {
      const p = (slide.offsetTop - feed.scrollTop) / altura;
      if (Math.abs(p) > 1.2) continue;
      slide.style.setProperty('--p', p.toFixed(3));
      slide.style.setProperty('--pa', Math.abs(p).toFixed(3));
    }
    rolando = false;
  });
}, { passive: true });

const renderReelsCategories = () => {
  const lista = menu.categories.filter((cat) => itemsOf(cat.id).length);
  const todas = abreNoFeed() && lista.length > 1 ? [{ id: 'all', name: 'Tudo' }, ...lista] : lista;
  const chips = todas
    .map((cat) => {
      const chip = makeEl('button', 'reel-chip', cat.name);
      chip.type = 'button';
      chip.dataset.id = cat.id;
      chip.addEventListener('click', () => renderFeed(cat.id));
      return chip;
    });
  el('reels-cats').replaceChildren(...chips);
};

const openReels = (categoryId, itemId, { push = true } = {}) => {
  renderFeed(categoryId);
  welcome.hidden = true;
  reels.hidden = false;
  if (push) pushView('reels');
  if (itemId) {
    const index = itemsOf(categoryId).findIndex((i) => i.id === itemId);
    if (index > 0) feed.scrollTop = index * feed.clientHeight;
  }
  feed.focus({ preventScroll: true });
};

const hideReels = () => {
  // no modo "abre direto no feed" não existe tela de entrada para onde voltar
  if (abreNoFeed()) return;
  slideObserver?.disconnect();
  clearTimeout(hintTimer);
  reels.hidden = true;
  welcome.hidden = false;
};

// Abertura: a marca do restaurante entra animada, a cortina sobe e só então o primeiro prato aparece.
const abrirComMarca = () => {
  const splash = el('splash');
  if (!splash || reduceMotion.matches) { splash?.remove(); return; }
  el('splash-logo').src = asset(menu.restaurant.logo);
  emphasize(el('splash-nome'), menu.restaurant.brandName ?? menu.restaurant.name);
  el('splash-sub').textContent = menu.restaurant.sub ?? '';
  splash.hidden = false;
  travado = true;
  setTimeout(() => splash.classList.add('out'), 1500);
  setTimeout(() => { travado = false; setActiveSlide(pendente); }, 1750);
  setTimeout(() => splash.remove(), 2500);
};

export const mount = ({ menu: cardapio, linked }) => {
  menu = cardapio;
  emojiByCategory = Object.fromEntries(menu.categories.map((c) => [c.id, c.emoji]));

  welcome.hidden = false;
  if (order.config) {
    reels.classList.add('has-order');
    document.querySelectorAll('[data-cart]').forEach(bindCartFab);
  }
  registerLayer({ view: 'reels', z: 1, isOpen: () => !reels.hidden, close: hideReels, staysFor: ['reels', 'dish', 'cart'] });
  el('reels-back').addEventListener('click', () => goBackFrom('reels', hideReels));

  renderBrand();
  renderWelcomeBackground();
  renderCategories();
  renderReelsCategories();

  if (abreNoFeed()) {
    // sem tela de categorias: o primeiro vídeo já aparece, e a marca do restaurante vai no topo
    reels.classList.add('feed-first');
    abrirComMarca();
    el('reels-logo').src = asset(menu.restaurant.logo);
    el('reels-logo').alt = menu.restaurant.name;
    const inicial = linked ? linked.category : 'all';
    // o feed é a base do histórico: fechar prato ou carrinho volta a ele, nunca para a tela de entrada
    history.replaceState({ view: 'reels' }, '');
    openReels(inicial, linked?.id, { push: false });
    if (linked) openDish(linked);
  } else if (linked) {
    openReels(linked.category, linked.id);
    openDish(linked);
  }
};
