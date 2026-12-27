// Frontend em JavaScript puro. Cada página chama a API e monta a interface.
import { sessao, api, post, postForm, login, trocarSenha, enviarArquivo } from './api.js';
import {
  esc, mensagem, seloEstado, campoInfo, layout,
  paginaErro, confirmar, irPara, saudacao, aplicarEfeitos
} from './ui.js';

const pagina = document.body.dataset.page || 'login';

const ACOES = {
  pacote_criado: 'Pacote cadastrado',
  pacote_atribuido: 'Pacote designado',
  responsavel_alterado: 'Responsável alterado',
  observacao_criada: 'Observação registrada',
  observacao_atualizada: 'Observação atualizada',
  observacao_resolvida: 'Pendência resolvida',
  observacao_reaberta: 'Observação reaberta',
  passado_caixa: 'Passado para o caixa',
  passado_caixa_importacao: 'Passado para o caixa pela planilha',
  pacote_fechado_importacao: 'Fechado pela planilha',
  devolvido: 'Devolvido para Aberto',
  pacote_fechado: 'Pacote fechado',
  pacote_excluido: 'Pacote excluído',
  pacote_atualizado_importacao: 'Pacote atualizado por importação',
  pacote_editado: 'Pacote editado pelo DEV',
  pacotes_nao_cd_removidos: 'Pacotes sem CD removidos',
  importacao_realizada: 'Importação realizada',
  usuario_criado: 'Usuário criado',
  usuario_alterado: 'Situação do usuário alterada',
  usuario_excluido: 'Usuário excluído',
  senha_alterada: 'Senha alterada'
};

let SESSAO = null;
let CSRF = '';

function idDaUrl() {
  return Number(new URLSearchParams(window.location.search).get('id') || 0);
}

function valorDaUrl(chave, padrao = '') {
  return new URLSearchParams(window.location.search).get(chave) || padrao;
}

