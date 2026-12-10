const fs = require('node:fs');
const path = require('node:path');
const { db, pastaStorage } = require('./db');
const pacotesMod = require('./pacotes');

const MESES_RETENCAO = 5;
const COLUNAS = {
  pacote: 'Pac',
  rota: 'Rota',
  relacoes: 'NumPed',
  valor: 'Valor',
  acertIni: 'Acert Ini',
  fechamCaixa: 'Fecham caixa'
};

function temConteudo(texto) {
  return String(texto ?? '').trim() !== '';
}

// "556911,98" vira 55691198 centavos.
function valorParaCentos(texto) {
  const limpo = String(texto ?? '').trim().replace(/\s/g, '');
  if (!limpo) return 0;
  const normalizado = limpo.replace(/\./g, '').replace(',', '.');
  const numero = Number.parseFloat(normalizado);
  return Number.isNaN(numero) ? 0 : Math.round(numero * 100);
}

function registrar(usuarioId, pacoteId, acao, detalhes) {
  db.prepare(
    'INSERT INTO historico (pacote_id, usuario_id, acao, detalhes) VALUES (?, ?, ?, ?)'
  ).run(pacoteId ?? null, usuarioId ?? null, acao, detalhes ?? null);
}

// Leitor simples de CSV: respeita aspas duplas e quebras de linha dentro do campo.
function interpretarCsv(texto, delimitador) {
  const linhas = [];
  let linhaAtual = [];
  let campo = '';
  let dentroAspas = false;

  for (let i = 0; i < texto.length; i++) {
    const caractere = texto[i];

    if (dentroAspas) {
      if (caractere === '"') {
        if (texto[i + 1] === '"') { campo += '"'; i++; }
        else dentroAspas = false;
      } else {
        campo += caractere;
      }
      continue;
    }

    if (caractere === '"') { dentroAspas = true; continue; }
    if (caractere === delimitador) { linhaAtual.push(campo); campo = ''; continue; }
    if (caractere === '\r') continue;

    if (caractere === '\n') {
      linhaAtual.push(campo);
      linhas.push(linhaAtual);
      linhaAtual = [];
      campo = '';
      continue;
    }

    campo += caractere;
  }

  if (campo.length > 0 || linhaAtual.length > 0) {
    linhaAtual.push(campo);
    linhas.push(linhaAtual);
  }

  return linhas.filter(linha => linha.some(valor => valor.trim() !== ''));
}

function detectarDelimitador(primeiraLinha) {
  const candidatos = [';', ',', '\t', '|'];
  let melhor = ';';
  let maior = 0;
  for (const candidato of candidatos) {
    const quantidade = primeiraLinha.split(candidato).length - 1;
    if (quantidade > maior) { melhor = candidato; maior = quantidade; }
  }
  return melhor;
}

function indiceColuna(cabecalhos, nome) {
  return cabecalhos.findIndex(cabecalho =>
    cabecalho.trim().toLocaleUpperCase('pt-BR') === nome.toLocaleUpperCase('pt-BR')
  );
}

// Regra centralizada em pacotes.js: "CD" como palavra na Rota.
function ehRotaCd(rota) {
  return pacotesMod.ehRotaCd(rota);
}

