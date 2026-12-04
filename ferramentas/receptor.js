#!/usr/bin/env node
// Receptor local para as páginas de ferramentas (ex.: burger-lab).
// Recebe arquivos por POST /salvar?caminho=restaurantes/lax-burguer/models/x.glb e grava no projeto.
// Só aceita pastas permitidas, só escuta em 127.0.0.1 e só roda enquanto você deixar aberto.
// Uso: node ferramentas/receptor.js [porta]   (padrão 5199)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const porta = Number(process.argv[2] ?? 5199);
const PERMITIDAS = ['restaurantes/', '_trabalho/'];
const MAX = 40 * 1024 * 1024;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors).end(); return; }
  const url = new URL(req.url, 'http://x');
  if (req.method !== 'POST' || url.pathname !== '/salvar') { res.writeHead(404, cors).end('não encontrado'); return; }

  const rel = path.posix.normalize(url.searchParams.get('caminho') ?? '');
  const alvo = path.resolve(raiz, rel);
  if (rel.startsWith('..') || !PERMITIDAS.some((p) => rel.startsWith(p)) || !alvo.startsWith(raiz + path.sep)) {
    res.writeHead(400, cors).end('caminho não permitido'); return;
  }

  const partes = [];
  let total = 0;
  req.on('data', (c) => {
    total += c.length;
    if (total > MAX) { res.writeHead(413, cors).end('grande demais'); req.destroy(); return; }
    partes.push(c);
  });
  req.on('end', () => {
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    fs.writeFileSync(alvo, Buffer.concat(partes));
    res.writeHead(200, cors).end('ok');
  });
}).listen(porta, '127.0.0.1', () => console.log(`Receptor em http://127.0.0.1:${porta}/salvar`));
