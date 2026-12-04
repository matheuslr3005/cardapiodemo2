// Banco de dados (SQLite embutido do Node 22, sem instalar nada).
// Tudo que é de um restaurante leva restaurante_id: o mesmo banco atende vários restaurantes.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS restaurantes (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  config TEXT NOT NULL,
  criado_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY,
  restaurante_id INTEGER NOT NULL REFERENCES restaurantes(id),
  email TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  papel TEXT NOT NULL CHECK (papel IN ('dono', 'cozinha')),
  senha_hash TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS categorias (
  restaurante_id INTEGER NOT NULL REFERENCES restaurantes(id),
  id TEXT NOT NULL,
  nome TEXT NOT NULL,
  emoji TEXT,
  posicao INTEGER NOT NULL,
  PRIMARY KEY (restaurante_id, id)
);
CREATE TABLE IF NOT EXISTS itens (
  restaurante_id INTEGER NOT NULL REFERENCES restaurantes(id),
  id TEXT NOT NULL,
  categoria TEXT NOT NULL,
  nome TEXT NOT NULL,
  descricao TEXT NOT NULL,
  preco_centavos INTEGER NOT NULL CHECK (preco_centavos >= 0),
  disponivel INTEGER NOT NULL DEFAULT 1,
  posicao INTEGER NOT NULL,
  midia TEXT NOT NULL,
  PRIMARY KEY (restaurante_id, id)
);
CREATE TABLE IF NOT EXISTS pedidos (
  id INTEGER PRIMARY KEY,
  restaurante_id INTEGER NOT NULL REFERENCES restaurantes(id),
  codigo TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  modo TEXT NOT NULL CHECK (modo IN ('mesa', 'retirada', 'delivery')),
  mesa TEXT,
  cliente_nome TEXT NOT NULL,
  telefone TEXT,
  endereco TEXT,
  bairro TEXT,
  pagamento TEXT NOT NULL CHECK (pagamento IN ('pix', 'balcao', 'entrega')),
  forma_entrega TEXT,
  pagamento_status TEXT NOT NULL CHECK (pagamento_status IN ('pendente', 'pago', 'na_entrega', 'no_balcao', 'expirado')),
  status TEXT NOT NULL CHECK (status IN ('aguardando_pagamento', 'novo', 'preparando', 'pronto', 'saiu_entrega', 'entregue', 'cancelado')),
  observacao TEXT,
  subtotal_centavos INTEGER NOT NULL,
  taxa_centavos INTEGER NOT NULL,
  total_centavos INTEGER NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  pago_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_pedidos_restaurante_data ON pedidos (restaurante_id, criado_em);
CREATE INDEX IF NOT EXISTS idx_pedidos_status ON pedidos (restaurante_id, status);
CREATE TABLE IF NOT EXISTS pedido_itens (
  pedido_id INTEGER NOT NULL REFERENCES pedidos(id),
  item_id TEXT NOT NULL,
  nome TEXT NOT NULL,
  preco_centavos INTEGER NOT NULL,
  quantidade INTEGER NOT NULL CHECK (quantidade > 0)
);
CREATE INDEX IF NOT EXISTS idx_pedido_itens ON pedido_itens (pedido_id);
CREATE TABLE IF NOT EXISTS pedido_eventos (
  id INTEGER PRIMARY KEY,
  pedido_id INTEGER NOT NULL REFERENCES pedidos(id),
  status TEXT NOT NULL,
  em TEXT NOT NULL,
  usuario_id INTEGER,
  nota TEXT
);
CREATE INDEX IF NOT EXISTS idx_pedido_eventos ON pedido_eventos (pedido_id);
CREATE TABLE IF NOT EXISTS mensagens (
  id INTEGER PRIMARY KEY,
  pedido_id INTEGER NOT NULL REFERENCES pedidos(id),
  para TEXT NOT NULL,
  tipo TEXT NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('enviado', 'simulado', 'erro')),
  detalhe TEXT,
  em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mensagens_pedido ON mensagens (pedido_id);
CREATE INDEX IF NOT EXISTS idx_mensagens_para ON mensagens (para, em);
`;

export const abrirBanco = (arquivo) => {
  if (arquivo !== ':memory:') fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const db = new DatabaseSync(arquivo);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  db.exec(ESQUEMA);
  return db;
};

// Executa várias gravações como uma só: ou grava tudo, ou nada.
export const transacao = (db, fn) => {
  db.exec('BEGIN IMMEDIATE');
  try {
    const resultado = fn();
    db.exec('COMMIT');
    return resultado;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
};
