// O botão "voltar" do celular fecha a camada de cima (carrinho, prato…) em vez de sair do cardápio.
// Cada camada se registra com a sua "view" no histórico; a casca (layout) é a camada de base.
const layers = [];

export const pushView = (view) => history.pushState({ view }, '');

export const goBackFrom = (view, hide) => {
  if (history.state?.view === view) history.back();
  else hide();
};

// { view, z, isOpen(), close(), staysFor?: [views em que continua aberta] } — z maior fica por cima
export const registerLayer = (layer) => { layers.push(layer); };

window.addEventListener('popstate', () => {
  const view = history.state?.view;
  for (const layer of layers) {
    if (layer.isOpen() && !(layer.staysFor ?? [layer.view]).includes(view)) layer.close();
  }
});

// Esc fecha só a camada de cima
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const aberta = layers.filter((l) => l.isOpen()).sort((a, b) => b.z - a.z)[0];
  if (aberta) goBackFrom(aberta.view, aberta.close);
});
