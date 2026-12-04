// Avisos extras de pedido novo, para o pedido nunca passar despercebido: Telegram e/ou um endereço de webhook.
// Configuração por variáveis de ambiente (nada fica no código):
//   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID  (crie o bot no @BotFather e adicione ao grupo da cozinha)
//   WEBHOOK_URL                           (recebe um POST com o pedido em JSON)
const falar = async (url, corpo) => {
  const controle = new AbortController();
  const tempo = setTimeout(() => controle.abort(), 5000);
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: controle.signal });
    if (!r.ok) console.warn(`[aviso] ${new URL(url).host} respondeu ${r.status}`);
  } catch (e) {
    console.warn(`[aviso] falha ao avisar ${new URL(url).host}: ${e.name === 'AbortError' ? 'tempo esgotado' : e.message}`);
  } finally {
    clearTimeout(tempo);
  }
};

const dinheiro = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const MODOS = { mesa: 'Mesa', retirada: 'Retirada', delivery: 'Delivery' };

export const textoDoPedido = (p) => [
  `🔔 Pedido #${p.codigo} · ${p.restaurante.nome}`,
  `${MODOS[p.modo]}${p.modo === 'mesa' ? ` ${p.mesa}` : ''} · ${p.nome}`,
  ...p.itens.map((i) => `${i.quantidade}x ${i.nome}`),
  p.observacao ? `Obs.: ${p.observacao}` : null,
  `Total ${dinheiro(p.total)} · ${p.pagamento.rotulo}`,
  p.modo === 'delivery' ? `Entrega: ${p.endereco}, ${p.bairro}` : null
].filter(Boolean).join('\n');

export const avisarPedidoNovo = (pedido) => {
  const tarefas = [];
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat, WEBHOOK_URL: webhook } = process.env;
  if (token && chat) {
    const base = process.env.TELEGRAM_API ?? 'https://api.telegram.org';
    tarefas.push(falar(`${base}/bot${token}/sendMessage`, { chat_id: chat, text: textoDoPedido(pedido) }));
  }
  if (webhook) tarefas.push(falar(webhook, { evento: 'pedido_novo', pedido }));
  return Promise.all(tarefas);
};
