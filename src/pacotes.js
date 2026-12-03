const { db } = require('./db');

const FILTROS = {
  todos: '',
  abertos: "WHERE p.estado = 'aberto'",
  aguardando: "WHERE p.estado = 'aguardando_fechamento'",
  fechados: "WHERE p.estado = 'fechado'",
  sem_responsavel: `
    WHERE NOT EXISTS (
      SELECT 1 FROM atribuicoes a
       WHERE a.pacote_id = p.id AND a.ativo = 1
    )`
};

function listarPacotes(filtro = 'todos') {
  const where = FILTROS[filtro] ?? FILTROS.todos;
  return db.prepare(`
    SELECT p.id, p.numero, p.cd, p.estado,
           (
             SELECT u.nome
               FROM atribuicoes a
               JOIN usuarios u ON u.id = a.usuario_id
              WHERE a.pacote_id = p.id AND a.ativo = 1
           ) AS responsavel
      FROM pacotes p
      ${where}
     ORDER BY p.id DESC
  `).all();
}

function buscarPorNumero(numero) {
  return db.prepare('SELECT * FROM pacotes WHERE numero = ?').get(numero);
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
     WHERE p.id = ? AND a.usuario_id = ?
  `).get(pacoteId, usuarioId);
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
     WHERE a.usuario_id = ?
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

module.exports = {
  listarPacotes,
  buscarPorNumero,
  buscarPorId,
  criarPacote,
  atribuicaoAtual,
  pacoteDoAcertador,
  listarAcertadores,
  historicoDoPacote,
  pacotesDoAcertador,
  atribuir
};
