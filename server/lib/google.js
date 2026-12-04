// Login com Google (Google Identity Services): confere o "ID token" que o navegador recebe do Google.
// Sem biblioteca: valida a assinatura RS256 com as chaves públicas do Google e confere quem emitiu, para quem, e a validade.
// Precisa só do ID de cliente (GOOGLE_CLIENT_ID). Não há "segredo do cliente" neste modo.
import crypto from 'node:crypto';

const CHAVES_URL = 'https://www.googleapis.com/oauth2/v3/certs';
let cache = { chaves: null, ate: 0 };

export const buscarChavesDoGoogle = async () => {
  if (cache.chaves && Date.now() < cache.ate) return cache.chaves;
  const r = await fetch(CHAVES_URL, { signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`Google respondeu ${r.status}`);
  const { keys } = await r.json();
  const duracao = /max-age=(\d+)/.exec(r.headers.get('cache-control') ?? '')?.[1];
  cache = { chaves: keys, ate: Date.now() + Math.min(Number(duracao ?? 3600), 86400) * 1000 };
  return keys;
};

const decodificar = (parte) => JSON.parse(Buffer.from(parte, 'base64url').toString('utf8'));

/**
 * @returns {Promise<{ email: string, nome: string }>} lança Error com mensagem curta se o token não vale.
 */
export const verificarIdToken = async (token, { clientId, buscarChaves = buscarChavesDoGoogle, agora = () => Date.now() } = {}) => {
  if (!clientId) throw new Error('Login com Google não configurado.');
  const partes = String(token ?? '').split('.');
  if (partes.length !== 3) throw new Error('Token inválido.');
  let cabecalho, dados;
  try { cabecalho = decodificar(partes[0]); dados = decodificar(partes[1]); } catch { throw new Error('Token inválido.'); }
  if (cabecalho.alg !== 'RS256') throw new Error('Token inválido.');

  const chaves = await buscarChaves();
  const jwk = chaves.find((k) => k.kid === cabecalho.kid);
  if (!jwk) throw new Error('Token inválido.');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(`${partes[0]}.${partes[1]}`), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(partes[2], 'base64url'));
  if (!ok) throw new Error('Token inválido.');

  if (!['https://accounts.google.com', 'accounts.google.com'].includes(dados.iss)) throw new Error('Token inválido.');
  if (dados.aud !== clientId) throw new Error('Token emitido para outro aplicativo.');
  if (!(dados.exp * 1000 > agora())) throw new Error('A entrada expirou. Tente de novo.');
  if (dados.email_verified !== true || !dados.email) throw new Error('O e-mail do Google não está verificado.');
  return { email: String(dados.email).toLowerCase(), nome: String(dados.name ?? dados.email) };
};
