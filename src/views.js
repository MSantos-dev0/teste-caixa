const { esc } = require('./seguranca');

const ESTADOS = {
  aberto: { nome: 'Aberto', classe: 'azul' },
  aguardando_fechamento: { nome: 'Aguardando fechamento', classe: 'amarelo' },
  fechado: { nome: 'Fechado', classe: 'verde' }
};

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
  pacote_restaurado: 'Pacote restaurado',
  pacote_atualizado_importacao: 'Pacote atualizado por importação',
  pacote_editado: 'Pacote editado pelo DEV',
  pacotes_nao_cd_removidos: 'Pacotes sem CD removidos',
  importacao_realizada: 'Importação realizada',
  importacao_excluida: 'Importação antiga removida',
  senha_alterada: 'Senha alterada',
  usuario_criado: 'Usuário criado',
  usuario_alterado: 'Situação do usuário alterada'
};

function mensagem(tipo, texto) {
  if (!texto) return '';
  return `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`;
}

function formatarValor(cents) {
  const valor = (Number(cents || 0) / 100);
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function campoInfo(rotulo, valor) {
  const texto = valor === null || valor === undefined || valor === '' ? '—' : esc(valor);
  return `<div class="info-item"><span>${rotulo}</span><strong>${texto}</strong></div>`;
}

function seloEstado(estado) {
  const info = ESTADOS[estado] || { nome: estado, classe: 'neutro' };
  return `<span class="selo ${info.classe}">${esc(info.nome)}</span>`;
}

function iniciais(nome) {
  return String(nome || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(parte => parte.charAt(0))
    .join('')
    .toLocaleUpperCase('pt-BR');
}

function saudacao() {
  const hora = new Date().getHours();
  if (hora < 12) return 'Bom dia';
  if (hora < 18) return 'Boa tarde';
  return 'Boa noite';
}

function layout(titulo, sessao, conteudo) {
  const cabecalho = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(titulo)} — Caixa Log</title>
  <link rel="stylesheet" href="/static/style.css">
</head>`;

  if (!sessao) {
    return `${cabecalho}
<body class="corpo-login">
<main class="area-login">
${conteudo}
</main>
<p class="rodape-login">Caixa Log · Tambasa Atacadista · uso interno</p>
<button class="botao-topo" id="botao-topo" aria-label="Voltar ao topo">↑</button>
<script src="/static/app.js" defer></script>
</body>
</html>`;
  }

  const baseAdmin = [
    ['/', 'Painel'],
    ['/admin/pacotes', 'Pacotes'],
    ['/admin/pesquisar', 'Pesquisar'],
    ['/admin/acertadores', 'Acertadores'],
    ['/admin/importar', 'Importar']
  ];
  const itens = sessao.perfil === 'dev'
    ? [...baseAdmin, ['/admin/usuarios', 'Usuários']]
    : sessao.perfil === 'administrador'
      ? baseAdmin
      : [['/', 'Meus pacotes']];

  const links = itens.map(([href, nome]) => `<a href="${href}">${nome}</a>`).join('');
  const seloPerfil = sessao.perfil === 'dev'
    ? '<span class="perfil perfil-dev">DEV</span>'
    : sessao.perfil === 'administrador'
      ? '<span class="perfil perfil-admin">Administrador</span>'
      : '<span class="perfil perfil-acertador">Acertador</span>';

  return `${cabecalho}
<body>
<div class="app">
  <aside class="lateral">
    <a class="logo" href="/"><span>Caixa</span> Log</a>
    <div class="busca-lateral">
      <input id="busca-menu" type="text" data-filtro-menu placeholder="Buscar no menu..." aria-label="Buscar no menu">
    </div>
    <nav class="menu-lateral">${links}</nav>
    <div class="lateral-rodape">Tecnologia interna<br><strong>Tambasa Atacadista</strong></div>
  </aside>
  <div class="area">
    <header class="topo">
      <span class="topo-titulo">${esc(titulo)}</span>
      <div class="topo-direita">
        ${seloPerfil}
        <span class="avatar">${esc(iniciais(sessao.nome))}</span>
        <span class="usuario">${esc(sessao.nome)}</span>
        <form method="post" action="/logout" class="form-inline">
          <input type="hidden" name="csrf" value="${esc(sessao.csrf_token)}">
          <button type="submit" class="botao-sair">Sair</button>
        </form>
      </div>
    </header>
    <main class="container">
${conteudo}
    </main>
  </div>
</div>
<button class="botao-topo" id="botao-topo" aria-label="Voltar ao topo">↑</button>
<script src="/static/app.js" defer></script>
</body>
</html>`;
}

function loginPage(csrf, erro) {
  return layout('Entrar', null, `
    <section class="cartao central cartao-azul">
      <h1>Caixa Log</h1>
      <p class="subtitulo">Sistema interno — Tambasa Atacadista</p>
      ${mensagem('erro', erro)}
      <form method="post" action="/login">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <label for="login">Usuário</label>
        <input id="login" name="login" type="text" required autocomplete="username" autofocus>
        <label for="senha">Senha</label>
        <input id="senha" name="senha" type="password" required autocomplete="current-password">
        <button type="button" class="botao-link" data-senha-toggle="senha" aria-pressed="false">Mostrar senha</button>
        <button class="botao primario largo" type="submit">Entrar</button>
      </form>
      <p class="ajuda">Em caso de problema com o acesso, procure o administrador do setor.</p>
    </section>`);
}

function adminHome(sessao, contadores) {
  const cartoes = [
    ['Abertos no Acerto', contadores.abertos, 'azul'],
    ['Aguardando fechamento no caixa', contadores.aguardando, 'amarelo'],
    ['Fechados', contadores.fechados, 'verde'],
    ['Fechados no caixa', contadores.fechadosCaixa ?? 0, 'verde'],
    ['Sem responsável', contadores.semResponsavel, 'neutro']
  ].map(([titulo, valor, cor]) => `
    <div class="cartao-contador ${cor}">
      <span class="rotulo">${esc(titulo)}</span>
      <strong>${valor}</strong>
    </div>`).join('');

  return layout('Painel', sessao, `
    <h1>${saudacao()}, ${esc(String(sessao.nome).split(' ')[0])}</h1>
    <p class="subtitulo">Visão consolidada de todos os pacotes do setor.</p>
    <div class="grade-contadores">${cartoes}</div>
    <section class="cartao cartao-azul">
      <h2>Pacotes</h2>
      <p>Abra um pacote pelo número ou consulte a lista completa.</p>
      <div class="acoes">
        ${sessao.perfil === 'dev' ? '<a class="botao primario" href="/admin/pacotes/novo">Novo pacote</a>' : ''}
        <a class="botao secundario" href="/admin/pacotes">Ver todos os pacotes</a>
        <a class="botao secundario" href="/admin/acertadores">Acertadores</a>
        <a class="botao aviso-botao" href="/admin/importar">Importar planilha</a>
        ${sessao.perfil === 'dev' ? '<a class="botao roxo" href="/admin/usuarios">Usuários</a>' : ''}
      </div>
    </section>`);
}

function acertadoresPage(sessao, acertadores) {
  const linhas = acertadores.map(acertador => `<tr>
    <td><a class="botao-link" href="/admin/acertadores/${acertador.id}">${esc(acertador.nome)}</a></td>
    <td>${esc(acertador.login)}</td>
    <td>${acertador.total}</td>
  </tr>`).join('');

  return layout('Acertadores', sessao, `
    <h1>Acertadores</h1>
    <p class="subtitulo">Clique no nome do acertador para ver todos os pacotes vinculados a ele.</p>
    <section class="cartao cartao-azul">
      <table>
        <thead><tr><th>Acertador</th><th>Usuário</th><th>Pacotes</th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="3">Nenhum acertador cadastrado.</td></tr>'}</tbody>
      </table>
    </section>`);
}

function acertadorPacotesPage(sessao, acertador, pacotes, resumo) {
  const cartoes = [
    ['Total de pacotes', resumo.totalPacotes, 'azul'],
    ['Total de relações', resumo.totalRelacoes, 'amarelo'],
    ['Valor total', formatarValor(resumo.valorTotalCents), 'verde']
  ].map(([titulo, valor, cor]) => `
    <div class="cartao-contador ${cor}">
      <span class="rotulo">${esc(titulo)}</span><strong>${valor}</strong>
    </div>`).join('');

  const linhas = pacotes.map(pacote => `<tr>
    <td><strong>${esc(pacote.numero)}</strong></td>
    <td>${esc(pacote.cd)}</td>
    <td>${pacote.relacoes ?? 0}</td>
    <td>${formatarValor(pacote.valor_cents)}</td>
    <td>${seloEstado(pacote.estado)}</td>
    <td>${esc(pacote.designado_em || pacote.criado_em || '')}</td>
  </tr>`).join('');

  return layout('Pacotes de ' + acertador.nome, sessao, `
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
    <a class="botao secundario" href="/admin/acertadores">Voltar para acertadores</a>`);
}

function acertadorHome(sessao, pacotes) {
  function secao(titulo, estado, id) {
    const itens = pacotes.filter(p => p.estado === estado);
    if (itens.length === 0) {
      return `<h2>${titulo}</h2><p class="vazio">Nenhum pacote nesta situação.</p>`;
    }
    const linhas = itens.map(p => `<tr>
      <td><strong>${esc(p.numero)}</strong></td>
      <td>${esc(p.cd)}</td>
      <td>${seloEstado(p.estado)}</td>
      <td><a class="botao-link" href="/pacotes/${p.id}">Abrir</a></td>
    </tr>`).join('');
    return `<h2>${titulo}</h2><table id="${id}">
      <thead><tr><th>Pacote</th><th>CD</th><th>Situação</th><th>Ação</th></tr></thead>
      <tbody>${linhas}</tbody>
    </table>`;
  }

  return layout('Meus pacotes', sessao, `
    <h1>${saudacao()}, ${esc(String(sessao.nome).split(' ')[0])}</h1>
    <p class="subtitulo">Aqui aparecem somente os pacotes designados para você.</p>
    <section class="cartao cartao-verde">
      <label for="filtro-meus">Buscar nos meus pacotes</label>
      <input id="filtro-meus" type="text" data-filtro-tabela="tabela-meus-abertos tabela-meus-aguardando tabela-meus-fechados" placeholder="Número ou CD">
      ${secao('Abertos', 'aberto', 'tabela-meus-abertos')}
      ${secao('Aguardando fechamento', 'aguardando_fechamento', 'tabela-meus-aguardando')}
      ${secao('Fechados', 'fechado', 'tabela-meus-fechados')}
    </section>`);
}

function novoPacotePage(sessao, numero, csrf, erro, etapa) {
  const primeiraEtapa = `
    <form method="post" action="/admin/pacotes/buscar">
      <input type="hidden" name="csrf" value="${esc(csrf)}">
      <label for="numero">Número do pacote</label>
      <input id="numero" name="numero" type="text" required autocomplete="off" autofocus>
      <div id="status-busca" class="status-busca"></div>
      <p class="ajuda">Digite somente o número. O sistema procura o pacote enquanto você digita.</p>
      <button class="botao primario" type="submit">Buscar</button>
    </form>`;

  const segundaEtapa = `
    <div class="aviso aviso-atencao">Não encontramos o pacote <strong>${esc(numero)}</strong>. Preencha o CD abaixo.</div>
    <form method="post" action="/admin/pacotes">
      <input type="hidden" name="csrf" value="${esc(csrf)}">
      <input type="hidden" name="numero" value="${esc(numero)}">
      <label for="cd">CD</label>
      <input id="cd" name="cd" type="text" required autocomplete="off" autofocus>
      <button class="botao primario" type="submit">Salvar pacote</button>
    </form>
    <p><a class="botao-link" href="/admin/pacotes/novo">Buscar outro número</a></p>`;

  return layout('Novo pacote', sessao, `
    <section class="cartao central cartao-azul">
      <h1>Novo pacote</h1>
      ${mensagem('erro', erro)}
      ${etapa === 2 ? segundaEtapa : primeiraEtapa}
    </section>`);
}

function pesquisarPage(sessao, termo, resultados) {
  const cartoes = resultados.map(pacote => {
    const historico = (pacote.historico || []).map(h => `<tr>
      <td>${esc(h.criado_em)}</td>
      <td>${esc(ACOES[h.acao] || h.acao)}</td>
      <td>${esc(h.usuario)}</td>
      <td>${esc(h.detalhes || '')}</td>
    </tr>`).join('');

    return `<section class="cartao cartao-resultado">
      <div class="resultado-topo">
        <h2>Pacote ${esc(pacote.numero)}</h2>
        ${seloEstado(pacote.estado)}
        ${pacote.excluido ? '<span class="selo vermelho">Excluído</span>' : ''}
      </div>
      <div class="grade-info">
        ${campoInfo('CD', pacote.cd)}
        ${campoInfo('Relações', String(pacote.relacoes ?? 0))}
        ${campoInfo('Valor', formatarValor(pacote.valor_cents))}
        ${campoInfo('Responsável', pacote.responsavel)}
        ${campoInfo('Criado em', pacote.criado_em)}
        ${campoInfo('Atualizado em', pacote.atualizado_em)}
        ${campoInfo('Criado por', pacote.criado_por_nome)}
        ${campoInfo('Fechado em', pacote.fechado_em)}
        ${campoInfo('Fechado por', pacote.fechado_por_nome)}
        ${campoInfo('Importação', pacote.importacao_nome)}
        ${campoInfo('Excluído em', pacote.excluido_em)}
        ${campoInfo('Excluído por', pacote.excluido_por_nome)}
        ${campoInfo('Motivo da exclusão', pacote.motivo_exclusao)}
      </div>
      <h3>Observação</h3>
      <p class="obs-texto">${pacote.observacao_texto
        ? esc(pacote.observacao_texto) + ` <span class="ajuda">(${esc(pacote.observacao_situacao === 'resolvida' ? 'Resolvida' : 'Em aberto')})</span>`
        : 'Nenhuma observação registrada.'}</p>
      <details class="historico-detalhes">
        <summary>Ver histórico completo</summary>
        <table>
          <thead><tr><th>Data</th><th>O que aconteceu</th><th>Quem</th><th>Detalhes</th></tr></thead>
          <tbody>${historico || '<tr><td colspan="4">Nenhuma alteração registrada.</td></tr>'}</tbody>
        </table>
      </details>
      <a class="botao secundario" href="/admin/pacotes/${pacote.id}">Abrir detalhe completo</a>
    </section>`;
  }).join('');

  return layout('Pesquisar', sessao, `
    <h1>Pesquisar pacotes</h1>
    <p class="subtitulo">Busque por número do pacote, CD ou responsável. Deixe em branco para ver os pacotes mais recentes.</p>
    <section class="cartao cartao-azul">
      <form method="get" action="/admin/pesquisar">
        <label for="termo">O que você procura?</label>
        <input id="termo" name="q" type="text" value="${esc(termo || '')}" placeholder="Ex.: 3153786 ou BELEM" autocomplete="off">
        <button class="botao primario" type="submit">Pesquisar</button>
      </form>
      <p class="ajuda">${resultados.length} pacote(s) encontrado(s). Mostrando até 200 resultados.</p>
    </section>
    ${cartoes || '<section class="cartao"><p class="vazio">Nenhum pacote encontrado para essa busca.</p></section>'}`);
}

function importarPage(sessao, csrf, aviso, erro) {
  return layout('Importar planilha', sessao, `
    <h1>Importar planilha</h1>
    <p class="subtitulo">Envie o CSV exportado pelo sistema. O arquivo e uma cópia completa das linhas ficam salvos por 5 meses.</p>
    ${mensagem('ok', aviso)}
    ${mensagem('erro', erro)}
    <section class="cartao cartao-azul">
      <h2>Como o arquivo é tratado</h2>
      <ul>
        <li>Usamos as colunas <strong>Pac</strong>, <strong>Rota</strong> (CD), <strong>NumPed</strong> (relações), <strong>Valor</strong>, <strong>Acert Ini</strong> e <strong>Fecham caixa</strong>.</li>
        <li>Pacotes repetidos são <strong>atualizados</strong>, sem apagar responsável, observação nem histórico.</li>
        <li><strong>NumPed = 0</strong> entra como excluído automaticamente.</li>
        <li>Rotas que não contêm "CD" <strong>não são importadas</strong>.</li>
        <li>Depois de <strong>5 meses</strong>, o arquivo e a cópia bruta são apagados. Os pacotes e o histórico permanecem.</li>
      </ul>
    </section>
    <section class="cartao cartao-amarelo">
      <h2>Enviar arquivo</h2>
      <form method="post" action="/admin/importar" enctype="multipart/form-data">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <label for="arquivo">Arquivo CSV</label>
        <input id="arquivo" name="arquivo" type="file" accept=".csv,text/csv" required>
        <p class="ajuda">Limite por arquivo: 20 MB.</p>
        <button class="botao primario" type="submit">Importar</button>
      </form>
    </section>`);
}

function pacotesPage(sessao, pacotes, filtro) {
  const filtros = [
    ['todos', 'Todos'],
    ['abertos', 'Abertos'],
    ['aguardando', 'Aguardando fechamento'],
    ['fechados', 'Fechados'],
    ['fechados_caixa', 'Fechados no caixa'],
    ['sem_responsavel', 'Sem responsável']
  ];

  const abas = filtros.map(([chave, nome]) =>
    `<a class="aba ${filtro === chave ? 'ativa' : ''}" href="/admin/pacotes?filtro=${chave}">${nome}</a>`
  ).join('');

  const linhas = pacotes.map(p => `<tr>
    <td><strong>${esc(p.numero)}</strong></td>
    <td>${esc(p.cd)}</td>
    <td>${p.relacoes ?? 0}</td>
    <td>${formatarValor(p.valor_cents)}</td>
    <td>${seloEstado(p.estado)} ${p.excluido ? '<span class="selo vermelho">Excluído</span>' : ''}</td>
    <td>${p.responsavel ? esc(p.responsavel) : '<span class="ajuda">Sem responsável</span>'}</td>
    <td><a class="botao-link" href="/admin/pacotes/${p.id}">Ver</a></td>
  </tr>`).join('');

  return layout('Pacotes', sessao, `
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
    ${sessao.perfil === 'dev' ? '<a class="botao primario" href="/admin/pacotes/novo">Novo pacote</a>' : '<p class="ajuda">Cadastro de pacotes somente pelo perfil DEV.</p>'}`);
}

function pacotePage(sessao, pacote, atribuicao, acertadores, csrf, aviso, erro) {
  const ehDev = sessao.perfil === 'dev';
  const opcoes = acertadores.map(a =>
    `<option value="${a.id}" ${atribuicao && atribuicao.usuario_id === a.id ? 'selected' : ''}>${esc(a.nome)}</option>`
  ).join('');

  return layout('Pacote ' + pacote.numero, sessao, `
    <h1>Pacote ${esc(pacote.numero)}</h1>
    <p class="subtitulo">${seloEstado(pacote.estado)} &nbsp; CD: <strong>${esc(pacote.cd)}</strong> &nbsp; Relações: <strong>${pacote.relacoes ?? 0}</strong></p>
    ${mensagem('ok', aviso)}
    ${mensagem('erro', erro)}

    <section class="cartao cartao-azul">
      <h2>Informações do pacote</h2>
      <div class="grade-info">
        ${campoInfo('CD', pacote.cd)}
        ${campoInfo('Relações', String(pacote.relacoes ?? 0))}
        ${campoInfo('Valor', formatarValor(pacote.valor_cents))}
        ${campoInfo('Situação', ESTADOS[pacote.estado]?.nome || pacote.estado)}
        ${campoInfo('Responsável', atribuicao ? atribuicao.nome : null)}
        ${campoInfo('Criado em', pacote.criado_em)}
        ${campoInfo('Atualizado em', pacote.atualizado_em)}
        ${campoInfo('Criado por', pacote.criado_por_nome)}
        ${campoInfo('Fechado em', pacote.fechado_em)}
        ${campoInfo('Fechado por', pacote.fechado_por_nome)}
        ${campoInfo('Importação', pacote.importacao_nome)}
      </div>
    </section>

    ${ehDev ? `
    <section class="cartao cartao-azul">
      <h2>Editar dados do pacote</h2>
      <form method="post" action="/admin/pacotes/${pacote.id}/editar">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <label for="editar-cd">CD (Rota)</label>
        <input id="editar-cd" name="cd" type="text" value="${esc(pacote.cd)}" required>
        <label for="editar-relacoes">Relações (NumPed)</label>
        <input id="editar-relacoes" name="relacoes" type="number" min="0" value="${pacote.relacoes ?? 0}" required>
        <label for="editar-valor">Valor (R$)</label>
        <input id="editar-valor" name="valor" type="text" value="${(Number(pacote.valor_cents || 0) / 100).toFixed(2).replace('.', ',')}">
        <button class="botao primario" type="submit">Salvar alterações</button>
      </form>
    </section>` : `
    <p class="aviso aviso-atencao">A edição dos dados deste pacote é exclusiva do perfil DEV.</p>`}

    <section class="cartao cartao-azul">
      <h2>Responsável</h2>
      <p>${atribuicao
        ? `<strong>${esc(atribuicao.nome)}</strong> — designado em ${esc(atribuicao.criado_em)}`
        : '<span class="vazio">Este pacote ainda não tem responsável.</span>'}</p>
      ${ehDev ? `
      <form method="post" action="/admin/pacotes/${pacote.id}/atribuir" ${atribuicao ? 'data-confirmar="Alterar o responsável por este pacote?"' : ''}>
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <label for="acertador">Acertador</label>
        <select id="acertador" name="usuario_id" required>
          <option value="">Selecione um acertador</option>
          ${opcoes}
        </select>
        <button class="botao primario" type="submit">${atribuicao ? 'Alterar responsável' : 'Designar acertador'}</button>
      </form>` : '<p class="ajuda">Designação e troca de responsável somente pelo perfil DEV.</p>'}
      ${acertadores.length === 0
        ? '<p class="aviso aviso-atencao">Não há acertadores ativos cadastrados. Crie um usuário com perfil Acertador.</p>'
        : ''}
    </section>

    ${pacote.estado === 'aguardando_fechamento' && ehDev ? `
    <section class="cartao cartao-verde">
      <h2>Fechamento</h2>
      <div class="acoes">
        <form method="post" action="/admin/pacotes/${pacote.id}/devolver" data-confirmar="Devolver este pacote para Aberto?">
          <input type="hidden" name="csrf" value="${esc(csrf)}">
          <label for="motivo-devolucao">Motivo da devolução</label>
          <input id="motivo-devolucao" name="motivo" type="text" required>
          <button class="botao aviso-botao" type="submit">Devolver para Aberto</button>
        </form>
        <form method="post" action="/admin/pacotes/${pacote.id}/fechar" data-confirmar="Fechar este pacote? Ele não poderá ser reaberto.">
          <input type="hidden" name="csrf" value="${esc(csrf)}">
          <button class="botao sucesso" type="submit">Fechar pacote</button>
        </form>
      </div>
    </section>` : ''}

    ${ehDev ? `
    <section class="cartao cartao-vermelho">
      <h2>Excluir pacote</h2>
      <p class="aviso aviso-erro">A exclusão é <strong>permanente</strong>: o pacote, seus dados e seu histórico serão apagados. Não será possível restaurar.</p>
      <form method="post" action="/admin/pacotes/${pacote.id}/excluir" data-confirmar="Tem certeza? O pacote será excluído permanentemente e não poderá ser recuperado.">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <button class="botao perigo" type="submit">Excluir permanentemente</button>
      </form>
    </section>` : ''}

    <p class="ajuda">Para ver a observação do acertador e o histórico completo, use a tela de Pesquisar.</p>
    <a class="botao secundario" href="/admin/pesquisar?q=${encodeURIComponent(pacote.numero)}">Ver observação e histórico</a>
    <a class="botao secundario" href="/admin/pacotes">Voltar para pacotes</a>`);
}

function pacoteAcertadorPage(sessao, pacote, observacao, historico, csrf, aviso, erro) {
  const observacaoAberta = observacao && observacao.situacao === 'em_aberto';
  const textoAtual = observacaoAberta ? observacao.texto : '';
  const podeEditar = pacote.estado === 'aberto' && (!observacao || observacaoAberta);

  const historicoLinhas = historico.map(h => `<tr>
    <td>${esc(h.criado_em)}</td>
    <td>${esc(ACOES[h.acao] || h.acao)}</td>
    <td>${esc(h.usuario)}</td>
    <td>${esc(h.detalhes || '')}</td>
  </tr>`).join('');

  return layout('Pacote ' + pacote.numero, sessao, `
    <h1>Pacote ${esc(pacote.numero)}</h1>
    <p class="subtitulo">${seloEstado(pacote.estado)} &nbsp; CD: <strong>${esc(pacote.cd)}</strong> &nbsp; Relações: <strong>${pacote.relacoes ?? 0}</strong></p>
    ${mensagem('ok', aviso)}
    ${mensagem('erro', erro)}

    <section class="cartao cartao-amarelo">
      <h2>Por que não foi passado?</h2>
      ${podeEditar ? `
        <form method="post" action="/pacotes/${pacote.id}/observacao">
          <input type="hidden" name="csrf" value="${esc(csrf)}">
          <label for="texto-observacao">Observação</label>
          <textarea id="texto-observacao" name="texto" rows="4" placeholder="Explique o que falta para passar o pacote.">${esc(textoAtual)}</textarea>
          <div id="contador-observacao" class="contador"></div>
          <button class="botao primario" type="submit">Salvar observação</button>
        </form>` : `
        <p class="obs-texto">${observacao ? esc(observacao.texto) : 'Nenhuma observação registrada.'}</p>
        ${observacao && observacao.situacao === 'resolvida'
          ? '<p class="ajuda">Esta observação foi resolvida e não pode mais ser editada.</p>'
          : ''}
        ${pacote.estado !== 'aberto'
          ? '<p class="ajuda">Este pacote não está mais aberto.</p>'
          : '<p class="ajuda">Para explicar um motivo, registre uma observação antes de passar o pacote.</p>'}`}
    </section>

    ${pacote.estado === 'aberto' ? `
    <section class="cartao cartao-verde">
      <h2>Passar para o caixa</h2>
      <form id="form-passar" method="post" action="/pacotes/${pacote.id}/passar">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <input id="confirmacao-passar" type="hidden" name="confirmacao" value="">
        <button class="botao primario" type="submit" data-passar="${observacaoAberta ? 'com-observacao' : 'sem-observacao'}">Passado para o caixa</button>
      </form>
      <div id="modal-passar" class="modal-fundo" hidden>
        <div class="modal-caixa">
          <h2>A pendência foi resolvida?</h2>
          <p>${esc(observacao ? observacao.texto : '')}</p>
          <div class="modal-acoes">
            <button type="button" class="botao sucesso" data-modal-sim>Sim, resolver</button>
            <button type="button" class="botao secundario" data-modal-fechar>Não, voltar</button>
          </div>
        </div>
      </div>
    </section>` : `
    <p class="aviso aviso-ok">Pacote ${pacote.estado === 'fechado' ? 'fechado' : 'aguardando fechamento pelo administrador'}.</p>`}

    <details class="historico-detalhes">
      <summary>Ver histórico completo</summary>
      <table>
        <thead><tr><th>Data</th><th>O que aconteceu</th><th>Quem</th><th>Detalhes</th></tr></thead>
        <tbody>${historicoLinhas || '<tr><td colspan="4">Nenhuma alteração registrada.</td></tr>'}</tbody>
      </table>
    </details>
    <a class="botao secundario" href="/">Voltar para meus pacotes</a>`);
}

function usuariosPage(sessao, usuarios, csrf, aviso, erro) {
  const ehDev = sessao.perfil === 'dev';
  const linhas = usuarios.map(u => {
    const perfil = u.perfil === 'dev' ? 'DEV' : u.perfil === 'administrador' ? 'Administrador' : 'Acertador';
    const classePerfil = u.perfil === 'dev' ? 'roxo' : u.perfil === 'administrador' ? 'amarelo' : 'azul';
    const situacao = u.ativo ? 'Ativo' : 'Inativo';
    const acoes = [];

    if (u.id === sessao.usuario_id) {
      acoes.push('<span class="ajuda">Sua conta</span>');
    } else if (ehDev) {
      acoes.push(`<form method="post" action="/admin/usuarios/${u.id}/situacao" class="form-inline">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <button type="submit" class="botao-link" ${u.ativo ? 'data-confirmar="Desativar este usuário?"' : ''}>${u.ativo ? 'Desativar' : 'Ativar'}</button>
      </form>`);
      acoes.push(`<form method="post" action="/admin/usuarios/${u.id}/excluir" class="form-inline" data-confirmar="Apagar permanentemente este usuário?">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <button type="submit" class="botao-link">Apagar</button>
      </form>`);
    } else {
      acoes.push('<span class="ajuda">Somente DEV</span>');
    }

    return `<tr>
      <td>${esc(u.nome)}</td>
      <td>${esc(u.login)}</td>
      <td><span class="selo ${classePerfil}">${perfil}</span></td>
      <td><span class="selo ${u.ativo ? 'verde' : 'neutro'}">${situacao}</span></td>
      <td>${acoes.join(' ')}</td>
    </tr>`;
  }).join('');

  return layout('Usuários', sessao, `
    <h1>Usuários</h1>
    <p class="subtitulo">Cadastre e controle o acesso das pessoas do setor.</p>
    ${mensagem('ok', aviso)}
    ${mensagem('erro', erro)}
    <section class="cartao cartao-roxo">
      <table>
        <thead><tr><th>Nome</th><th>Usuário</th><th>Perfil</th><th>Situação</th><th>Ação</th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="5">Nenhum usuário cadastrado.</td></tr>'}</tbody>
      </table>
    </section>
    ${ehDev ? `
    <section class="cartao cartao-roxo">
      <h2>Novo usuário</h2>
      <form method="post" action="/admin/usuarios">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <label for="nome">Nome</label>
        <input id="nome" name="nome" type="text" required minlength="3">
        <label for="novo-login">Usuário</label>
        <input id="novo-login" name="login" type="text" required minlength="3">
        <label for="perfil">Perfil</label>
        <select id="perfil" name="perfil">
          <option value="acertador">Acertador</option>
          <option value="administrador">Administrador</option>
          <option value="dev">DEV</option>
        </select>
        <p class="ajuda">A senha será gerada automaticamente e mostrada uma única vez.</p>
        <button class="botao primario" type="submit">Criar usuário</button>
      </form>
    </section>` : '<p class="ajuda">Somente o perfil DEV pode criar ou apagar usuários.</p>'}`);
}

function usuarioCriadoPage(sessao, usuario, senha) {
  return layout('Usuário criado', sessao, `
    <section class="cartao central cartao-verde">
      <h1>Usuário criado</h1>
      ${mensagem('ok', `${usuario.nome} já pode entrar no sistema.`)}
      <h2>Senha provisória</h2>
      <p class="senha-unica">${esc(senha)}</p>
      <p class="aviso aviso-atencao">Copie esta senha agora. Ela não será mostrada novamente. O usuário será obrigado a trocá-la no primeiro acesso.</p>
      <a class="botao primario" href="/admin/usuarios">Voltar para usuários</a>
    </section>`);
}

function trocarSenhaPage(sessao, csrf, erro) {
  return layout('Trocar senha', sessao, `
    <section class="cartao central cartao-roxo">
      <h1>Trocar senha</h1>
      <p class="subtitulo">Por segurança, escolha uma nova senha antes de continuar.</p>
      ${mensagem('erro', erro)}
      <form method="post" action="/trocar-senha">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <label for="senha-nova">Nova senha</label>
        <input id="senha-nova" name="senha" type="password" required minlength="8" autocomplete="new-password">
        <button type="button" class="botao-link" data-senha-toggle="senha-nova" aria-pressed="false">Mostrar senha</button>
        <label for="senha-confirma">Repetir senha</label>
        <input id="senha-confirma" name="confirmacao" type="password" required minlength="8" autocomplete="new-password">
        <button type="button" class="botao-link" data-senha-toggle="senha-confirma" aria-pressed="false">Mostrar senha</button>
        <button class="botao primario largo" type="submit">Salvar senha</button>
      </form>
    </section>`);
}

function erroPage(sessao, codigo, titulo, texto) {
  return layout(titulo, sessao, `
    <section class="cartao central cartao-vermelho">
      <h1>${esc(codigo)} — ${esc(titulo)}</h1>
      ${mensagem('erro', texto)}
      <a class="botao secundario" href="${sessao ? '/' : '/login'}">Voltar</a>
    </section>`);
}

module.exports = {
  loginPage,
  adminHome,
  acertadoresPage,
  acertadorPacotesPage,
  acertadorHome,
  novoPacotePage,
  pesquisarPage,
  importarPage,
  pacotesPage,
  pacotePage,
  pacoteAcertadorPage,
  usuariosPage,
  usuarioCriadoPage,
  trocarSenhaPage,
  erroPage
};
