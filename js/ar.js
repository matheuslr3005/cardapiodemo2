// "Ver na minha mesa": projeta o prato na câmera do celular, em tamanho real.
// Usa o <model-viewer> do Google, que abre o modo de realidade aumentada do aparelho:
// WebXR / Scene Viewer no Android e AR Quick Look no iPhone.
// A biblioteca só é baixada quando o prato tem AR configurado.

const MODEL_VIEWER_URL = 'https://cdn.jsdelivr.net/npm/@google/model-viewer@3.5.0/dist/model-viewer.min.js';
const LOAD_TIMEOUT_MS = 20000;

let libraryLoading;
const loadLibrary = () => {
  libraryLoading ??= import(MODEL_VIEWER_URL).catch((err) => {
    libraryLoading = undefined;
    throw err;
  });
  return libraryLoading;
};

// baixa a biblioteca antes de alguém pedir, para o toque em "Na mesa" não esperar por ela
export const preloadLibrary = () => loadLibrary().then(() => true, () => false);

const waitForModel = (viewer) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('O modelo 3D demorou demais para carregar.')), LOAD_TIMEOUT_MS);
  viewer.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
  viewer.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Não foi possível carregar o modelo 3D.')); }, { once: true });
});

// Ajusta o modelo para a largura real do prato (a maior medida na horizontal), em centímetros.
// Assim não importa em que unidade o arquivo .glb foi criado.
const fitToRealSize = (viewer, widthCm) => {
  if (!widthCm) return;
  const { x, z } = viewer.getDimensions();
  const largest = Math.max(x, z);
  if (!largest) return;
  const factor = (widthCm / 100) / largest;
  viewer.scale = `${factor} ${factor} ${factor}`;
};

/**
 * Prepara a realidade aumentada de um prato.
 * @param {{ src: string, iosSrc?: string, widthCm?: number, name: string }} config
 * @returns {Promise<{ canActivate: boolean, activate: () => Promise<void>, dispose: () => void }>}
 */
export const prepareAR = async ({ src, iosSrc, widthCm, name }) => {
  await loadLibrary();

  const viewer = document.createElement('model-viewer');
  viewer.setAttribute('src', src);
  viewer.setAttribute('alt', name);
  viewer.setAttribute('loading', 'eager');
  viewer.setAttribute('ar', '');
  viewer.setAttribute('ar-modes', 'webxr scene-viewer quick-look');
  viewer.setAttribute('ar-placement', 'floor');
  viewer.setAttribute('ar-scale', 'fixed');
  if (iosSrc) viewer.setAttribute('ios-src', iosSrc);
  viewer.setAttribute('aria-hidden', 'true');
  // fica na página, mas invisível: só serve para abrir a câmera
  viewer.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0;pointer-events:none;z-index:-1';

  const dispose = () => viewer.remove();
  try {
    document.body.append(viewer);
    await waitForModel(viewer);
    fitToRealSize(viewer, widthCm);
  } catch (err) {
    dispose();
    throw err;
  }

  return {
    canActivate: Boolean(viewer.canActivateAR),
    activate: () => viewer.activateAR(),
    dispose
  };
};
