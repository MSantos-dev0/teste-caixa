const { db } = require('./db');
const pacotesMod = require('./pacotes');
const armazenamento = require('./armazenamento');
const TAMANHO_LOTE = 250;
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

function valorParaCentos(texto) {
  const limpo = String(texto ?? '').trim().replace(/\s/g, '');
  if (!limpo) return 0;
  const normalizado = limpo.replace(/\./g, '').replace(',', '.');
  const numero = Number.parseFloat(normalizado);
  return Number.isNaN(numero) ? 0 : Math.round(numero * 100);
}

// Horário local de São Paulo no mesmo formato TEXT usado pelo sistema.
function agoraLocal() {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false
  }).format(new Date()).replace('T', ' ');
}

async function registrar(usuarioId, pacoteId, acao, detalhes) {
  await db.prepare(
    'INSERT INTO historico (pacote_id, usuario_id, acao, detalhes) VALUES (?, ?, ?, ?)'
  ).run(pacoteId ?? null, usuarioId ?? null, acao, detalhes ?? null);
}

// Insere várias linhas em uma única viagem ao banco.
async function inserirLote(tabela, colunas, linhas) {
  if (!linhas.length) return null;
  const marcadores = linhas.map(() => `(${colunas.map(() => '?').join(', ')})`).join(', ');
  return db.prepare(
    `INSERT INTO ${tabela} (${colunas.join(', ')}) VALUES ${marcadores}`
  ).run(...linhas.flat());
}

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

function ehRotaCd(rota) {
  return pacotesMod.ehRotaCd(rota);
}