function formatarValor(cents) {
  return (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

async function renderLogin() {
  let dados;
  try { dados = await api('/login-csrf'); }
  catch (erro) { return paginaErro('Erro', erro.message, '/app/'); }

  document.title = 'Entrar — Caixa Log';
  document.body.innerHTML = `
    <main class="area-login">
      <section class="cartao central cartao-azul">
        <h1>Caixa Log</h1>
        <p class="subtitulo">Sistema interno — Tambasa Atacadista</p>
        <div id="mensagem-login"></div>
        <form id="form-login">
          <label for="login">Usuário</label>
          <input id="login" name="login" type="text" required autocomplete="username">
          <label for="senha">Senha</label>
          <input id="senha" name="senha" type="password" required autocomplete="current-password">
          <button type="button" class="botao-link" id="mostrar-senha">Mostrar senha</button>
          <button class="botao primario largo" type="submit">Entrar</button>
        </form>
        <p class="ajuda">Em caso de problema com o acesso, procure o administrador do setor.</p>
      </section>
    </main>
    <p class="rodape-login">Caixa Log · Tambasa Atacadista · uso interno</p>
    <button class="botao-topo" id="botao-topo" aria-label="Voltar ao topo">↑</button>`;
  aplicarEfeitos();

  document.getElementById('mostrar-senha').addEventListener('click', () => {
    const campo = document.getElementById('senha');
    const visivel = campo.type === 'text';
    campo.type = visivel ? 'password' : 'text';
    document.getElementById('mostrar-senha').textContent = visivel ? 'Mostrar senha' : 'Ocultar senha';
  });

  document.getElementById('form-login').addEventListener('submit', async evento => {
    evento.preventDefault();
    const botao = evento.target.querySelector('button[type="submit"]');
    botao.disabled = true;
    try {
      const resultado = await login({
        login: document.getElementById('login').value,
        senha: document.getElementById('senha').value,
        csrf: dados.csrf
      });
      if (resultado.trocarSenha) return irPara('/app/pages/trocar-senha.html');
      const ehGestor = ['administrador', 'dev'].includes(resultado.perfil);
      return irPara(ehGestor
        ? '/app/pages/painel.html'
        : '/app/pages/meus-pacotes.html');
    } catch (erro) {
      document.getElementById('mensagem-login').innerHTML = mensagem('erro', erro.message);
      botao.disabled = false;
    }
  });
}

async function renderTrocarSenha() {
  layout('Trocar senha', SESSAO, `
    <section class="cartao central cartao-roxo">
      <h1>Trocar senha</h1>
      <p class="subtitulo">Por segurança, escolha uma nova senha antes de continuar.</p>
      <div id="mensagem-troca"></div>
      <form id="form-troca">
        <label for="senha-nova">Nova senha</label>
        <input id="senha-nova" type="password" required minlength="8" autocomplete="new-password">
        <label for="senha-confirma">Repetir senha</label>
        <input id="senha-confirma" type="password" required minlength="8" autocomplete="new-password">
        <button class="botao primario largo" type="submit">Salvar senha</button>
      </form>
    </section>`);

  document.getElementById('form-troca').addEventListener('submit', async evento => {
    evento.preventDefault();
    try {
      await trocarSenha({
        senha: document.getElementById('senha-nova').value,
        confirmacao: document.getElementById('senha-confirma').value,
        csrf: CSRF
      });
      return irPara('/app/pages/painel.html');
    } catch (erro) {
      document.getElementById('mensagem-troca').innerHTML = mensagem('erro', erro.message);
    }
  });
}

async function renderPainel() {
  const dados = await api('/painel');
  if (dados.perfil !== 'administrador') {
    return irPara('/app/pages/meus-pacotes.html');
  }

  const cartoes = [
    ['Abertos no Acerto', dados.contadores.abertos, 'azul'],
    ['Aguardando fechamento no caixa', dados.contadores.aguardando, 'amarelo'],
    ['Fechados', dados.contadores.fechados, 'verde'],
    ['Fechados no caixa', dados.contadores.fechadosCaixa ?? 0, 'verde'],
    ['Sem responsável', dados.contadores.semResponsavel, 'neutro']
  ].map(([titulo, valor, cor]) => `
    <div class="cartao-contador ${cor}">
      <span class="rotulo">${esc(titulo)}</span><strong>${valor}</strong>
    </div>`).join('');

  layout('Painel', SESSAO, `
    <h1>${saudacao()}, ${esc(String(SESSAO.nome).split(' ')[0])}</h1>
    <p class="subtitulo">Visão consolidada de todos os pacotes do setor.</p>
    <div class="grade-contadores">${cartoes}</div>
    <section class="cartao cartao-azul">
      <h2>Pacotes</h2>
      <p>Abra um pacote pelo número ou consulte a lista completa.</p>
      <div class="acoes">
        ${SESSAO.perfil === 'dev' ? '<a class="botao primario" href="/app/pages/novo-pacote.html">Novo pacote</a>' : ''}
        <a class="botao secundario" href="/app/pages/pacotes.html">Ver todos os pacotes</a>
        <a class="botao secundario" href="/app/pages/acertadores.html">Acertadores</a>
        <a class="botao aviso-botao" href="/app/pages/importar.html">Importar planilha</a>
        ${SESSAO.perfil === 'dev' ? '<a class="botao roxo" href="/app/pages/usuarios.html">Usuários</a>' : ''}
      </div>
    </section>`);
}

async function renderPacotes() {
  const filtro = valorDaUrl('filtro', 'todos');
  const dados = await api(`/pacotes?filtro=${encodeURIComponent(filtro)}`);
  const filtros = [
    ['todos', 'Todos'], ['abertos', 'Abertos'],
    ['aguardando', 'Aguardando fechamento'],
    ['fechados', 'Fechados'],
    ['fechados_caixa', 'Fechados no caixa']
  ];

  const abas = filtros.map(([chave, nome]) =>
    `<a class="aba ${filtro === chave ? 'ativa' : ''}" href="/app/pages/pacotes.html?filtro=${chave}">${nome}</a>`
  ).join('');

  const linhas = dados.pacotes.map(p => `<tr>
    <td><strong>${esc(p.numero)}</strong></td>
    <td>${esc(p.cd)}</td>
    <td>${p.relacoes ?? 0}</td>
    <td>${formatarValor(p.valor_cents)}</td>
    <td>${seloEstado(p.estado)}</td>
    <td>${p.responsavel ? esc(p.responsavel) : '<span class="ajuda">Sem responsável</span>'}</td>
    <td><a class="botao-link" href="/app/pages/pacote.html?id=${p.id}">Ver</a></td>
  </tr>`).join('');

  layout('Pacotes', SESSAO, `
    <h1>Pacotes</h1>
    <p class="subtitulo">Todos os pacotes cadastrados no setor.</p>
    <div class="abas">${abas}</div>
    <section class="cartao cartao-azul">
      <label for="filtro-rapido">Buscar na lista</label>
      <input id="filtro-rapido" type="text" data-filtro-tabela="tabela-pacotes" placeholder="Pacote, CD, responsável ou situação">
      <table id="tabela-pacotes">
        <thead><tr><th>Pacote</th><th>CD</th><th>Relações</th><th>Valor</th><th>Situação</th><th>Responsável</th><th>Ação</th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="7">Nenhum pacote nesta lista.</td></tr>'}</tbody>
      </table>
    </section>
    ${SESSAO.perfil === 'dev' ? '<a class="botao primario" href="/app/pages/novo-pacote.html">Novo pacote</a>' : '<p class="ajuda">Cadastro de pacotes somente pelo perfil DEV.</p>'}`);

  document.getElementById('filtro-rapido').addEventListener('input', evento => {
    const termo = evento.target.value.trim().toLocaleLowerCase('pt-BR');
    document.querySelectorAll('#tabela-pacotes tbody tr').forEach(linha => {
      if (linha.querySelector('td[colspan]')) return;
      linha.hidden = !linha.textContent.toLocaleLowerCase('pt-BR').includes(termo);
    });
  });
}

async function renderNovoPacote() {
  layout('Novo pacote', SESSAO, `
    <section class="cartao central cartao-azul">
      <h1>Novo pacote</h1>
      <div id="mensagem-pacote"></div>
      <form id="form-busca">
        <label for="numero">Número do pacote</label>
        <input id="numero" name="numero" type="text" required autocomplete="off">
        <div id="status-busca" class="status-busca"></div>
        <p class="ajuda">Digite somente o número. O sistema procura o pacote enquanto você digita.</p>
        <button class="botao primario" type="submit">Buscar</button>
      </form>
      <div id="etapa-manual" hidden></div>
    </section>`);

  const campo = document.getElementById('numero');
  const status = document.getElementById('status-busca');
  let temporizador = null;
  let sequencia = 0;

  campo.addEventListener('input', () => {
    window.clearTimeout(temporizador);
    const numero = campo.value.trim();
    const atual = ++sequencia;
    if (!numero) { status.textContent = ''; status.className = 'status-busca'; return; }
    status.textContent = 'Procurando...';
    status.className = 'status-busca procurando';
    temporizador = window.setTimeout(async () => {
      try {
        const encontrado = await api(`/pacotes/consultar?numero=${encodeURIComponent(numero)}`);
        if (atual !== sequencia) return;
        if (encontrado.encontrado) {
          status.textContent = `Pacote encontrado. CD: ${encontrado.cd}. Clique em Buscar para abrir.`;
          status.className = 'status-busca encontrado';
        } else {
          status.textContent = 'Não encontrado. Você poderá preencher o CD manualmente.';
          status.className = 'status-busca nao-encontrado';
        }
      } catch (erro) {
        if (atual === sequencia) { status.textContent = ''; status.className = 'status-busca'; }
      }
    }, 250);
  });

  document.getElementById('form-busca').addEventListener('submit', async evento => {
    evento.preventDefault();
    const numero = campo.value.trim();
    document.getElementById('mensagem-pacote').innerHTML = '';
    try {
      const encontrado = await post('/pacotes/buscar-numero', { numero, csrf: CSRF });
      if (encontrado.encontrado) return irPara(`/app/pages/pacote.html?id=${encontrado.id}`);

      document.getElementById('form-busca').hidden = true;
      const etapa = document.getElementById('etapa-manual');
      etapa.hidden = false;
      etapa.innerHTML = `
        <div class="aviso aviso-atencao">Não encontramos o pacote <strong>${esc(numero)}</strong>. Preencha o CD abaixo.</div>
        <form id="form-salvar">
          <label for="cd">CD</label>
          <input id="cd" name="cd" type="text" required autocomplete="off">
          <button class="botao primario" type="submit">Salvar pacote</button>
        </form>
        <p><a class="botao-link" href="/app/pages/novo-pacote.html">Buscar outro número</a></p>`;

      document.getElementById('form-salvar').addEventListener('submit', async ev => {
        ev.preventDefault();
        try {
          const resultado = await post('/pacotes', {
            numero, cd: document.getElementById('cd').value.trim(), csrf: CSRF
          });
          return irPara(`/app/pages/pacote.html?id=${resultado.pacote.id}`);
        } catch (falha) {
          document.getElementById('mensagem-pacote').innerHTML = mensagem('erro', falha.message);
        }
      });
    } catch (erro) {
      document.getElementById('mensagem-pacote').innerHTML = mensagem('erro', erro.message);
    }
  });
}

async function renderPesquisa() {
  const termo = valorDaUrl('q');
  const dados = await api(`/pesquisar?q=${encodeURIComponent(termo)}`);

  const cartoes = dados.resultados.map(p => {
    return `<section class="cartao cartao-resultado">
      <div class="resultado-topo">
        <h2>Pacote ${esc(p.numero)}</h2>${seloEstado(p.estado)}
      </div>
      <div class="grade-info">
        ${campoInfo('CD', p.cd)}
        ${campoInfo('Relações', String(p.relacoes ?? 0))}
        ${campoInfo('Valor', formatarValor(p.valor_cents))}
        ${campoInfo('Responsável', p.responsavel)}
        ${campoInfo('Criado em', p.criado_em)}
        ${campoInfo('Atualizado em', p.atualizado_em)}
        ${campoInfo('Criado por', p.criado_por_nome)}
        ${campoInfo('Fechado em', p.fechado_em)}
        ${campoInfo('Fechado por', p.fechado_por_nome)}
        ${campoInfo('Importação', p.importacao_nome)}
      </div>
      <h3>Observação</h3>
      <p class="obs-texto">${p.observacao_texto ? esc(p.observacao_texto) : 'Nenhuma observação registrada.'}</p>
      <details class="historico-detalhes" data-historico-id="${p.id}">
        <summary>Ver histórico completo</summary>
        <table>
          <thead><tr><th>Data</th><th>O que aconteceu</th><th>Quem</th><th>Detalhes</th></tr></thead>
          <tbody></tbody>
        </table>
      </details>
      <a class="botao secundario" href="/app/pages/pacote.html?id=${p.id}">Abrir detalhe completo</a>
    </section>`;
  }).join('');

  layout('Pesquisar', SESSAO, `
    <h1>Pesquisar pacotes</h1>
    <p class="subtitulo">Busque por número do pacote, CD ou responsável. Deixe em branco para ver os pacotes mais recentes.</p>
    <section class="cartao cartao-azul">
      <form id="form-pesquisa">
        <label for="termo">O que você procura?</label>
        <input id="termo" name="q" type="text" value="${esc(termo)}" placeholder="Ex.: 3153786 ou BELEM">
        <button class="botao primario" type="submit">Pesquisar</button>
      </form>
      <p class="ajuda">${dados.resultados.length} pacote(s) encontrado(s). Mostrando até 200 resultados.</p>
    </section>
    ${cartoes || '<section class="cartao"><p class="vazio">Nenhum pacote encontrado para essa busca.</p></section>'}`);

  document.getElementById('form-pesquisa').addEventListener('submit', evento => {
    evento.preventDefault();
    return irPara(`/app/pages/pesquisa.html?q=${encodeURIComponent(document.getElementById('termo').value.trim())}`);
  });

  // Histórico completo sob demanda: consulta apenas quando o usuário abre o detalhe.
  document.querySelectorAll('[data-historico-id]').forEach(detalhe => {
    detalhe.addEventListener('toggle', async () => {
      if (!detalhe.open || detalhe.dataset.carregado) return;
      detalhe.dataset.carregado = '1';
      const corpo = detalhe.querySelector('tbody');
      corpo.innerHTML = '<tr><td colspan="4">Carregando histórico...</td></tr>';
      try {
        const dadosHistorico = await api(`/pacotes/${detalhe.dataset.historicoId}`);
        const linhas = (dadosHistorico.historico || []).map(h => `<tr>
          <td>${esc(h.criado_em)}</td>
          <td>${esc(ACOES[h.acao] || h.acao)}</td>
          <td>${esc(h.usuario)}</td>
          <td>${esc(h.detalhes || '')}</td>
        </tr>`).join('');
        corpo.innerHTML = linhas || '<tr><td colspan="4">Nenhuma alteração registrada.</td></tr>';
      } catch (erro) {
        detalhe.dataset.carregado = '';
        corpo.innerHTML = `<tr><td colspan="4">${mensagem('erro', erro.message)}</td></tr>`;
      }
    });
  });
}

async function renderImportar() {
  const config = await api('/config');

  layout('Importar planilha', SESSAO, `
    <h1>Importar planilha</h1>
    <p class="subtitulo">Envie o CSV exportado pelo sistema. Cada planilha importada substitui a base operacional anterior.</p>
    <div id="mensagem-importar"></div>
    <section class="cartao cartao-azul">
      <h2>Como o arquivo é tratado</h2>
      <ul>
        <li>Usamos <strong>Pac</strong>, <strong>Rota</strong> (CD), <strong>NumPed</strong>, <strong>Valor</strong>, <strong>Acert Ini</strong> e <strong>Fecham caixa</strong>.</li>
        <li>A nova planilha passa a ser a única base operacional: pacotes ausentes e seus dados vinculados são removidos.</li>
        <li>Pacotes repetidos são atualizados, preservando responsável, observação e retorno do SAM.</li>
        <li>NumPed = 0 é apagado; rotas sem CD não são importadas.</li>
        <li>Importações, linhas brutas, erros e histórico anterior são substituídos pelos da planilha atual.</li>
      </ul>
    </section>
    <section class="cartao cartao-amarelo">
      <h2>Enviar arquivo</h2>
      <form id="form-importar">
        <label for="arquivo">Arquivo CSV</label>
        <input id="arquivo" name="arquivo" type="file" accept=".csv,text/csv" required>
        <button class="botao primario" type="submit">Importar</button>
      </form>
    </section>`);

  const aviso = valorDaUrl('aviso');
  if (aviso) document.getElementById('mensagem-importar').innerHTML = mensagem('ok', aviso);

  const caixaMensagem = document.getElementById('mensagem-importar');
  const botao = document.querySelector('#form-importar button[type="submit"]');

  function etapa(texto) {
    caixaMensagem.innerHTML = `<div class="aviso aviso-ok" role="status">${esc(texto)}</div>`;
  }

  // Evita requisições indefinidamente penduradas.
  async function fetchComTimeout(url, opcoes, milissegundos, rotulo) {
    const controlador = new AbortController();
    const temporizador = window.setTimeout(() => controlador.abort(), milissegundos);
    try {
      return await fetch(url, { credentials: 'same-origin', ...opcoes, signal: controlador.signal });
    } catch (erro) {
      if (erro.name === 'AbortError') throw new Error(`${rotulo} demorou demais. Tente novamente.`);
      throw erro;
    } finally {
      window.clearTimeout(temporizador);
    }
  }

  async function postComTimeout(caminho, dados, milissegundos, rotulo) {
    const resposta = await fetchComTimeout('/api' + caminho, postForm(dados), milissegundos, rotulo);
    let conteudo = {};
    try { conteudo = await resposta.json(); } catch (erro) { conteudo = {}; }
    if (!resposta.ok) throw new Error(conteudo.erro || 'Não foi possível concluir a operação.');
    return conteudo;
  }

  document.getElementById('form-importar').addEventListener('submit', async evento => {
    evento.preventDefault();
    const arquivo = document.getElementById('arquivo').files[0];
    if (!arquivo) return;

    botao.disabled = true;
    etapa('Preparando importação...');

    try {
      let resultado;

      if (config.blob) {
        // Na nuvem, o arquivo vai direto do navegador para o Vercel Blob.
        etapa('Solicitando permissão de envio...');
        const info = await postComTimeout('/blob-token',
          { nome: arquivo.name, csrf: CSRF }, 60000, 'A solicitação de envio');

        etapa('Enviando arquivo para o armazenamento...');
        const destino = `${info.apiUrl}/?pathname=${encodeURIComponent(info.pathname)}`;
        const resposta = await fetchComTimeout(destino, {
          method: 'PUT',
          headers: {
            authorization: `Bearer ${info.clientToken}`,
            'x-vercel-blob-store-id': info.storeId,
            'x-api-version': info.apiVersion,
            'x-vercel-blob-access': 'private',
            'x-content-type': 'text/csv',
            'content-type': 'text/csv'
          },
          body: arquivo
        }, 120000, 'O envio do arquivo');
        if (!resposta.ok) throw new Error('Não foi possível enviar o arquivo para o armazenamento.');
        const enviado = await resposta.json();

        etapa('Processando planilha. Aguarde alguns instantes...');
        resultado = await postComTimeout('/importar-url',
          { url: enviado.url, nome: arquivo.name, csrf: CSRF }, 240000, 'O processamento da planilha');
      } else {
        etapa('Enviando e processando planilha...');
        const dados = new FormData();
        dados.append('csrf', CSRF);
        dados.append('arquivo', arquivo);
        const resposta = await fetchComTimeout('/api/importar', { method: 'POST', body: dados },
          240000, 'A importação');
        let conteudo = {};
        try { conteudo = await resposta.json(); } catch (erro) { conteudo = {}; }
        if (!resposta.ok) throw new Error(conteudo.erro || 'Não foi possível concluir a operação.');
        resultado = conteudo;
      }

      etapa('Importação concluída. Abrindo resumo...');
      const texto = `${resultado.inseridos} inseridos, ${resultado.atualizados} atualizados, ` +
        `${resultado.ignorados} inalterados, ${resultado.erros} erros. Base substituída pela planilha atual.`;
      return irPara(`/app/pages/importar.html?aviso=${encodeURIComponent(texto)}`);
    } catch (erro) {
      caixaMensagem.innerHTML = mensagem('erro', erro.message);
      botao.disabled = false;
    }
  });
}

async function renderUsuarios() {
  const dados = await api('/usuarios');
  const aviso = valorDaUrl('aviso');
  const ehDev = SESSAO.perfil === 'dev';

  const linhas = dados.usuarios.map(u => {
    const perfil = u.perfil === 'dev' ? 'DEV' : u.perfil === 'administrador' ? 'Administrador' : 'Acertador';
    const classe = u.perfil === 'dev' ? 'roxo' : u.perfil === 'administrador' ? 'amarelo' : 'azul';
    let acoes = '<span class="ajuda">Somente DEV</span>';
    if (u.id === SESSAO.usuario_id) {
      acoes = '<span class="ajuda">Sua conta</span>';
    } else if (ehDev) {
      acoes = `<button class="botao-link" data-situacao="${u.id}" data-ativo="${u.ativo}">${u.ativo ? 'Desativar' : 'Ativar'}</button>
               <button class="botao-link" data-excluir="${u.id}">Apagar</button>`;
    }
    return `<tr>
      <td>${esc(u.nome)}</td>
      <td>${esc(u.login)}</td>
      <td><span class="selo ${classe}">${perfil}</span></td>
      <td><span class="selo ${u.ativo ? 'verde' : 'neutro'}">${u.ativo ? 'Ativo' : 'Inativo'}</span></td>
      <td>${acoes}</td>
    </tr>`;
  }).join('');

  layout('Usuários', SESSAO, `
    <h1>Usuários</h1>
    <p class="subtitulo">Cadastre e controle o acesso das pessoas do setor.</p>
    <div id="mensagem-usuarios">${mensagem('ok', aviso)}</div>
    <section class="cartao cartao-roxo">
      <table>
        <thead><tr><th>Nome</th><th>Usuário</th><th>Perfil</th><th>Situação</th><th>Ação</th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="5">Nenhum usuário cadastrado.</td></tr>'}</tbody>
      </table>
    </section>
    ${ehDev ? `
    <section class="cartao cartao-roxo">
      <h2>Novo usuário</h2>
      <form id="form-usuario">
        <label for="nome">Nome</label>
        <input id="nome" type="text" required minlength="3">
        <label for="novo-login">Usuário</label>
        <input id="novo-login" type="text" required minlength="3">
        <label for="perfil">Perfil</label>
        <select id="perfil">
          <option value="acertador">Acertador</option>
          <option value="administrador">Administrador</option>
          <option value="dev">DEV</option>
        </select>
        <button class="botao primario" type="submit">Criar usuário</button>
      </form>
    </section>` : '<p class="ajuda">Somente o perfil DEV pode criar ou apagar usuários.</p>'}`);

  document.querySelectorAll('[data-situacao]').forEach(botao => {
    botao.addEventListener('click', async () => {
      const ativo = botao.dataset.ativo === '1';
      if (!confirmar(ativo ? 'Desativar este usuário?' : 'Ativar este usuário?')) return;
      try {
        await post(`/usuarios/${botao.dataset.situacao}/situacao`, { csrf: CSRF });
        return irPara('/app/pages/usuarios.html?aviso=Situação do usuário atualizada.');
      } catch (erro) {
        document.getElementById('mensagem-usuarios').innerHTML = mensagem('erro', erro.message);
      }
    });
  });

  document.querySelectorAll('[data-excluir]').forEach(botao => {
    botao.addEventListener('click', async () => {
      if (!confirmar('Apagar permanentemente este usuário?')) return;
      try {
        await post(`/usuarios/${botao.dataset.excluir}/excluir`, { csrf: CSRF });
        return irPara('/app/pages/usuarios.html?aviso=Usuário apagado do sistema.');
      } catch (erro) {
        document.getElementById('mensagem-usuarios').innerHTML = mensagem('erro', erro.message);
      }
    });
  });

  const form = document.getElementById('form-usuario');
  if (form) {
    form.addEventListener('submit', async evento => {
      evento.preventDefault();
      try {
        const resultado = await post('/usuarios', {
          nome: document.getElementById('nome').value.trim(),
          login: document.getElementById('novo-login').value.trim(),
          perfil: document.getElementById('perfil').value,
          csrf: CSRF
        });
        layout('Usuário criado', SESSAO, `
          <section class="cartao central cartao-verde">
            <h1>Usuário criado</h1>
            ${mensagem('ok', `${resultado.nome} já pode entrar no sistema.`)}
            <h2>Senha provisória</h2>
            <p class="senha-unica">${esc(resultado.senha)}</p>
            <p class="aviso aviso-atencao">Copie esta senha agora. Ela não será mostrada novamente.</p>
            <a class="botao primario" href="/app/pages/usuarios.html">Voltar para usuários</a>
          </section>`);
        aplicarEfeitos();
      } catch (erro) {
        document.getElementById('mensagem-usuarios').innerHTML = mensagem('erro', erro.message);
      }
    });
  }
}

async function renderAcertadores() {
  const dados = await api('/acertadores');
  const linhas = dados.acertadores.map(acertador => `<tr>
    <td><a class="botao-link" href="/app/pages/acertador-pacotes.html?id=${acertador.id}">${esc(acertador.nome)}</a></td>
    <td>${esc(acertador.login)}</td>
    <td>${acertador.total}</td>
  </tr>`).join('');

  layout('Acertadores', SESSAO, `
    <h1>Acertadores</h1>
    <p class="subtitulo">Clique no nome do acertador para ver todos os pacotes vinculados a ele.</p>
    <section class="cartao cartao-azul">
      <table>
        <thead><tr><th>Acertador</th><th>Usuário</th><th>Pacotes</th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="3">Nenhum acertador cadastrado.</td></tr>'}</tbody>
      </table>
    </section>`);
}

async function renderAcertadorPacotes() {
  const id = idDaUrl();
  const dados = await api(`/acertadores/${id}/pacotes`);
  const acertador = dados.acertador;

  const cartoes = [
    ['Total de pacotes', dados.resumo.totalPacotes, 'azul'],
    ['Total de relações', dados.resumo.totalRelacoes, 'amarelo'],
    ['Valor total', formatarValor(dados.resumo.valorTotalCents), 'verde']
  ].map(([titulo, valor, cor]) => `
    <div class="cartao-contador ${cor}">
      <span class="rotulo">${titulo}</span><strong>${valor}</strong>
    </div>`).join('');

  const linhas = dados.pacotes.map(p => `<tr>
    <td><strong>${esc(p.numero)}</strong></td>
    <td>${esc(p.cd)}</td>
    <td>${p.relacoes ?? 0}</td>
    <td>${formatarValor(p.valor_cents)}</td>
    <td>${seloEstado(p.estado)}</td>
    <td>${esc(p.designado_em || p.criado_em || '')}</td>
  </tr>`).join('');

  layout('Pacotes de ' + acertador.nome, SESSAO, `
    <h1>${esc(acertador.nome)}</h1>
    <p class="subtitulo">Pacotes atualmente designados a este acertador, inclusive fechados.</p>
    <div class="grade-contadores">${cartoes}</div>
    <section class="cartao cartao-azul">
      <table>
        <thead><tr>
          <th>Pacote</th><th>CD</th><th>Relações</th><th>Valor</th><th>Situação</th><th>Designado em</th>
        </tr></thead>
        <tbody>${linhas || '<tr><td colspan="6">Nenhum pacote vinculado.</td></tr>'}</tbody>
      </table>
    </section>
    <a class="botao secundario" href="/app/pages/acertadores.html">Voltar para acertadores</a>`);
}

async function renderPacoteAdmin() {
  const id = idDaUrl();
  const ehDev = SESSAO.perfil === 'dev';
  const dados = await api(`/pacotes/${id}`);
  const p = dados.pacote;
  const a = dados.atribuicao;
  const aviso = valorDaUrl('aviso');

  const opcoes = dados.acertadores.map(ac =>
    `<option value="${ac.id}" ${a && a.usuario_id === ac.id ? 'selected' : ''}>${esc(ac.nome)}</option>`
  ).join('');

  const historico = dados.historico.map(h => `<tr>
    <td>${esc(h.criado_em)}</td><td>${esc(ACOES[h.acao] || h.acao)}</td>
    <td>${esc(h.usuario)}</td><td>${esc(h.detalhes || '')}</td>
  </tr>`).join('');

  layout('Pacote ' + p.numero, SESSAO, `
    <h1>Pacote ${esc(p.numero)}</h1>
    <p class="subtitulo">${seloEstado(p.estado)} &nbsp; CD: <strong>${esc(p.cd)}</strong> &nbsp; Relações: <strong>${p.relacoes ?? 0}</strong></p>
    ${mensagem('ok', aviso)}
    <div id="mensagem-pacote"></div>

    <section class="cartao cartao-azul">
      <h2>Informações do pacote</h2>
      <div class="grade-info">
        ${campoInfo('CD', p.cd)}
        ${campoInfo('Relações', String(p.relacoes ?? 0))}
        ${campoInfo('Valor', formatarValor(p.valor_cents))}
        ${campoInfo('Situação', p.estado)}
        ${campoInfo('Responsável', a ? a.nome : null)}
        ${campoInfo('Criado em', p.criado_em)}
        ${campoInfo('Atualizado em', p.atualizado_em)}
        ${campoInfo('Criado por', p.criado_por_nome)}
        ${campoInfo('Fechado em', p.fechado_em)}
        ${campoInfo('Fechado por', p.fechado_por_nome)}
        ${campoInfo('Importação', p.importacao_nome)}
      </div>
    </section>

    ${ehDev ? `
    <section class="cartao cartao-azul">
      <h2>Editar dados do pacote</h2>
      <form id="form-editar">
        <label for="editar-cd">CD (Rota)</label>
        <input id="editar-cd" type="text" value="${esc(p.cd)}" required>
        <label for="editar-relacoes">Relações (NumPed)</label>
        <input id="editar-relacoes" type="number" min="0" value="${p.relacoes ?? 0}" required>
        <label for="editar-valor">Valor (R$)</label>
        <input id="editar-valor" type="text" value="${(Number(p.valor_cents || 0) / 100).toFixed(2).replace('.', ',')}">
        <button class="botao primario" type="submit">Salvar alterações</button>
      </form>
    </section>` : '<p class="aviso aviso-atencao">A edição dos dados deste pacote é exclusiva do perfil DEV.</p>'}

    <section class="cartao cartao-azul">
      <h2>Responsável</h2>
      <p>${a ? `<strong>${esc(a.nome)}</strong> — designado em ${esc(a.criado_em)}` : '<span class="vazio">Este pacote ainda não tem responsável.</span>'}</p>
      ${ehDev ? `
      <form id="form-atribuir">
        <label for="acertador">Acertador</label>
        <select id="acertador" name="usuario_id" required>
          <option value="">Selecione um acertador</option>${opcoes}
        </select>
        <button class="botao primario" type="submit">${a ? 'Alterar responsável' : 'Designar acertador'}</button>
      </form>` : '<p class="ajuda">Designação e troca de responsável somente pelo perfil DEV.</p>'}
    </section>

    ${p.estado === 'aguardando_fechamento' && ehDev ? `
    <section class="cartao cartao-verde">
      <h2>Fechamento</h2>
      <div class="acoes">
        <form id="form-devolver">
          <label for="motivo-devolucao">Motivo da devolução</label>
          <input id="motivo-devolucao" type="text" required>
          <button class="botao aviso-botao" type="submit">Devolver para Aberto</button>
        </form>
        <form id="form-fechar">
          <button class="botao sucesso" type="submit">Fechar pacote</button>
        </form>
      </div>
    </section>` : ''}

    ${ehDev ? `
    <section class="cartao cartao-vermelho">
      <h2>Excluir pacote</h2>
      <p class="aviso aviso-erro">A exclusão é permanente: o pacote e seu histórico serão apagados.</p>
      <form id="form-excluir">
        <button class="botao perigo" type="submit">Excluir permanentemente</button>
      </form>
    </section>` : ''}

    <details class="historico-detalhes">
      <summary>Ver histórico completo</summary>
      <table>
        <thead><tr><th>Data</th><th>O que aconteceu</th><th>Quem</th><th>Detalhes</th></tr></thead>
        <tbody>${historico || '<tr><td colspan="4">Nenhuma alteração registrada.</td></tr>'}</tbody>
      </table>
    </details>
    <a class="botao secundario" href="/app/pages/pesquisa.html?q=${encodeURIComponent(p.numero)}">Ver na pesquisa</a>
    <a class="botao secundario" href="/app/pages/pacotes.html">Voltar para pacotes</a>`);

  const msg = document.getElementById('mensagem-pacote');

  const formEditar = document.getElementById('form-editar');
  if (formEditar) {
    formEditar.addEventListener('submit', async evento => {
      evento.preventDefault();
      try {
        await post(`/pacotes/${id}/editar`, {
          cd: document.getElementById('editar-cd').value.trim(),
          relacoes: document.getElementById('editar-relacoes').value,
          valor: document.getElementById('editar-valor').value.trim(),
          csrf: CSRF
        });
        return irPara(`/app/pages/pacote.html?id=${id}&aviso=Pacote atualizado.`);
      } catch (erro) { msg.innerHTML = mensagem('erro', erro.message); }
    });
  }

  const formAtribuir = document.getElementById('form-atribuir');
  if (formAtribuir) {
    formAtribuir.addEventListener('submit', async evento => {
      evento.preventDefault();
      try {
        if (a && !confirmar('Alterar o responsável por este pacote?')) return;
        await post(`/pacotes/${id}/atribuir`, {
          usuario_id: document.getElementById('acertador').value, csrf: CSRF
        });
        return irPara(`/app/pages/pacote.html?id=${id}&aviso=Responsável atualizado.`);
      } catch (erro) { msg.innerHTML = mensagem('erro', erro.message); }
    });
  }

  const formDevolver = document.getElementById('form-devolver');
  if (formDevolver) {
    formDevolver.addEventListener('submit', async evento => {
      evento.preventDefault();
      const motivo = document.getElementById('motivo-devolucao').value.trim();
      if (!confirmar('Devolver este pacote para Aberto?')) return;
      try {
        await post(`/pacotes/${id}/devolver`, { motivo, csrf: CSRF });
        return irPara(`/app/pages/pacote.html?id=${id}&aviso=Pacote devolvido para Aberto.`);
      } catch (erro) { msg.innerHTML = mensagem('erro', erro.message); }
    });
  }

  const formFechar = document.getElementById('form-fechar');
  if (formFechar) {
    formFechar.addEventListener('submit', async evento => {
      evento.preventDefault();
      if (!confirmar('Fechar este pacote? Ele não poderá ser reaberto.')) return;
      try {
        await post(`/pacotes/${id}/fechar`, { csrf: CSRF });
        return irPara(`/app/pages/pacote.html?id=${id}&aviso=Pacote fechado.`);
      } catch (erro) { msg.innerHTML = mensagem('erro', erro.message); }
    });
  }

  const formExcluir = document.getElementById('form-excluir');
  if (formExcluir) {
    formExcluir.addEventListener('submit', async evento => {
      evento.preventDefault();
      if (!confirmar('Tem certeza? O pacote será excluído permanentemente e não poderá ser recuperado.')) return;
      try {
        await post(`/pacotes/${id}/excluir`, { csrf: CSRF });
        return irPara('/app/pages/pacotes.html?aviso=Pacote excluído permanentemente.');
      } catch (erro) { msg.innerHTML = mensagem('erro', erro.message); }
    });
  }
}

async function renderMeusPacotes() {
  const dados = await api('/meus-pacotes');

  function secao(titulo, estado) {
    const itens = dados.pacotes.filter(p => p.estado === estado);
    if (!itens.length) return `<h2>${titulo}</h2><p class="vazio">Nenhum pacote nesta situação.</p>`;
    const linhas = itens.map(p => `<tr>
      <td><strong>${esc(p.numero)}</strong></td><td>${esc(p.cd)}</td>
      <td>${seloEstado(p.estado)}</td>
      <td><a class="botao-link" href="/app/pages/meu-pacote.html?id=${p.id}">Abrir</a></td>
    </tr>`).join('');
    return `<h2>${titulo}</h2><table>
      <thead><tr><th>Pacote</th><th>CD</th><th>Situação</th><th>Ação</th></tr></thead>
      <tbody>${linhas}</tbody></table>`;
  }

  layout('Meus pacotes', SESSAO, `
    <h1>${saudacao()}, ${esc(String(SESSAO.nome).split(' ')[0])}</h1>
    <p class="subtitulo">Aqui aparecem somente os pacotes designados para você.</p>
    <section class="cartao cartao-verde">
      <label for="filtro-meus">Buscar nos meus pacotes</label>
      <input id="filtro-meus" type="text" placeholder="Número ou CD">
      ${secao('Abertos', 'aberto')}
      ${secao('Aguardando fechamento', 'aguardando_fechamento')}
      ${secao('Fechados', 'fechado')}
    </section>`);

  document.getElementById('filtro-meus').addEventListener('input', evento => {
    const termo = evento.target.value.trim().toLocaleLowerCase('pt-BR');
    document.querySelectorAll('.cartao table tbody tr').forEach(linha => {
      linha.hidden = !linha.textContent.toLocaleLowerCase('pt-BR').includes(termo);
    });
  });
}

async function renderMeuPacote() {
  const id = idDaUrl();
  const dados = await api(`/pacotes/${id}/acertador`);
  const p = dados.pacote;
  const observacao = dados.observacao;
  const observacaoAberta = observacao && observacao.situacao === 'em_aberto';
  const podeEditar = p.estado === 'aberto' && (!observacao || observacaoAberta);
  const aviso = valorDaUrl('aviso');

  const historico = dados.historico.map(h => `<tr>
    <td>${esc(h.criado_em)}</td><td>${esc(ACOES[h.acao] || h.acao)}</td>
    <td>${esc(h.usuario)}</td><td>${esc(h.detalhes || '')}</td>
  </tr>`).join('');

  layout('Pacote ' + p.numero, SESSAO, `
    <h1>Pacote ${esc(p.numero)}</h1>
    <p class="subtitulo">${seloEstado(p.estado)} &nbsp; CD: <strong>${esc(p.cd)}</strong> &nbsp; Relações: <strong>${p.relacoes ?? 0}</strong></p>
    ${mensagem('ok', aviso)}
    <div id="mensagem-acertador"></div>

    <section class="cartao cartao-amarelo">
      <h2>Por que não foi passado?</h2>
      ${podeEditar ? `
        <form id="form-observacao">
          <label for="texto-observacao">Observação</label>
          <textarea id="texto-observacao" name="texto" rows="4" placeholder="Explique o que falta para passar o pacote.">${observacaoAberta ? esc(observacao.texto) : ''}</textarea>
          <div id="contador-observacao" class="contador"></div>
          <button class="botao primario" type="submit">Salvar observação</button>
        </form>` : `
        <p class="obs-texto">${observacao ? esc(observacao.texto) : 'Nenhuma observação registrada.'}</p>
        ${observacao && observacao.situacao === 'resolvida' ? '<p class="ajuda">Esta observação foi resolvida e não pode mais ser editada.</p>' : ''}
        ${p.estado !== 'aberto' ? '<p class="ajuda">Este pacote não está mais aberto.</p>' : ''}`}
    </section>

    ${p.estado === 'aberto' ? `
    <section class="cartao cartao-verde">
      <h2>Passar para o caixa</h2>
      <form id="form-passar">
        <button class="botao primario" type="submit">Passado para o caixa</button>
      </form>
      <div id="modal-passar" class="modal-fundo" hidden>
        <div class="modal-caixa">
          <h2>A pendência foi resolvida?</h2>
          <p>${observacao ? esc(observacao.texto) : ''}</p>
          <div class="modal-acoes">
            <button type="button" class="botao sucesso" id="modal-sim">Sim, resolver</button>
            <button type="button" class="botao secundario" id="modal-nao">Não, voltar</button>
          </div>
        </div>
      </div>
    </section>` : '<p class="aviso aviso-ok">Pacote aguardando fechamento pelo administrador.</p>'}

    <details class="historico-detalhes">
      <summary>Ver histórico completo</summary>
      <table>
        <thead><tr><th>Data</th><th>O que aconteceu</th><th>Quem</th><th>Detalhes</th></tr></thead>
        <tbody>${historico || '<tr><td colspan="4">Nenhuma alteração registrada.</td></tr>'}</tbody>
      </table>
    </details>
    <a class="botao secundario" href="/app/pages/meus-pacotes.html">Voltar para meus pacotes</a>`);

  const msg = document.getElementById('mensagem-acertador');

  const formObs = document.getElementById('form-observacao');
  if (formObs) {
    const campo = document.getElementById('texto-observacao');
    const contador = document.getElementById('contador-observacao');
    const atualizar = () => { contador.textContent = campo.value.length + ' caracteres'; };
    campo.addEventListener('input', atualizar);
    atualizar();

    formObs.addEventListener('submit', async evento => {
      evento.preventDefault();
      try {
        await post(`/pacotes/${id}/observacao`, { texto: campo.value.trim(), csrf: CSRF });
        return irPara(`/app/pages/meu-pacote.html?id=${id}&aviso=Observação salva.`);
      } catch (erro) { msg.innerHTML = mensagem('erro', erro.message); }
    });
  }

  const formPassar = document.getElementById('form-passar');
  if (formPassar) {
    const modal = document.getElementById('modal-passar');
    formPassar.addEventListener('submit', async evento => {
      evento.preventDefault();
      if (observacaoAberta) { modal.hidden = false; return; }
      if (!confirmar('Confirmar que o pacote foi passado para o caixa?')) return;
      try {
        await post(`/pacotes/${id}/passar`, { confirmacao: '', csrf: CSRF });
        return irPara(`/app/pages/meu-pacote.html?id=${id}&aviso=Pacote passado para o caixa.`);
      } catch (erro) { msg.innerHTML = mensagem('erro', erro.message); }
    });

    document.getElementById('modal-nao').addEventListener('click', () => { modal.hidden = true; });
    document.getElementById('modal-sim').addEventListener('click', async () => {
      try {
        await post(`/pacotes/${id}/passar`, { confirmacao: 'sim', csrf: CSRF });
        return irPara(`/app/pages/meu-pacote.html?id=${id}&aviso=Pacote passado para o caixa.`);
      } catch (erro) { msg.innerHTML = mensagem('erro', erro.message); }
    });
  }
}

async function renderRetornoSam() {
  if (!['administrador', 'dev'].includes(SESSAO.perfil)) {
    return paginaErro('Acesso negado', 'Esta área é somente para administradores.', '/app/');
  }

  layout('Retorno do SAM', SESSAO, `
    <h1>Retorno do SAM</h1>
    <p class="subtitulo">Registre a data e o horário em que o pacote retornou do SAM.</p>
    <div id="mensagem-sam"></div>
    <section class="cartao cartao-azul">
      <form id="form-sam-busca">
        <label for="sam-numero">Número do pacote</label>
        <input id="sam-numero" name="numero" type="text" required autocomplete="off" placeholder="Ex.: 3153786">
        <button class="botao primario" type="submit">Pesquisar</button>
      </form>
    </section>
    <section id="sam-resultado" class="cartao cartao-amarelo" hidden>
      <h2>Pacote encontrado</h2>
      <div id="sam-dados-pacote" class="grade-info"></div>
      <form id="form-sam-salvar">
        <label for="sam-data">Data do retorno</label>
        <input id="sam-data" name="data" type="text" required placeholder="DD/MM/YYYY" maxlength="10">
        <label for="sam-hora">Horário do retorno</label>
        <input id="sam-hora" name="hora" type="text" required placeholder="HH:MM" maxlength="5">
        <button class="botao primario" type="submit">Salvar retorno</button>
      </form>
      <div id="sam-registro"></div>
    </section>`);

  const msg = document.getElementById('mensagem-sam');
  const resultado = document.getElementById('sam-resultado');
  const dadosPacote = document.getElementById('sam-dados-pacote');
  const registro = document.getElementById('sam-registro');
  const campoNumero = document.getElementById('sam-numero');
  const campoData = document.getElementById('sam-data');
  const campoHora = document.getElementById('sam-hora');

  function mostrarRegistro(retorno) {
    if (retorno && retorno.data_retorno && retorno.hora_retorno) {
      registro.innerHTML = mensagem('ok',
        `Retorno registrado: ${retorno.data_retorno} às ${retorno.hora_retorno}.`);
    } else {
      registro.innerHTML = '<p class="ajuda">Nenhum retorno do SAM registrado para este pacote.</p>';
    }
  }

  document.getElementById('form-sam-busca').addEventListener('submit', async evento => {
    evento.preventDefault();
    msg.innerHTML = '';
    resultado.hidden = true;
    try {
      const resposta = await api('/sam/consultar?numero=' + encodeURIComponent(campoNumero.value.trim()));
      if (!resposta.encontrado) {
        msg.innerHTML = mensagem('erro', 'Pacote não encontrado na base atual.');
        return;
      }
      const p = resposta.pacote;
      dadosPacote.innerHTML = [
        campoInfo('Pacote', p.numero),
        campoInfo('CD', p.cd),
        campoInfo('Situação', seloEstado(p.estado))
      ].join('');
      campoData.value = p.data_retorno || '';
      campoHora.value = p.hora_retorno || '';
      mostrarRegistro(p);
      resultado.hidden = false;
    } catch (erro) {
      msg.innerHTML = mensagem('erro', erro.message);
    }
  });

  document.getElementById('form-sam-salvar').addEventListener('submit', async evento => {
    evento.preventDefault();
    msg.innerHTML = '';
    try {
      const salvo = await post('/sam/salvar', {
        numero: campoNumero.value.trim(),
        data: campoData.value.trim(),
        hora: campoHora.value.trim(),
        csrf: CSRF
      });
      mostrarRegistro(salvo);
      msg.innerHTML = mensagem('ok',
        `Retorno do SAM salvo: ${salvo.data_retorno} às ${salvo.hora_retorno}.`);
    } catch (erro) {
      msg.innerHTML = mensagem('erro', erro.message);
    }
  });
}

async function iniciar() {
  try {
    if (pagina === 'login') return await renderLogin();

    const dados = await sessao();
    if (!dados.autenticado) return irPara('/app/');

    SESSAO = dados;
    CSRF = dados.csrf || '';
    window.CSRF = CSRF;

    if (dados.trocarSenha && pagina !== 'trocar-senha') {
      return irPara('/app/pages/trocar-senha.html');
    }
    if (!dados.trocarSenha && pagina === 'trocar-senha') {
      return irPara('/app/pages/painel.html');
    }

    const paginasAdmin = ['painel', 'pacotes', 'novo-pacote', 'pesquisa', 'acertadores', 'acertador-pacotes', 'importar', 'retorno-sam', 'usuarios', 'pacote'];
    const paginasAcertador = ['meus-pacotes', 'meu-pacote'];
    const ehGestor = ['administrador', 'dev'].includes(dados.perfil);

    if (paginasAdmin.includes(pagina) && !ehGestor) {
      return irPara('/app/pages/meus-pacotes.html');
    }
    if (paginasAcertador.includes(pagina) && dados.perfil !== 'acertador') {
      return irPara(ehGestor ? '/app/pages/painel.html' : '/app/');
    }

    const renderizadores = {
      'trocar-senha': renderTrocarSenha,
      'painel': renderPainel,
      'pacotes': renderPacotes,
      'novo-pacote': renderNovoPacote,
      'pesquisa': renderPesquisa,
      'acertadores': renderAcertadores,
      'acertador-pacotes': renderAcertadorPacotes,
      'importar': renderImportar,
      'retorno-sam': renderRetornoSam,
      'usuarios': renderUsuarios,
      'pacote': renderPacoteAdmin,
      'meus-pacotes': renderMeusPacotes,
      'meu-pacote': renderMeuPacote
    };

    const renderizador = renderizadores[pagina];
    if (!renderizador) return paginaErro('Página não encontrada', 'Esta página não existe.', '/app/');
    await renderizador();
    aplicarEfeitos();
  } catch (erro) {
    if (erro.destino) return irPara(erro.destino);
    if (document.querySelector('.container')) {
      document.querySelector('.container').innerHTML = mensagem('erro', erro.message);
    } else {
      paginaErro('Erro', erro.message, '/app/');
    }
  }
}

iniciar();
