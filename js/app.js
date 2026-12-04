import { MODES, buildMessage, createCart, formatPrice, orderCode, whatsappLink } from './pedido.js';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

const el = (id) => document.getElementById(id);
const welcome = el('welcome');
const reels = el('reels');
const feed = el('reels-feed');
const sheet = el('sheet');
const stage = el('stage');
const loading = el('loading');
const errorEl = el('error');
const hint = el('hint');

const CUBE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 20 7v10l-8 4.5L4 17V7l8-4.5ZM4 7l8 4.5L20 7M12 11.5v10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';

const HINTS = {
  demo: 'Arraste para girar · pince para aproximar',
  glb: 'Arraste para girar · pince para aproximar',
  spin: 'Arraste para girar o prato',
  photo: 'Arraste para inclinar a foto'
};

const BADGES = {
  demo: 'Modelo 3D · gire 360°',
  glb: 'Modelo 3D · gire 360°',
  spin: 'Fotos 360° · gire o prato',
  photo: 'Foto do prato'
};

// texto curto das etiquetas e do botão principal de cada prato
const TAGS = { demo: '3D · gire 360°', glb: '3D · gire 360°', spin: '360° · gire' };
const AR_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V5.5A1.5 1.5 0 0 1 5.500 4H8M16 4h2.500A1.500 1.500 0 0 1 20 5.500V8M20 16v2.500a1.500 1.500 0 0 1-1.500 1.500H16M8 20H5.500A1.500 1.500 0 0 1 4 18.500V16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 8.200 15.500 10.200v3.600L12 15.800 8.500 13.800v-3.600L12 8.200Zm-3.500 2 3.500 2 3.500-2M12 12.200v3.600" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
const PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.500v13l11-6.500-11-6.500Z" fill="currentColor"/></svg>';
const CART_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8h12l-1 12H7L6 8Zm3 0V7a3 3 0 0 1 6 0v1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>';
const PLUS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

const DEFAULT_SLUG = 'casa-do-sabor';

// Qual restaurante abrir: ?r=nome na URL, senão o padrão definido no index.html.
const resolveSlug = () => {
  const fromUrl = new URLSearchParams(location.search).get('r');
  const fromPage = document.querySelector('meta[name="restaurante-padrao"]')?.content;
  const slug = fromUrl || fromPage || DEFAULT_SLUG;
  return /^[a-z0-9-]+$/.test(slug) ? slug : DEFAULT_SLUG;
};

const slug = resolveSlug();
const base = `restaurantes/${slug}/`;
const asset = (path) => (path ? base + path : path);

let menu;
let activeViewer = null;
let emojiByCategory = {};

const hasWebGL = () => {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
};

const loadTheme = () => new Promise((resolve) => {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = asset('tema.css');
  link.onload = link.onerror = () => resolve();
  document.head.appendChild(link);
  setTimeout(resolve, 3000);
});

// Texto com *destaque* vira <em>, sem aceitar HTML vindo do arquivo.
const emphasize = (target, text) => {
  target.replaceChildren(...text.split('*').map((part, i) => {
    if (i % 2 === 0) return document.createTextNode(part);
    const em = document.createElement('em');
    em.textContent = part;
    return em;
  }));
};

const makeImg = (src, className, position) => {
  const img = document.createElement('img');
  img.className = className;
  img.alt = '';
  img.decoding = 'async';
  img.src = src;
  if (position) img.style.objectPosition = position;
  return img;
};

