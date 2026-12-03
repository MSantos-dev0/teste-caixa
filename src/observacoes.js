const { db } = require('./db');

function observacaoEmAberta(pacoteId) {
  return db.prepare(`
    SELECT * FROM observacoes
     WHERE pacote_id = ? AND situacao = 'em_aberto'
     ORDER BY id DESC LIMIT 1
  `).get(pacoteId);
}

function observacaoRecente(pacoteId) {
  return db.prepare(`
    SELECT o.*, COALESCE(u.nome, 'Sistema') AS usuario_nome
      FROM observacoes o
      LEFT JOIN usuarios u ON u.id = o.usuario_id
     WHERE o.pacote_id = ?
     ORDER BY o.id DESC LIMIT 1
  `).get(pacoteId);
}

function salvarObservacao(pacoteId, usuarioId, texto) {
  const atual = observacaoEmAberta(pacoteId);

  if (atual) {
    if (atual.texto === texto) return { mudou: false, anterior: texto, atual };
    db.prepare(`
      UPDATE observacoes
         SET texto = ?, atualizado_em = datetime('now', 'localtime')
       WHERE id = ?
    `).run(texto, atual.id);
    return {
      mudou: true,
      anterior: atual.texto,
      atual: db.prepare('SELECT * FROM observacoes WHERE id = ?').get(atual.id)
    };
  }

  const info = db.prepare(`
    INSERT INTO observacoes (pacote_id, usuario_id, texto)
    VALUES (?, ?, ?)
  `).run(pacoteId, usuarioId, texto);

  return {
    mudou: true,
    anterior: '',
    atual: db.prepare('SELECT * FROM observacoes WHERE id = ?').get(Number(info.lastInsertRowid))
  };
}

function resolverObservacao(pacoteId, usuarioId) {
  const observacao = observacaoEmAberta(pacoteId);
  if (!observacao) return null;
  db.prepare(`
    UPDATE observacoes
       SET situacao = 'resolvida', resolvida_por = ?,
           resolvida_em = datetime('now', 'localtime'),
           atualizado_em = datetime('now', 'localtime')
     WHERE id = ?
  `).run(usuarioId, observacao.id);
  return observacao;
}

function reabrirObservacao(pacoteId) {
  const observacao = db.prepare(`
    SELECT * FROM observacoes
     WHERE pacote_id = ? AND situacao = 'resolvida'
     ORDER BY id DESC LIMIT 1
  `).get(pacoteId);
  if (!observacao) return null;
  db.prepare(`
    UPDATE observacoes
       SET situacao = 'em_aberto', resolvida_por = NULL, resolvida_em = NULL,
           atualizado_em = datetime('now', 'localtime')
     WHERE id = ?
  `).run(observacao.id);
  return observacao;
}

// Muda o pacote para "Aguardando fechamento".
// Se houver observação em aberto, exige confirmacao === 'sim'.
function passarParaCaixa(pacoteId, usuarioId, confirmacao) {
  const pacote = db.prepare('SELECT * FROM pacotes WHERE id = ?').get(pacoteId);
  if (!pacote) return { ok: false, motivo: 'Pacote não encontrado.' };
  if (pacote.excluido) return { ok: false, motivo: 'Este pacote está excluído.' };
  if (pacote.estado !== 'aberto') return { ok: false, motivo: 'Este pacote não está aberto.' };

  const observacao = observacaoEmAberta(pacoteId);
  if (observacao && confirmacao !== 'sim') {
    return { ok: false, motivo: 'Não foi possível passar: a pendência ainda está em aberto.' };
  }

  db.exec('BEGIN');
  try {
    if (observacao) {
      db.prepare(`
        UPDATE observacoes
           SET situacao = 'resolvida', resolvida_por = ?,
               resolvida_em = datetime('now', 'localtime'),
               atualizado_em = datetime('now', 'localtime')
         WHERE id = ?
      `).run(usuarioId, observacao.id);
    }
    db.prepare(`
      UPDATE pacotes
         SET estado = 'aguardando_fechamento',
             atualizado_em = datetime('now', 'localtime')
       WHERE id = ?
    `).run(pacoteId);
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }

  return { ok: true, resolveu: !!observacao, observacao };
}

// Somente o administrador devolve. A observação volta a ficar editável.
function devolverParaAberto(pacoteId) {
  const pacote = db.prepare('SELECT * FROM pacotes WHERE id = ?').get(pacoteId);
  if (!pacote) return { ok: false, motivo: 'Pacote não encontrado.' };
  if (pacote.excluido) return { ok: false, motivo: 'Este pacote está excluído.' };
  if (pacote.estado !== 'aguardando_fechamento') {
    return { ok: false, motivo: 'Só é possível devolver um pacote que está aguardando fechamento.' };
  }

  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE pacotes
         SET estado = 'aberto', atualizado_em = datetime('now', 'localtime')
       WHERE id = ?
    `).run(pacoteId);
    const observacao = reabrirObservacao(pacoteId);
    db.exec('COMMIT');
    return { ok: true, observacao };
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}

// Fechamento manual, somente pelo administrador. Reabertura é bloqueada no banco.
function fecharPacote(pacoteId, usuarioId) {
  const pacote = db.prepare('SELECT * FROM pacotes WHERE id = ?').get(pacoteId);
  if (!pacote) return { ok: false, motivo: 'Pacote não encontrado.' };
  if (pacote.excluido) return { ok: false, motivo: 'Este pacote está excluído.' };
  if (pacote.estado !== 'aguardando_fechamento') {
    return { ok: false, motivo: 'Só é possível fechar um pacote que está aguardando fechamento.' };
  }

  db.prepare(`
    UPDATE pacotes
       SET estado = 'fechado',
           fechado_em = datetime('now', 'localtime'),
           fechado_por = ?,
           atualizado_em = datetime('now', 'localtime')
     WHERE id = ?
  `).run(usuarioId, pacoteId);

  return { ok: true };
}

module.exports = {
  observacaoEmAberta,
  observacaoRecente,
  salvarObservacao,
  resolverObservacao,
  reabrirObservacao,
  passarParaCaixa,
  devolverParaAberto,
  fecharPacote
};