function processarArquivo(caminhoArquivo, nomeOriginal, usuarioId) {
  let conteudo = fs.readFileSync(caminhoArquivo, 'utf8');
  if (conteudo.charCodeAt(0) === 0xFEFF) conteudo = conteudo.slice(1);

  const primeiraLinha = conteudo.split('\n')[0] || '';
  const linhas = interpretarCsv(conteudo, detectarDelimitador(primeiraLinha));
  if (linhas.length < 2) throw new Error('O arquivo não contém linhas de dados.');

  const cabecalhos = linhas[0].map(cabecalho => cabecalho.trim());
  const iPacote = indiceColuna(cabecalhos, COLUNAS.pacote);
  const iRota = indiceColuna(cabecalhos, COLUNAS.rota);
  const iRelacoes = indiceColuna(cabecalhos, COLUNAS.relacoes);
  const iValor = indiceColuna(cabecalhos, COLUNAS.valor);
  const iAcertIni = indiceColuna(cabecalhos, COLUNAS.acertIni);
  const iFechamCaixa = indiceColuna(cabecalhos, COLUNAS.fechamCaixa);

  if (iPacote < 0 || iRota < 0 || iRelacoes < 0) {
    throw new Error('Não encontrei as colunas Pac, Rota e NumPed no arquivo.');
  }

  const info = db.prepare(`
    INSERT INTO importacoes
      (tipo, nome_arquivo_original, caminho_arquivo, cabecalhos_json, usuario_id, situacao)
    VALUES ('planilha_pacotes', ?, ?, ?, ?, 'processando')
  `).run(nomeOriginal, caminhoArquivo, JSON.stringify(cabecalhos), usuarioId);

  const importacaoId = Number(info.lastInsertRowid);
  const resumo = { inseridos: 0, atualizados: 0, ignorados: 0, erros: 0 };

  db.exec('BEGIN');
  try {
    for (let indice = 1; indice < linhas.length; indice++) {
      const valores = linhas[indice];
      const numeroLinha = indice + 1;

      // Cópia bruta integral da linha, para uso futuro.
      db.prepare(`
        INSERT INTO importacao_linhas (importacao_id, numero_linha, dados_json)
        VALUES (?, ?, ?)
      `).run(importacaoId, numeroLinha, JSON.stringify(valores));

      const numero = String(valores[iPacote] ?? '').trim();
      const rota = String(valores[iRota] ?? '').trim();
      const relacoesTexto = String(valores[iRelacoes] ?? '').trim().replace(/\s/g, '');
      const valorCents = valorParaCentos(iValor >= 0 ? valores[iValor] : '');
      const acertIni = iAcertIni >= 0 ? String(valores[iAcertIni] ?? '').trim() : '';
      const fechamCaixa = iFechamCaixa >= 0 ? String(valores[iFechamCaixa] ?? '').trim() : '';

      if (!numero) {
        db.prepare(`
          INSERT INTO importacao_erros (importacao_id, linha, mensagem) VALUES (?, ?, ?)
        `).run(importacaoId, numeroLinha, 'Pac vazio; linha ignorada.');
        resumo.erros++;
        continue;
      }

      const relacoes = Number.parseInt(relacoesTexto, 10);
      if (Number.isNaN(relacoes)) {
        db.prepare(`
          INSERT INTO importacao_erros (importacao_id, linha, mensagem) VALUES (?, ?, ?)
        `).run(importacaoId, numeroLinha, `NumPed inválido: ${relacoesTexto}`);
        resumo.erros++;
        continue;
      }

      // Somente pacotes de CD entram no Acerto. Os demais são registrados como ignorados.
      if (!pacotesMod.ehRotaCd(rota)) {
        db.prepare(`
          INSERT INTO importacao_erros (importacao_id, linha, mensagem) VALUES (?, ?, ?)
        `).run(importacaoId, numeroLinha,
          `Pacote ${numero} ignorado: a Rota "${rota}" não contém CD.`);
        resumo.ignorados++;
        continue;
      }

      const estadoImportado = temConteudo(fechamCaixa)
        ? 'fechado'
        : temConteudo(acertIni)
          ? 'aguardando_fechamento'
          : 'aberto';

      let pacote = db.prepare('SELECT * FROM pacotes WHERE numero = ?').get(numero);

      if (!pacote) {
        const inserido = db.prepare(`
          INSERT INTO pacotes (numero, cd, relacoes, valor_cents, estado, importacao_id, fechado_em)
          VALUES (?, ?, ?, ?, ?, ?, CASE WHEN ? = 1 THEN datetime('now', 'localtime') ELSE NULL END)
        `).run(
          numero, rota, relacoes, valorCents, estadoImportado, importacaoId,
          estadoImportado === 'fechado' ? 1 : 0
        );
        const pacoteId = Number(inserido.lastInsertRowid);
        registrar(usuarioId, pacoteId, 'pacote_criado',
          `Pacote ${numero} importado com CD ${rota}, ${relacoes} relações e valor ${(valorCents / 100).toFixed(2)}.`);
        resumo.inseridos++;
        pacote = db.prepare('SELECT * FROM pacotes WHERE id = ?').get(pacoteId);
      } else if (pacote.cd !== rota || pacote.relacoes !== relacoes || pacote.valor_cents !== valorCents) {
        db.prepare(`
          UPDATE pacotes
             SET cd = ?, relacoes = ?, valor_cents = ?, importacao_id = ?,
                 atualizado_em = datetime('now', 'localtime')
           WHERE id = ?
        `).run(rota, relacoes, valorCents, importacaoId, pacote.id);
        registrar(usuarioId, pacote.id, 'pacote_atualizado_importacao',
          `CD: ${pacote.cd} → ${rota}. Relações: ${pacote.relacoes} → ${relacoes}. Valor: ${(pacote.valor_cents / 100).toFixed(2)} → ${(valorCents / 100).toFixed(2)}.`);
        resumo.atualizados++;
        pacote = db.prepare('SELECT * FROM pacotes WHERE id = ?').get(pacote.id);
      } else {
        resumo.ignorados++;
      }

      let motivoAutomatico = null;
      if (relacoes === 0) motivoAutomatico = 'Automático: NumPed = 0';

      let excluidoAgora = false;
      if (motivoAutomatico) {
        const atribuido = db.prepare(
          'SELECT 1 FROM atribuicoes WHERE pacote_id = ? AND ativo = 1'
        ).get(pacote.id);
        const observacao = db.prepare(
          'SELECT 1 FROM observacoes WHERE pacote_id = ? LIMIT 1'
        ).get(pacote.id);
        const temDadoManual = !!atribuido || !!observacao || pacote.estado !== 'aberto';

        if (temDadoManual) {
          db.prepare(`
            INSERT INTO importacao_erros (importacao_id, linha, mensagem) VALUES (?, ?, ?)
          `).run(importacaoId, numeroLinha,
            `Pacote ${numero} não foi excluído automaticamente (${motivoAutomatico}) porque possui dados manuais.`);
        } else {
          const excluido = pacotesMod.excluirPacotePermanentemente(
            pacote.id, usuarioId, motivoAutomatico, false
          );
          if (excluido.ok) {
            excluidoAgora = true;
          } else {
            db.prepare(`
              INSERT INTO importacao_erros (importacao_id, linha, mensagem) VALUES (?, ?, ?)
            `).run(importacaoId, numeroLinha, `Falha ao excluir ${numero}: ${excluido.motivo}`);
            resumo.erros++;
          }
        }
      }

      // Transições automáticas vindas da planilha. Um pacote fechado nunca volta.
      if (!excluidoAgora && pacote.estado !== 'fechado') {
        if (temConteudo(fechamCaixa)) {
          db.prepare(`
            UPDATE pacotes
               SET estado = 'fechado', fechado_em = datetime('now', 'localtime'),
                   fechado_por = NULL, atualizado_em = datetime('now', 'localtime')
             WHERE id = ?
          `).run(pacote.id);
          registrar(usuarioId, pacote.id, 'pacote_fechado_importacao',
            'Pacote fechado automaticamente pela coluna Fecham caixa.');
          pacote = db.prepare('SELECT * FROM pacotes WHERE id = ?').get(pacote.id);
        } else if (temConteudo(acertIni) && pacote.estado === 'aberto') {
          db.prepare(`
            UPDATE pacotes
               SET estado = 'aguardando_fechamento', atualizado_em = datetime('now', 'localtime')
             WHERE id = ?
          `).run(pacote.id);
          registrar(usuarioId, pacote.id, 'passado_caixa_importacao',
            'Pacote passado para o caixa automaticamente pela coluna Acert Ini.');
          pacote = db.prepare('SELECT * FROM pacotes WHERE id = ?').get(pacote.id);
        }
      }
    }

    const situacao = resumo.erros > 0 ? 'com_erros' : 'concluido';
    db.prepare(`
      UPDATE importacoes
         SET situacao = ?, inseridos = ?, atualizados = ?, ignorados = ?, erros = ?,
             finalizado_em = datetime('now', 'localtime')
       WHERE id = ?
    `).run(situacao, resumo.inseridos, resumo.atualizados,
      resumo.ignorados, resumo.erros, importacaoId);

    registrar(usuarioId, null, 'importacao_realizada',
      `Arquivo ${nomeOriginal}: ${resumo.inseridos} inseridos, ${resumo.atualizados} atualizados, ` +
      `${resumo.ignorados} inalterados, ${resumo.erros} erros.`);

    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }

  return { importacaoId, ...resumo };
}

