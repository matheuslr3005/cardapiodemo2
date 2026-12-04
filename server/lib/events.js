// Tempo real com Server-Sent Events: o painel e a tela de acompanhamento recebem as mudanças na hora.
const canais = new Map();

export const assinar = (res, canal) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write('retry: 3000\n\n');
  const conjunto = canais.get(canal) ?? new Set();
  conjunto.add(res);
  canais.set(canal, conjunto);

  // linha de comentário a cada 25 s mantém a conexão viva atrás de proxies
  const batida = setInterval(() => res.write(': ping\n\n'), 25_000);
  res.on('close', () => {
    clearInterval(batida);
    conjunto.delete(res);
    if (!conjunto.size) canais.delete(canal);
  });
};

export const publicar = (canal, evento, dados) => {
  const conjunto = canais.get(canal);
  if (!conjunto) return 0;
  const texto = `event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`;
  for (const res of conjunto) res.write(texto);
  return conjunto.size;
};

export const conectados = (canal) => canais.get(canal)?.size ?? 0;
