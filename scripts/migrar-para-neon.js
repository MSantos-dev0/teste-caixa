// Migração SQLite -> Neon PostgreSQL.
// ATENÇÃO: este script NÃO é executado automaticamente.
// Para rodar, você deve definir EXECUTAR_MIGRACAO=1 e DATABASE_URL no ambiente.
// O SQLite original é apenas lido; nada é apagado nem alterado.

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Pool } = require('pg');

const raiz = path.join(__dirname, '..');
const caminhoSqlite = path.join(raiz, 'storage', 'aplicacao.db');
const arquivoSchema = path.join(raiz, 'migrations', '001_schema.sql');

const tabelas = [
  'usuarios',
  'sessoes',
  'pacotes',
  'atribuicoes',
  'observacoes',
  'historico',
  'importacoes',
  'importacao_erros',
  'importacao_linhas',
  'ocorrencias'
];

if (process.env.EXECUTAR_MIGRACAO !== '1') {
  console.log('MIGRAÇÃO NÃO EXECUTADA.');
  console.log('Para executar, configure DATABASE_URL (ou DIRECT_URL) e EXECUTAR_MIGRACAO=1.');
  console.log('O banco SQLite original não será modificado.');
  process.exit(0);
}

const stringConexao = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!stringConexao) {
  console.error('DATABASE_URL ou DIRECT_URL não definida.');
  process.exit(1);
}

(async () => {
  const sqlite = new DatabaseSync(caminhoSqlite);
  const pool = new Pool({
    connectionString: stringConexao,
    ssl: { rejectUnauthorized: true },
    max: 1,
    connectionTimeoutMillis: 10000
  });

  try {
    const schema = fs.readFileSync(arquivoSchema, 'utf8');
    await pool.query(schema);
    console.log('Schema aplicado.');

    for (const tabela of tabelas) {
      const colunas = sqlite.prepare(`PRAGMA table_info(${tabela})`).all().map(c => c.name);
      const linhas = sqlite.prepare(`SELECT ${colunas.join(', ')} FROM ${tabela}`).all();

      for (let inicio = 0; inicio < linhas.length; inicio += 200) {
        const lote = linhas.slice(inicio, inicio + 200);
        const valores = [];
        const grupos = lote.map((linha, indiceLinha) => {
          const marcadores = colunas.map((coluna, indiceColuna) => {
            valores.push(linha[coluna]);
            return `$${indiceLinha * colunas.length + indiceColuna + 1}`;
          });
          return `(${marcadores.join(', ')})`;
        });

        const sql = `INSERT INTO ${tabela} (${colunas.join(', ')}) VALUES ${grupos.join(', ')} ON CONFLICT (id) DO NOTHING`;
        await pool.query(sql, valores);
      }

      // Ajusta a sequence para novos cadastros não colidirem com os IDs migrados.
      await pool.query(`
        SELECT setval(pg_get_serial_sequence('${tabela}', 'id'),
                      COALESCE((SELECT MAX(id) FROM ${tabela}), 1))
      `);

      console.log(`${tabela}: ${linhas.length} registro(s) migrado(s).`);
    }

    console.log('\nVERIFICAÇÃO:');
    for (const tabela of tabelas) {
      const origem = sqlite.prepare(`SELECT COUNT(*) AS n FROM ${tabela}`).get().n;
      const destino = (await pool.query(`SELECT COUNT(*) AS n FROM ${tabela}`)).rows[0].n;
      console.log(`${tabela}: origem=${origem} destino=${destino} ${origem === destino ? 'OK' : 'DIVERGÊNCIA'}`);
    }
  } finally {
    sqlite.close();
    await pool.end();
  }
})().catch(erro => {
  console.error('FALHA NA MIGRAÇÃO:', erro);
  process.exit(1);
});
