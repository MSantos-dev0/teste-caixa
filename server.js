const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { db, pastaStorage } = require('./src/db');
const seg = require('./src/seguranca');
const sessaoMod = require('./src/sessao');
const pacotesMod = require('./src/pacotes');
const observacoesMod = require('./src/observacoes');
const importacaoMod = require('./src/importacao');
const views = require('./src/views');

const PORTA = Number(process.env.PORTA || 3000);
const HORAS_DA_SESSAO = 8;

const CABECALHOS_SEGURANCA = {
  'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin'
};

function enviar(res, status, corpo, tipo = 'text/html; charset=utf-8', extras = {}) {
  res.writeHead(status, { 'Content-Type': tipo, ...CABECALHOS_SEGURANCA, ...extras });
  res.end(corpo);
}

function redirecionar(res, destino, extras = {}) {
  res.writeHead(303, { Location: destino, ...CABECALHOS_SEGURANCA, ...extras });
  res.end();
}

function definirCookie(res, nome, valor, opcoes = {}) {
  const { httpOnly = true, maxAge, path: caminho = '/' } = opcoes;
  const partes = [`${nome}=${encodeURIComponent(valor)}`, `Path=${caminho}`, 'SameSite=Lax'];
  if (httpOnly) partes.push('HttpOnly');
  if (process.env.HTTPS === '1') partes.push('Secure');
  if (maxAge !== undefined) partes.push(`Max-Age=${maxAge}`);
  const atuais = res.getHeader('Set-Cookie') || [];
  res.setHeader('Set-Cookie', [...atuais, partes.join('; ')]);
}

function lerCorpoBuffer(req, limite = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const partes = [];
    let total = 0;
    req.on('data', parte => {
      total += parte.length;
      if (total > limite) {
        reject(new Error('Arquivo muito grande. Limite: 20 MB.'));
        req.destroy();
        return;
      }
      partes.push(parte);
    });
    req.on('end', () => resolve(Buffer.concat(partes)));
    req.on('error', reject);
  });
}

async function formulario(req) {
  const corpo = await lerCorpoBuffer(req);
  return Object.fromEntries(new URLSearchParams(corpo.toString('utf8')));
}

// Leitor minimo de formulario multipart, sem dependencias externas.
function interpretarMultipart(buffer, contentType) {
  const encontrado = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!encontrado) throw new Error('Não foi possível identificar o arquivo enviado.');

  const delimitador = Buffer.from('--' + (encontrado[1] || encontrado[2]).trim());
  const resultado = {};
  let posicao = 0;

  while (posicao < buffer.length) {
    const inicio = buffer.indexOf(delimitador, posicao);
    if (inicio === -1) break;

    let inicioCabecalho = inicio + delimitador.length;
    const seguinte = buffer.subarray(inicioCabecalho, inicioCabecalho + 2).toString();
    if (seguinte === '--') break;
    if (seguinte === '\r\n') inicioCabecalho += 2;

    const fimCabecalho = buffer.indexOf('\r\n\r\n', inicioCabecalho);
    if (fimCabecalho === -1) break;

    const cabecalho = buffer.subarray(inicioCabecalho, fimCabecalho).toString('utf8');
    const inicioConteudo = fimCabecalho + 4;
    const proximoDelimitador = buffer.indexOf(delimitador, inicioConteudo);
    if (proximoDelimitador === -1) break;

    let fimConteudo = proximoDelimitador;
    if (buffer.subarray(fimConteudo - 2, fimConteudo).toString() === '\r\n') fimConteudo -= 2;

    const nomeCampo = cabecalho.match(/name="([^"]+)"/i);
    if (nomeCampo) {
      const nome = nomeCampo[1];
      const nomeArquivo = cabecalho.match(/filename="([^"]*)"/i);
      if (nomeArquivo) {
        resultado[nome] = { nome: nomeArquivo[1], conteudo: buffer.subarray(inicioConteudo, fimConteudo) };
      } else {
        resultado[nome] = buffer.subarray(inicioConteudo, fimConteudo).toString('utf8');
      }
    }

    posicao = proximoDelimitador;
  }

  return resultado;
}