// Apaga arquivo e cópia bruta após 5 meses. Os pacotes permanecem no sistema.
function limparAntigos() {
  const antigos = db.prepare(`
    SELECT id, nome_arquivo_original, caminho_arquivo
      FROM importacoes
     WHERE criado_em < datetime('now', '-5 months', 'localtime')
  `).all();

  let removidos = 0;

  for (const importacao of antigos) {
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM importacao_linhas WHERE importacao_id = ?').run(importacao.id);
      db.prepare('DELETE FROM importacao_erros WHERE importacao_id = ?').run(importacao.id);
      db.prepare('DELETE FROM ocorrencias WHERE importacao_id = ?').run(importacao.id);
      db.prepare('UPDATE pacotes SET importacao_id = NULL WHERE importacao_id = ?').run(importacao.id);
      db.prepare('DELETE FROM importacoes WHERE id = ?').run(importacao.id);
      db.exec('COMMIT');
    } catch (erro) {
      db.exec('ROLLBACK');
      throw erro;
    }

    if (importacao.caminho_arquivo.startsWith(pastaStorage)) {
      try { fs.unlinkSync(importacao.caminho_arquivo); } catch (erro) { /* arquivo já ausente */ }
    }

    registrar(null, null, 'importacao_excluida',
      `Arquivo ${path.basename(importacao.nome_arquivo_original)} e linhas brutas apagados após 5 meses.`);
    removidos++;
  }

  return removidos;
}

module.exports = { processarArquivo, limparAntigos, ehRotaCd };