const makeEl = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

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
  if (slides.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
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
// ---------- Pedido: controle de quantidade em cada prato ----------
let orderConfig = null;
let cart = null;
const orderRefreshers = new Map();

const makeOrderControl = (item) => {
  const wrap = makeEl('div', 'reel-order');

  const add = makeEl('button', 'reel-add');
  add.type = 'button';
  const addText = makeEl('span', '', 'Adicionar ao pedido');
  add.innerHTML = PLUS_ICON;
  add.append(addText);
  add.addEventListener('click', () => { voarParaCarrinho(add); cart.set(item.id, 1); });

  const qty = makeEl('div', 'reel-qty');
  const minus = makeEl('button', 'qty-btn minus', '−');
  const plus = makeEl('button', 'qty-btn', '+');
  const label = makeEl('span', 'qty-label');
  minus.type = plus.type = 'button';
  minus.setAttribute('aria-label', 'Tirar um');
  plus.setAttribute('aria-label', 'Colocar mais um');
  minus.addEventListener('click', () => cart.set(item.id, cart.quantity(item.id) - 1));
  plus.addEventListener('click', () => { voarParaCarrinho(plus); cart.set(item.id, cart.quantity(item.id) + 1); });
  qty.append(minus, label, plus);

  const refresh = () => {
    const n = cart.quantity(item.id);
    const motivo = item.available === false ? 'Esgotado' : orderConfig.aberta === false ? 'Loja fechada' : '';
    add.hidden = n > 0;
    qty.hidden = n === 0;
    add.disabled = Boolean(motivo);
    addText.textContent = motivo || 'Adicionar ao pedido';
    label.textContent = `${n} no pedido · ${formatPrice(n * item.price)}`;
  };
  orderRefreshers.set(item.id, refresh);
  refresh();

  wrap.append(add, qty);
  return wrap;
};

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
  if (orderConfig) info.append(entra(makeOrderControl(item), 6));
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
const reelsHint = el('reels-hint');
const reelsDots = el('reels-dots');

let travado = false;     // enquanto a abertura da marca está na tela, o primeiro prato espera para animar
let pendente = 0;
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
  aquecerAR(index);
};

let feedItems = [];
const renderFeed = (categoryId) => {
  const items = itemsOf(categoryId);
  feedItems = items;
  orderRefreshers.clear();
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

// Ao adicionar, uma bolinha laranja voa até a sacola e a sacola "pula".
const voarParaCarrinho = (origem) => {
  const fab = document.querySelector('.reels .cart-fab');
  if (!origem || !fab || reduceMotion.matches) return;
  const a = origem.getBoundingClientRect(), b = fab.getBoundingClientRect();
  const bola = makeEl('div', 'voa');
  bola.style.left = `${a.left + a.width / 2 - 11}px`;
  bola.style.top = `${a.top + a.height / 2 - 11}px`;
  document.body.append(bola);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
  bola.animate([
    { transform: 'translate(0, 0) scale(1)', opacity: 1 },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 60}px) scale(0.85)`, opacity: 1, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) scale(0.3)`, opacity: 0.9 }
  ], { duration: 720, easing: 'cubic-bezier(.45,.05,.3,1)' }).onfinish = () => {
    bola.remove();
    fab.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.28)' }, { transform: 'scale(1)' }], { duration: 340, easing: 'ease-out' });
  };
  navigator.vibrate?.(14);
};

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

// O botão "voltar" do celular fecha o prato, depois o feed, em vez de sair do cardápio.
const pushView = (view) => history.pushState({ view }, '');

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

const resolveView = (view) => ({
  ...view,
  ...(view.src && { src: asset(view.src) }),
  ...(view.folder && { folder: asset(view.folder) })
});

// ---------- Ver na minha mesa (realidade aumentada) ----------
// Um prato ganha o botão quando tem "ar" no menu.json e um modelo .glb (o do próprio "view" ou "ar.src").
const arBox = el('ar-box');
const arBtn = el('ar-btn');
const arLabel = el('ar-label');
const arNote = el('ar-note');
let activeAR = null;
let arRequest = 0;
let highlightAR = false;

const resolveAR = (item) => {
  const src = item.ar?.src ?? (item.view?.type === 'glb' ? item.view.src : undefined);
  if (!item.ar || !src) return null;
  return {
    src: asset(src),
    iosSrc: item.ar.iosSrc ? asset(item.ar.iosSrc) : undefined,
    widthCm: item.ar.larguraCm,
    note: item.ar.nota,
    name: item.name
  };
};

// A realidade aumentada de cada prato é preparada ANTES do toque: a biblioteca baixa quando o cardápio abre
// e o prato da tela (mais o próximo) já carrega o modelo em segundo plano. Quando a pessoa toca em "Na mesa",
// a câmera abre na hora, sem tela de espera.
const arCache = new Map(); // id do prato -> { ar, promise }
const AR_EM_MEMORIA = 3;