function registrar(usuarioId, pacoteId, acao, detalhes) {
  db.prepare(
    'INSERT INTO historico (pacote_id, usuario_id, acao, detalhes) VALUES (?, ?, ?, ?)'
  ).run(pacoteId ?? null, usuarioId ?? null, acao, detalhes ?? null);
}

const servidor = http.createServer(async (req, res) => {
  let sess = null;

  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const caminho = url.pathname;

    if (caminho === '/static/style.css' && req.method === 'GET') {
      const css = fs.readFileSync(path.join(__dirname, 'src', 'static', 'style.css'));
      return enviar(res, 200, css, 'text/css; charset=utf-8');
    }

    if (caminho === '/static/app.js' && req.method === 'GET') {
      const js = fs.readFileSync(path.join(__dirname, 'src', 'static', 'app.js'));
      return enviar(res, 200, js, 'application/javascript; charset=utf-8');
    }

    if (caminho === '/favicon.ico') {
      res.writeHead(204, CABECALHOS_SEGURANCA);
      return res.end();
    }

    const cookies = sessaoMod.cookiesDaRequisicao(req);
    sess = sessaoMod.buscarSessao(req);

    // ---------- Login ----------
    if (caminho === '/login' && req.method === 'GET') {
      if (sess) return redirecionar(res, '/');
      const csrf = seg.tokenAleatorio();
      definirCookie(res, 'csrf_login', csrf);
      return enviar(res, 200, views.loginPage(csrf, null));
    }

    if (caminho === '/login' && req.method === 'POST') {
      const dados = await formulario(req);
      const csrfCookie = cookies.csrf_login || '';

      if (!seg.igualdadeSegura(csrfCookie, dados.csrf || '')) {
        const novoToken = seg.tokenAleatorio();
        definirCookie(res, 'csrf_login', novoToken);
        return enviar(res, 400, views.loginPage(novoToken, 'Sessão expirada. Tente novamente.'));
      }

      const login = String(dados.login || '').trim();
      const usuario = db.prepare('SELECT * FROM usuarios WHERE login = ?').get(login);
      const senhaCorreta = usuario && usuario.ativo
        ? seg.verificarSenha(dados.senha || '', usuario.senha_hash)
        : false;

      if (!senhaCorreta) {
        return enviar(res, 401, views.loginPage(csrfCookie, 'Usuário ou senha incorretos.'));
      }

      const { token } = sessaoMod.criarSessao(usuario.id);
      definirCookie(res, 'acsid', token, { maxAge: HORAS_DA_SESSAO * 60 * 60 });
      definirCookie(res, 'csrf_login', '', { maxAge: 0 });
      return redirecionar(res, '/');
    }

    // ---------- Saida ----------
    if (caminho === '/logout' && req.method === 'POST') {
      if (!sess) return redirecionar(res, '/login');
      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return enviar(res, 403, views.erroPage(sess, 403, 'Acesso negado', 'A solicitação não foi reconhecida.'));
      }
      sessaoMod.destruirSessao(req);
      definirCookie(res, 'acsid', '', { maxAge: 0 });
      return redirecionar(res, '/login');
    }

    // ---------- Troca de senha no primeiro acesso ----------
    if (caminho === '/trocar-senha') {
      if (!sess) return redirecionar(res, '/login');

      if (req.method === 'GET') {
        return enviar(res, 200, views.trocarSenhaPage(sess, sess.csrf_token, null));
      }

      if (req.method === 'POST') {
        const dados = await formulario(req);
        let erro = null;

        if (!sessaoMod.validarCsrf(sess, dados.csrf)) erro = 'Sessão expirada. Entre novamente.';
        else if (String(dados.senha || '').length < 8) erro = 'A senha deve ter pelo menos 8 caracteres.';
        else if (dados.senha !== dados.confirmacao) erro = 'As senhas não são iguais.';

        if (erro) {
          return enviar(res, 400, views.trocarSenhaPage(sess, sess.csrf_token, erro));
        }

        db.prepare(`
          UPDATE usuarios
             SET senha_hash = ?, trocar_senha_primeiro_acesso = 0,
                 atualizado_em = datetime('now', 'localtime')
           WHERE id = ?
        `).run(seg.hashSenha(dados.senha), sess.usuario_id);

        registrar(sess.usuario_id, null, 'senha_alterada', 'O usuario alterou a propria senha.');
        return redirecionar(res, '/');
      }
    }

    // ---------- Painel ----------
    if (caminho === '/') {
      if (!sess) return redirecionar(res, '/login');
      if (sess.trocar_senha_primeiro_acesso) return redirecionar(res, '/trocar-senha');

      if (sess.perfil === 'administrador') {
        const contadores = {
          abertos: db.prepare("SELECT COUNT(*) AS n FROM pacotes WHERE estado = 'aberto' AND excluido = 0").get().n,
          aguardando: db.prepare("SELECT COUNT(*) AS n FROM pacotes WHERE estado = 'aguardando_fechamento' AND excluido = 0").get().n,
          fechados: db.prepare("SELECT COUNT(*) AS n FROM pacotes WHERE estado = 'fechado' AND excluido = 0").get().n,
          semResponsavel: db.prepare(`
            SELECT COUNT(*) AS n
              FROM pacotes p
             WHERE p.excluido = 0
               AND NOT EXISTS (
                   SELECT 1 FROM atribuicoes a
                    WHERE a.pacote_id = p.id AND a.ativo = 1
             )
          `).get().n
        };
        return enviar(res, 200, views.adminHome(sess, contadores));
      }

      const pacotes = pacotesMod.pacotesDoAcertador(sess.usuario_id);
      return enviar(res, 200, views.acertadorHome(sess, pacotes));
    }

    // ---------- Area administrativa: bloqueio no servidor ----------
    if (caminho.startsWith('/admin/')) {
      if (!sess) return redirecionar(res, '/login');
      if (sess.trocar_senha_primeiro_acesso) return redirecionar(res, '/trocar-senha');
      if (sess.perfil !== 'administrador') {
        return enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'Você não tem permissão para acessar esta área.'
        ));
      }
    }

    // ---------- Pesquisa de pacotes ----------
    if (caminho === '/admin/pesquisar' && req.method === 'GET') {
      const termo = String(url.searchParams.get('q') || '').trim();
      const resultados = pacotesMod.pesquisarPacotes(termo).map(pacote => ({
        ...pacote,
        historico: pacotesMod.historicoDoPacote(pacote.id)
      }));
      return enviar(res, 200, views.pesquisarPage(sess, termo, resultados));
    }

    // ---------- Importação da planilha ----------
    if (caminho === '/admin/importar' && req.method === 'GET') {
      return enviar(res, 200, views.importarPage(
        sess, sess.csrf_token, url.searchParams.get('aviso'), null
      ));
    }

    if (caminho === '/admin/importar' && req.method === 'POST') {
      const tipoConteudo = String(req.headers['content-type'] || '');
      if (!tipoConteudo.toLowerCase().startsWith('multipart/form-data')) {
        return enviar(res, 400, views.importarPage(
          sess, sess.csrf_token, null, 'Formato de envio inválido.'
        ));
      }

      let campos;
      try {
        campos = interpretarMultipart(await lerCorpoBuffer(req), tipoConteudo);
      } catch (erro) {
        return enviar(res, 400, views.importarPage(sess, sess.csrf_token, null, erro.message));
      }

      if (!sessaoMod.validarCsrf(sess, String(campos.csrf || ''))) {
        return enviar(res, 403, views.importarPage(
          sess, sess.csrf_token, null, 'Sessão expirada. Entre novamente.'
        ));
      }

      const arquivo = campos.arquivo;
      if (!arquivo || !arquivo.conteudo || arquivo.conteudo.length === 0) {
        return enviar(res, 400, views.importarPage(
          sess, sess.csrf_token, null, 'Escolha um arquivo para importar.'
        ));
      }

      const nomeOriginal = path.basename(String(arquivo.nome || 'planilha.csv'))
        .replace(/[^a-zA-Z0-9._-]/g, '_');
      if (!/\.csv$/i.test(nomeOriginal)) {
        return enviar(res, 400, views.importarPage(
          sess, sess.csrf_token, null, 'Por enquanto, somente arquivos .csv são aceitos.'
        ));
      }

      const pastaImportacoes = path.join(pastaStorage, 'importacoes');
      fs.mkdirSync(pastaImportacoes, { recursive: true });
      const nomeSalvo = `${Date.now()}-${seg.tokenAleatorio().slice(0, 12)}.csv`;
      const caminhoSalvo = path.join(pastaImportacoes, nomeSalvo);
      fs.writeFileSync(caminhoSalvo, arquivo.conteudo);

      let resultado;
      try {
        resultado = importacaoMod.processarArquivo(caminhoSalvo, nomeOriginal, sess.usuario_id);
      } catch (erro) {
        try { fs.unlinkSync(caminhoSalvo); } catch (ignorado) { /* já removido */ }
        return enviar(res, 400, views.importarPage(sess, sess.csrf_token, null, erro.message));
      }

      const removidos = importacaoMod.limparAntigos();
      const aviso = `${resultado.inseridos} inseridos, ${resultado.atualizados} atualizados, ` +
        `${resultado.ignorados} inalterados, ${resultado.erros} erros. ` +
        `${removidos} arquivo(s) antigo(s) limpo(s).`;

      return redirecionar(res, '/admin/importar?aviso=' + encodeURIComponent(aviso));
    }

    if (caminho === '/admin/usuarios' && req.method === 'GET') {
      const usuarios = db.prepare(
        'SELECT id, nome, login, perfil, ativo FROM usuarios ORDER BY id'
      ).all();
      return enviar(res, 200, views.usuariosPage(
        sess, usuarios, sess.csrf_token, url.searchParams.get('aviso'), null
      ));
    }

    if (caminho === '/admin/usuarios' && req.method === 'POST') {
      const dados = await formulario(req);
      const nome = String(dados.nome || '').trim();
      const login = String(dados.login || '').trim();
      const perfil = String(dados.perfil || '');

      let erro = null;
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) erro = 'Sessão expirada. Entre novamente.';
      else if (nome.length < 3) erro = 'Informe o nome da pessoa.';
      else if (login.length < 3 || /\s/.test(login)) erro = 'Informe um usuário válido, sem espaços.';
      else if (!['administrador', 'acertador'].includes(perfil)) erro = 'Perfil inválido.';
      else if (db.prepare('SELECT id FROM usuarios WHERE login = ?').get(login)) erro = 'Esse usuário já está cadastrado.';

      if (erro) {
        const usuarios = db.prepare(
          'SELECT id, nome, login, perfil, ativo FROM usuarios ORDER BY id'
        ).all();
        return enviar(res, 400, views.usuariosPage(
          sess, usuarios, sess.csrf_token, null, erro
        ));
      }

      const senha = seg.senhaAleatoria();
      db.prepare(`
        INSERT INTO usuarios (nome, login, senha_hash, perfil, ativo, trocar_senha_primeiro_acesso, criado_por)
        VALUES (?, ?, ?, ?, 1, 1, ?)
      `).run(nome, login, seg.hashSenha(senha), perfil, sess.usuario_id);

      registrar(sess.usuario_id, null, 'usuario_criado', `Usuario ${login} criado com perfil ${perfil}.`);
      return enviar(res, 201, views.usuarioCriadoPage(sess, { nome }, senha));
    }

    const alterarSituacao = caminho.match(/^\/admin\/usuarios\/(\d+)\/situacao$/);
    if (alterarSituacao && req.method === 'POST') {
      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return enviar(res, 403, views.erroPage(sess, 403, 'Acesso negado', 'A solicitação não foi reconhecida.'));
      }

      const id = Number(alterarSituacao[1]);
      if (id === sess.usuario_id) {
        return enviar(res, 400, views.erroPage(
          sess, 400, 'Não permitido', 'Você não pode desativar a sua própria conta.'
        ));
      }

      const usuario = db.prepare('SELECT id, login, ativo FROM usuarios WHERE id = ?').get(id);
      if (!usuario) {
        return enviar(res, 404, views.erroPage(sess, 404, 'Não encontrado', 'Usuário não encontrado.'));
      }

      const novaSituacao = usuario.ativo ? 0 : 1;
      db.prepare(`
        UPDATE usuarios SET ativo = ?, atualizado_em = datetime('now', 'localtime')
         WHERE id = ?
      `).run(novaSituacao, id);

      registrar(sess.usuario_id, null, 'usuario_alterado',
        `Usuario ${usuario.login} ${novaSituacao ? 'ativado' : 'desativado'}.`);

      return redirecionar(res, '/admin/usuarios?aviso=' +
        encodeURIComponent('Situação do usuário atualizada.'));
    }

    // ---------- Pacotes ----------
    function renderPacote(pacoteId, aviso, erro, status = 200) {
      const pacote = pacotesMod.buscarPorId(pacoteId);
      if (!pacote) {
        return enviar(res, 404, views.erroPage(sess, 404, 'Não encontrado', 'Pacote não encontrado.'));
      }
      return enviar(res, status, views.pacotePage(
        sess,
        pacote,
        pacotesMod.atribuicaoAtual(pacote.id),
        pacotesMod.listarAcertadores(),
        observacoesMod.observacaoRecente(pacote.id),
        pacotesMod.historicoDoPacote(pacote.id),
        sess.csrf_token,
        aviso,
        erro
      ));
    }

    if (caminho === '/admin/pacotes/novo' && req.method === 'GET') {
      return enviar(res, 200, views.novoPacotePage(sess, '', sess.csrf_token, null, 1));
    }

    if (caminho === '/admin/pacotes/buscar' && req.method === 'POST') {
      const dados = await formulario(req);
      const numero = String(dados.numero || '').trim();

      let erro = null;
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) erro = 'Sessão expirada. Entre novamente.';
      else if (!numero) erro = 'Informe o número do pacote.';

      if (erro) {
        return enviar(res, 400, views.novoPacotePage(sess, numero, sess.csrf_token, erro, 1));
      }

      const encontrado = pacotesMod.buscarPorNumero(numero);
      if (encontrado) {
        return redirecionar(res,
          `/admin/pacotes/${encontrado.id}?aviso=${encodeURIComponent('Pacote encontrado.')}`);
      }

      return enviar(res, 200, views.novoPacotePage(sess, numero, sess.csrf_token, null, 2));
    }

    if (caminho === '/admin/pacotes' && req.method === 'GET') {
      const filtro = String(url.searchParams.get('filtro') || 'todos');
      return enviar(res, 200, views.pacotesPage(sess, pacotesMod.listarPacotes(filtro), filtro));
    }

    // Consulta usada pelo campo de numero: responde sem recarregar a pagina.
    if (caminho === '/admin/pacotes/consultar' && req.method === 'GET') {
      const numero = String(url.searchParams.get('numero') || '').trim();
      const encontrado = numero ? pacotesMod.buscarPorNumero(numero) : null;
      return enviar(res, 200, JSON.stringify({
        encontrado: !!encontrado,
        id: encontrado ? encontrado.id : null,
        cd: encontrado ? encontrado.cd : null
      }), 'application/json; charset=utf-8');
    }

    if (caminho === '/admin/pacotes' && req.method === 'POST') {
      const dados = await formulario(req);
      const numero = String(dados.numero || '').trim();
      const cd = String(dados.cd || '').trim();

      let erro = null;
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) erro = 'Sessão expirada. Entre novamente.';
      else if (!numero) erro = 'Informe o número do pacote.';
      else if (!cd) erro = 'Informe o CD.';
      else if (pacotesMod.buscarPorNumero(numero, true)) erro = 'Esse pacote já está cadastrado. Se ele estiver excluído, restaure-o pela lista de Excluídos.';

      if (erro) {
        return enviar(res, 400, views.novoPacotePage(sess, numero, sess.csrf_token, erro, 2));
      }

      const pacote = pacotesMod.criarPacote(numero, cd, sess.usuario_id);
      registrar(sess.usuario_id, pacote.id, 'pacote_criado',
        `Pacote ${numero} cadastrado com CD ${cd}.`);

      return redirecionar(res,
        `/admin/pacotes/${pacote.id}?aviso=${encodeURIComponent('Pacote cadastrado.')}`);
    }

    const detalhePacote = caminho.match(/^\/admin\/pacotes\/(\d+)$/);
    if (detalhePacote && req.method === 'GET') {
      return renderPacote(Number(detalhePacote[1]), url.searchParams.get('aviso'), null);
    }

    const atribuirPacote = caminho.match(/^\/admin\/pacotes\/(\d+)\/atribuir$/);
    if (atribuirPacote && req.method === 'POST') {
      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'A solicitação não foi reconhecida.'
        ));
      }

      const pacoteId = Number(atribuirPacote[1]);
      if (!pacotesMod.buscarPorId(pacoteId)) {
        return enviar(res, 404, views.erroPage(sess, 404, 'Não encontrado', 'Pacote não encontrado.'));
      }

      try {
        const resultado = pacotesMod.atribuir(pacoteId, Number(dados.usuario_id), sess.usuario_id);
        if (resultado.mudou) {
          registrar(sess.usuario_id, pacoteId,
            resultado.anterior ? 'responsavel_alterado' : 'pacote_atribuido',
            resultado.anterior
              ? `De ${resultado.anterior.nome} para ${resultado.nome}.`
              : `Pacote designado para ${resultado.nome}.`);
        }
        const aviso = resultado.mudou
          ? 'Responsável atualizado.'
          : 'Esse acertador já é o responsável.';
        return redirecionar(res,
          `/admin/pacotes/${pacoteId}?aviso=${encodeURIComponent(aviso)}`);
      } catch (erro) {
        return renderPacote(pacoteId, null, erro.message, 400);
      }
    }

    const devolver = caminho.match(/^\/admin\/pacotes\/(\d+)\/devolver$/);
    if (devolver && req.method === 'POST') {
      const pacoteId = Number(devolver[1]);
      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return renderPacote(pacoteId, null, 'Sessão expirada. Entre novamente.', 403);
      }
      const motivo = String(dados.motivo || '').trim();
      if (!motivo) return renderPacote(pacoteId, null, 'Informe o motivo da devolução.', 400);

      let resultado;
      try {
        resultado = observacoesMod.devolverParaAberto(pacoteId);
      } catch (erro) {
        return renderPacote(pacoteId, null, erro.message, 500);
      }
      if (!resultado.ok) return renderPacote(pacoteId, null, resultado.motivo, 400);

      registrar(sess.usuario_id, pacoteId, 'devolvido', `Motivo: ${motivo}`);
      if (resultado.observacao) {
        registrar(sess.usuario_id, pacoteId, 'observacao_reaberta',
          'A observação voltou a ficar em aberto.');
      }
      return redirecionar(res,
        `/admin/pacotes/${pacoteId}?aviso=${encodeURIComponent('Pacote devolvido para Aberto.')}`);
    }

    const fechar = caminho.match(/^\/admin\/pacotes\/(\d+)\/fechar$/);
    if (fechar && req.method === 'POST') {
      const pacoteId = Number(fechar[1]);
      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return renderPacote(pacoteId, null, 'Sessão expirada. Entre novamente.', 403);
      }

      let resultado;
      try {
        resultado = observacoesMod.fecharPacote(pacoteId, sess.usuario_id);
      } catch (erro) {
        return renderPacote(pacoteId, null, erro.message, 500);
      }
      if (!resultado.ok) return renderPacote(pacoteId, null, resultado.motivo, 400);

      registrar(sess.usuario_id, pacoteId, 'pacote_fechado',
        `Pacote fechado manualmente por ${sess.nome}.`);
      return redirecionar(res,
        `/admin/pacotes/${pacoteId}?aviso=${encodeURIComponent('Pacote fechado.')}`);
    }

    const excluir = caminho.match(/^\/admin\/pacotes\/(\d+)\/excluir$/);
    if (excluir && req.method === 'POST') {
      const pacoteId = Number(excluir[1]);
      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return renderPacote(pacoteId, null, 'Sessão expirada. Entre novamente.', 403);
      }
      const motivo = String(dados.motivo || '').trim();
      if (!motivo) return renderPacote(pacoteId, null, 'Informe o motivo da exclusão.', 400);

      let resultado;
      try {
        resultado = pacotesMod.excluirPacote(pacoteId, sess.usuario_id, motivo);
      } catch (erro) {
        return renderPacote(pacoteId, null, erro.message, 500);
      }
      if (!resultado.ok) return renderPacote(pacoteId, null, resultado.motivo, 400);

      registrar(sess.usuario_id, pacoteId, 'pacote_excluido', `Motivo: ${motivo}`);
      return redirecionar(res,
        `/admin/pacotes/${pacoteId}?aviso=${encodeURIComponent('Pacote excluído.')}`);
    }

    const restaurar = caminho.match(/^\/admin\/pacotes\/(\d+)\/restaurar$/);
    if (restaurar && req.method === 'POST') {
      const pacoteId = Number(restaurar[1]);
      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return renderPacote(pacoteId, null, 'Sessão expirada. Entre novamente.', 403);
      }

      let resultado;
      try {
        resultado = pacotesMod.restaurarPacote(pacoteId);
      } catch (erro) {
        return renderPacote(pacoteId, null, erro.message, 500);
      }
      if (!resultado.ok) return renderPacote(pacoteId, null, resultado.motivo, 400);

      registrar(sess.usuario_id, pacoteId, 'pacote_restaurado', 'Pacote restaurado pelo administrador.');
      return redirecionar(res,
        `/admin/pacotes/${pacoteId}?aviso=${encodeURIComponent('Pacote restaurado.')}`);
    }

    // ---------- Area do acertador ----------
    function acessoAcertador(pacoteId) {
      if (!sess) { redirecionar(res, '/login'); return false; }
      if (sess.trocar_senha_primeiro_acesso) { redirecionar(res, '/trocar-senha'); return false; }
      if (sess.perfil !== 'acertador') {
        enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'Esta área é somente para acertadores.'
        ));
        return false;
      }
      const pacote = pacotesMod.pacoteDoAcertador(pacoteId, sess.usuario_id);
      if (!pacote) {
        enviar(res, 404, views.erroPage(
          sess, 404, 'Não encontrado', 'Pacote não encontrado ou não designado para você.'
        ));
        return false;
      }
      return pacote;
    }

    function renderPacoteAcertador(pacoteId, aviso, erro, status = 200) {
      const pacote = pacotesMod.pacoteDoAcertador(pacoteId, sess.usuario_id);
      return enviar(res, status, views.pacoteAcertadorPage(
        sess,
        pacote,
        observacoesMod.observacaoRecente(pacoteId),
        pacotesMod.historicoDoPacote(pacoteId),
        sess.csrf_token,
        aviso,
        erro
      ));
    }

    const detalheAcertador = caminho.match(/^\/pacotes\/(\d+)$/);
    if (detalheAcertador && req.method === 'GET') {
      const pacoteId = Number(detalheAcertador[1]);
      if (!acessoAcertador(pacoteId)) return;
      return renderPacoteAcertador(pacoteId, url.searchParams.get('aviso'), null);
    }

    const observar = caminho.match(/^\/pacotes\/(\d+)\/observacao$/);
    if (observar && req.method === 'POST') {
      const pacoteId = Number(observar[1]);
      if (!acessoAcertador(pacoteId)) return;

      const dados = await formulario(req);
      const texto = String(dados.texto || '').trim();
      let erro = null;
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) erro = 'Sessão expirada. Entre novamente.';
      else if (!texto) erro = 'Escreva o motivo antes de salvar.';
      else if (pacotesMod.buscarPorId(pacoteId).estado !== 'aberto') erro = 'Este pacote não está mais aberto.';

      if (erro) return renderPacoteAcertador(pacoteId, null, erro, 400);

      const anterior = observacoesMod.observacaoEmAberta(pacoteId);
      const resultado = observacoesMod.salvarObservacao(pacoteId, sess.usuario_id, texto);
      registrar(sess.usuario_id, pacoteId,
        resultado.mudou && anterior ? 'observacao_atualizada' : 'observacao_criada',
        anterior ? `Texto anterior: ${anterior.texto}. Novo texto: ${texto}.` : `Observação: ${texto}.`);

      return redirecionar(res,
        `/pacotes/${pacoteId}?aviso=${encodeURIComponent('Observação salva.')}`);
    }

    const passar = caminho.match(/^\/pacotes\/(\d+)\/passar$/);
    if (passar && req.method === 'POST') {
      const pacoteId = Number(passar[1]);
      if (!acessoAcertador(pacoteId)) return;

      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return renderPacoteAcertador(pacoteId, null, 'Sessão expirada. Entre novamente.', 403);
      }

      let resultado;
      try {
        resultado = observacoesMod.passarParaCaixa(pacoteId, sess.usuario_id, dados.confirmacao);
      } catch (erro) {
        return renderPacoteAcertador(pacoteId, null, erro.message, 500);
      }
      if (!resultado.ok) return renderPacoteAcertador(pacoteId, null, resultado.motivo, 400);

      if (resultado.resolveu) {
        registrar(sess.usuario_id, pacoteId, 'observacao_resolvida',
          `Pendência resolvida: ${resultado.observacao.texto}.`);
      }
      registrar(sess.usuario_id, pacoteId, 'passado_caixa',
        'Pacote passado para o caixa pelo acertador.');

      return redirecionar(res,
        `/pacotes/${pacoteId}?aviso=${encodeURIComponent('Pacote passado para o caixa.')}`);
    }

    return enviar(res, 404, views.erroPage(
      sess, 404, 'Página não encontrada', 'O endereço acessado não existe.'
    ));
  } catch (erro) {
    console.error('[ERRO]', erro && erro.stack ? erro.stack : erro);
    if (!res.headersSent) {
      enviar(res, 500, views.erroPage(
        sess, 500, 'Erro interno', 'Não foi possível concluir. Tente novamente em instantes.'
      ));
    } else {
      res.end();
    }
  }
});

try {
  const removidos = importacaoMod.limparAntigos();
  if (removidos > 0) console.log(`${removidos} importação(ões) antiga(s) removida(s).`);
} catch (erro) {
  console.error('[ERRO] Limpeza de importações:', erro.message);
}

servidor.listen(PORTA, () => {
  console.log(`Acerto de CD rodando em http://localhost:${PORTA}`);
  console.log('Para encerrar, pressione Ctrl + C.');
});
