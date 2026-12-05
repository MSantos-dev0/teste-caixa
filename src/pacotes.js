const { db } = require('./db');

const FILTROS = {
  todos: null,
  abertos: "p.estado = 'aberto'",
  aguardando: "p.estado = 'aguardando_fechamento'",
  fechados: "p.estado = 'fechado'",
  sem_responsavel: `
    NOT EXISTS (
      SELECT 1 FROM atribuicoes a
       WHERE a.pacote_id = p.id AND a.ativo = 1
    )`,
  excluidos: 'p.excluido = 1'
};

function listarPacotes(filtro = 'todos') {
  const condicoes = [filtro === 'excluidos' ? 'p.excluido = 1' : 'p.excluido = 0'];
  const extra = FILTROS[filtro];
  if (extra && filtro !== 'excluidos') condicoes.push(extra);

  return db.prepare(`
    SELECT p.id, p.numero, p.cd, p.relacoes, p.estado, p.excluido,
           (
             SELECT u.nome
               FROM atribuicoes a
               JOIN usuarios u ON u.id = a.usuario_id
              WHERE a.pacote_id = p.id AND a.ativo = 1
           ) AS responsavel
      FROM pacotes p
     WHERE ${condicoes.join(' AND ')}
     ORDER BY p.id DESC
  `).all();
}

function buscarPorNumero(numero, incluirExcluidos = false) {
  const filtro = incluirExcluidos ? '' : ' AND excluido = 0';
  return db.prepare(`SELECT * FROM pacotes WHERE numero = ?${filtro}`).get(numero);
}

function buscarPorId(id) {
  return db.prepare('SELECT * FROM pacotes WHERE id = ?').get(id);
}

function criarPacote(numero, cd, usuarioId) {
  const info = db.prepare(`
    INSERT INTO pacotes (numero, cd, estado, criado_por)
    VALUES (?, ?, 'aberto', ?)
  `).run(numero, cd, usuarioId);
  return buscarPorId(Number(info.lastInsertRowid));
}

function atribuicaoAtual(pacoteId) {
  return db.prepare(`
    SELECT a.id, a.usuario_id, a.atribuido_por, a.criado_em, u.nome
      FROM atribuicoes a
      JOIN usuarios u ON u.id = a.usuario_id
     WHERE a.pacote_id = ? AND a.ativo = 1
  `).get(pacoteId);
}

function pacoteDoAcertador(pacoteId, usuarioId) {
  return db.prepare(`
    SELECT p.*
      FROM pacotes p
      JOIN atribuicoes a ON a.pacote_id = p.id AND a.ativo = 1
     WHERE p.id = ? AND a.usuario_id = ? AND p.excluido = 0
  `).get(pacoteId, usuarioId);
}

// Busca ampla para a tela de pesquisa: traz todos os campos relevantes do pacote.
function pesquisarPacotes(termo) {
  const valores = [];
  let condicao = '';

  if (termo) {
    condicao = `
       WHERE p.numero LIKE ?
          OR p.cd LIKE ?
          OR EXISTS (
               SELECT 1
                 FROM atribuicoes a
                 JOIN usuarios u ON u.id = a.usuario_id
                WHERE a.pacote_id = p.id AND a.ativo = 1 AND u.nome LIKE ?
             )`;
    const procurado = `%${termo}%`;
    valores.push(procurado, procurado, procurado);
  }

  return db.prepare(`
    SELECT p.*,
           (SELECT u.nome FROM atribuicoes a JOIN usuarios u ON u.id = a.usuario_id
             WHERE a.pacote_id = p.id AND a.ativo = 1) AS responsavel,
           (SELECT nome FROM usuarios WHERE id = p.criado_por) AS criado_por_nome,
           (SELECT nome FROM usuarios WHERE id = p.fechado_por) AS fechado_por_nome,
           (SELECT nome FROM usuarios WHERE id = p.excluido_por) AS excluido_por_nome,
           (SELECT nome_arquivo_original FROM importacoes WHERE id = p.importacao_id) AS importacao_nome,
           (SELECT texto FROM observacoes WHERE pacote_id = p.id ORDER BY id DESC LIMIT 1) AS observacao_texto,
           (SELECT situacao FROM observacoes WHERE pacote_id = p.id ORDER BY id DESC LIMIT 1) AS observacao_situacao
      FROM pacotes p
      ${condicao}
     ORDER BY p.id DESC
     LIMIT 200
  `).all(...valores);
}