const prepararAR = (item) => {
  const config = resolveAR(item);
  if (!config) return null;
  let entry = arCache.get(item.id);
  if (entry) { arCache.delete(item.id); arCache.set(item.id, entry); return entry; } // mais recente no fim
  entry = { ar: null, falhou: false };
  entry.promise = import('./ar.js')
    .then(({ prepareAR }) => prepareAR(config))
    .then((ar) => { entry.ar = ar; arPronto(item.id); return ar; })
    .catch((err) => { console.error(err); entry.falhou = true; arCache.delete(item.id); return null; });
  arCache.set(item.id, entry);
  while (arCache.size > AR_EM_MEMORIA) {
    const [id, velho] = arCache.entries().next().value;
    if (velho.ar && velho.ar === activeAR) break;
    arCache.delete(id);
    velho.promise.then((ar) => ar?.dispose());
  }
  return entry;
};

const aquecerAR = (index) => {
  [feedItems[index], feedItems[index + 1]].forEach((item) => { if (item) prepararAR(item); });
};

const resetAR = () => {
  arRequest += 1;
  activeAR = null;
  arBox.hidden = true;
  arBtn.disabled = true;
  arBtn.classList.remove('pulse');
};

const setupAR = async (item) => {
  resetAR();
  const config = resolveAR(item);
  if (!config) return;

  const request = arRequest;
  const sizeText = config.widthCm ? `Tamanho real: ${config.widthCm} cm. ` : '';
  const entry = prepararAR(item);
  if (!entry.ar) {
    arBox.hidden = false;
    arLabel.textContent = 'Preparando realidade aumentada…';
    arNote.textContent = sizeText.trim();
  }

  const ar = entry.ar ?? await entry.promise;
  if (request !== arRequest) return;
  if (!ar) { arBox.hidden = true; return; }

  arBox.hidden = false;
  activeAR = ar;
  if (ar.canActivate) {
    arBtn.disabled = false;
    arLabel.textContent = 'Ver na minha mesa';
    arNote.textContent = `${sizeText}${config.note ?? 'Aponte a câmera para a mesa.'}`;
    arBtn.classList.toggle('pulse', highlightAR);
  } else {
    arLabel.textContent = 'Ver na mesa: abra pelo celular';
    arNote.textContent = 'Funciona no iPhone e em celulares Android compatíveis.';
  }
};

// Cortina de transição: aparece no mesmo instante do toque, enquanto o aparelho abre a câmera e procura a mesa.
const arOverlay = el('ar-overlay');
let arOverlayTimer = null;
const mostrarArOverlay = () => {
  arOverlay.hidden = false;
  requestAnimationFrame(() => arOverlay.classList.add('on'));
  clearTimeout(arOverlayTimer);
  arOverlayTimer = setTimeout(esconderArOverlay, 7000);
};
const esconderArOverlay = () => {
  clearTimeout(arOverlayTimer);
  arOverlay.classList.remove('on');
  setTimeout(() => { if (!arOverlay.classList.contains('on')) arOverlay.hidden = true; }, 250);
};
// ao voltar da câmera (a página fica oculta enquanto ela está aberta), a cortina some
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') esconderArOverlay(); });
arOverlay.addEventListener('click', esconderArOverlay);

const abrirAR = (ar) => {
  mostrarArOverlay();
  navigator.vibrate?.(12);
  ar.activate().catch((err) => { console.error(err); esconderArOverlay(); });
};

