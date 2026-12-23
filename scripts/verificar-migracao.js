// Verificação somente leitura: compara SQLite local com Neon preview.
// Não escreve em nenhum banco, não executa migração e não altera a aplicação.
// Uso: node scripts/verificar-migracao.js [--deep]

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { Pool } = require('pg');
const protecao = require('./proteger-destino');

const raiz = path.join(__dirname, '..');
const caminhoSqlite = path.join(raiz, 'storage', 'aplicacao.db');
const profundo = process.argv.includes('--deep');

const tabelas = [
  'usuarios',
  'importacoes',
  'pacotes',
  'atribuicoes',
  'observacoes',
  'historico',
  'importacao_erros',
  'importacao_linhas',
  'ocorrencias'
];

// Mesma proteção da migração: somente Preview confirmado.
const confirmacao = protecao.exigirConfirmacao(false);
if (!confirmacao.ok) {
  console.error('VERIFICAÇÃO BLOQUEADA:', confirmacao.motivo);
  process.exit(1);
}

const destino = protecao.validarDestinoPreview(
  process.env[protecao.VARIAVEL_URL],
  process.env[protecao.VARIAVEL_HOST]
);
if (!destino.ok) {
  console.error('VERIFICAÇÃO BLOQUEADA:', destino.motivo);
  process.exit(1);
}

const stringConexao = process.env[protecao.VARIAVEL_URL];

function hashLinha(linha, colunas) {
  const valores = colunas.map(coluna => String(linha[coluna] ?? ''));
  return crypto.createHash('sha256').update(JSON.stringify(valores)).digest('hex');
}

(async () => {
  const sqlite = new DatabaseSync(caminhoSqlite, { readOnly: true });
  const pool = new Pool({
    connectionString: stringConexao,
    ssl: { rejectUnauthorized: true },
    max: 1,
    connectionTimeoutMillis: 10000
  });
  const cliente = await pool.connect();
  let falhas = 0;

  try {
    await cliente.query("SET LOCAL TIME ZONE 'America/Sao_Paulo'");

    const tabelasNeon = (await cliente.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'"
    )).rows.map(r => r.table_name);
    for (const tabela of [...tabelas, 'sessoes']) {
      const ok = tabelasNeon.includes(tabela);
      if (!ok) falhas++;
      console.log(`tabela ${tabela}: ${ok ? 'OK' : 'AUSENTE'}`);
    }

    console.log('\nCONTAGENS:');
    const contagens = {};
    for (const tabela of tabelas) {
      const origem = sqlite.prepare(`SELECT COUNT(*) AS n FROM ${tabela}`).get().n;
      const destino = (await cliente.query(`SELECT COUNT(*)::int AS n FROM ${tabela}`)).rows[0].n;
      contagens[tabela] = { origem, destino };
      const ok = Number(origem) === Number(destino);
      if (!ok) falhas++;
      console.log(`${tabela}: origem=${origem} destino=${destino} ${ok ? 'OK' : 'DIVERGÊNCIA'}`);
    }

    const integridadeSqlite = sqlite.prepare('PRAGMA foreign_key_check').all().length;
    console.log(`\nintegridade SQLite: ${integridadeSqlite === 0 ? 'OK' : `${integridadeSqlite} problema(s)`}`);
    if (integridadeSqlite !== 0) falhas++;

    const orfaosNeon = (await cliente.query(
      'SELECT COUNT(*)::int AS n FROM pacotes p WHERE p.importacao_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM importacoes i WHERE i.id = p.importacao_id)'
    )).rows[0].n;
    console.log(`integridade Neon (pacotes -> importacoes): ${orfaosNeon === 0 ? 'OK' : `${orfaosNeon} órfão(s)`}`);
    if (orfaosNeon !== 0) falhas++;

    console.log('\nSEQUENCES:');
    for (const tabela of tabelas) {
      const max = (await cliente.query(`SELECT COALESCE(MAX(id), 0)::bigint AS m FROM ${tabela}`)).rows[0].m;
      const seq = (await cliente.query(
        "SELECT last_value::bigint AS v FROM pg_sequences WHERE sequencename = $1",
        [`${tabela}_id_seq`]
      )).rows[0];
      const ok = seq && Number(seq.v) >= Number(max);
      if (!ok) falhas++;
      console.log(`${tabela}: max=${max} sequence=${seq ? seq.v : 'ausente'} ${ok ? 'OK' : 'DIVERGÊNCIA'}`);
    }

    if (profundo) {
      console.log('\nCONTEÚDO POR ID (sha256):');
      for (const tabela of tabelas) {
        const colunas = sqlite.prepare(`PRAGMA table_info(${tabela})`).all().map(c => c.name);
        const origem = sqlite.prepare(`SELECT ${colunas.join(', ')} FROM ${tabela} ORDER BY id`).all();
        const destino = (await cliente.query(`SELECT ${colunas.join(', ')} FROM ${tabela} ORDER BY id`)).rows;

        let divergentes = 0;
        const mapaDestino = new Map(destino.map(linha => [linha.id, linha]));
        for (const linha of origem) {
          const comparada = mapaDestino.get(linha.id);
          if (!comparada || hashLinha(linha, colunas) !== hashLinha(comparada, colunas)) divergentes++;
        }
        const ok = divergentes === 0 && origem.length === destino.length;
        if (!ok) falhas++;
        console.log(`${tabela}: ${origem.length} linha(s), ${divergentes} divergente(s) ${ok ? 'OK' : 'DIVERGÊNCIA'}`);
      }
    } else {
      console.log('\n(conteúdo detalhado não conferido; use --deep)');
    }

    console.log(`\nRESULTADO: ${falhas === 0 ? 'TUDO OK' : `${falhas} PROBLEMA(S)`}`);
    process.exitCode = falhas === 0 ? 0 : 1;
  } finally {
    cliente.release();
    sqlite.close();
    await pool.end();
  }
})().catch(erro => {
  console.error('FALHA NA VERIFICAÇÃO:', erro.message);
  process.exit(1);
});
