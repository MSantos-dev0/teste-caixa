const { db } = require('./db');

const LOGIN_SISTEMA = 'sistema@caixalog';

async function registrar(usuarioId, acao, detalhes) {
  await db.prepare(
    'INSERT INTO historico (pacote_id, usuario_id, acao, detalhes) VALUES (NULL, ?, ?, ?)'
  ).run(usuarioId, acao, detalhes);
}

// Apaga o usuário da lista, mas preserva os registros transferindo os vínculos.
async function excluirUsuario(id) {
  const usuario = await db.prepare('SELECT * FROM usuarios WHERE id = ?').get(id);
  if (!usuario) return { ok: false, motivo: 'Usuário não encontrado.' };
  if (usuario.login === LOGIN_SISTEMA) {
    return { ok: false, motivo: 'O usuário técnico não pode ser apagado.' };
  }

  const sistema = await db.prepare('SELECT id FROM usuarios WHERE login = ?').get(LOGIN_SISTEMA);
  if (!sistema) return { ok: false, motivo: 'Usuário técnico não encontrado.' };
  if (id === sistema.id) return { ok: false, motivo: 'O usuário técnico não pode ser apagado.' };

  await db.transacao(async () => {
    await db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(id);

    await db.prepare('UPDATE usuarios SET criado_por = ? WHERE criado_por = ?').run(sistema.id, id);
    await db.prepare('UPDATE pacotes SET criado_por = ? WHERE criado_por = ?').run(sistema.id, id);
    await db.prepare('UPDATE pacotes SET fechado_por = ? WHERE fechado_por = ?').run(sistema.id, id);
    await db.prepare('UPDATE pacotes SET excluido_por = ? WHERE excluido_por = ?').run(sistema.id, id);

    await db.prepare(`
      UPDATE atribuicoes
         SET usuario_id = ?, atribuido_por = ?
       WHERE usuario_id = ? OR atribuido_por = ?
    `).run(sistema.id, sistema.id, id, id);

    await db.prepare(`
      UPDATE observacoes
         SET usuario_id = ?, resolvida_por = ?
       WHERE usuario_id = ? OR resolvida_por = ?
    `).run(sistema.id, sistema.id, id, id);

    await db.prepare('UPDATE historico SET usuario_id = ? WHERE usuario_id = ?').run(sistema.id, id);
    await db.prepare('UPDATE importacoes SET usuario_id = ? WHERE usuario_id = ?').run(sistema.id, id);

    await db.prepare('DELETE FROM usuarios WHERE id = ?').run(id);

    await registrar(sistema.id, 'usuario_excluido',
      `Usuário ${usuario.login} apagado. Vínculos preservados com o usuário técnico.`);
  });

  return { ok: true };
}

module.exports = { excluirUsuario, LOGIN_SISTEMA };