// o botão "Na mesa" do feed: com o modelo pronto, um toque abre a câmera; senão mostra "preparando" e espera o próximo toque
const abrirNaMesa = async (item, botao) => {
  const entry = prepararAR(item);
  if (entry.ar?.canActivate) { abrirAR(entry.ar); return; }
  if (entry.ar) { openDish(item, { highlightAR: true }); return; } // computador: a tela do prato explica "abra pelo celular"
  botao.classList.add('preparando');
  const ar = await entry.promise;
  botao.classList.remove('preparando');
  if (!ar) { openDish(item, { highlightAR: true }); return; }
  if (!ar.canActivate) { openDish(item, { highlightAR: true }); return; }
  botao.classList.add('pronto');
  setTimeout(() => botao.classList.remove('pronto'), 4000);
};
function arPronto(id) {
  document.querySelectorAll(`[data-ar-item="${CSS.escape(id)}"]`).forEach((b) => b.classList.remove('preparando'));
}

arBtn.addEventListener('click', () => { if (activeAR) abrirAR(activeAR); });

const openDish = async (item, { highlightAR: focusAR = false } = {}) => {
  highlightAR = focusAR;
  el('sheet-title').textContent = item.name;
  el('sheet-price').textContent = brl.format(item.price);
  el('sheet-desc').textContent = item.description;
  el('sheet-badge').textContent = BADGES[item.view.type] ?? BADGES.demo;
  loading.hidden = false;
  errorEl.hidden = true;
  hint.classList.remove('fade');
  sheet.hidden = false;
  pushView('dish');
  setupAR(item);

  try {
    const needsWebGL = ['glb', 'demo'].includes(item.view.type);
    if (needsWebGL && !hasWebGL()) {
      throw new Error('Este navegador não tem WebGL ativado (necessário para o 3D).');
    }
    hint.textContent = HINTS[item.view.type] ?? HINTS.demo;
    // Só carrega o Three.js quando alguém abre um prato: o cardápio abre rápido no celular.
    const { DishViewer, SpinViewer, PhotoViewer } = await import('./viewer.js');
    if (sheet.hidden) return;
    const Viewer = { spin: SpinViewer, photo: PhotoViewer }[item.view.type] ?? DishViewer;
    activeViewer = new Viewer(stage);
    await activeViewer.show(resolveView(item.view));
    loading.hidden = true;
    setTimeout(() => hint.classList.add('fade'), 4000);
  } catch (err) {
    console.error(err);
    loading.hidden = true;
    errorEl.hidden = false;
    errorEl.textContent = `Não foi possível carregar este prato em 3D.\n\n${err.message}`;
    errorEl.style.whiteSpace = 'pre-line';
  }
};

const hideDish = () => {
  sheet.hidden = true;
  activeViewer?.dispose();
  activeViewer = null;
  resetAR();
};

// ---------- Pedido: tela do carrinho ----------
// Dois jeitos de finalizar: pelo servidor Primavista (pedido gravado, Pix, acompanhamento) ou, nos restaurantes
// sem servidor, montando a mensagem e abrindo o WhatsApp.
const cartEl = el('cart');
const cartLines = el('cart-lines');
const cartForm = el('cart-form');
const cartSend = el('cart-send');
const cartError = el('cart-error');
let orderMode = 'mesa';
let lastOrderUrl = '';
const usaServidor = () => Boolean(orderConfig?.api);

const bairroAtual = () => (orderConfig.bairros ?? []).find((b) => b.nome === cartForm.elements.bairro.value);
const deliveryFee = () => {
  if (orderMode !== 'delivery') return 0;
  return usaServidor() ? (bairroAtual()?.taxa ?? 0) : (orderConfig.taxaEntrega ?? 0);
};

