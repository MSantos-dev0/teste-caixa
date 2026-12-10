const { db } = require('./db');

// Um pacote pertence ao Acerto apenas quando a Rota contém "CD" como palavra.
function ehRotaCd(rota) {
  return /(^|[^A-Za-z0-9])CD([^A-Za-z0-9]|$)/i.test(String(rota ?? '').trim());
}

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
  fechados_caixa: "p.estado = 'fechado' AND p.fechado_por IS NULL",
  excluidos: 'p.excluido = 1'
};

function listarPacotes(filtro = 'todos') {
  const condicoes = [filtro === 'excluidos' ? 'p.excluido = 1' : 'p.excluido = 0'];
  const extra = FILTROS[filtro];
  if (extra && filtro !== 'excluidos') condicoes.push(extra);

  // Pacotes ainda sem acertador ficam fora da listagem normal, mas continuam
  // disponíveis na contagem "Sem responsável" e na Pesquisa.
  if (filtro !== 'sem_responsavel' && filtro !== 'excluidos') {
    condicoes.push(`EXISTS (SELECT 1 FROM atribuicoes a WHERE a.pacote_id = p.id AND a.ativo = 1)`);
  }

  return db.prepare(`
    SELECT p.id, p.numero, p.cd, p.relacoes, p.valor_cents, p.estado, p.excluido,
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

function contarPorAcertador() {
  return db.prepare(`
    SELECT u.id, u.nome, u.login,
           (SELECT COUNT(*) FROM atribuicoes a
             WHERE a.usuario_id = u.id AND a.ativo = 1) AS total,
           (SELECT COUNT(*) FROM atribuicoes a
             JOIN observacoes o ON o.pacote_id = a.pacote_id
            WHERE a.usuario_id = u.id AND a.ativo = 1) AS com_observacao
      FROM usuarios u
     WHERE u.perfil = 'acertador' AND u.login <> 'sistema@caixalog'
     ORDER BY u.nome
  `).all();
}

// Todos os pacotes atualmente vinculados ao acertador, inclusive fechados.
function pacotesDoAcertadorTodos(usuarioId) {
  return db.prepare(`
    SELECT p.id, p.numero, p.cd, p.relacoes, p.valor_cents, p.estado,
           p.criado_em, a.criado_em AS designado_em
      FROM pacotes p
      JOIN atribuicoes a ON a.pacote_id = p.id AND a.ativo = 1
     WHERE a.usuario_id = ? AND p.excluido = 0
     ORDER BY p.id DESC
  `).all(usuarioId);
}

function resumoDoAcertador(usuarioId) {
  const pacotes = pacotesDoAcertadorTodos(usuarioId);
  return {
    totalPacotes: pacotes.length,
    totalRelacoes: pacotes.reduce((soma, p) => soma + (Number(p.relacoes) || 0), 0),
    valorTotalCents: pacotes.reduce((soma, p) => soma + (Number(p.valor_cents) || 0), 0)
  };
}

function registrar(usuarioId, acao, detalhes) {
  db.prepare(`
    INSERT INTO historico (pacote_id, usuario_id, acao, detalhes)
    VALUES (NULL, ?, ?, ?)
  `).run(usuarioId ?? null, acao, detalhes ?? null);
}

// Remove pacotes cuja Rota não contém "CD". Chamado na inicialização.
function limparPacotesNaoCd() {
  const linhas = db.prepare('SELECT id, cd FROM pacotes WHERE excluido = 0').all();
  const ids = linhas.filter(linha => !ehRotaCd(linha.cd)).map(linha => linha.id);
  if (ids.length === 0) return 0;

  db.exec('BEGIN');
  try {
    for (let inicio = 0; inicio < ids.length; inicio += 400) {
      const lote = ids.slice(inicio, inicio + 400);
      const marcas = lote.map(() => '?').join(',');
      db.prepare(`DELETE FROM historico WHERE pacote_id IN (${marcas})`).run(...lote);
      db.prepare(`DELETE FROM observacoes WHERE pacote_id IN (${marcas})`).run(...lote);
      db.prepare(`DELETE FROM atribuicoes WHERE pacote_id IN (${marcas})`).run(...lote);
      db.prepare(`DELETE FROM ocorrencias WHERE pacote_id IN (${marcas})`).run(...lote);
      db.prepare(`DELETE FROM pacotes WHERE id IN (${marcas})`).run(...lote);
    }
    registrar(null, 'pacotes_nao_cd_removidos',
      `${ids.length} pacote(s) sem "CD" na Rota removidos do banco.`);
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }

  return ids.length;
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

// Exclusão permanente: apaga o pacote e tudo que está ligado a ele.
// Fica apenas um registro global da exclusão, para auditoria.
function excluirPacotePermanentemente(pacoteId, usuarioId, motivo, usarTransacao = true) {
  const pacote = db.prepare('SELECT * FROM pacotes WHERE id = ?').get(pacoteId);
  if (!pacote) return { ok: false, motivo: 'Pacote não encontrado.' };

  if (usarTransacao) db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM historico WHERE pacote_id = ?').run(pacoteId);
    db.prepare('DELETE FROM observacoes WHERE pacote_id = ?').run(pacoteId);
    db.prepare('DELETE FROM atribuicoes WHERE pacote_id = ?').run(pacoteId);
    db.prepare('DELETE FROM ocorrencias WHERE pacote_id = ?').run(pacoteId);
    db.prepare('DELETE FROM pacotes WHERE id = ?').run(pacoteId);

    db.prepare(`
      INSERT INTO historico (pacote_id, usuario_id, acao, detalhes)
      VALUES (NULL, ?, 'pacote_excluido', ?)
    `).run(
      usuarioId ?? null,
      `Pacote ${pacote.numero} (${pacote.cd}) excluído permanentemente. Motivo: ${motivo}`
    );

    if (usarTransacao) db.exec('COMMIT');
  } catch (erro) {
    if (usarTransacao) db.exec('ROLLBACK');
    throw erro;
  }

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
  ehRotaCd,
  listarAcertadores,
  contarPorAcertador,
  pacotesDoAcertadorTodos,
  resumoDoAcertador,
  limparPacotesNaoCd,
  historicoDoPacote,
  pacotesDoAcertador,
  atribuir,
  excluirPacotePermanentemente
};
