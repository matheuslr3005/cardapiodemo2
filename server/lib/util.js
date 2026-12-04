// Utilidades pequenas do servidor: respostas JSON, leitura do corpo, cookies, limite de requisições.
import crypto from 'node:crypto';

export const agora = () => new Date().toISOString();

export const json = (res, status, corpo, cabecalhos = {}) => {
  const texto = JSON.stringify(corpo);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...cabecalhos
  });
  res.end(texto);
};

export class ErroHttp extends Error {
  constructor(status, mensagem, campo) {
    super(mensagem);
    this.status = status;
    this.campo = campo;
  }
}

export const lerJson = (req, limite = 64 * 1024) => new Promise((resolve, reject) => {
  const partes = [];
  let total = 0;
  req.on('data', (c) => {
    total += c.length;
    if (total > limite) { reject(new ErroHttp(413, 'Corpo grande demais.')); req.destroy(); return; }
    partes.push(c);
  });
  req.on('end', () => {
    if (!total) { resolve({}); return; }
    try {
      const corpo = JSON.parse(Buffer.concat(partes).toString('utf8'));
      if (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo)) throw new Error('não é objeto');
      resolve(corpo);
    } catch {
      reject(new ErroHttp(400, 'JSON inválido.'));
    }
  });
  req.on('error', reject);
});

export const lerCookies = (req) => Object.fromEntries(
  (req.headers.cookie ?? '').split(';').map((c) => c.trim()).filter(Boolean).map((c) => {
    const i = c.indexOf('=');
    return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))];
  })
);

export const ipDe = (req) => {
  // atrás de proxy (Cloudflare, Render, Fly) o IP real vem no cabeçalho; só confie nele se TRUST_PROXY=1
  if (process.env.TRUST_PROXY === '1') {
    const encaminhado = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
    if (encaminhado) return encaminhado;
  }
  return req.socket.remoteAddress ?? 'desconhecido';
};

// Limite simples em memória: no máximo `max` ocorrências por `janelaMs` para cada chave.
export const criarLimite = (max, janelaMs) => {
  const marcas = new Map();
  const limpar = setInterval(() => {
    const corte = Date.now() - janelaMs;
    for (const [chave, lista] of marcas) {
      const viva = lista.filter((t) => t > corte);
      if (viva.length) marcas.set(chave, viva); else marcas.delete(chave);
    }
  }, 60_000);
  limpar.unref();
  return {
    permitir(chave) {
      const corte = Date.now() - janelaMs;
      const lista = (marcas.get(chave) ?? []).filter((t) => t > corte);
      if (lista.length >= max) { marcas.set(chave, lista); return false; }
      lista.push(Date.now());
      marcas.set(chave, lista);
      return true;
    },
    zerar(chave) { marcas.delete(chave); }
  };
};

export const comparar = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export const aleatorio = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');

// Sem letras e números que se confundem (0/O, 1/I/L), para o código do pedido ser fácil de ler em voz alta.
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const codigoCurto = (tamanho = 4) => Array.from(crypto.randomBytes(tamanho), (b) => ALFABETO[b % ALFABETO.length]).join('');

export const reais = (centavos) => Math.round(centavos) / 100;
export const centavos = (valor) => Math.round(Number(valor) * 100);

export const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.usdz': 'model/vnd.usdz+zip',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.ico': 'image/x-icon'
};
