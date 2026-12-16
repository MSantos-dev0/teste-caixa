const { db } = require('./db');

async function observacaoEmAberta(pacoteId) {
  return db.prepare(`
    SELECT * FROM observacoes
     WHERE pacote_id = ? AND situacao = 'em_aberto'
     ORDER BY id DESC LIMIT 1
  `).get(pacoteId);
}

async function observacaoRecente(pacoteId) {
  return db.prepare(`
    SELECT o.*, COALESCE(u.nome, 'Sistema') AS usuario_nome
      FROM observacoes o
      LEFT JOIN usuarios u ON u.id = o.usuario_id
     WHERE o.pacote_id = ?
     ORDER BY o.id DESC LIMIT 1
  `).get(pacoteId);
}

async function salvarObservacao(pacoteId, usuarioId, texto) {
  const atual = await observacaoEmAberta(pacoteId);

  if (atual) {
    if (atual.texto === texto) return { mudou: false, anterior: texto, atual };
    await db.prepare(`
      UPDATE observacoes
         SET texto = ?, atualizado_em = datetime('now', 'localtime')
       WHERE id = ?
    `).run(texto, atual.id);
    return {
      mudou: true,
      anterior: atual.texto,
      atual: await db.prepare('SELECT * FROM observacoes WHERE id = ?').get(atual.id)
    };
  }

  const info = await db.prepare(`
    INSERT INTO observacoes (pacote_id, usuario_id, texto)
    VALUES (?, ?, ?)
  `).run(pacoteId, usuarioId, texto);

  return {
    mudou: true,
    anterior: '',
    atual: await db.prepare('SELECT * FROM observacoes WHERE id = ?').get(Number(info.lastInsertRowid))
  };
}

async function resolverObservacao(pacoteId, usuarioId) {
  const observacao = await observacaoEmAberta(pacoteId);
  if (!observacao) return null;
  await db.prepare(`
    UPDATE observacoes
       SET situacao = 'resolvida', resolvida_por = ?,
           resolvida_em = datetime('now', 'localtime'),
           atualizado_em = datetime('now', 'localtime')
     WHERE id = ?
  `).run(usuarioId, observacao.id);
  return observacao;
}

async function reabrirObservacao(pacoteId) {
  const observacao = await db.prepare(`
    SELECT * FROM observacoes
     WHERE pacote_id = ? AND situacao = 'resolvida'
     ORDER BY id DESC LIMIT 1
  `).get(pacoteId);
  if (!observacao) return null;
  await db.prepare(`
    UPDATE observacoes
       SET situacao = 'em_aberto', resolvida_por = NULL, resolvida_em = NULL,
           atualizado_em = datetime('now', 'localtime')
     WHERE id = ?
  `).run(observacao.id);
  return observacao;
}

// Muda o pacote para "Aguardando fechamento".
async function passarParaCaixa(pacoteId, usuarioId, confirmacao) {
  const pacote = await db.prepare('SELECT * FROM pacotes WHERE id = ?').get(pacoteId);
  if (!pacote) return { ok: false, motivo: 'Pacote não encontrado.' };
  if (pacote.excluido) return { ok: false, motivo: 'Este pacote está excluído.' };
  if (pacote.estado !== 'aberto') return { ok: false, motivo: 'Este pacote não está aberto.' };

  const observacao = await observacaoEmAberta(pacoteId);
  if (observacao && confirmacao !== 'sim') {
    return { ok: false, motivo: 'Não foi possível passar: a pendência ainda está em aberto.' };
  }

  await db.transacao(async () => {
    if (observacao) {
      await db.prepare(`
        UPDATE observacoes
           SET situacao = 'resolvida', resolvida_por = ?,
               resolvida_em = datetime('now', 'localtime'),
               atualizado_em = datetime('now', 'localtime')
         WHERE id = ?
      `).run(usuarioId, observacao.id);
    }
    await db.prepare(`
      UPDATE pacotes
         SET estado = 'aguardando_fechamento',
             atualizado_em = datetime('now', 'localtime')
       WHERE id = ?
    `).run(pacoteId);
  });

  return { ok: true, resolveu: !!observacao, observacao };
}

async function devolverParaAberto(pacoteId) {
  const pacote = await db.prepare('SELECT * FROM pacotes WHERE id = ?').get(pacoteId);
  if (!pacote) return { ok: false, motivo: 'Pacote não encontrado.' };
  if (pacote.excluido) return { ok: false, motivo: 'Este pacote está excluído.' };
  if (pacote.estado !== 'aguardando_fechamento') {
    return { ok: false, motivo: 'Só é possível devolver um pacote que está aguardando fechamento.' };
  }

  const observacao = await db.transacao(async () => {
    await db.prepare(`
      UPDATE pacotes
         SET estado = 'aberto', atualizado_em = datetime('now', 'localtime')
       WHERE id = ?
    `).run(pacoteId);
    return reabrirObservacao(pacoteId);
  });
  return { ok: true, observacao };
}

async function fecharPacote(pacoteId, usuarioId) {
  const pacote = await db.prepare('SELECT * FROM pacotes WHERE id = ?').get(pacoteId);
  if (!pacote) return { ok: false, motivo: 'Pacote não encontrado.' };
  if (pacote.excluido) return { ok: false, motivo: 'Este pacote está excluído.' };
  if (pacote.estado !== 'aguardando_fechamento') {
    return { ok: false, motivo: 'Só é possível fechar um pacote que está aguardando fechamento.' };
  }

  await db.prepare(`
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
