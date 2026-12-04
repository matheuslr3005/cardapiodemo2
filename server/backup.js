#!/usr/bin/env node
// Cópia de segurança do banco: gera server/dados/backups/primavista-AAAA-MM-DD-HHMM.sqlite e guarda as últimas 14.
// Uso: npm run backup   (agende para rodar todo dia; veja server/PUBLICAR.md)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirBanco } from './lib/db.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const dados = path.resolve(process.env.DATA_DIR ?? path.join(aqui, 'dados'));
const origem = path.join(dados, 'primavista.sqlite');
if (!fs.existsSync(origem)) { console.error(`Banco não encontrado em ${origem}`); process.exit(1); }

const pasta = path.join(dados, 'backups');
fs.mkdirSync(pasta, { recursive: true });
const d = new Date();
const dois = (n) => String(n).padStart(2, '0');
const destino = path.join(pasta, `primavista-${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}-${dois(d.getHours())}${dois(d.getMinutes())}.sqlite`);

const db = abrirBanco(origem);
db.exec(`VACUUM INTO '${destino.replace(/'/g, "''")}'`); // cópia consistente, mesmo com o servidor rodando
db.close();

const antigos = fs.readdirSync(pasta).filter((f) => f.endsWith('.sqlite')).sort().slice(0, -14);
for (const f of antigos) fs.unlinkSync(path.join(pasta, f));
console.log(`Cópia salva em ${destino} (${(fs.statSync(destino).size / 1024).toFixed(0)} KB). Guardadas: ${Math.min(14, fs.readdirSync(pasta).length)}.`);
