#!/usr/bin/env node
// Cadastro de lojistas pela linha de comando (a tela de cadastro ainda não existe).
//   npm run usuarios -- listar
//   npm run usuarios -- adicionar voce@gmail.com "Seu Nome" dono            (entra só pelo Google, sem senha)
//   npm run usuarios -- adicionar cozinha@x.com "Cozinha" cozinha --senha   (pede a senha no terminal)
//   npm run usuarios -- senha voce@gmail.com                                (troca a senha)
//   npm run usuarios -- desativar voce@gmail.com
// Para o login com Google, o e-mail cadastrado precisa ser o mesmo da conta Google da pessoa.
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { abrirBanco } from './lib/db.js';
import { hashSenha } from './lib/auth.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const dados = path.resolve(process.env.DATA_DIR ?? path.join(aqui, 'dados'));
const db = abrirBanco(path.join(dados, 'primavista.sqlite'));
const [comando, emailBruto, nome, papel, ...resto] = process.argv.slice(2);
const email = (emailBruto ?? '').trim().toLowerCase();

const perguntar = (texto) => new Promise((ok) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  // a senha aparece enquanto digita: rode num terminal só seu
  rl.question(texto, (r) => { rl.close(); ok(r); });
});
const novaSenha = async () => {
  const s = await perguntar('Senha (mínimo 10 caracteres): ');
  if (s.length < 10) { console.error('Senha curta demais.'); process.exit(1); }
  return s;
};
const restaurante = (slug = process.env.RESTAURANTE ?? 'lax-burguer') => {
  const r = db.prepare('SELECT id, nome FROM restaurantes WHERE slug = ?').get(slug);
  if (!r) { console.error(`Restaurante "${slug}" não existe.`); process.exit(1); }
  return r;
};

if (comando === 'listar') {
  const r = restaurante();
  for (const u of db.prepare('SELECT email, nome, papel, ativo FROM usuarios WHERE restaurante_id = ? ORDER BY id').all(r.id)) {
    console.log(`${u.ativo ? 'ativo  ' : 'inativo'}  ${u.papel.padEnd(8)} ${u.email}  (${u.nome})`);
  }
} else if (comando === 'adicionar') {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !nome || !['dono', 'cozinha'].includes(papel)) {
    console.error('Uso: adicionar <e-mail> "<nome>" <dono|cozinha> [--senha]'); process.exit(1);
  }
  const r = restaurante();
  // sem --senha: guarda uma senha aleatória que ninguém conhece, então só o login com Google entra
  const senha = resto.includes('--senha') ? await novaSenha() : crypto.randomBytes(24).toString('base64url');
  db.prepare('INSERT INTO usuarios (restaurante_id, email, nome, papel, senha_hash) VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET nome = excluded.nome, papel = excluded.papel, ativo = 1')
    .run(r.id, email, nome, papel, hashSenha(senha));
  console.log(`${email} cadastrado como ${papel} em ${r.nome}.${resto.includes('--senha') ? '' : ' Entra pelo Google (sem senha).'}`);
} else if (comando === 'senha') {
  const u = db.prepare('SELECT id FROM usuarios WHERE email = ?').get(email);
  if (!u) { console.error('Usuário não encontrado.'); process.exit(1); }
  db.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ?').run(hashSenha(await novaSenha()), u.id);
  console.log('Senha trocada.');
} else if (comando === 'desativar') {
  const r = db.prepare('UPDATE usuarios SET ativo = 0 WHERE email = ?').run(email);
  console.log(r.changes ? `${email} desativado.` : 'Usuário não encontrado.');
} else {
  console.error('Comandos: listar | adicionar | senha | desativar (veja o topo de server/usuarios.js)');
  process.exit(1);
}
db.close();
