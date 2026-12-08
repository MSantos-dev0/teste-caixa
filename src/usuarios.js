const { db } = require('./db');

const LOGIN_SISTEMA = 'sistema@caixalog';

function registrar(usuarioId, acao, detalhes) {
  db.prepare(
    'INSERT INTO historico (pacote_id, usuario_id, acao, detalhes) VALUES (NULL, ?, ?, ?)'
  ).run(usuarioId, acao, detalhes);
}

// Apaga o usuário da lista, mas preserva os registros transferindo os vínculos.
function excluirUsuario(id) {
  const usuario = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(id);
  if (!usuario) return { ok: false, motivo: 'Usuário não encontrado.' };
  if (usuario.login === LOGIN_SISTEMA) {
    return { ok: false, motivo: 'O usuário técnico não pode ser apagado.' };
  }

  const sistema = db.prepare('SELECT id FROM usuarios WHERE login = ?').get(LOGIN_SISTEMA);
  if (!sistema) return { ok: false, motivo: 'Usuário técnico não encontrado.' };
  if (id === sistema.id) return { ok: false, motivo: 'O usuário técnico não pode ser apagado.' };

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(id);

    db.prepare('UPDATE usuarios SET criado_por = ? WHERE criado_por = ?').run(sistema.id, id);
    db.prepare('UPDATE pacotes SET criado_por = ? WHERE criado_por = ?').run(sistema.id, id);
    db.prepare('UPDATE pacotes SET fechado_por = ? WHERE fechado_por = ?').run(sistema.id, id);
    db.prepare('UPDATE pacotes SET excluido_por = ? WHERE excluido_por = ?').run(sistema.id, id);

    db.prepare(`
      UPDATE atribuicoes
         SET usuario_id = ?, atribuido_por = ?
       WHERE usuario_id = ? OR atribuido_por = ?
    `).run(sistema.id, sistema.id, id, id);

    db.prepare(`
      UPDATE observacoes
         SET usuario_id = ?, resolvida_por = ?
       WHERE usuario_id = ? OR resolvida_por = ?
    `).run(sistema.id, sistema.id, id, id);

    db.prepare('UPDATE historico SET usuario_id = ? WHERE usuario_id = ?').run(sistema.id, id);
    db.prepare('UPDATE importacoes SET usuario_id = ? WHERE usuario_id = ?').run(sistema.id, id);

    db.prepare('DELETE FROM usuarios WHERE id = ?').run(id);

    registrar(sistema.id, 'usuario_excluido',
      `Usuário ${usuario.login} apagado. Vínculos preservados com o usuário técnico.`);

    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }

  return { ok: true };
}

module.exports = { excluirUsuario, LOGIN_SISTEMA };
