// Tela do prato (folha com 3D, fotos 360° e realidade aumentada). Igual em todas as cascas;
// a casca pode acrescentar conteúdo próprio (ex.: controle de pedido) com `dishHooks.decorate`.
import { brl, el, hasWebGL, asset } from './base.js';
import { goBackFrom, pushView, registerLayer } from './nav.js';
import { abrirAR, prepararAR, resetAR, setupAR } from './ar-ui.js';

const sheet = el('sheet');
const stage = el('stage');
const loading = el('loading');
const errorEl = el('error');
const hint = el('hint');
let activeViewer = null;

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

// ganchos para a casca: decorate(item) roda ao abrir o prato; onHide() ao fechar
export const dishHooks = { decorate: null, onHide: null };

const resolveView = (view) => ({
  ...view,
  ...(view.src && { src: asset(view.src) }),
  ...(view.folder && { folder: asset(view.folder) })
});

export const openDish = async (item, { highlightAR = false } = {}) => {
  el('sheet-title').textContent = item.name;
  el('sheet-price').textContent = brl.format(item.price);
  el('sheet-desc').textContent = item.description;
  el('sheet-badge').textContent = BADGES[item.view.type] ?? BADGES.demo;
  el('sheet-extra').replaceChildren();
  dishHooks.decorate?.(item);
  loading.hidden = false;
  errorEl.hidden = true;
  hint.classList.remove('fade');
  sheet.hidden = false;
  pushView('dish');
  setupAR(item, { highlight: highlightAR });

  try {
    const needsWebGL = ['glb', 'demo'].includes(item.view.type);
    if (needsWebGL && !hasWebGL()) {
      throw new Error('Este navegador não tem WebGL ativado (necessário para o 3D).');
    }
    hint.textContent = HINTS[item.view.type] ?? HINTS.demo;
    // Só carrega o Three.js quando alguém abre um prato: o cardápio abre rápido no celular.
    const { DishViewer, SpinViewer, PhotoViewer } = await import('../viewer.js');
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

export const hideDish = () => {
  sheet.hidden = true;
  activeViewer?.dispose();
  activeViewer = null;
  resetAR();
  dishHooks.onHide?.();
};

// o botão "Na mesa" da lista: com o modelo pronto, um toque abre a câmera; senão mostra "preparando" e espera o próximo toque
export const abrirNaMesa = async (item, botao) => {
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

registerLayer({ view: 'dish', z: 2, isOpen: () => !sheet.hidden, close: hideDish });
el('close').addEventListener('click', () => goBackFrom('dish', hideDish));
