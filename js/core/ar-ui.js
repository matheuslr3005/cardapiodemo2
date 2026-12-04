// Ver na minha mesa (realidade aumentada): preparação antecipada do modelo, cortina de transição e botão da tela do prato.
// Um prato ganha o botão quando tem "ar" no menu.json e um modelo .glb (o do próprio "view" ou "ar.src").
import { asset, el } from './base.js';

const arBox = el('ar-box');
const arBtn = el('ar-btn');
const arLabel = el('ar-label');
const arNote = el('ar-note');
let activeAR = null;
let arRequest = 0;
let highlightAR = false;

export const resolveAR = (item) => {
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

export const prepararAR = (item) => {
  const config = resolveAR(item);
  if (!config) return null;
  let entry = arCache.get(item.id);
  if (entry) { arCache.delete(item.id); arCache.set(item.id, entry); return entry; } // mais recente no fim
  entry = { ar: null, falhou: false };
  entry.promise = import('../ar.js')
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

// prepara o prato que está na tela e o seguinte
export const aquecerAR = (items, index) => {
  [items[index], items[index + 1]].forEach((item) => { if (item) prepararAR(item); });
};

// com AR configurada, a biblioteca baixa em segundo plano assim que o cardápio abre
export const precarregarBiblioteca = (menu) => {
  if (!menu.items.some((i) => resolveAR(i))) return;
  (window.requestIdleCallback ?? ((fn) => setTimeout(fn, 600)))(() => import('../ar.js').then((m) => m.preloadLibrary()));
};

export const resetAR = () => {
  arRequest += 1;
  activeAR = null;
  arBox.hidden = true;
  arBtn.disabled = true;
  arBtn.classList.remove('pulse');
};

export const setupAR = async (item, { highlight = false } = {}) => {
  highlightAR = highlight;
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

export const abrirAR = (ar) => {
  mostrarArOverlay();
  navigator.vibrate?.(12);
  ar.activate().catch((err) => { console.error(err); esconderArOverlay(); });
};

// avisa os botões "Na mesa" da lista que o modelo ficou pronto
function arPronto(id) {
  document.querySelectorAll(`[data-ar-item="${CSS.escape(id)}"]`).forEach((b) => b.classList.remove('preparando'));
}

arBtn.addEventListener('click', () => { if (activeAR) abrirAR(activeAR); });