async function processarArquivo(caminhoArquivo, nomeOriginal, usuarioId) {
  let conteudo = (await armazenamento.ler(caminhoArquivo)).toString('utf8');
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

  const agora = agoraLocal();
  const resumo = { inseridos: 0, atualizados: 0, ignorados: 0, erros: 0 };
  let importacaoId = null;

  try {
    await db.transacao(async () => {
      const info = await db.prepare(`
        INSERT INTO importacoes
          (tipo, nome_arquivo_original, caminho_arquivo, cabecalhos_json, usuario_id, situacao)
        VALUES ('planilha_pacotes', ?, ?, ?, ?, 'processando')
      `).run(nomeOriginal, caminhoArquivo, JSON.stringify(cabecalhos), usuarioId);
      importacaoId = Number(info.lastInsertRowid);
      const historicoAntes = Number(
        (await db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM historico').get()).n
      );
      const numerosDaPlanilha = new Set();
      const excluidosAutomaticamente = new Set();

      // Referências carregadas uma única vez, em memória.
      const mapaPacotes = new Map();
      for (const p of await db.prepare('SELECT * FROM pacotes').all()) {
        mapaPacotes.set(p.numero, p);
      }
      const atribuicoesAtivas = new Set(
        (await db.prepare('SELECT pacote_id FROM atribuicoes WHERE ativo = 1').all()).map(r => r.pacote_id)
      );
      const comObservacao = new Set(
        (await db.prepare('SELECT DISTINCT pacote_id FROM observacoes').all()).map(r => r.pacote_id)
      );

      for (let inicio = 1; inicio < linhas.length; inicio += TAMANHO_LOTE) {
        const fim = Math.min(inicio + TAMANHO_LOTE, linhas.length);
        const linhasLote = [];
        const errosLote = [];
        const historicoLote = [];
        const novosLote = [];
        const updatesDados = [];
        const updatesEstado = [];
        const excluirPendentes = [];
        const numerosVistosNoLote = new Set();

        for (let indice = inicio; indice < fim; indice++) {
          const valores = linhas[indice];
          const numeroLinha = indice + 1;

          // Linha truncada ou com colunas desalinhadas indica interpretação incompleta.
          if (valores.length !== cabecalhos.length) {
            throw new Error(
              `Linha ${numeroLinha} com ${valores.length} coluna(s); esperadas ${cabecalhos.length}. ` +
              'Planilha com estrutura inesperada; a base anterior foi preservada.'
            );
          }

          linhasLote.push([importacaoId, numeroLinha, JSON.stringify(valores)]);

          const numero = String(valores[iPacote] ?? '').trim();
          const rota = String(valores[iRota] ?? '').trim();
          const relacoesTexto = String(valores[iRelacoes] ?? '').trim().replace(/\s/g, '');
          const valorCents = valorParaCentos(iValor >= 0 ? valores[iValor] : '');
          const acertIni = iAcertIni >= 0 ? String(valores[iAcertIni] ?? '').trim() : '';
          const fechamCaixa = iFechamCaixa >= 0 ? String(valores[iFechamCaixa] ?? '').trim() : '';

          if (!numero) {
            errosLote.push([importacaoId, numeroLinha, 'Pac vazio; linha ignorada.']);
            resumo.erros++;
            continue;
          }

          const relacoes = Number.parseInt(relacoesTexto, 10);
          if (Number.isNaN(relacoes)) {
            errosLote.push([importacaoId, numeroLinha, `NumPed inválido: ${relacoesTexto}`]);
            resumo.erros++;
            continue;
          }

          if (!ehRotaCd(rota)) {
            errosLote.push([importacaoId, numeroLinha,
              `Pacote ${numero} ignorado: a Rota "${rota}" não contém CD.`]);
            resumo.ignorados++;
            continue;
          }

          numerosDaPlanilha.add(numero);

          const estadoImportado = temConteudo(fechamCaixa)
            ? 'fechado'
            : temConteudo(acertIni)
              ? 'aguardando_fechamento'
              : 'aberto';

          let pacote = mapaPacotes.get(numero);

          if (!pacote) {
            // Evita tentar inserir o mesmo número duas vezes no mesmo lote.
            if (numerosVistosNoLote.has(numero)) {
              resumo.ignorados++;
              continue;
            }
            numerosVistosNoLote.add(numero);
            pacote = {
              numero, cd: rota, relacoes, valor_cents: valorCents,
              estado: estadoImportado, importacao_id: importacaoId,
              fechado_em: estadoImportado === 'fechado' ? agora : null,
              fechado_por: null, id: null
            };
            novosLote.push(pacote);
            mapaPacotes.set(numero, pacote);
            historicoLote.push([pacote, usuarioId, 'pacote_criado',
              `Pacote ${numero} importado com CD ${rota}, ${relacoes} relações e valor ${(valorCents / 100).toFixed(2)}.`]);
            resumo.inseridos++;
          } else if (pacote.cd !== rota || pacote.relacoes !== relacoes || pacote.valor_cents !== valorCents) {
            const anterior = { cd: pacote.cd, relacoes: pacote.relacoes, valor_cents: pacote.valor_cents };
            pacote.cd = rota;
            pacote.relacoes = relacoes;
            pacote.valor_cents = valorCents;
            pacote.importacao_id = importacaoId;
            updatesDados.push(pacote);
            historicoLote.push([pacote, usuarioId, 'pacote_atualizado_importacao',
              `CD: ${anterior.cd} → ${rota}. Relações: ${anterior.relacoes} → ${relacoes}. ` +
              `Valor: ${(anterior.valor_cents / 100).toFixed(2)} → ${(valorCents / 100).toFixed(2)}.`]);
            resumo.atualizados++;
          } else {
            resumo.ignorados++;
          }

          let excluidoAgora = false;
          const motivoAutomatico = relacoes === 0 ? 'Automático: NumPed = 0' : null;
          if (motivoAutomatico) {
            const temDadoManual = atribuicoesAtivas.has(pacote.id) ||
              comObservacao.has(pacote.id) || pacote.estado !== 'aberto';

            if (temDadoManual) {
              errosLote.push([importacaoId, numeroLinha,
                `Pacote ${numero} não foi excluído automaticamente (${motivoAutomatico}) porque possui dados manuais.`]);
            } else if (!excluirPendentes.includes(pacote)) {
              excluirPendentes.push(pacote);
              excluidosAutomaticamente.add(numero);
              historicoLote.push([null, usuarioId, 'pacote_excluido',
                `Pacote ${pacote.numero} (${pacote.cd}) excluído permanentemente. Motivo: ${motivoAutomatico}`]);
              excluidoAgora = true;
            }
          }

          if (!excluidoAgora && pacote.estado !== 'fechado') {
            if (temConteudo(fechamCaixa)) {
              pacote.estado = 'fechado';
              pacote.fechado_em = agora;
              pacote.fechado_por = null;
              updatesEstado.push(pacote);
              historicoLote.push([pacote, usuarioId, 'pacote_fechado_importacao',
                'Pacote fechado automaticamente pela coluna Fecham caixa.']);
            } else if (temConteudo(acertIni) && pacote.estado === 'aberto') {
              pacote.estado = 'aguardando_fechamento';
              updatesEstado.push(pacote);
              historicoLote.push([pacote, usuarioId, 'passado_caixa_importacao',
                'Pacote passado para o caixa automaticamente pela coluna Acert Ini.']);
            }
          }
        }

        // Aplica o lote: linhas brutas, pacotes novos, atualizações, exclusões, histórico e erros.
        await inserirLote('importacao_linhas', ['importacao_id', 'numero_linha', 'dados_json'], linhasLote);

        if (novosLote.length) {
          const inseridos = await inserirLote('pacotes',
            ['numero', 'cd', 'relacoes', 'valor_cents', 'estado', 'importacao_id', 'fechado_em'],
            novosLote.map(p => [p.numero, p.cd, p.relacoes, p.valor_cents, p.estado, p.importacao_id, p.fechado_em]));
          // PostgreSQL: RETURNING id devolve os IDs na ordem dos VALUES do lote.
          // SQLite: lastInsertRowid após INSERT multi-valores é o ÚLTIMO id inserido.
          if (inseridos && Array.isArray(inseridos.rows)) {
            if (inseridos.rows.length !== novosLote.length) {
              throw new Error(
                `Retorno de IDs inesperado no lote: recebidos ${inseridos.rows.length}, ` +
                `esperados ${novosLote.length}.`
              );
            }
            novosLote.forEach((p, i) => { p.id = inseridos.rows[i] && inseridos.rows[i].id; });
          } else if (inseridos && inseridos.lastInsertRowid !== undefined) {
            const primeiro = Number(inseridos.lastInsertRowid) - novosLote.length + 1;
            novosLote.forEach((p, i) => { p.id = primeiro + i; });
          } else {
            throw new Error('O banco não retornou os IDs dos pacotes inseridos no lote.');
          }
          if (novosLote.some(p => !p.id)) {
            throw new Error('Não foi possível obter os IDs dos pacotes inseridos no lote.');
          }
        }

        for (const p of updatesDados) {
          await db.prepare(`
            UPDATE pacotes
               SET cd = ?, relacoes = ?, valor_cents = ?, importacao_id = ?,
                   atualizado_em = ?
             WHERE id = ?
          `).run(p.cd, p.relacoes, p.valor_cents, p.importacao_id, agora, p.id);
        }

        const excluirIds = [...new Set(excluirPendentes.map(p => p.id))];
        if (excluirIds.length) {
          const marcas = excluirIds.map(() => '?').join(',');
          for (const tabela of ['historico', 'observacoes', 'atribuicoes', 'ocorrencias']) {
            await db.prepare(`DELETE FROM ${tabela} WHERE pacote_id IN (${marcas})`).run(...excluirIds);
          }
          await db.prepare(`DELETE FROM pacotes WHERE id IN (${marcas})`).run(...excluirIds);
          for (const p of excluirPendentes) mapaPacotes.delete(p.numero);
        }

        for (const p of updatesEstado) {
          if (p.estado === 'fechado') {
            await db.prepare(`
              UPDATE pacotes
                 SET estado = 'fechado', fechado_em = ?, fechado_por = NULL, atualizado_em = ?
               WHERE id = ?
            `).run(agora, agora, p.id);
          } else {
            await db.prepare(`
              UPDATE pacotes SET estado = ?, atualizado_em = ? WHERE id = ?
            `).run(p.estado, agora, p.id);
          }
        }

        // Histórico: remove referências a pacotes excluídos neste lote (o registro global permanece).
        const excluidosNoLote = new Set(excluirIds);
        const historicoFinal = historicoLote
          .filter(h => !h[0] || !excluidosNoLote.has(h[0].id))
          .map(h => [h[0] ? h[0].id : null, h[1], h[2], h[3]]);
        await inserirLote('historico', ['pacote_id', 'usuario_id', 'acao', 'detalhes'], historicoFinal);
        await inserirLote('importacao_erros', ['importacao_id', 'linha', 'mensagem'], errosLote);
      }

      // Substituição completa: a planilha atual passa a ser a única base operacional.
      // Acontece dentro da mesma transação; qualquer falha desfaz tudo.
      const manter = new Set([...numerosDaPlanilha].filter(n => !excluidosAutomaticamente.has(n)));
      if (manter.size === 0) {
        throw new Error('A planilha não contém nenhum pacote válido para substituir a base.');
      }
      const pacotesAtuais = await db.prepare('SELECT id, numero FROM pacotes').all();
      const idsRemover = pacotesAtuais.filter(p => !manter.has(p.numero)).map(p => p.id);

      for (let inicio = 0; inicio < idsRemover.length; inicio += 400) {
        const lote = idsRemover.slice(inicio, inicio + 400);
        const marcas = lote.map(() => '?').join(',');
        for (const tabela of ['historico', 'observacoes', 'atribuicoes', 'ocorrencias', 'retornos_sam']) {
          await db.prepare(`DELETE FROM ${tabela} WHERE pacote_id IN (${marcas})`).run(...lote);
        }
        await db.prepare(`DELETE FROM pacotes WHERE id IN (${marcas})`).run(...lote);
      }

      // Reaponta os pacotes mantidos antes de remover as importações anteriores (FK no PostgreSQL).
      await db.prepare('UPDATE pacotes SET importacao_id = ? WHERE importacao_id IS NOT NULL AND importacao_id <> ?')
        .run(importacaoId, importacaoId);
      await db.prepare('DELETE FROM importacao_linhas WHERE importacao_id <> ?').run(importacaoId);
      await db.prepare('DELETE FROM importacao_erros WHERE importacao_id <> ?').run(importacaoId);
      await db.prepare('DELETE FROM ocorrencias WHERE importacao_id <> ?').run(importacaoId);
      await db.prepare('DELETE FROM importacoes WHERE id <> ?').run(importacaoId);
      // Apaga todo o histórico operacional anterior, inclusive registros globais.
      await db.prepare('DELETE FROM historico WHERE id <= ?').run(historicoAntes);

      const situacao = resumo.erros > 0 ? 'com_erros' : 'concluido';
      await db.prepare(`
        UPDATE importacoes
           SET situacao = ?, inseridos = ?, atualizados = ?, ignorados = ?, erros = ?,
               finalizado_em = ?
         WHERE id = ?
      `).run(situacao, resumo.inseridos, resumo.atualizados,
        resumo.ignorados, resumo.erros, agora, importacaoId);

      await registrar(usuarioId, null, 'importacao_realizada',
        `Arquivo ${nomeOriginal}: ${resumo.inseridos} inseridos, ${resumo.atualizados} atualizados, ` +
        `${resumo.ignorados} inalterados, ${resumo.erros} erros.`);
    });

    return { importacaoId, ...resumo };
  } catch (erro) {
    // A transação principal foi desfeita, então o ID anterior não existe mais.
    // Registra a falha em um novo registro, sem deixar 'processando' órfão.
    try {
      await db.transacao(async () => {
        const info = await db.prepare(`
          INSERT INTO importacoes
            (tipo, nome_arquivo_original, caminho_arquivo, cabecalhos_json, usuario_id, situacao, finalizado_em)
          VALUES ('planilha_pacotes', ?, ?, ?, ?, 'falhou', ?)
        `).run(nomeOriginal, caminhoArquivo, JSON.stringify(cabecalhos), usuarioId, agoraLocal());
        await db.prepare('INSERT INTO importacao_erros (importacao_id, linha, mensagem) VALUES (?, NULL, ?)')
          .run(Number(info.lastInsertRowid), `Falha na importação: ${erro.message}`);
      });
    } catch (registroErro) {
      // Não mascara o erro original da importação.
    }
    throw erro;
  }
}

module.exports = { processarArquivo, ehRotaCd };