const renderCartLines = () => {
  const lines = cart.lines();
  const empty = lines.length === 0;
  el('cart-empty').hidden = !empty;
  cartForm.hidden = empty;
  el('cart-foot').hidden = empty;

  cartLines.replaceChildren(...lines.map(({ item, qty }) => {
    const li = makeEl('li', 'cart-line');
    if (item.photo) li.append(makeImg(asset(item.photo), '', item.photoPosition));

    const info = makeEl('div', 'cart-line-info');
    info.append(makeEl('div', 'cart-line-name', item.name), makeEl('div', 'cart-line-price', formatPrice(item.price * qty)));

    const controls = makeEl('div', 'cart-line-qty');
    const minus = makeEl('button', 'qty-btn minus', '−');
    const plus = makeEl('button', 'qty-btn', '+');
    minus.type = plus.type = 'button';
    minus.setAttribute('aria-label', `Tirar um ${item.name}`);
    plus.setAttribute('aria-label', `Colocar mais um ${item.name}`);
    minus.addEventListener('click', () => cart.set(item.id, qty - 1));
    plus.addEventListener('click', () => cart.set(item.id, qty + 1));
    controls.append(minus, makeEl('span', 'qty-label', String(qty)), plus);

    li.append(info, controls);
    return li;
  }));

  const fee = deliveryFee();
  const total = cart.subtotal() + fee;
  el('total-subtotal').textContent = formatPrice(cart.subtotal());
  el('total-fee').textContent = formatPrice(fee);
  el('total-fee-row').hidden = fee === 0;
  el('total-grand').textContent = formatPrice(total);
  if (usaServidor() && !empty) cartSend.textContent = `Finalizar pedido · ${formatPrice(total)}`;
  cartSend.disabled = usaServidor() && orderConfig.aberta === false;
};

const payOptions = () => {
  const pg = orderConfig.pagamentos ?? {};
  const lista = [];
  if (pg.pix) lista.push(['pix', 'Pix', 'Pague agora e a cozinha começa na hora']);
  if (orderMode !== 'delivery' && pg.balcao) lista.push(['balcao', orderMode === 'mesa' ? 'Pagar na mesa' : 'Pagar no balcão', 'Cartão, dinheiro ou Pix com a equipe']);
  if (orderMode === 'delivery' && pg.entrega?.length) lista.push(['entrega', 'Pagar na entrega', 'Cartão ou dinheiro com o entregador']);
  return lista;
};

const renderPayOptions = () => {
  const atual = cartForm.querySelector('input[name="pgto"]:checked')?.value;
  const lista = payOptions();
  const escolhido = lista.some(([v]) => v === atual) ? atual : lista[0]?.[0];
  el('pay-options').replaceChildren(...lista.map(([valor, titulo, apoio]) => {
    const label = makeEl('label', 'pay-option');
    const radio = document.createElement('input');
    radio.type = 'radio'; radio.name = 'pgto'; radio.value = valor; radio.checked = valor === escolhido;
    radio.addEventListener('change', () => { el('field-forma').hidden = valor !== 'entrega'; });
    const texto = makeEl('span');
    texto.append(makeEl('strong', '', titulo), makeEl('small', '', apoio));
    label.append(radio, texto);
    return label;
  }));
  el('field-forma').hidden = escolhido !== 'entrega';
};

const applyMode = (mode) => {
  orderMode = mode;
  [...el('cart-modes').children].forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
  el('field-table').hidden = mode !== 'mesa';
  el('field-address').hidden = mode !== 'delivery';
  el('field-bairro').hidden = !usaServidor() || mode !== 'delivery';
  el('field-phone').hidden = !usaServidor();
  el('field-payment').hidden = usaServidor() || mode !== 'delivery';
  el('field-pay').hidden = !usaServidor();
  el('cart-closed').hidden = !(usaServidor() && orderConfig.aberta === false);
  if (usaServidor()) renderPayOptions();
  cartError.hidden = true;
  renderCartLines();
};

const showCartForm = () => {
  el('cart-done').hidden = true;
  cartForm.hidden = cart.count() === 0;
  el('cart-foot').hidden = cart.count() === 0;
  el('cart-lines').hidden = false;
};

const refreshCart = () => {
  document.querySelectorAll('[data-cart]').forEach((fab) => {
    const count = cart.count();
    fab.classList.toggle('has-items', count > 0);
    const badge = fab.querySelector('.badge');
    badge.hidden = count === 0;
    badge.textContent = String(count);
  });
  orderRefreshers.forEach((refresh) => refresh());
  if (!cartEl.hidden && el('cart-done').hidden) renderCartLines();
};

const openCart = () => {
  showCartForm();
  applyMode(orderMode);
  cartEl.hidden = false;
  pushView('cart');
};

const hideCart = () => { cartEl.hidden = true; };

const showCartError = (message) => { cartError.textContent = message; cartError.hidden = false; };