// Completa o pacote com nomes de usuários e arquivo de importação, para a tela de designação.
function enriquecerPacote(pacote) {
  if (!pacote) return pacote;
  const nomePorId = id => id
    ? (db.prepare('SELECT nome FROM usuarios WHERE id = ?').get(id)?.nome ?? null)
    : null;

  return {
    ...pacote,
    criado_por_nome: nomePorId(pacote.criado_por),
    fechado_por_nome: nomePorId(pacote.fechado_por),
    excluido_por_nome: nomePorId(pacote.excluido_por),
    importacao_nome: pacote.importacao_id
      ? (db.prepare('SELECT nome_arquivo_original FROM importacoes WHERE id = ?')
          .get(pacote.importacao_id)?.nome_arquivo_original ?? null)
      : null
  };
}

function listarAcertadores() {
  return db.prepare(`
    SELECT id, nome, login
      FROM usuarios
     WHERE perfil = 'acertador' AND ativo = 1
     ORDER BY nome
  `).all();
}

function historicoDoPacote(pacoteId) {
  return db.prepare(`
    SELECT h.acao, h.detalhes, h.criado_em,
           COALESCE(u.nome, 'Sistema') AS usuario
      FROM historico h
      LEFT JOIN usuarios u ON u.id = h.usuario_id
     WHERE h.pacote_id = ?
     ORDER BY h.id DESC
  `).all(pacoteId);
}

function pacotesDoAcertador(usuarioId) {
  return db.prepare(`
    SELECT p.id, p.numero, p.cd, p.estado
      FROM pacotes p
      JOIN atribuicoes a ON a.pacote_id = p.id AND a.ativo = 1
     WHERE a.usuario_id = ? AND p.excluido = 0
     ORDER BY p.id DESC
  `).all(usuarioId);
}

// Troca o responsável sem apagar a atribuição anterior.
function atribuir(pacoteId, usuarioId, atribuidoPor) {
  const atual = atribuicaoAtual(pacoteId);
  const acertador = db.prepare(`
    SELECT id, nome FROM usuarios
     WHERE id = ? AND perfil = 'acertador' AND ativo = 1
  `).get(usuarioId);

  if (!acertador) throw new Error('Acertador inválido ou inativo.');
  if (atual && atual.usuario_id === acertador.id) {
    return { mudou: false, anterior: atual, nome: acertador.nome };
  }

  db.exec('BEGIN');
  try {
    if (atual) {
      db.prepare('UPDATE atribuicoes SET ativo = 0 WHERE id = ?').run(atual.id);
    }
    db.prepare(`
      INSERT INTO atribuicoes (pacote_id, usuario_id, atribuido_por, ativo)
      VALUES (?, ?, ?, 1)
    `).run(pacoteId, acertador.id, atribuidoPor);
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }

  return { mudou: true, anterior: atual, nome: acertador.nome };
}

// Exclusão lógica: o pacote sai das listas, mas dados e histórico permanecem.
function excluirPacote(pacoteId, usuarioId, motivo) {
  const pacote = db.prepare('SELECT * FROM pacotes WHERE id = ?').get(pacoteId);
  if (!pacote) return { ok: false, motivo: 'Pacote não encontrado.' };
  if (pacote.excluido) return { ok: false, motivo: 'Este pacote já está excluído.' };

  db.prepare(`
    UPDATE pacotes
       SET excluido = 1,
           excluido_em = datetime('now', 'localtime'),
           excluido_por = ?,
           motivo_exclusao = ?,
           atualizado_em = datetime('now', 'localtime')
     WHERE id = ?
  `).run(usuarioId, motivo, pacoteId);

  return { ok: true };
}

function restaurarPacote(pacoteId) {
  const pacote = db.prepare('SELECT * FROM pacotes WHERE id = ?').get(pacoteId);
  if (!pacote) return { ok: false, motivo: 'Pacote não encontrado.' };
  if (!pacote.excluido) return { ok: false, motivo: 'Este pacote não está excluído.' };

  db.prepare(`
    UPDATE pacotes
       SET excluido = 0,
           excluido_em = NULL,
           excluido_por = NULL,
           motivo_exclusao = NULL,
           atualizado_em = datetime('now', 'localtime')
     WHERE id = ?
  `).run(pacoteId);

  return { ok: true };
}

module.exports = {
  listarPacotes,
  buscarPorNumero,
  buscarPorId,
  criarPacote,
  atribuicaoAtual,
  pacoteDoAcertador,
  pesquisarPacotes,
  enriquecerPacote,
  listarAcertadores,
  historicoDoPacote,
  pacotesDoAcertador,
  atribuir,
  excluirPacote,
  restaurarPacote
};
