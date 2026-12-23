// Migração SQLite -> Neon PostgreSQL (branch PREVIEW).
// ATENÇÃO: este script NÃO é executado automaticamente e NUNCA altera o SQLite.
// Para rodar, defina NEON_PREVIEW_DIRECT_URL, NEON_PREVIEW_HOST,
// EXECUTAR_MIGRACAO=1 e CONFIRMAR_DESTINO_PREVIEW=preview.
// Tudo acontece em uma única transação: qualquer falha faz ROLLBACK completo.

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Pool } = require('pg');
const protecao = require('./proteger-destino');

const raiz = path.join(__dirname, '..');
const caminhoSqlite = path.join(raiz, 'storage', 'aplicacao.db');
const arquivoSchema = path.join(raiz, 'migrations', '001_schema.sql');

// Ordem respeita as chaves estrangeiras: usuarios -> importacoes -> pacotes -> ...
// sessoes NÃO é migrada: os usuários devem fazer login novamente no Neon.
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

const TAMANHO_LOTE = 200;

if (process.env.EXECUTAR_MIGRACAO !== '1') {
  console.log('MIGRAÇÃO NÃO EXECUTADA.');
  console.log(`Para executar, configure ${protecao.VARIAVEL_URL}, ${protecao.VARIAVEL_HOST}, EXECUTAR_MIGRACAO=1 e ${protecao.VARIAVEL_CONFIRMACAO}=${protecao.VALOR_CONFIRMACAO}.`);
  console.log('O SQLite original não será modificado e as sessões antigas não serão copiadas.');
  process.exit(0);
}

// Validação ANTES de abrir qualquer conexão, transação ou executar SQL.
const confirmacao = protecao.exigirConfirmacao();
if (!confirmacao.ok) {
  console.error('MIGRAÇÃO BLOQUEADA:', confirmacao.motivo);
  process.exit(1);
}

const destino = protecao.validarDestinoPreview(
  process.env[protecao.VARIAVEL_URL],
  process.env[protecao.VARIAVEL_HOST]
);
if (!destino.ok) {
  console.error('MIGRAÇÃO BLOQUEADA:', destino.motivo);
  process.exit(1);
}

const stringConexao = process.env[protecao.VARIAVEL_URL];
console.log('Destino confirmado (Preview):', destino.resumo);

function colunasIguais(origem, destino) {
  const a = [...origem].sort();
  const b = [...destino].sort();
  return a.length === b.length && a.every((valor, indice) => valor === b[indice]);
}