const markInvalid = (name, message) => {
  const control = cartForm.elements[name];
  const field = (control?.closest?.('.field')) ?? cartForm.querySelector(`#field-${name}`);
  field?.classList.add('invalid');
  (control?.focus ?? (() => {})).call(control);
  showCartError(message);
};

const clearErrors = () => {
  cartForm.querySelectorAll('.invalid').forEach((f) => f.classList.remove('invalid'));
  cartError.hidden = true;
};

// --- finalizar pelo servidor Primavista ---
const sendOrderApi = async () => {
  clearErrors();
  const data = Object.fromEntries(new FormData(cartForm));
  if (orderMode === 'mesa' && !data.mesa.trim()) return markInvalid('mesa', 'Informe o número da mesa.');
  if (!data.nome.trim()) return markInvalid('nome', 'Informe o seu nome.');
  if (orderMode !== 'mesa' && data.telefone.replace(/\D/g, '').length < 10) return markInvalid('telefone', 'Informe o WhatsApp com DDD.');
  if (orderMode === 'delivery' && data.endereco.trim().length < 8) return markInvalid('endereco', 'Informe o endereço de entrega.');
  if (!data.pgto) return showCartError('Escolha como vai pagar.');

  const corpo = {
    modo: orderMode, mesa: data.mesa, nome: data.nome, telefone: data.telefone, endereco: data.endereco, bairro: data.bairro,
    pagamento: data.pgto, formaEntrega: data.formaEntrega, obs: data.obs, website: data.website,
    itens: cart.lines().map(({ item, qty }) => ({ id: item.id, qtd: qty }))
  };
  const rotulo = cartSend.textContent;
  cartSend.disabled = true;
  cartSend.textContent = 'Enviando…';
  try {
    const resposta = await fetch(`/api/r/${slug}/pedidos`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok) {
      if (dados.campo && cartForm.elements[dados.campo]) markInvalid(dados.campo, dados.erro);
      else showCartError(dados.erro ?? 'Não foi possível enviar o pedido. Tente de novo.');
      return;
    }
    cart.clear();
    location.href = `/pedido/?t=${encodeURIComponent(dados.token)}`;
  } catch {
    showCartError('Sem conexão com a loja. Confira a internet e tente de novo.');
  } finally {
    cartSend.disabled = false;
    cartSend.textContent = rotulo;
  }
};

// --- finalizar pelo WhatsApp (restaurantes sem servidor) ---
const sendOrder = () => {
  clearErrors();
  const data = Object.fromEntries(new FormData(cartForm));
  if (orderMode === 'mesa' && !data.mesa.trim()) return markInvalid('mesa', 'Informe o número da mesa.');
  if (!data.nome.trim()) return markInvalid('nome', 'Informe o seu nome.');
  if (orderMode === 'delivery' && data.endereco.trim().length < 8) return markInvalid('endereco', 'Informe o endereço de entrega.');

  const fee = deliveryFee();
  const code = orderCode();
  const text = buildMessage({
    restaurant: menu.restaurant.name, code, mode: orderMode, table: data.mesa, name: data.nome, address: data.endereco,
    payment: data.pagamento, note: data.obs, lines: cart.lines(), fee, total: cart.subtotal() + fee
  });

  lastOrderUrl = whatsappLink(orderConfig.whatsapp, text);
  el('cart-done-title').textContent = `Pedido #${code} montado`;
  el('cart-done-link').href = lastOrderUrl;
  cartForm.hidden = true;
  el('cart-foot').hidden = true;
  el('cart-lines').hidden = true;
  el('cart-done').hidden = false;
  window.open(lastOrderUrl, '_blank');
};

