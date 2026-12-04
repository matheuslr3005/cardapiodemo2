// Pedido: sacola, dados do cliente e envio. Igual em todas as cascas; cada casca só desenha o botão de adicionar
// (usando `order.cart` e `onItemChange`) e o botão da sacola (`bindCartFab`).
// Dois jeitos de finalizar: pelo servidor Primavista (pedido gravado, Pix, acompanhamento) ou, nos restaurantes
// sem servidor, montando a mensagem e abrindo o WhatsApp.
import { MODES, buildMessage, createCart, formatPrice, orderCode, whatsappLink } from '../pedido.js';
import { CART_ICON, asset, el, makeEl, makeImg, reduceMotion, slug, state } from './base.js';
import { goBackFrom, pushView, registerLayer } from './nav.js';

export const order = { config: null, cart: null };

const cartEl = el('cart');
const cartLines = el('cart-lines');
const cartForm = el('cart-form');
const cartSend = el('cart-send');
const cartError = el('cart-error');
let orderMode = 'mesa';
let lastOrderUrl = '';
const usaServidor = () => Boolean(order.config?.api);

// quem desenha controles de quantidade registra aqui como se atualizar quando o pedido muda
const refreshers = new Map();
export const onItemChange = (itemId, refresh) => { refreshers.set(itemId, refresh); refresh(); };
export const clearItemControls = () => refreshers.clear();

const bairroAtual = () => (order.config.bairros ?? []).find((b) => b.nome === cartForm.elements.bairro.value);
const deliveryFee = () => {
  if (orderMode !== 'delivery') return 0;
  return usaServidor() ? (bairroAtual()?.taxa ?? 0) : (order.config.taxaEntrega ?? 0);
};

const renderCartLines = () => {
  const { cart } = order;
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
  cartSend.disabled = usaServidor() && order.config.aberta === false;
};

const payOptions = () => {
  const pg = order.config.pagamentos ?? {};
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
  el('cart-closed').hidden = !(usaServidor() && order.config.aberta === false);
  if (usaServidor()) renderPayOptions();
  cartError.hidden = true;
  renderCartLines();
};

const showCartForm = () => {
  el('cart-done').hidden = true;
  cartForm.hidden = order.cart.count() === 0;
  el('cart-foot').hidden = order.cart.count() === 0;
  el('cart-lines').hidden = false;
};

const refreshCart = () => {
  const { cart } = order;
  document.querySelectorAll('[data-cart]').forEach((fab) => {
    const count = cart.count();
    fab.classList.toggle('has-items', count > 0);
    const badge = fab.querySelector('.badge');
    if (!badge) return;
    badge.hidden = count === 0;
    badge.textContent = String(count);
  });
  refreshers.forEach((refresh) => refresh());
  if (!cartEl.hidden && el('cart-done').hidden) renderCartLines();
};

export const openCart = () => {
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
  const { cart } = order;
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
    location.href = `/pedido/?t=${encodeURIComponent(dados.token)}&r=${slug}`;
  } catch {
    showCartError('Sem conexão com a loja. Confira a internet e tente de novo.');
  } finally {
    cartSend.disabled = false;
    cartSend.textContent = rotulo;
  }
};

// --- finalizar pelo WhatsApp (restaurantes sem servidor) ---
const sendOrder = () => {
  const { cart } = order;
  clearErrors();
  const data = Object.fromEntries(new FormData(cartForm));
  if (orderMode === 'mesa' && !data.mesa.trim()) return markInvalid('mesa', 'Informe o número da mesa.');
  if (!data.nome.trim()) return markInvalid('nome', 'Informe o seu nome.');
  if (orderMode === 'delivery' && data.endereco.trim().length < 8) return markInvalid('endereco', 'Informe o endereço de entrega.');

  const fee = deliveryFee();
  const code = orderCode();
  const text = buildMessage({
    restaurant: state.menu.restaurant.name, code, mode: orderMode, table: data.mesa, name: data.nome, address: data.endereco,
    payment: data.pagamento, note: data.obs, lines: cart.lines(), fee, total: cart.subtotal() + fee
  });

  lastOrderUrl = whatsappLink(order.config.whatsapp, text);
  el('cart-done-title').textContent = `Pedido #${code} montado`;
  el('cart-done-link').href = lastOrderUrl;
  cartForm.hidden = true;
  el('cart-foot').hidden = true;
  el('cart-lines').hidden = true;
  el('cart-done').hidden = false;
  window.open(lastOrderUrl, '_blank');
};

// o botão da sacola de cada casca: mostra o ícone, o contador e abre o pedido
export const bindCartFab = (fab) => {
  fab.hidden = false;
  fab.dataset.cart = '';
  fab.innerHTML = `${CART_ICON}<span class="badge" hidden></span>`;
  fab.addEventListener('click', openCart);
  refreshCart();
};

export const setupOrder = (menu) => {
  order.config = menu.restaurant.pedido ?? null;
  if (!order.config) return false;

  const cart = order.cart = createCart(slug, menu.items);

  const modes = (order.config.modos ?? Object.keys(MODES)).filter((m) => MODES[m]);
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
    cartForm.elements.bairro.replaceChildren(...(order.config.bairros ?? []).map((b) => new Option(`${b.nome} · ${formatPrice(b.taxa)}`, b.nome)));
    cartForm.elements.bairro.addEventListener('change', renderCartLines);
    cartForm.elements.formaEntrega.replaceChildren(...(order.config.pagamentos?.entrega ?? []).map((f) => new Option(f, f)));
    cartSend.textContent = 'Finalizar pedido';
  } else {
    const payments = order.config.pagamentos ?? ['Pix', 'Cartão na entrega', 'Dinheiro'];
    cartForm.elements.pagamento.replaceChildren(...payments.map((p) => new Option(p, p)));
  }

  cart.onChange(refreshCart);
  cartSend.addEventListener('click', () => (usaServidor() ? sendOrderApi() : sendOrder()));
  el('cart-reset').addEventListener('click', () => { cart.clear(); goBackFrom('cart', hideCart); });
  el('cart-close').addEventListener('click', () => goBackFrom('cart', hideCart));
  cartEl.addEventListener('click', (e) => { if (e.target === cartEl) goBackFrom('cart', hideCart); });
  registerLayer({ view: 'cart', z: 3, isOpen: () => !cartEl.hidden, close: hideCart });
  refreshCart();
  return true;
};

// Ao adicionar, uma bolinha voa até a sacola e a sacola "pula".
export const voarParaCarrinho = (origem, fab, { classe = 'voa' } = {}) => {
  if (!origem || !fab || reduceMotion.matches) return;
  const a = origem.getBoundingClientRect(), b = fab.getBoundingClientRect();
  const bola = makeEl('div', classe);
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
