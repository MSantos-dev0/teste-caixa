const crypto = require('node:crypto');

// A senha nunca fica salva como texto. Guardamos "sal:hash".
function hashSenha(senha) {
  const sal = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(senha), sal, 64).toString('hex');
  return `${sal}:${hash}`;
}

function verificarSenha(senha, armazenado) {
  const partes = String(armazenado || '').split(':');
  if (partes.length !== 2) return false;
  const [sal, hash] = partes;
  const calculado = crypto.scryptSync(String(senha), sal, 64);
  const esperado = Buffer.from(hash, 'hex');
  if (calculado.length !== esperado.length) return false;
  return crypto.timingSafeEqual(calculado, esperado);
}

function tokenAleatorio() {
  return crypto.randomBytes(32).toString('hex');
}

function senhaAleatoria(tamanho = 16) {
  const grupos = [
    'ABCDEFGHJKLMNPQRSTUVWXYZ',
    'abcdefghijkmnopqrstuvwxyz',
    '23456789',
    '!@#$%&*'
  ];
  let senha = '';
  for (let i = 0; i < tamanho; i++) {
    const grupo = grupos[i % grupos.length];
    senha += grupo[crypto.randomInt(0, grupo.length)];
  }
  const caracteres = senha.split('');
  for (let i = caracteres.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [caracteres[i], caracteres[j]] = [caracteres[j], caracteres[i]];
  }
  return caracteres.join('');
}

// Protege contra dados enviados pelo navegador aparecerem como HTML.
function esc(valor) {
  return String(valor ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function igualdadeSegura(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

module.exports = {
  hashSenha,
  verificarSenha,
  tokenAleatorio,
  senhaAleatoria,
  esc,
  igualdadeSegura
};
