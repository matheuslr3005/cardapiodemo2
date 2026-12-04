// Pedido pelo cardápio: carrinho (guardado no próprio celular) e a mensagem pronta para o WhatsApp.
// Só aparece nos restaurantes com "pedido" configurado em restaurant, no menu.json.

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const formatPrice = (value) => brl.format(value);

export const MODES = {
  mesa: 'Na mesa',
  retirada: 'Retirada',
  delivery: 'Delivery'
};

const storageKey = (slug) => `cardapio3d:${slug}:carrinho`;

const readStored = (slug) => {
  try {
    return JSON.parse(localStorage.getItem(storageKey(slug)) ?? '{}');
  } catch {
    return {};
  }
};

const writeStored = (slug, quantities) => {
  try {
    localStorage.setItem(storageKey(slug), JSON.stringify(quantities));
  } catch {
    // modo privado ou armazenamento bloqueado: o carrinho vale só nesta visita
  }
};

/**
 * Carrinho de um restaurante. Guarda só id e quantidade; nome e preço vêm sempre do menu.json.
 * @param {string} slug
 * @param {{ id: string, price: number }[]} items
 */
export const createCart = (slug, items) => {
  const byId = new Map(items.map((item) => [item.id, item]));
  const quantities = Object.fromEntries(
    Object.entries(readStored(slug)).filter(([id, qty]) => byId.has(id) && Number.isInteger(qty) && qty > 0)
  );
  const listeners = new Set();

  const changed = () => {
    writeStored(slug, quantities);
    listeners.forEach((listener) => listener());
  };

  return {
    quantity: (id) => quantities[id] ?? 0,
    set(id, qty) {
      if (!byId.has(id)) return;
      const next = Math.max(0, Math.min(99, qty));
      if (next === 0) delete quantities[id];
      else quantities[id] = next;
      changed();
    },
    clear() {
      Object.keys(quantities).forEach((id) => delete quantities[id]);
      changed();
    },
    lines: () => Object.entries(quantities).map(([id, qty]) => ({ item: byId.get(id), qty })),
    count: () => Object.values(quantities).reduce((sum, qty) => sum + qty, 0),
    subtotal: () => Object.entries(quantities).reduce((sum, [id, qty]) => sum + byId.get(id).price * qty, 0),
    onChange(listener) { listeners.add(listener); }
  };
};

// Código curto para o restaurante achar o pedido na conversa (sem letras que se confundem com números).
export const orderCode = () => {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
};

const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

/**
 * Texto do pedido no formato do WhatsApp (*negrito*).
 * @param {{ restaurant: string, code: string, mode: keyof typeof MODES, table?: string, name: string,
 *   address?: string, payment?: string, note?: string, lines: { item: { name: string, price: number }, qty: number }[],
 *   fee: number, total: number }} order
 */
export const buildMessage = (order) => {
  const where = {
    mesa: `Na mesa ${clean(order.table)}`,
    retirada: 'Retirada no balcão',
    delivery: 'Delivery'
  }[order.mode];

  const rows = order.lines.map(({ item, qty }) => `${qty}x ${item.name} · ${formatPrice(item.price * qty)}`);

  return [
    `*Pedido #${order.code} · ${order.restaurant}*`,
    where,
    `Nome: ${clean(order.name)}`,
    '',
    ...rows,
    '',
    order.fee > 0 ? `Entrega: ${formatPrice(order.fee)}` : null,
    `*Total: ${formatPrice(order.total)}*`,
    order.mode === 'delivery' ? `Endereço: ${clean(order.address)}` : null,
    order.mode === 'delivery' && order.payment ? `Pagamento: ${clean(order.payment)}` : null,
    clean(order.note) ? `Observações: ${clean(order.note)}` : null
  ].filter((line) => line !== null).join('\n');
};

// Sem número configurado, o wa.me deixa a pessoa escolher o contato (serve para demonstração).
export const whatsappLink = (phone, text) => {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
};