const setupOrder = () => {
  orderConfig = menu.restaurant.pedido ?? null;
  if (!orderConfig) return;

  cart = createCart(slug, menu.items);
  reels.classList.add('has-order');

  const modes = (orderConfig.modos ?? Object.keys(MODES)).filter((m) => MODES[m]);
  const table = new URLSearchParams(location.search).get('mesa');
  const validTable = table && /^[\w-]{1,6}$/.test(table) ? table : '';
  orderMode = validTable && modes.includes('mesa') ? 'mesa' : modes[0] ?? 'retirada';
  if (validTable) cartForm.elements.mesa.value = validTable;

  el('cart-modes').replaceChildren(...modes.map((mode) => {
    const b = makeEl('button', 'cart-mode', MODES[mode]);
    b.type = 'button';
    b.dataset.mode = mode;
    b.setAttribute('role', 'radio');
    b.addEventListener('click', () => applyMode(mode));
    return b;
  }));

  if (usaServidor()) {
    cartForm.elements.bairro.replaceChildren(...(orderConfig.bairros ?? []).map((b) => new Option(`${b.nome} · ${formatPrice(b.taxa)}`, b.nome)));
    cartForm.elements.bairro.addEventListener('change', renderCartLines);
    cartForm.elements.formaEntrega.replaceChildren(...(orderConfig.pagamentos?.entrega ?? []).map((f) => new Option(f, f)));
    cartSend.textContent = 'Finalizar pedido';
  } else {
    const payments = orderConfig.pagamentos ?? ['Pix', 'Cartão na entrega', 'Dinheiro'];
    cartForm.elements.pagamento.replaceChildren(...payments.map((p) => new Option(p, p)));
  }

  document.querySelectorAll('[data-cart]').forEach((fab) => {
    fab.hidden = false;
    fab.innerHTML = `${CART_ICON}<span class="badge" hidden></span>`;
    fab.addEventListener('click', openCart);
  });

  cart.onChange(refreshCart);
  cartSend.addEventListener('click', () => (usaServidor() ? sendOrderApi() : sendOrder()));
  el('cart-reset').addEventListener('click', () => { cart.clear(); goBackFrom('cart', hideCart); });
  el('cart-close').addEventListener('click', () => goBackFrom('cart', hideCart));
  cartEl.addEventListener('click', (e) => { if (e.target === cartEl) goBackFrom('cart', hideCart); });
  refreshCart();
};

const goBackFrom = (view, hide) => {
  if (history.state?.view === view) history.back();
  else hide();
};

window.addEventListener('popstate', () => {
  const view = history.state?.view;
  if (!sheet.hidden && view !== 'dish') hideDish();
  if (!cartEl.hidden && view !== 'cart') hideCart();
  if (!reels.hidden && !['reels', 'dish', 'cart'].includes(view)) hideReels();
});

el('close').addEventListener('click', () => goBackFrom('dish', hideDish));
el('reels-back').addEventListener('click', () => goBackFrom('reels', hideReels));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!cartEl.hidden) goBackFrom('cart', hideCart);
  else if (!sheet.hidden) goBackFrom('dish', hideDish);
  else if (!reels.hidden) goBackFrom('reels', hideReels);
});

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

const init = async () => {
  // ao recarregar a página o navegador guarda o estado antigo; o cardápio sempre começa na tela inicial
  history.replaceState(null, '');
  const [res] = await Promise.all([fetch(`${base}menu.json`), loadTheme()]);
  if (!res.ok) throw new Error(`Restaurante "${slug}" não encontrado.`);
  menu = await res.json();
  emojiByCategory = Object.fromEntries(menu.categories.map((c) => [c.id, c.emoji]));

  setupOrder();
  // com AR configurada, a biblioteca baixa em segundo plano assim que o cardápio abre
  if (menu.items.some((i) => resolveAR(i))) {
    (window.requestIdleCallback ?? ((fn) => setTimeout(fn, 600)))(() => import('./ar.js').then((m) => m.preloadLibrary()));
  }
  renderBrand();
  renderWelcomeBackground();
  renderCategories();
  renderReelsCategories();

  // Link direto para um item, por exemplo: ?r=casa-do-sabor#prato=pizza-calabresa
  const linkedId = new URLSearchParams(location.hash.slice(1)).get('prato');
  const linked = menu.items.find((i) => i.id === linkedId && i.view);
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

init().catch((err) => {
  console.error(err);
  el('cat-grid').textContent = err.message || 'Não foi possível carregar o cardápio.';
});
