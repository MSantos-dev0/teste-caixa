const { db } = require('./db');
const { tokenAleatorio, igualdadeSegura } = require('./seguranca');

const HORAS_DA_SESSAO = 8;

async function criarSessao(usuarioId) {
  const token = tokenAleatorio();
  const csrf = tokenAleatorio();
  const expira = new Date(Date.now() + HORAS_DA_SESSAO * 60 * 60 * 1000).toISOString();

  await db.prepare(
    'INSERT INTO sessoes (token, usuario_id, csrf_token, expira_em) VALUES (?, ?, ?, ?)'
  ).run(token, usuarioId, csrf, expira);

  // Limpeza separada e não bloqueante: não roda em cada consulta de sessão.
  void limparSessoesExpiradas().catch(() => {});

  return { token, csrf };
}

// Remove somente sessões expiradas. Pode ser chamada no startup local ou por
// uma rotina agendada; sessões válidas nunca são removidas.
async function limparSessoesExpiradas() {
  const resultado = await db.prepare('DELETE FROM sessoes WHERE expira_em < ?')
    .run(new Date().toISOString());
  return resultado.rowCount || 0;
}

function cookiesDaRequisicao(req) {
  const resultado = {};
  for (const parte of String(req.headers.cookie || '').split(';')) {
    const indice = parte.indexOf('=');
    if (indice === -1) continue;
    const nome = parte.slice(0, indice).trim();
    const valor = parte.slice(indice + 1).trim();
    if (nome) resultado[nome] = decodeURIComponent(valor);
  }
  return resultado;
}

async function buscarSessao(req) {
  const cookies = cookiesDaRequisicao(req);
  const token = cookies.acsid;
  if (!token) return null;

  // A expiração é validada na consulta; a limpeza de expiradas não roda a cada requisição.
  const sessao = await db.prepare(`
    SELECT s.token, s.csrf_token, s.expira_em,
           u.id AS usuario_id, u.nome, u.login, u.perfil, u.ativo,
           u.trocar_senha_primeiro_acesso
      FROM sessoes s
      JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.token = ? AND s.expira_em > ?
  `).get(token, new Date().toISOString());

  if (!sessao || !sessao.ativo) return null;
  return sessao;
}

async function destruirSessao(req) {
  const cookies = cookiesDaRequisicao(req);
  if (cookies.acsid) {
    await db.prepare('DELETE FROM sessoes WHERE token = ?').run(cookies.acsid);
  }
}

function validarCsrf(sessao, enviado) {
  return igualdadeSegura(sessao.csrf_token, enviado);
}

module.exports = {
  criarSessao,
  buscarSessao,
  destruirSessao,
  limparSessoesExpiradas,
  validarCsrf,
  cookiesDaRequisicao
};
