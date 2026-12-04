// Cria o restaurante do piloto (Lax Burguer) a partir de restaurantes/lax-burguer/{menu,loja}.json
// e os dois acessos do painel, com senhas aleatórias guardadas em server/dados/credenciais-demo.txt.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { hashSenha } from './lib/auth.js';
import { agora, centavos } from './lib/util.js';
import { transacao } from './lib/db.js';

const lerJson = (arquivo) => JSON.parse(fs.readFileSync(arquivo, 'utf8'));

const senhaAleatoria = () => crypto.randomBytes(9).toString('base64url');

// Restaurante já existente (ex.: banco no volume da hospedagem): traz do menu.json o que ainda não está lá
// (categorias e pratos novos) e atualiza só a mídia dos pratos. Nome, descrição, preço e disponibilidade
// que o lojista mexeu no painel nunca são sobrescritos.
const sincronizarCardapio = (db, restId, menu) => {
  const temCat = db.prepare('SELECT 1 FROM categorias WHERE restaurante_id = ? AND id = ?');
  const temItem = db.prepare('SELECT 1 FROM itens WHERE restaurante_id = ? AND id = ?');
  transacao(db, () => {
    menu.categories.forEach((c, i) => {
      if (!temCat.get(restId, c.id)) {
        db.prepare('INSERT INTO categorias (restaurante_id, id, nome, emoji, posicao) VALUES (?, ?, ?, ?, ?)').run(restId, c.id, c.name, c.emoji ?? null, i);
      }
    });
    menu.items.forEach((item, i) => {
      const { id, category, name: nome, description, price, ...midia } = item;
      if (temItem.get(restId, id)) {
        db.prepare('UPDATE itens SET midia = ? WHERE restaurante_id = ? AND id = ?').run(JSON.stringify(midia), restId, id);
      } else {
        db.prepare('INSERT INTO itens (restaurante_id, id, categoria, nome, descricao, preco_centavos, disponivel, posicao, midia) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)')
          .run(restId, id, category, nome, description, centavos(price), i, JSON.stringify(midia));
      }
    });
  });
};

export const semear = (db, raiz, pastaDados) => {
  const slug = 'lax-burguer';
  const pasta = path.join(raiz, 'restaurantes', slug);
  if (!fs.existsSync(path.join(pasta, 'menu.json'))) return false;
  const menu = lerJson(path.join(pasta, 'menu.json'));
  const existente = db.prepare('SELECT id, config FROM restaurantes WHERE slug = ?').get(slug);
  if (existente) {
    // já cadastrado: só atualiza a marca (textos e logo), sem mexer em loja aberta, preços nem pedidos
    const { pedido: _p, name: _n, ...novaMarca } = menu.restaurant;
    const config = { ...JSON.parse(existente.config), marca: novaMarca };
    db.prepare('UPDATE restaurantes SET config = ? WHERE id = ?').run(JSON.stringify(config), existente.id);
    sincronizarCardapio(db, existente.id, menu);
    return false;
  }

  const loja = lerJson(path.join(pasta, 'loja.json'));
  const { pedido: _ignorado, name, ...marca } = menu.restaurant;
  const credenciais = [];

  transacao(db, () => {
    const r = db.prepare('INSERT INTO restaurantes (slug, nome, config, criado_em) VALUES (?, ?, ?, ?)')
      .run(slug, name, JSON.stringify({ ...loja, marca }), agora());
    const restId = Number(r.lastInsertRowid);

    menu.categories.forEach((c, i) => db.prepare('INSERT INTO categorias (restaurante_id, id, nome, emoji, posicao) VALUES (?, ?, ?, ?, ?)').run(restId, c.id, c.name, c.emoji ?? null, i));
    menu.items.forEach((item, i) => {
      const { id, category, name: nome, description, price, ...midia } = item;
      db.prepare('INSERT INTO itens (restaurante_id, id, categoria, nome, descricao, preco_centavos, disponivel, posicao, midia) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)')
        .run(restId, id, category, nome, description, centavos(price), i, JSON.stringify(midia));
    });

    for (const [email, nome, papel] of [['dono@laxburguer.demo', 'Dono', 'dono'], ['cozinha@laxburguer.demo', 'Cozinha', 'cozinha']]) {
      const senha = senhaAleatoria();
      db.prepare('INSERT INTO usuarios (restaurante_id, email, nome, papel, senha_hash) VALUES (?, ?, ?, ?, ?)').run(restId, email, nome, papel, hashSenha(senha));
      credenciais.push({ email, papel, senha });
    }
  });

  if (process.env.SEM_ACESSOS_DEMO === '1') {
    console.log(`Restaurante "${name}" criado (sem acessos de demonstração).`);
    return true;
  }
  fs.mkdirSync(pastaDados, { recursive: true });
  fs.writeFileSync(
    path.join(pastaDados, 'credenciais-demo.txt'),
    `Acessos do painel (piloto Lax Burguer). Só para demonstração: troque ou apague antes de colocar online.\n\n${credenciais.map((c) => `${c.papel.padEnd(8)} ${c.email}  senha: ${c.senha}`).join('\n')}\n`,
    { mode: 0o600 }
  );
  console.log(`Restaurante "${name}" criado. Acessos em ${path.join(pastaDados, 'credenciais-demo.txt')}`);
  return true;
};

// Lojistas definidos por variável de ambiente (para hospedagens sem terminal):
//   LOJISTA_EMAIL=voce@gmail.com   LOJISTA_NOME="Seu Nome"   [LOJISTA_SENHA=...]
// Sem LOJISTA_SENHA, a pessoa entra só pelo Google. Todo reinício confirma que esse e-mail existe e é dono.
// SEM_ACESSOS_DEMO=1 desativa os acessos de demonstração (dono@ e cozinha@ laxburguer.demo).
export const garantirLojistas = (db, slug = 'lax-burguer') => {
  const rest = db.prepare('SELECT id FROM restaurantes WHERE slug = ?').get(slug);
  if (!rest) return;
  const email = (process.env.LOJISTA_EMAIL ?? '').trim().toLowerCase();
  if (email) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('LOJISTA_EMAIL inválido.');
    const nome = (process.env.LOJISTA_NOME ?? '').trim().slice(0, 60) || email.split('@')[0];
    const senha = process.env.LOJISTA_SENHA;
    if (senha && senha.length < 10) throw new Error('LOJISTA_SENHA precisa ter pelo menos 10 caracteres.');
    const existe = db.prepare('SELECT id FROM usuarios WHERE email = ?').get(email);
    if (existe) {
      db.prepare("UPDATE usuarios SET papel = 'dono', ativo = 1, nome = ?, restaurante_id = ? WHERE id = ?").run(nome, rest.id, existe.id);
      if (senha) db.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ?').run(hashSenha(senha), existe.id);
    } else {
      // sem senha informada: guarda uma aleatória que ninguém conhece (só o login com Google entra)
      db.prepare("INSERT INTO usuarios (restaurante_id, email, nome, papel, senha_hash) VALUES (?, ?, ?, 'dono', ?)").run(rest.id, email, nome, hashSenha(senha ?? crypto.randomBytes(24).toString('base64url')));
    }
    console.log(`Lojista ${email} garantido como dono.`);
  }
  if (process.env.SEM_ACESSOS_DEMO === '1') {
    const r = db.prepare("UPDATE usuarios SET ativo = 0 WHERE email LIKE '%@laxburguer.demo'").run();
    if (r.changes) console.log('Acessos de demonstração desativados.');
  }
};
