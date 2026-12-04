// Ponto de entrada: carrega o cardápio do restaurante (?r=slug) e monta a casca (layout) escolhida em
// restaurant.layout do menu.json: "reels" (padrão: feed vertical com vídeo) ou "carta" (cardápio editorial premium).
// Tudo que não depende do layout (prato em 3D, realidade aumentada, sacola, pedido, histórico) fica em ./core/.
import { base, el, loadStyle, loadTheme, state } from './core/base.js';
import { precarregarBiblioteca } from './core/ar-ui.js';
import './core/dish.js';
import { setupOrder } from './core/order.js';

const LAYOUTS = {
  reels: () => import('./layouts/reels.js'),
  carta: async () => {
    await loadStyle('css/carta.css');
    return import('./layouts/carta.js');
  }
};

const init = async () => {
  // ao recarregar a página o navegador guarda o estado antigo; o cardápio sempre começa na tela inicial
  history.replaceState(null, '');
  const [res] = await Promise.all([fetch(`${base}menu.json`), loadTheme()]);
  if (!res.ok) throw new Error('Restaurante não encontrado.');
  const menu = state.menu = await res.json();

  const layout = LAYOUTS[menu.restaurant.layout] ? menu.restaurant.layout : 'reels';
  const { mount } = await LAYOUTS[layout]();
  document.documentElement.dataset.layout = layout;

  setupOrder(menu);
  precarregarBiblioteca(menu);

  // Link direto para um item, por exemplo: ?r=casa-do-sabor#prato=pizza-calabresa
  const linkedId = new URLSearchParams(location.hash.slice(1)).get('prato');
  const linked = menu.items.find((i) => i.id === linkedId && i.view);
  mount({ menu, linked });
  document.body.classList.remove('carregando');
};

init().catch((err) => {
  console.error(err);
  document.body.classList.remove('carregando');
  const alvo = el('cat-grid') ?? document.body;
  alvo.textContent = err.message || 'Não foi possível carregar o cardápio.';
});
