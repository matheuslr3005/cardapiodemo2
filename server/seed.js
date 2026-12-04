// Cria os restaurantes do piloto a partir de restaurantes/<slug>/{menu,loja}.json (toda pasta que tiver os dois arquivos)
// e, para cada um, os dois acessos de demonstração do painel, com senhas aleatórias em server/dados/credenciais-demo.txt.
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

// Todo restaurante com menu.json E loja.json vira restaurante de verdade no banco (pedido, Pix e painel).
// Pastas só com menu.json (exemplos estáticos, como a Casa do Sabor) não entram.
export const listarRestaurantes = (raiz) => {
  const pasta = path.join(raiz, 'restaurantes');
  if (!fs.existsSync(pasta)) return [];
  return fs.readdirSync(pasta, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^[a-z0-9-]+$/.test(d.name))
    .filter((d) => fs.existsSync(path.join(pasta, d.name, 'menu.json')) && fs.existsSync(path.join(pasta, d.name, 'loja.json')))
    .map((d) => d.name)
    .sort();
};

// e-mails de demonstração: lax-burguer -> dono@laxburguer.demo
const dominioDemo = (slug) => `${slug.replace(/-/g, '')}.demo`;

const semearRestaurante = (db, raiz, slug) => {
  const pasta = path.join(raiz, 'restaurantes', slug);
  const menu = lerJson(path.join(pasta, 'menu.json'));
  const existente = db.prepare('SELECT id, config FROM restaurantes WHERE slug = ?').get(slug);
  if (existente) {
    // já cadastrado: só atualiza a marca (textos e logo), sem mexer em loja aberta, preços nem pedidos
    const { pedido: _p, name: _n, ...novaMarca } = menu.restaurant;
    const config = { ...JSON.parse(existente.config), marca: novaMarca };
    db.prepare('UPDATE restaurantes SET config = ? WHERE id = ?').run(JSON.stringify(config), existente.id);
    sincronizarCardapio(db, existente.id, menu);
    return null;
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

    for (const [conta, nomeConta, papel] of [['dono', 'Dono', 'dono'], ['cozinha', 'Cozinha', 'cozinha']]) {
      const email = `${conta}@${dominioDemo(slug)}`;
      const senha = senhaAleatoria();
      db.prepare('INSERT INTO usuarios (restaurante_id, email, nome, papel, senha_hash) VALUES (?, ?, ?, ?, ?)').run(restId, email, nomeConta, papel, hashSenha(senha));
      credenciais.push({ email, papel, senha });
    }
  });
  return { name, credenciais };
};

export const semear = (db, raiz, pastaDados) => {
  const criados = listarRestaurantes(raiz).map((slug) => semearRestaurante(db, raiz, slug)).filter(Boolean);
  if (!criados.length) return false;

  if (process.env.SEM_ACESSOS_DEMO === '1') {
    for (const { name } of criados) console.log(`Restaurante "${name}" criado (sem acessos de demonstração).`);
    return true;
  }
  const arquivo = path.join(pastaDados, 'credenciais-demo.txt');
  const bloco = criados.map(({ name, credenciais }) => `${name}\n${credenciais.map((c) => `${c.papel.padEnd(8)} ${c.email}  senha: ${c.senha}`).join('\n')}`).join('\n\n');
  fs.mkdirSync(pastaDados, { recursive: true });
  const anterior = fs.existsSync(arquivo) ? fs.readFileSync(arquivo, 'utf8').replace(/^Acessos do painel[^\n]*\n\n/, '').trimEnd() + '\n\n' : '';
  fs.writeFileSync(
    arquivo,
    `Acessos do painel (piloto). Só para demonstração: troque ou apague antes de colocar online.\n\n${anterior}${bloco}\n`,
    { mode: 0o600 }
  );
  for (const { name } of criados) console.log(`Restaurante "${name}" criado. Acessos em ${arquivo}`);
  return true;
};

// Lojistas definidos por variável de ambiente (para hospedagens sem terminal):
//   LOJISTA_EMAIL=voce@gmail.com   LOJISTA_NOME="Seu Nome"   [LOJISTA_SENHA=...]      -> dono do restaurante padrão
//   LOJISTA_EMAIL_MAISON_AUREA=outro@gmail.com   [LOJISTA_NOME_MAISON_AUREA, LOJISTA_SENHA_MAISON_AUREA]
//                                                                                    -> dono de outro restaurante (slug em MAIÚSCULAS, hífen vira _)
// O e-mail é único no sistema: cada restaurante precisa do seu. Sem senha, a pessoa entra só pelo Google.
// Todo reinício confirma que esse e-mail existe e é dono.
// SEM_ACESSOS_DEMO=1 desativa os acessos de demonstração (dono@ e cozinha@ <restaurante>.demo).
const sufixoEnv = (slug) => slug.toUpperCase().replace(/-/g, '_');

const garantirLojista = (db, rest, { email, nome, senha }) => {
  email = (email ?? '').trim().toLowerCase();
  if (!email) return;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('LOJISTA_EMAIL inválido.');
  nome = (nome ?? '').trim().slice(0, 60) || email.split('@')[0];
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
};

export const garantirLojistas = (db, slug = 'lax-burguer') => {
  const rest = db.prepare('SELECT id FROM restaurantes WHERE slug = ?').get(slug);
  if (rest) garantirLojista(db, rest, { email: process.env.LOJISTA_EMAIL, nome: process.env.LOJISTA_NOME, senha: process.env.LOJISTA_SENHA });

  // demais restaurantes: LOJISTA_EMAIL_<SLUG>
  for (const { slug: outro, id } of db.prepare('SELECT id, slug FROM restaurantes').all()) {
    if (outro === slug) continue;
    const k = sufixoEnv(outro);
    garantirLojista(db, { id }, { email: process.env[`LOJISTA_EMAIL_${k}`], nome: process.env[`LOJISTA_NOME_${k}`], senha: process.env[`LOJISTA_SENHA_${k}`] });
  }

  if (process.env.SEM_ACESSOS_DEMO === '1') {
    const r = db.prepare("UPDATE usuarios SET ativo = 0 WHERE email LIKE '%.demo' AND ativo = 1").run();
    if (r.changes) console.log('Acessos de demonstração desativados.');
  }
};
