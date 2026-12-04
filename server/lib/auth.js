// Login do painel: senha com scrypt e sessão em cookie assinado (sem guardar sessão no servidor).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { comparar } from './util.js';

const COOKIE = 'pv_sessao';
const DURACAO_MS = 12 * 60 * 60 * 1000;

export const hashSenha = (senha) => {
  const sal = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(senha), sal, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${sal.toString('base64url')}$${hash.toString('base64url')}`;
};

export const conferirSenha = (senha, guardado) => {
  const [tipo, sal, hash] = String(guardado).split('$');
  if (tipo !== 'scrypt' || !sal || !hash) return false;
  const calculado = crypto.scryptSync(String(senha), Buffer.from(sal, 'base64url'), 64, { N: 16384, r: 8, p: 1 });
  const esperado = Buffer.from(hash, 'base64url');
  return calculado.length === esperado.length && crypto.timingSafeEqual(calculado, esperado);
};

// Segredo de assinatura: vem do ambiente ou é criado na primeira execução e guardado em dados/.
export const carregarSegredo = (pastaDados) => {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const arquivo = path.join(pastaDados, 'segredo-sessao.key');
  if (fs.existsSync(arquivo)) return fs.readFileSync(arquivo, 'utf8').trim();
  fs.mkdirSync(pastaDados, { recursive: true });
  const novo = crypto.randomBytes(48).toString('base64url');
  fs.writeFileSync(arquivo, novo, { mode: 0o600 });
  return novo;
};

const assinar = (segredo, texto) => crypto.createHmac('sha256', segredo).update(texto).digest('base64url');

export const criarSessao = (segredo, usuarioId) => {
  const corpo = Buffer.from(JSON.stringify({ u: usuarioId, e: Date.now() + DURACAO_MS })).toString('base64url');
  return `${corpo}.${assinar(segredo, corpo)}`;
};

export const lerSessao = (segredo, valor) => {
  if (!valor || !valor.includes('.')) return null;
  const [corpo, assinatura] = valor.split('.');
  if (!comparar(assinatura, assinar(segredo, corpo))) return null;
  try {
    const dados = JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8'));
    return dados.e > Date.now() ? dados.u : null;
  } catch {
    return null;
  }
};

export const cookieSessao = (valor, { seguro = false } = {}) => [
  `${COOKIE}=${encodeURIComponent(valor)}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${DURACAO_MS / 1000}`, seguro ? 'Secure' : null
].filter(Boolean).join('; ');

export const cookieSaida = ({ seguro = false } = {}) => [`${COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0', seguro ? 'Secure' : null].filter(Boolean).join('; ');

export const NOME_COOKIE = COOKIE;
