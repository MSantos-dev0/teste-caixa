// Proteção de destino: impede que uma migração ou verificação atinja o Neon
// Production por engano. Nunca exibe usuário, senha ou connection string.
//
// A prova de destino é a correspondência EXATA entre o host da connection
// string e NEON_PREVIEW_HOST, configurado à parte no ambiente. O nome do banco
// ou do usuário NÃO é usado para comprovar que o destino é Preview.

const VARIAVEL_URL = 'NEON_PREVIEW_DIRECT_URL';
const VARIAVEL_HOST = 'NEON_PREVIEW_HOST';
const VARIAVEL_CONFIRMACAO = 'CONFIRMAR_DESTINO_PREVIEW';
const VALOR_CONFIRMACAO = 'preview';

function hostValido(host) {
  return /^[a-z0-9][a-z0-9.-]*\.aws\.neon\.tech$/i.test(host) &&
    !/pooler/i.test(host) &&
    !/\.\./.test(host);
}

function resumoSeguro(url) {
  const partes = url.hostname.split('.');
  const hostMascarado = partes.length >= 3
    ? `${partes[0].slice(0, 3)}***.${partes.slice(-2).join('.')}`
    : '***';
  const banco = decodeURIComponent(url.pathname.replace(/^\//, ''));
  return `host=${hostMascarado} banco=${banco}`;
}

function validarDestinoPreview(stringConexao, hostAutorizado) {
  if (!stringConexao || typeof stringConexao !== 'string') {
    return { ok: false, motivo: `${VARIAVEL_URL} não definida.` };
  }

  if (!hostAutorizado || typeof hostAutorizado !== 'string') {
    return { ok: false, motivo: `${VARIAVEL_HOST} não definida: host exato do Preview é obrigatório.` };
  }

  const hostEsperado = hostAutorizado.trim().toLowerCase();
  if (!hostValido(hostEsperado)) {
    return {
      ok: false,
      motivo: `${VARIAVEL_HOST} não é um host de endpoint direto do Neon válido.`
    };
  }

  let url;
  try {
    url = new URL(stringConexao);
  } catch (erro) {
    return { ok: false, motivo: `${VARIAVEL_URL} não é uma URL válida.` };
  }

  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    return { ok: false, motivo: 'A conexão deve usar postgresql://.' };
  }

  if (url.hostname.toLowerCase() !== hostEsperado) {
    return {
      ok: false,
      motivo: 'Host da conexão não corresponde EXATAMENTE ao endpoint Preview autorizado. ' +
              'Operação abortada.'
    };
  }

  if (/pooler/i.test(url.hostname)) {
    return { ok: false, motivo: 'A migração exige a connection string DIRETA (sem -pooler).' };
  }

  const banco = decodeURIComponent(url.pathname.replace(/^\//, ''));
  const usuario = decodeURIComponent(url.username || '');
  const marcaProducao = /(^|[_\-.])(prod|production|main)([_\-.]|$)/i;

  if (marcaProducao.test(banco) || marcaProducao.test(usuario)) {
    return { ok: false, motivo: 'A conexão contém marcação de Production/Main e foi rejeitada.' };
  }

  if ((url.searchParams.get('sslmode') || '').toLowerCase() === 'disable') {
    return { ok: false, motivo: 'Conexão sem SSL não é permitida.' };
  }

  return { ok: true, resumo: resumoSeguro(url) };
}

function exigirConfirmacao(exigirFlagMigracao = true) {
  if (exigirFlagMigracao && process.env.EXECUTAR_MIGRACAO !== '1') {
    return { ok: false, motivo: 'EXECUTAR_MIGRACAO=1 é obrigatório.' };
  }
  if (process.env[VARIAVEL_CONFIRMACAO] !== VALOR_CONFIRMACAO) {
    return {
      ok: false,
      motivo: `${VARIAVEL_CONFIRMACAO}=${VALOR_CONFIRMACAO} é obrigatório para confirmar o destino Preview.`
    };
  }
  return { ok: true };
}

module.exports = {
  VARIAVEL_URL,
  VARIAVEL_HOST,
  VARIAVEL_CONFIRMACAO,
  VALOR_CONFIRMACAO,
  validarDestinoPreview,
  exigirConfirmacao
};