function mesmoConteudo(linhaOrigem, linhaDestino, colunas) {
  return colunas.every(coluna =>
    String(linhaOrigem[coluna] ?? '') === String(linhaDestino[coluna] ?? '')
  );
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
  let transacaoAberta = false;

  try {
    // Integridade de origem antes de qualquer escrita.
    const orfaos = sqlite.prepare('PRAGMA foreign_key_check').all();
    if (orfaos.length > 0) {
      throw new Error(`SQLite tem ${orfaos.length} referência(s) quebrada(s). Migração abortada.`);
    }

    await cliente.query('BEGIN');
    transacaoAberta = true;
    await cliente.query("SET LOCAL TIME ZONE 'America/Sao_Paulo'");

    const schema = fs.readFileSync(arquivoSchema, 'utf8');
    await cliente.query(schema);
    console.log('Schema aplicado na branch preview.');

    const contagensOrigem = {};

    for (const tabela of tabelas) {
      const colunas = sqlite.prepare(`PRAGMA table_info(${tabela})`).all().map(c => c.name);
      const colunasDestino = (await cliente.query(
        'SELECT column_name FROM information_schema.columns WHERE table_name = $1',
        [tabela]
      )).rows.map(r => r.column_name);

      if (!colunasIguais(colunas, colunasDestino)) {
        throw new Error(`Colunas divergentes em ${tabela}: SQLite=${colunas.join(',')} Neon=${colunasDestino.join(',')}`);
      }

      const linhas = sqlite.prepare(`SELECT ${colunas.join(', ')} FROM ${tabela}`).all();
      contagensOrigem[tabela] = linhas.length;

      let inseridos = 0;
      let jaExistentes = 0;

      for (let inicio = 0; inicio < linhas.length; inicio += TAMANHO_LOTE) {
        const lote = linhas.slice(inicio, inicio + TAMANHO_LOTE);
        const ids = lote.map(linha => linha.id).filter(id => id !== undefined && id !== null);

        // Reexecução segura: se o ID já existe, confere o conteúdo antes de ignorar.
        if (ids.length > 0) {
          const encontrados = (await cliente.query(
            `SELECT id FROM ${tabela} WHERE id = ANY($1::integer[])`, [ids]
          )).rows.map(r => r.id);

          for (const id of encontrados) {
            const origem = lote.find(linha => linha.id === id);
            const destino = (await cliente.query(
              `SELECT ${colunas.join(', ')} FROM ${tabela} WHERE id = $1`, [id]
            )).rows[0];
            if (!destino || !mesmoConteudo(origem, destino, colunas)) {
              throw new Error(
                `ID ${id} de ${tabela} já existe no Neon com conteúdo diferente. ` +
                'Migração abortada para não sobrescrever dados.'
              );
            }
            jaExistentes++;
          }
        }

        const valores = [];
        const grupos = lote.map((linha, indiceLinha) => {
          const marcadores = colunas.map((coluna, indiceColuna) => {
            valores.push(linha[coluna]);
            return `$${indiceLinha * colunas.length + indiceColuna + 1}`;
          });
          return `(${marcadores.join(', ')})`;
        });

        const sql = `INSERT INTO ${tabela} (${colunas.join(', ')}) VALUES ${grupos.join(', ')} ON CONFLICT (id) DO NOTHING`;
        const resultado = await cliente.query(sql, valores);
        inseridos += resultado.rowCount;
      }

      // Ajusta a sequence para novos cadastros não colidirem com os IDs migrados.
      await cliente.query(`
        SELECT setval(pg_get_serial_sequence('${tabela}', 'id'),
                      GREATEST(COALESCE((SELECT MAX(id) FROM ${tabela}), 1), 1))
      `);

      console.log(`${tabela}: ${linhas.length} linha(s) na origem, ${inseridos} inserida(s), ${jaExistentes} já existente(s) e conferida(s).`);
    }

    console.log('\nVERIFICAÇÃO DE CONTAGENS:');
    let divergencia = false;
    for (const tabela of tabelas) {
      const destino = (await cliente.query(`SELECT COUNT(*) AS n FROM ${tabela}`)).rows[0].n;
      const origem = contagensOrigem[tabela];
      const ok = Number(origem) === Number(destino);
      if (!ok) divergencia = true;
      console.log(`${tabela}: origem=${origem} destino=${destino} ${ok ? 'OK' : 'DIVERGÊNCIA'}`);
    }
    if (divergencia) throw new Error('Divergência de contagens. A transação será desfeita.');

    const orfaosNeon = (await cliente.query(
      'SELECT COUNT(*)::int AS n FROM pacotes p WHERE p.importacao_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM importacoes i WHERE i.id = p.importacao_id)'
    )).rows[0].n;
    if (orfaosNeon !== 0) throw new Error(`Neon tem ${orfaosNeon} pacote(s) com importação inexistente.`);

    await cliente.query('COMMIT');
    transacaoAberta = false;
    console.log('\nMIGRAÇÃO CONCLUÍDA E CONFIRMADA (COMMIT).');
    console.log('Sessões antigas NÃO foram migradas: os usuários devem entrar novamente.');
  } catch (erro) {
    if (transacaoAberta) {
      await cliente.query('ROLLBACK');
      console.error('ROLLBACK executado: nenhuma alteração permaneceu no Neon.');
    }
    throw erro;
  } finally {
    cliente.release();
    sqlite.close();
    await pool.end();
  }
})().catch(erro => {
  console.error('FALHA NA MIGRAÇÃO:', erro.message);
  process.exit(1);
});
