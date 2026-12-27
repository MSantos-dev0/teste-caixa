const { db } = require('./db');

function agoraLocal() {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false
  }).format(new Date()).replace('T', ' ');
}

// Padrão brasileiro DD/MM/YYYY, com validação de calendário real.
function validarData(texto) {
  const valor = String(texto ?? '').trim();
  const partes = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(valor);
  if (!partes) return false;
  const dia = Number(partes[1]);
  const mes = Number(partes[2]);
  const ano = Number(partes[3]);
  if (mes < 1 || mes > 12 || ano < 1900 || ano > 2100) return false;
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  return data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia;
}

// Padrão brasileiro HH:MM (24 horas).
function validarHora(texto) {
  const valor = String(texto ?? '').trim();
  const partes = /^(\d{2}):(\d{2})$/.exec(valor);
  if (!partes) return false;
  const hora = Number(partes[1]);
  const minuto = Number(partes[2]);
  return hora >= 0 && hora <= 23 && minuto >= 0 && minuto <= 59;
}

async function consultar(numero) {
  const pacote = await db.prepare(`
    SELECT p.id, p.numero, p.cd, p.estado,
           r.data_retorno, r.hora_retorno
      FROM pacotes p
      LEFT JOIN retornos_sam r ON r.pacote_id = p.id
     WHERE p.numero = ? AND p.excluido = 0
  `).get(String(numero ?? '').trim());
  return pacote || null;
}

async function salvar(numero, data, hora, usuarioId) {
  const pacoteNumero = String(numero ?? '').trim();
  const dataRetorno = String(data ?? '').trim();
  const horaRetorno = String(hora ?? '').trim();

  if (!pacoteNumero) return { ok: false, erro: 'Informe o número do pacote.' };
  if (!validarData(dataRetorno)) return { ok: false, erro: 'Informe a data no formato DD/MM/YYYY.' };
  if (!validarHora(horaRetorno)) return { ok: false, erro: 'Informe o horário no formato HH:MM.' };

  const agora = agoraLocal();
  return db.transacao(async () => {
    const pacote = await db.prepare(
      'SELECT id, numero FROM pacotes WHERE numero = ? AND excluido = 0'
    ).get(pacoteNumero);
    if (!pacote) return { ok: false, erro: 'Pacote não encontrado na base atual.' };

    await db.prepare(`
      INSERT INTO retornos_sam (pacote_id, data_retorno, hora_retorno, criado_em, atualizado_em)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (pacote_id) DO UPDATE SET
        data_retorno = excluded.data_retorno,
        hora_retorno = excluded.hora_retorno,
        atualizado_em = excluded.atualizado_em
    `).run(pacote.id, dataRetorno, horaRetorno, agora, agora);

    await db.prepare(`
      INSERT INTO historico (pacote_id, usuario_id, acao, detalhes, criado_em)
      VALUES (?, ?, 'retorno_sam_registrado', ?, ?)
    `).run(
      pacote.id,
      usuarioId ?? null,
      `Retorno do SAM registrado: ${dataRetorno} às ${horaRetorno}.`,
      agora
    );

    return { ok: true, numero: pacote.numero, data_retorno: dataRetorno, hora_retorno: horaRetorno };
  });
}

module.exports = { consultar, salvar, validarData, validarHora };
