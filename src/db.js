const path = require('node:path');
const os = require('node:os');
const { AsyncLocalStorage } = require('node:async_hooks');
const { Pool } = require('pg');

const raiz = path.join(__dirname, '..');
const modoPostgres = Boolean(process.env.DATABASE_URL);

// Na Vercel, nunca cair para SQLite de forma silenciosa.
if (process.env.VERCEL && !process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL não configurada na Vercel. Integração encerrada para evitar uso de SQLite.');
}

if (!modoPostgres) {
  const sqlite = require('./db-sqlite');

  async function transacao(fn) {
    sqlite.db.exec('BEGIN');
    try {
      const resultado = await fn(sqlite.db);
      sqlite.db.exec('COMMIT');
      return resultado;
    } catch (erro) {
      sqlite.db.exec('ROLLBACK');
      throw erro;
    }
  }

  // As regras de negócio chamam db.transacao(...) nos dois modos.
  sqlite.db.transacao = transacao;

  module.exports = { ...sqlite, db: sqlite.db, modoPostgres: false, transacao };
} else {
  const pastaStorage = path.join(os.tmpdir(), 'caixa-log');
  const contexto = new AsyncLocalStorage();

  // Pool pequeno: Neon já faz pooling pelo endpoint -pooler.
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: true },
    max: 1,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000
  });

  // Traduz o SQL espresso no código SQLite para PostgreSQL.
  function traduzirSql(sqlOriginal) {
    let texto = String(sqlOriginal)
      .replace(/INSERT\s+OR\s+IGNORE/gi, 'INSERT')
      .replace(/datetime\(\s*'now'\s*,\s*'-5 months'\s*,\s*'localtime'\s*\)/gi,
        "to_char(now() - interval '5 months', 'YYYY-MM-DD HH24:MI:SS')")
      .replace(/datetime\(\s*'now'\s*,\s*'localtime'\s*\)/gi,
        "to_char(now(), 'YYYY-MM-DD HH24:MI:SS')");

    let numero = 0;
    texto = texto.replace(/\?/g, () => `$${++numero}`);
    return texto.trim();
  }

  async function executar(sql, params = []) {
    const atual = contexto.getStore();
    const destino = atual && atual.cliente ? atual.cliente : pool;
    return destino.query(traduzirSql(sql), params);
  }

  function prepare(sql) {
    const original = String(sql);
    const ignorarConflito = /INSERT\s+OR\s+IGNORE/i.test(original);

    return {
      async run(...params) {
        let texto = traduzirSql(original);
        if (ignorarConflito && !/ON CONFLICT/i.test(texto)) {
          texto += ' ON CONFLICT DO NOTHING';
        }
        if (/^INSERT\b/i.test(texto) && !/RETURNING\b/i.test(texto) && !/ON CONFLICT/i.test(texto)) {
          texto += ' RETURNING id';
        }
        const resposta = await executar(texto, params);
        return {
          lastInsertRowid: resposta.rows[0] ? resposta.rows[0].id : undefined,
          rowCount: resposta.rowCount,
          rows: resposta.rows
        };
      },

      async get(...params) {
        const resposta = await executar(original, params);
        return resposta.rows[0];
      },

      async all(...params) {
        const resposta = await executar(original, params);
        return resposta.rows;
      }
    };
  }

  async function exec(sql) {
    const comando = String(sql).trim().toUpperCase();

    if (comando.startsWith('BEGIN')) {
      const atual = contexto.getStore();
      if (atual && atual.ativo) return;
      const cliente = await pool.connect();
      await cliente.query('BEGIN');
      contexto.enterWith({ cliente, ativo: true });
      return;
    }

    if (comando.startsWith('COMMIT') || comando.startsWith('ROLLBACK')) {
      const atual = contexto.getStore();
      if (!atual || !atual.ativo) return;
      await atual.cliente.query(comando);
      atual.cliente.release();
      atual.ativo = false;
      return;
    }

    await executar(sql);
  }

  const db = { prepare, exec, transacao };

  // Uma transação usa um único cliente do início ao fim e sempre libera a conexão.
  async function transacao(fn) {
    const cliente = await pool.connect();
    try {
      await cliente.query('BEGIN');
      const resultado = await contexto.run({ cliente }, () => fn(cliente));
      await cliente.query('COMMIT');
      return resultado;
    } catch (erro) {
      await cliente.query('ROLLBACK');
      throw erro;
    } finally {
      cliente.release();
    }
  }

  module.exports = {
    db,
    raiz,
    pastaStorage,
    modoPostgres: true,
    traduzirSql,
    transacao
  };
}
