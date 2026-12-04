// Peças básicas que toda casca (layout) usa: endereço do restaurante, utilitários de DOM, ícones, tema.
export const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const el = (id) => document.getElementById(id);
export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

export const CUBE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 20 7v10l-8 4.5L4 17V7l8-4.5ZM4 7l8 4.5L20 7M12 11.5v10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
export const AR_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V5.5A1.5 1.5 0 0 1 5.500 4H8M16 4h2.500A1.500 1.500 0 0 1 20 5.500V8M20 16v2.500a1.500 1.500 0 0 1-1.500 1.500H16M8 20H5.500A1.500 1.500 0 0 1 4 18.500V16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 8.200 15.500 10.200v3.600L12 15.800 8.500 13.800v-3.600L12 8.200Zm-3.500 2 3.500 2 3.500-2M12 12.200v3.600" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
export const PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.500v13l11-6.500-11-6.500Z" fill="currentColor"/></svg>';
export const CART_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8h12l-1 12H7L6 8Zm3 0V7a3 3 0 0 1 6 0v1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>';
export const PLUS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';

const DEFAULT_SLUG = 'casa-do-sabor';

// Qual restaurante abrir: ?r=nome na URL, senão o padrão definido no index.html.
const resolveSlug = () => {
  const fromUrl = new URLSearchParams(location.search).get('r');
  const fromPage = document.querySelector('meta[name="restaurante-padrao"]')?.content;
  const slug = fromUrl || fromPage || DEFAULT_SLUG;
  return /^[a-z0-9-]+$/.test(slug) ? slug : DEFAULT_SLUG;
};

export const slug = resolveSlug();
export const base = `restaurantes/${slug}/`;
export const asset = (path) => (path ? base + path : path);

// o cardápio carregado (menu.json), preenchido uma vez pelo app.js
export const state = { menu: null };

export const hasWebGL = () => {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
};

export const loadStyle = (href) => new Promise((resolve) => {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.onload = link.onerror = () => resolve();
  document.head.appendChild(link);
  setTimeout(resolve, 3000);
});

export const loadTheme = () => loadStyle(asset('tema.css'));

// Texto com *destaque* vira <em>, sem aceitar HTML vindo do arquivo.
export const emphasize = (target, text) => {
  target.replaceChildren(...text.split('*').map((part, i) => {
    if (i % 2 === 0) return document.createTextNode(part);
    const em = document.createElement('em');
    em.textContent = part;
    return em;
  }));
};

export const makeImg = (src, className, position) => {
  const img = document.createElement('img');
  img.className = className;
  img.alt = '';
  img.decoding = 'async';
  img.src = src;
  if (position) img.style.objectPosition = position;
  return img;
};

export const makeEl = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
