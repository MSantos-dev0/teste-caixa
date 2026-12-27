const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { db, pastaStorage } = require('./src/db');
const armazenamento = require('./src/armazenamento');
const { generateClientTokenFromReadWriteToken } = require('@vercel/blob/client');
const seg = require('./src/seguranca');
const sessaoMod = require('./src/sessao');
const pacotesMod = require('./src/pacotes');
const observacoesMod = require('./src/observacoes');
const importacaoMod = require('./src/importacao');
const samMod = require('./src/sam');
const usuariosMod = require('./src/usuarios');
const views = require('./src/views');
const estaticos = require('./src/estaticos');

const PORTA = Number(process.env.PORTA || 3000);
const HORAS_DA_SESSAO = 8;

// No bundle da Vercel, __dirname aponta para o arquivo compilado (server.cjs)
// e não para a raiz do projeto. Procurar a pasta web em mais de um lugar evita
// que /app/ e os arquivos estáticos caiam em 404 na função serverless.
function localizarWebRoot() {
  const candidatos = [
    process.env.VERCEL ? path.join(process.cwd(), 'web') : null,
    path.join(__dirname, 'web'),
    path.join(__dirname, '..', 'web')
  ].filter(Boolean);

  for (const candidato of candidatos) {
    if (fs.existsSync(path.join(candidato, 'index.html'))) return candidato;
  }
  return candidatos[0];
}

const webRoot = localizarWebRoot();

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

function json(res, status, dados, extras = {}) {
  return enviar(res, status, JSON.stringify(dados), 'application/json; charset=utf-8', extras);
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

async function registrar(usuarioId, pacoteId, acao, detalhes) {
  await db.prepare(
    'INSERT INTO historico (pacote_id, usuario_id, acao, detalhes) VALUES (?, ?, ?, ?)'
  ).run(pacoteId ?? null, usuarioId ?? null, acao, detalhes ?? null);
}

// Conta linhas devolvendo 0 quando a consulta não traz resultado.
async function contar(sql, ...params) {
  const linha = await db.prepare(sql).get(...params);
  return linha ? Number(linha.n) : 0;
}

async function lidar(req, res) {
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

    if (caminho === '/app' && req.method === 'GET') {
      return redirecionar(res, '/app/');
    }

    if (caminho.startsWith('/app/') && req.method === 'GET') {
      const relativo = decodeURIComponent(caminho.slice('/app/'.length)) || 'index.html';
      const seguro = path.normalize(relativo).replace(/^([/\\]|\.\.[/\\])+/, '');
      const arquivo = path.join(webRoot, seguro);
      const chave = '/' + seguro.replace(/\\/g, '/');
      const extensao = path.extname(seguro).toLowerCase();
      const tipos = {
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
        '.ico': 'image/x-icon'
      };
      const tipo = tipos[extensao] || 'application/octet-stream';

      if (!arquivo.startsWith(webRoot)) {
        return enviar(res, 403, 'Acesso negado', 'text/plain; charset=utf-8');
      }

      // No servidor local usa o arquivo do disco, para refletir alterações na hora.
      if (fs.existsSync(arquivo) && fs.statSync(arquivo).isFile()) {
        return enviar(res, 200, fs.readFileSync(arquivo), tipo);
      }

      // Na Vercel o filesystem pode não conter web/; usa a cópia embutida.
      if (Object.prototype.hasOwnProperty.call(estaticos, chave)) {
        return enviar(res, 200, estaticos[chave], tipo);
      }

      return enviar(res, 404, 'Arquivo não encontrado', 'text/plain; charset=utf-8');
    }

    if (caminho === '/favicon.ico') {
      res.writeHead(204, CABECALHOS_SEGURANCA);
      return res.end();
    }

    const cookies = sessaoMod.cookiesDaRequisicao(req);
    sess = await sessaoMod.buscarSessao(req);

    // ---------- Login ----------
    if (caminho === '/login' && req.method === 'GET') {
      return redirecionar(res, '/app/');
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
      const usuario = await db.prepare('SELECT * FROM usuarios WHERE login = ?').get(login);
      const senhaCorreta = usuario && usuario.ativo
        ? seg.verificarSenha(dados.senha || '', usuario.senha_hash)
        : false;

      if (!senhaCorreta) {
        return enviar(res, 401, views.loginPage(csrfCookie, 'Usuário ou senha incorretos.'));
      }

      const { token } = await sessaoMod.criarSessao(usuario.id);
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
      await sessaoMod.destruirSessao(req);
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

        await db.prepare(`
          UPDATE usuarios
             SET senha_hash = ?, trocar_senha_primeiro_acesso = 0,
                 atualizado_em = datetime('now', 'localtime')
           WHERE id = ?
        `).run(seg.hashSenha(dados.senha), sess.usuario_id);

        await registrar(sess.usuario_id, null, 'senha_alterada', 'O usuario alterou a propria senha.');
        return redirecionar(res, '/');
      }
    }

    // ---------- Entrada única do site ----------
    if (caminho === '/') {
      return redirecionar(res, '/app/');
    }

    if (false) {
      void sess;

      if (['administrador', 'dev'].includes(sess.perfil)) {
        const contadores = {
          abertos: await contar(`
            SELECT COUNT(*) AS n
              FROM pacotes p
             WHERE p.estado = 'aberto' AND p.excluido = 0
               AND EXISTS (SELECT 1 FROM atribuicoes a WHERE a.pacote_id = p.id AND a.ativo = 1)
          `),
          aguardando: await contar("SELECT COUNT(*) AS n FROM pacotes WHERE estado = 'aguardando_fechamento' AND excluido = 0"),
          fechados: await contar("SELECT COUNT(*) AS n FROM pacotes WHERE estado = 'fechado' AND excluido = 0"),
          fechadosCaixa: await contar("SELECT COUNT(*) AS n FROM pacotes WHERE estado = 'fechado' AND excluido = 0 AND fechado_por IS NULL"),
          semResponsavel: await contar(`
            SELECT COUNT(*) AS n
              FROM pacotes p
             WHERE p.excluido = 0
               AND NOT EXISTS (
                   SELECT 1 FROM atribuicoes a
                    WHERE a.pacote_id = p.id AND a.ativo = 1
             )
          `)
        };
        return enviar(res, 200, views.adminHome(sess, contadores));
      }

      const pacotes = await pacotesMod.pacotesDoAcertador(sess.usuario_id);
      return enviar(res, 200, views.acertadorHome(sess, pacotes));
    }

    // ---------- API JSON para o frontend em HTML/CSS/JS puro ----------
    async function apiSessao() {
      const sess = await sessaoMod.buscarSessao(req);
      if (!sess) { json(res, 401, { erro: 'Não autenticado.' }); return null; }
      if (sess.trocar_senha_primeiro_acesso) {
        json(res, 403, {
          erro: 'Troque a senha no primeiro acesso.',
          destino: '/app/pages/trocar-senha.html'
        });
        return null;
      }
      return sess;
    }

    async function apiExigirAdmin() {
      const sess = await apiSessao();
      if (!sess) return null;
      if (!['administrador', 'dev'].includes(sess.perfil)) { json(res, 403, { erro: 'Acesso negado.' }); return null; }
      return sess;
    }

    async function apiExigirDev() {
      const sess = await apiSessao();
      if (!sess) return null;
      if (sess.perfil !== 'dev') { json(res, 403, { erro: 'Somente o perfil DEV pode gerenciar usuários.' }); return null; }
      return sess;
    }

    async function apiExigirAcertador(pacoteId) {
      const sess = await apiSessao();
      if (!sess) return null;
      if (sess.perfil !== 'acertador') { json(res, 403, { erro: 'Área somente para acertadores.' }); return null; }
      const pacote = await pacotesMod.pacoteDoAcertador(pacoteId, sess.usuario_id);
      if (!pacote) { json(res, 404, { erro: 'Pacote não encontrado ou não designado para você.' }); return null; }
      return { sess, pacote };
    }

    function apiCsrf(sess, dados) {
      const enviado = req.headers['x-csrf-token'] || (dados && dados.csrf);
      return sessaoMod.validarCsrf(sess, String(enviado || ''));
    }

    if (caminho === '/api/login-csrf' && req.method === 'GET') {
      const csrf = seg.tokenAleatorio();
      definirCookie(res, 'csrf_login', csrf);
      return json(res, 200, { csrf });
    }

    if (caminho === '/api/login' && req.method === 'POST') {
      const dados = await formulario(req);
      const csrfCookie = sessaoMod.cookiesDaRequisicao(req).csrf_login || '';
      if (!seg.igualdadeSegura(csrfCookie, String(dados.csrf || ''))) {
        return json(res, 400, { erro: 'Sessão expirada. Tente novamente.' });
      }

      const usuario = await db.prepare('SELECT * FROM usuarios WHERE login = ?').get(String(dados.login || '').trim());
      const senhaCorreta = usuario && usuario.ativo
        ? seg.verificarSenha(String(dados.senha || ''), usuario.senha_hash)
        : false;
      if (!senhaCorreta) return json(res, 401, { erro: 'Usuário ou senha incorretos.' });

      const { token } = await sessaoMod.criarSessao(usuario.id);
      definirCookie(res, 'acsid', token, { maxAge: HORAS_DA_SESSAO * 60 * 60 });
      definirCookie(res, 'csrf_login', '', { maxAge: 0 });
      return json(res, 200, {
        ok: true,
        nome: usuario.nome,
        perfil: usuario.perfil,
        trocarSenha: !!usuario.trocar_senha_primeiro_acesso
      });
    }

    if (caminho === '/api/sessao' && req.method === 'GET') {
      const sess = await sessaoMod.buscarSessao(req);
      if (!sess) return json(res, 200, { autenticado: false });
      return json(res, 200, {
        autenticado: true,
        nome: sess.nome,
        perfil: sess.perfil,
        csrf: sess.csrf_token,
        trocarSenha: !!sess.trocar_senha_primeiro_acesso
      });
    }

    if (caminho === '/api/logout' && req.method === 'POST') {
      const sess = await sessaoMod.buscarSessao(req);
      if (!sess) return json(res, 401, { erro: 'Não autenticado.' });
      const dados = await formulario(req);
      if (!apiCsrf(sess, dados)) return json(res, 403, { erro: 'Solicitação não reconhecida.' });
      await sessaoMod.destruirSessao(req);
      definirCookie(res, 'acsid', '', { maxAge: 0 });
      return json(res, 200, { ok: true });
    }

    if (caminho === '/api/trocar-senha' && req.method === 'POST') {
      const sess = await sessaoMod.buscarSessao(req);
      if (!sess) return json(res, 401, { erro: 'Não autenticado.' });
      const dados = await formulario(req);
      let erro = null;
      if (!apiCsrf(sess, dados)) erro = 'Sessão expirada. Entre novamente.';
      else if (String(dados.senha || '').length < 8) erro = 'A senha deve ter pelo menos 8 caracteres.';
      else if (dados.senha !== dados.confirmacao) erro = 'As senhas não são iguais.';
      if (erro) return json(res, 400, { erro });

      await db.prepare(`
        UPDATE usuarios
           SET senha_hash = ?, trocar_senha_primeiro_acesso = 0,
               atualizado_em = datetime('now', 'localtime')
         WHERE id = ?
      `).run(seg.hashSenha(dados.senha), sess.usuario_id);
      await registrar(sess.usuario_id, null, 'senha_alterada', 'O usuario alterou a propria senha.');
      return json(res, 200, { ok: true });
    }

    if (caminho === '/api/painel' && req.method === 'GET') {
      const sess = await apiSessao();
      if (!sess) return;

      if (['administrador', 'dev'].includes(sess.perfil)) {
        // Uma única varredura de pacotes calcula os cinco indicadores,
        // preservando exatamente os filtros anteriores e funcionando em
        // SQLite e PostgreSQL (sem exigir paralelismo do pool).
        const linha = await db.prepare(`
          SELECT
            COALESCE(SUM(CASE WHEN p.estado = 'aberto'
              AND EXISTS (SELECT 1 FROM atribuicoes a WHERE a.pacote_id = p.id AND a.ativo = 1)
              THEN 1 ELSE 0 END), 0) AS abertos,
            COALESCE(SUM(CASE WHEN p.estado = 'aguardando_fechamento'
              THEN 1 ELSE 0 END), 0) AS aguardando,
            COALESCE(SUM(CASE WHEN p.estado = 'fechado'
              THEN 1 ELSE 0 END), 0) AS fechados,
            COALESCE(SUM(CASE WHEN p.estado = 'fechado' AND p.fechado_por IS NULL
              THEN 1 ELSE 0 END), 0) AS fechados_caixa,
            COALESCE(SUM(CASE WHEN NOT EXISTS
              (SELECT 1 FROM atribuicoes a WHERE a.pacote_id = p.id AND a.ativo = 1)
              THEN 1 ELSE 0 END), 0) AS sem_responsavel
          FROM pacotes p
          WHERE p.excluido = 0
        `).get();

        return json(res, 200, {
          perfil: 'administrador',
          contadores: {
            abertos: Number(linha.abertos || 0),
            aguardando: Number(linha.aguardando || 0),
            fechados: Number(linha.fechados || 0),
            fechadosCaixa: Number(linha.fechados_caixa || 0),
            semResponsavel: Number(linha.sem_responsavel || 0)
          }
        });
      }

      return json(res, 200, {
        perfil: 'acertador',
        pacotes: await pacotesMod.pacotesDoAcertador(sess.usuario_id)
      });
    }

    if (caminho === '/api/pacotes' && req.method === 'GET') {
      const sess = await apiExigirAdmin();
      if (!sess) return;
      const filtro = String(url.searchParams.get('filtro') || 'todos');
      return json(res, 200, { pacotes: await pacotesMod.listarPacotes(filtro) });
    }

    if (caminho === '/api/pacotes/consultar' && req.method === 'GET') {
      const sess = await apiExigirAdmin();
      if (!sess) return;
      const numero = String(url.searchParams.get('numero') || '').trim();
      const encontrado = numero ? await pacotesMod.buscarPorNumero(numero) : null;
      return json(res, 200, {
        encontrado: !!encontrado,
        id: encontrado ? encontrado.id : null,
        cd: encontrado ? encontrado.cd : null
      });
    }

    if (caminho === '/api/pacotes/buscar-numero' && req.method === 'POST') {
      const sess = await apiExigirAdmin();
      if (!sess) return;
      const dados = await formulario(req);
      if (!apiCsrf(sess, dados)) return json(res, 403, { erro: 'Sessão expirada.' });
      const numero = String(dados.numero || '').trim();
      if (!numero) return json(res, 400, { erro: 'Informe o número do pacote.' });
      const encontrado = await pacotesMod.buscarPorNumero(numero);
      return json(res, 200, {
        encontrado: !!encontrado,
        id: encontrado ? encontrado.id : null,
        cd: encontrado ? encontrado.cd : null
      });
    }

    if (caminho === '/api/pacotes' && req.method === 'POST') {
      const sess = await apiExigirDev();
      if (!sess) return;
      const dados = await formulario(req);
      const numero = String(dados.numero || '').trim();
      const cd = String(dados.cd || '').trim();

      let erro = null;
      if (!apiCsrf(sess, dados)) erro = 'Sessão expirada.';
      else if (!numero) erro = 'Informe o número do pacote.';
      else if (!cd) erro = 'Informe o CD.';
      else if (await pacotesMod.buscarPorNumero(numero, true)) erro = 'Esse pacote já está cadastrado.';
      if (erro) return json(res, 400, { erro });

      const pacote = await pacotesMod.criarPacote(numero, cd, sess.usuario_id);
      await registrar(sess.usuario_id, pacote.id, 'pacote_criado', `Pacote ${numero} cadastrado com CD ${cd}.`);
      return json(res, 201, { pacote });
    }

    const apiEditar = caminho.match(/^\/api\/pacotes\/(\d+)\/editar$/);
    if (apiEditar && req.method === 'POST') {
      const sess = await apiExigirDev();
      if (!sess) return;
      const pacoteId = Number(apiEditar[1]);
      const pacote = await pacotesMod.buscarPorId(pacoteId);
      if (!pacote) return json(res, 404, { erro: 'Pacote não encontrado.' });

      const dados = await formulario(req);
      if (!apiCsrf(sess, dados)) return json(res, 403, { erro: 'Sessão expirada.' });

      const cd = String(dados.cd || '').trim();
      const relacoes = Number.parseInt(String(dados.relacoes || '').trim(), 10);
      const valorTexto = String(dados.valor || '').trim().replace(/\./g, '').replace(',', '.');
      const valorNumero = Number.parseFloat(valorTexto);
      const valorCents = Number.isNaN(valorNumero) ? 0 : Math.round(valorNumero * 100);

      let erro = null;
      if (!cd) erro = 'Informe o CD.';
      else if (!pacotesMod.ehRotaCd(cd)) erro = 'O CD deve conter a palavra "CD".';
      else if (Number.isNaN(relacoes) || relacoes < 0) erro = 'Informe uma quantidade válida de relações.';
      if (erro) return json(res, 400, { erro });

      await db.prepare(`
        UPDATE pacotes
           SET cd = ?, relacoes = ?, valor_cents = ?,
               atualizado_em = datetime('now', 'localtime')
         WHERE id = ?
      `).run(cd, relacoes, valorCents, pacoteId);

      await registrar(sess.usuario_id, pacoteId, 'pacote_editado',
        `CD: ${pacote.cd} → ${cd}. Relações: ${pacote.relacoes} → ${relacoes}. Valor: ${(pacote.valor_cents / 100).toFixed(2)} → ${(valorCents / 100).toFixed(2)}.`);
      return json(res, 200, { ok: true });
    }

    const apiDetalhe = caminho.match(/^\/api\/pacotes\/(\d+)$/);
    if (apiDetalhe && req.method === 'GET') {
      const sess = await apiExigirAdmin();
      if (!sess) return;
      const pacoteId = Number(apiDetalhe[1]);
      const pacote = await pacotesMod.buscarPorId(pacoteId);
      if (!pacote) return json(res, 404, { erro: 'Pacote não encontrado.' });
      return json(res, 200, {
        pacote: await pacotesMod.enriquecerPacote(pacote),
        atribuicao: await pacotesMod.atribuicaoAtual(pacoteId),
        acertadores: await pacotesMod.listarAcertadores(),
        historico: await pacotesMod.historicoDoPacote(pacoteId)
      });
    }

    const apiAtribuir = caminho.match(/^\/api\/pacotes\/(\d+)\/atribuir$/);
    if (apiAtribuir && req.method === 'POST') {
      const sess = await apiExigirDev();
      if (!sess) return;
      const pacoteId = Number(apiAtribuir[1]);
      const dados = await formulario(req);
      if (!apiCsrf(sess, dados)) return json(res, 403, { erro: 'Sessão expirada.' });
      if (!await pacotesMod.buscarPorId(pacoteId)) return json(res, 404, { erro: 'Pacote não encontrado.' });

      try {
        const resultado = await pacotesMod.atribuir(pacoteId, Number(dados.usuario_id), sess.usuario_id);
        if (resultado.mudou) {
          await registrar(sess.usuario_id, pacoteId,
            resultado.anterior ? 'responsavel_alterado' : 'pacote_atribuido',
            resultado.anterior
              ? `De ${resultado.anterior.nome} para ${resultado.nome}.`
              : `Pacote designado para ${resultado.nome}.`);
        }
        return json(res, 200, { ok: true, mudou: resultado.mudou, nome: resultado.nome });
      } catch (erro) {
        return json(res, 400, { erro: erro.message });
      }
    }

    const apiDevolver = caminho.match(/^\/api\/pacotes\/(\d+)\/devolver$/);
    if (apiDevolver && req.method === 'POST') {
      const sess = await apiExigirDev();
      if (!sess) return;
      const pacoteId = Number(apiDevolver[1]);
      const dados = await formulario(req);
      if (!apiCsrf(sess, dados)) return json(res, 403, { erro: 'Sessão expirada.' });
      const motivo = String(dados.motivo || '').trim();
      if (!motivo) return json(res, 400, { erro: 'Informe o motivo da devolução.' });

      let resultado;
      try { resultado = await observacoesMod.devolverParaAberto(pacoteId); }
      catch (erro) { return json(res, 500, { erro: erro.message }); }
      if (!resultado.ok) return json(res, 400, { erro: resultado.motivo });

      await registrar(sess.usuario_id, pacoteId, 'devolvido', `Motivo: ${motivo}`);
      if (resultado.observacao) {
        await registrar(sess.usuario_id, pacoteId, 'observacao_reaberta', 'A observação voltou a ficar em aberto.');
      }
      return json(res, 200, { ok: true });
    }

    const apiFechar = caminho.match(/^\/api\/pacotes\/(\d+)\/fechar$/);
    if (apiFechar && req.method === 'POST') {
      const sess = await apiExigirDev();
      if (!sess) return;
      const pacoteId = Number(apiFechar[1]);
      const dados = await formulario(req);
      if (!apiCsrf(sess, dados)) return json(res, 403, { erro: 'Sessão expirada.' });

      let resultado;
      try { resultado = await observacoesMod.fecharPacote(pacoteId, sess.usuario_id); }
      catch (erro) { return json(res, 500, { erro: erro.message }); }
      if (!resultado.ok) return json(res, 400, { erro: resultado.motivo });

      await registrar(sess.usuario_id, pacoteId, 'pacote_fechado', `Pacote fechado manualmente por ${sess.nome}.`);
      return json(res, 200, { ok: true });
    }

    const apiExcluir = caminho.match(/^\/api\/pacotes\/(\d+)\/excluir$/);
    if (apiExcluir && req.method === 'POST') {
      const sess = await apiExigirDev();
      if (!sess) return;
      const pacoteId = Number(apiExcluir[1]);
      const dados = await formulario(req);
      if (!apiCsrf(sess, dados)) return json(res, 403, { erro: 'Sessão expirada.' });

      let resultado;
      try {
        resultado = await pacotesMod.excluirPacotePermanentemente(
          pacoteId, sess.usuario_id, 'Exclusão permanente solicitada pelo administrador'
        );
      } catch (erro) { return json(res, 500, { erro: erro.message }); }
      if (!resultado.ok) return json(res, 400, { erro: resultado.motivo });
      return json(res, 200, { ok: true });
    }

    if (caminho === '/api/pesquisar' && req.method === 'GET') {
      const sess = await apiExigirAdmin();
      if (!sess) return;
      const termo = String(url.searchParams.get('q') || '').trim();
      // O histórico completo é carregado sob demanda em /api/pacotes/:id,
      // quando o usuário abre "Ver histórico completo".
      return json(res, 200, { termo, resultados: await pacotesMod.pesquisarPacotes(termo) });
    }

    if (caminho === '/api/config' && req.method === 'GET') {
      return json(res, 200, {
        blob: Boolean(process.env.VERCEL && process.env.BLOB_READ_WRITE_TOKEN)
      });
    }

    // Retorno do SAM: somente administrador e DEV (apiExigirAdmin bloqueia acertador com 403).
    if (caminho === '/api/sam/consultar' && req.method === 'GET') {
      const sess = await apiExigirAdmin();
      if (!sess) return;
      const numero = String(url.searchParams.get('numero') || '').trim();
      const pacote = numero ? await samMod.consultar(numero) : null;
      return json(res, 200, { numero, encontrado: !!pacote, pacote });
    }

    if (caminho === '/api/sam/salvar' && req.method === 'POST') {
      const sess = await apiExigirAdmin();
      if (!sess) return;
      const dados = await formulario(req);
      if (!apiCsrf(sess, dados)) return json(res, 403, { erro: 'Sessão expirada.' });
      const resultado = await samMod.salvar(
        dados.numero, dados.data, dados.hora, sess.usuario_id
      );
      if (!resultado.ok) return json(res, 400, { erro: resultado.erro });
      return json(res, 200, resultado);
    }

    if (caminho === '/api/blob-token' && req.method === 'POST') {
      const sess = await apiExigirAdmin();
      if (!sess) return;
      if (!process.env.BLOB_READ_WRITE_TOKEN) {
        return json(res, 400, { erro: 'Armazenamento de arquivos não configurado.' });
      }

      const storeId = String(process.env.BLOB_STORE_ID || '').trim();
      if (!storeId) {
        return json(res, 400, { erro: 'Identificador do armazenamento de arquivos não configurado.' });
      }

      const dados = await formulario(req);
      if (!apiCsrf(sess, dados)) return json(res, 403, { erro: 'Sessão expirada.' });

      const nomeOriginal = path.basename(String(dados.nome || '')).replace(/[^a-zA-Z0-9._-]/g, '_');
      if (!/\.csv$/i.test(nomeOriginal)) {
        return json(res, 400, { erro: 'Somente arquivos .csv são aceitos.' });
      }

      const pathname = `importacoes/${Date.now()}-${nomeOriginal}`;
      const clientToken = await generateClientTokenFromReadWriteToken({
        token: process.env.BLOB_READ_WRITE_TOKEN,
        pathname,
        access: 'private',
        allowedContentTypes: ['text/csv'],
        maximumSizeInBytes: 20 * 1024 * 1024,
        validUntil: Date.now() + 60 * 60 * 1000
      });

      return json(res, 200, {
        clientToken,
        storeId,
        pathname,
        apiUrl: 'https://vercel.com/api/blob',
        apiVersion: '12'
      });
    }

    if (caminho === '/api/importar-url' && req.method === 'POST') {
      const sess = await apiExigirAdmin();
      if (!sess) return;

      const dados = await formulario(req);
      if (!apiCsrf(sess, dados)) return json(res, 403, { erro: 'Sessão expirada.' });

      const urlArquivo = String(dados.url || '');
      const nome = path.basename(String(dados.nome || 'planilha.csv')).replace(/[^a-zA-Z0-9._-]/g, '_');
      let host = '';
      try { host = new URL(urlArquivo).hostname; } catch (erro) { host = ''; }
      if (urlArquivo.startsWith('https://') && /\.blob\.vercel-storage\.com$/i.test(host)) {
        // URL válida do Blob.
      } else {
        return json(res, 400, { erro: 'Endereço de arquivo inválido.' });
      }

      let resultado;
      try {
        resultado = await importacaoMod.processarArquivo(urlArquivo, nome, sess.usuario_id);
      } catch (erro) {
        return json(res, 400, { erro: erro.message });
      }
      return json(res, 200, resultado);
    }

    if (caminho === '/api/importar' && req.method === 'POST') {
      const sess = await apiExigirAdmin();
      if (!sess) return;
      const tipoConteudo = String(req.headers['content-type'] || '');
      if (!tipoConteudo.toLowerCase().startsWith('multipart/form-data')) {
        return json(res, 400, { erro: 'Formato de envio inválido.' });
      }

      let campos;
      try { campos = interpretarMultipart(await lerCorpoBuffer(req), tipoConteudo); }
      catch (erro) { return json(res, 400, { erro: erro.message }); }

      if (!apiCsrf(sess, campos)) return json(res, 403, { erro: 'Sessão expirada.' });

      const arquivo = campos.arquivo;
      if (!arquivo || !arquivo.conteudo || arquivo.conteudo.length === 0) {
        return json(res, 400, { erro: 'Escolha um arquivo para importar.' });
      }

      const nomeOriginal = path.basename(String(arquivo.nome || 'planilha.csv'))
        .replace(/[^a-zA-Z0-9._-]/g, '_');
      if (!/\.csv$/i.test(nomeOriginal)) {
        return json(res, 400, { erro: 'Por enquanto, somente arquivos .csv são aceitos.' });
      }

      const caminhoSalvo = await armazenamento.salvar(nomeOriginal, arquivo.conteudo);

      let resultado;
      try {
        resultado = await importacaoMod.processarArquivo(caminhoSalvo, nomeOriginal, sess.usuario_id);
      } catch (erro) {
        await armazenamento.apagar(caminhoSalvo);
        return json(res, 400, { erro: erro.message });
      }

      return json(res, 200, resultado);
    }

    if (caminho === '/api/usuarios' && req.method === 'GET') {
      const sess = await apiExigirAdmin();
      if (!sess) return;
      const usuarios = await db.prepare(`
        SELECT id, nome, login, perfil, ativo
          FROM usuarios
         WHERE login <> 'sistema@caixalog'
         ORDER BY id
      `).all();
      return json(res, 200, { usuarios });
    }

    if (caminho === '/api/usuarios' && req.method === 'POST') {
      const sess = await apiExigirDev();
      if (!sess) return;
      const dados = await formulario(req);
      const nome = String(dados.nome || '').trim();
      const login = String(dados.login || '').trim();
      const perfil = String(dados.perfil || '');

      let erro = null;
      if (!apiCsrf(sess, dados)) erro = 'Sessão expirada.';
      else if (nome.length < 3) erro = 'Informe o nome da pessoa.';
      else if (login.length < 3 || /\s/.test(login)) erro = 'Informe um usuário válido, sem espaços.';
      else if (!['administrador', 'acertador', 'dev'].includes(perfil)) erro = 'Perfil inválido.';
      else if (await db.prepare('SELECT id FROM usuarios WHERE login = ?').get(login)) erro = 'Esse usuário já está cadastrado.';
      if (erro) return json(res, 400, { erro });

      const senha = seg.senhaAleatoria();
      await db.prepare(`
        INSERT INTO usuarios (nome, login, senha_hash, perfil, ativo, trocar_senha_primeiro_acesso, criado_por)
        VALUES (?, ?, ?, ?, 1, 1, ?)
      `).run(nome, login, seg.hashSenha(senha), perfil, sess.usuario_id);
      await registrar(sess.usuario_id, null, 'usuario_criado', `Usuario ${login} criado com perfil ${perfil}.`);
      return json(res, 201, { ok: true, nome, login, senha });
    }

    const apiSituacao = caminho.match(/^\/api\/usuarios\/(\d+)\/situacao$/);
    if (apiSituacao && req.method === 'POST') {
      const sess = await apiExigirDev();
      if (!sess) return;
      const dados = await formulario(req);
      if (!apiCsrf(sess, dados)) return json(res, 403, { erro: 'Sessão expirada.' });

      const id = Number(apiSituacao[1]);
      if (id === sess.usuario_id) return json(res, 400, { erro: 'Você não pode desativar a sua própria conta.' });

      const usuario = await db.prepare('SELECT id, login, ativo FROM usuarios WHERE id = ?').get(id);
      if (!usuario) return json(res, 404, { erro: 'Usuário não encontrado.' });
      if (usuario.login === 'sistema@caixalog') return json(res, 400, { erro: 'O usuário técnico não pode ser alterado.' });

      const novaSituacao = usuario.ativo ? 0 : 1;
      await db.prepare("UPDATE usuarios SET ativo = ?, atualizado_em = datetime('now', 'localtime') WHERE id = ?")
        .run(novaSituacao, id);
      await registrar(sess.usuario_id, null, 'usuario_alterado',
        `Usuario ${usuario.login} ${novaSituacao ? 'ativado' : 'desativado'}.`);
      return json(res, 200, { ok: true, ativo: !!novaSituacao });
    }

    const apiExcluirUsuario = caminho.match(/^\/api\/usuarios\/(\d+)\/excluir$/);
    if (apiExcluirUsuario && req.method === 'POST') {
      const sess = await apiExigirDev();
      if (!sess) return;
      const dados = await formulario(req);
      if (!apiCsrf(sess, dados)) return json(res, 403, { erro: 'Sessão expirada.' });

      const id = Number(apiExcluirUsuario[1]);
      if (id === sess.usuario_id) return json(res, 400, { erro: 'Você não pode apagar a sua própria conta.' });

      let resultado;
      try { resultado = await usuariosMod.excluirUsuario(id); }
      catch (erro) { return json(res, 500, { erro: erro.message }); }
      if (!resultado.ok) return json(res, 400, { erro: resultado.motivo });
      return json(res, 200, { ok: true });
    }

    if (caminho === '/api/acertadores' && req.method === 'GET') {
      const sess = await apiExigirAdmin();
      if (!sess) return;
      return json(res, 200, { acertadores: await pacotesMod.contarPorAcertador() });
    }

    const apiPacotesAcertador = caminho.match(/^\/api\/acertadores\/(\d+)\/pacotes$/);
    if (apiPacotesAcertador && req.method === 'GET') {
      const sess = await apiExigirAdmin();
      if (!sess) return;
      const acertador = await db.prepare(`
        SELECT id, nome, login FROM usuarios
         WHERE id = ? AND perfil = 'acertador'
      `).get(Number(apiPacotesAcertador[1]));
      if (!acertador) return json(res, 404, { erro: 'Acertador não encontrado.' });

      return json(res, 200, {
        acertador,
        pacotes: await pacotesMod.pacotesDoAcertadorTodos(acertador.id),
        resumo: await pacotesMod.resumoDoAcertador(acertador.id)
      });
    }

    if (caminho === '/api/meus-pacotes' && req.method === 'GET') {
      const sess = await apiSessao();
      if (!sess) return;
      if (sess.perfil !== 'acertador') return json(res, 403, { erro: 'Área somente para acertadores.' });
      return json(res, 200, { pacotes: await pacotesMod.pacotesDoAcertador(sess.usuario_id) });
    }

    const apiDetalheAcertador = caminho.match(/^\/api\/pacotes\/(\d+)\/acertador$/);
    if (apiDetalheAcertador && req.method === 'GET') {
      const pacoteId = Number(apiDetalheAcertador[1]);
      const acesso = await apiExigirAcertador(pacoteId);
      if (!acesso) return;
      return json(res, 200, {
        pacote: acesso.pacote,
        observacao: await observacoesMod.observacaoRecente(pacoteId),
        historico: await pacotesMod.historicoDoPacote(pacoteId),
        csrf: acesso.sess.csrf_token
      });
    }

    const apiObservacao = caminho.match(/^\/api\/pacotes\/(\d+)\/observacao$/);
    if (apiObservacao && req.method === 'POST') {
      const pacoteId = Number(apiObservacao[1]);
      const acesso = await apiExigirAcertador(pacoteId);
      if (!acesso) return;
      const dados = await formulario(req);
      const texto = String(dados.texto || '').trim();

      let erro = null;
      if (!apiCsrf(acesso.sess, dados)) erro = 'Sessão expirada.';
      else if (!texto) erro = 'Escreva o motivo antes de salvar.';
      else if ((await pacotesMod.buscarPorId(pacoteId)).estado !== 'aberto') erro = 'Este pacote não está mais aberto.';
      if (erro) return json(res, 400, { erro });

      const anterior = await observacoesMod.observacaoEmAberta(pacoteId);
      const resultado = await observacoesMod.salvarObservacao(pacoteId, acesso.sess.usuario_id, texto);
      await registrar(acesso.sess.usuario_id, pacoteId,
        resultado.mudou && anterior ? 'observacao_atualizada' : 'observacao_criada',
        anterior ? `Texto anterior: ${anterior.texto}. Novo texto: ${texto}.` : `Observação: ${texto}.`);
      return json(res, 200, { ok: true });
    }

    const apiPassar = caminho.match(/^\/api\/pacotes\/(\d+)\/passar$/);
    if (apiPassar && req.method === 'POST') {
      const pacoteId = Number(apiPassar[1]);
      const acesso = await apiExigirAcertador(pacoteId);
      if (!acesso) return;
      const dados = await formulario(req);
      if (!apiCsrf(acesso.sess, dados)) return json(res, 403, { erro: 'Sessão expirada.' });

      let resultado;
      try {
        resultado = await observacoesMod.passarParaCaixa(pacoteId, acesso.sess.usuario_id, dados.confirmacao);
      } catch (erro) { return json(res, 500, { erro: erro.message }); }
      if (!resultado.ok) return json(res, 400, { erro: resultado.motivo });

      if (resultado.resolveu) {
        await registrar(acesso.sess.usuario_id, pacoteId, 'observacao_resolvida',
          `Pendência resolvida: ${resultado.observacao.texto}.`);
      }
      await registrar(acesso.sess.usuario_id, pacoteId, 'passado_caixa', 'Pacote passado para o caixa pelo acertador.');
      return json(res, 200, { ok: true });
    }

    // ---------- Area administrativa: bloqueio no servidor ----------
    if (caminho.startsWith('/admin/')) {
      if (!sess) return redirecionar(res, '/login');
      if (sess.trocar_senha_primeiro_acesso) return redirecionar(res, '/trocar-senha');
      if (!['administrador', 'dev'].includes(sess.perfil)) {
        return enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'Você não tem permissão para acessar esta área.'
        ));
      }
    }

    // ---------- Pesquisa de pacotes ----------
    if (caminho === '/admin/pesquisar' && req.method === 'GET') {
      const termo = String(url.searchParams.get('q') || '').trim();
      return enviar(res, 200, views.pesquisarPage(sess, termo, await pacotesMod.pesquisarPacotes(termo)));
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

      const caminhoSalvo = await armazenamento.salvar(nomeOriginal, arquivo.conteudo);

      let resultado;
      try {
        resultado = await importacaoMod.processarArquivo(caminhoSalvo, nomeOriginal, sess.usuario_id);
      } catch (erro) {
        await armazenamento.apagar(caminhoSalvo);
        return enviar(res, 400, views.importarPage(sess, sess.csrf_token, null, erro.message));
      }

      const aviso = `${resultado.inseridos} inseridos, ${resultado.atualizados} atualizados, ` +
        `${resultado.ignorados} inalterados, ${resultado.erros} erros. Base substituída pela planilha atual.`;

      return redirecionar(res, '/admin/importar?aviso=' + encodeURIComponent(aviso));
    }

    if (caminho === '/admin/usuarios' && req.method === 'GET') {
      const usuarios = await db.prepare(`
        SELECT id, nome, login, perfil, ativo
          FROM usuarios
         WHERE login <> 'sistema@caixalog'
         ORDER BY id
      `).all();
      return enviar(res, 200, views.usuariosPage(
        sess, usuarios, sess.csrf_token, url.searchParams.get('aviso'), null
      ));
    }

    if (caminho === '/admin/usuarios' && req.method === 'POST') {
      if (sess.perfil !== 'dev') {
        return enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'Somente o perfil DEV pode criar usuários.'
        ));
      }
      const dados = await formulario(req);
      const nome = String(dados.nome || '').trim();
      const login = String(dados.login || '').trim();
      const perfil = String(dados.perfil || '');

      let erro = null;
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) erro = 'Sessão expirada. Entre novamente.';
      else if (nome.length < 3) erro = 'Informe o nome da pessoa.';
      else if (login.length < 3 || /\s/.test(login)) erro = 'Informe um usuário válido, sem espaços.';
      else if (!['administrador', 'acertador', 'dev'].includes(perfil)) erro = 'Perfil inválido.';
      else if (await db.prepare('SELECT id FROM usuarios WHERE login = ?').get(login)) erro = 'Esse usuário já está cadastrado.';

      if (erro) {
        const usuarios = await db.prepare(`
          SELECT id, nome, login, perfil, ativo
            FROM usuarios
           WHERE login <> 'sistema@caixalog'
           ORDER BY id
        `).all();
        return enviar(res, 400, views.usuariosPage(
          sess, usuarios, sess.csrf_token, null, erro
        ));
      }

      const senha = seg.senhaAleatoria();
      await db.prepare(`
        INSERT INTO usuarios (nome, login, senha_hash, perfil, ativo, trocar_senha_primeiro_acesso, criado_por)
        VALUES (?, ?, ?, ?, 1, 1, ?)
      `).run(nome, login, seg.hashSenha(senha), perfil, sess.usuario_id);

      await registrar(sess.usuario_id, null, 'usuario_criado', `Usuario ${login} criado com perfil ${perfil}.`);
      return enviar(res, 201, views.usuarioCriadoPage(sess, { nome }, senha));
    }

    const alterarSituacao = caminho.match(/^\/admin\/usuarios\/(\d+)\/situacao$/);
    if (alterarSituacao && req.method === 'POST') {
      if (sess.perfil !== 'dev') {
        return enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'Somente o perfil DEV pode alterar usuários.'
        ));
      }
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

      const usuario = await db.prepare('SELECT id, login, ativo FROM usuarios WHERE id = ?').get(id);
      if (!usuario) {
        return enviar(res, 404, views.erroPage(sess, 404, 'Não encontrado', 'Usuário não encontrado.'));
      }
      if (usuario.login === 'sistema@caixalog') {
        return enviar(res, 400, views.erroPage(
          sess, 400, 'Não permitido', 'O usuário técnico não pode ser alterado.'
        ));
      }

      const novaSituacao = usuario.ativo ? 0 : 1;
      await db.prepare(`
        UPDATE usuarios SET ativo = ?, atualizado_em = datetime('now', 'localtime')
         WHERE id = ?
      `).run(novaSituacao, id);

      await registrar(sess.usuario_id, null, 'usuario_alterado',
        `Usuario ${usuario.login} ${novaSituacao ? 'ativado' : 'desativado'}.`);

      return redirecionar(res, '/admin/usuarios?aviso=' +
        encodeURIComponent('Situação do usuário atualizada.'));
    }

    const excluirUsuario = caminho.match(/^\/admin\/usuarios\/(\d+)\/excluir$/);
    if (excluirUsuario && req.method === 'POST') {
      if (sess.perfil !== 'dev') {
        return enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'Somente o perfil DEV pode apagar usuários.'
        ));
      }
      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return enviar(res, 403, views.erroPage(sess, 403, 'Acesso negado', 'A solicitação não foi reconhecida.'));
      }

      const id = Number(excluirUsuario[1]);
      if (id === sess.usuario_id) {
        return enviar(res, 400, views.erroPage(
          sess, 400, 'Não permitido', 'Você não pode apagar a sua própria conta.'
        ));
      }

      let resultado;
      try { resultado = await usuariosMod.excluirUsuario(id); }
      catch (erro) { return enviar(res, 500, views.erroPage(sess, 500, 'Erro interno', erro.message)); }
      if (!resultado.ok) {
        return enviar(res, 400, views.erroPage(sess, 400, 'Não permitido', resultado.motivo));
      }

      return redirecionar(res, '/admin/usuarios?aviso=' +
        encodeURIComponent('Usuário apagado do sistema.'));
    }

    if (caminho === '/admin/acertadores' && req.method === 'GET') {
      return enviar(res, 200, views.acertadoresPage(
        sess, await pacotesMod.contarPorAcertador()
      ));
    }

    const detalheAcertadorLista = caminho.match(/^\/admin\/acertadores\/(\d+)$/);
    if (detalheAcertadorLista && req.method === 'GET') {
      const acertador = await db.prepare(`
        SELECT id, nome, login FROM usuarios
         WHERE id = ? AND perfil = 'acertador'
      `).get(Number(detalheAcertadorLista[1]));
      if (!acertador) {
        return enviar(res, 404, views.erroPage(sess, 404, 'Não encontrado', 'Acertador não encontrado.'));
      }
      return enviar(res, 200, views.acertadorPacotesPage(
        sess,
        acertador,
        await pacotesMod.pacotesDoAcertadorTodos(acertador.id),
        await pacotesMod.resumoDoAcertador(acertador.id)
      ));
    }

    // ---------- Pacotes ----------
    async function renderPacote(pacoteId, aviso, erro, status = 200) {
      const pacote = await pacotesMod.buscarPorId(pacoteId);
      if (!pacote) {
        return enviar(res, 404, views.erroPage(sess, 404, 'Não encontrado', 'Pacote não encontrado.'));
      }
      return enviar(res, status, views.pacotePage(
        sess,
        await pacotesMod.enriquecerPacote(pacote),
        await pacotesMod.atribuicaoAtual(pacote.id),
        await pacotesMod.listarAcertadores(),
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

      const encontrado = await pacotesMod.buscarPorNumero(numero);
      if (encontrado) {
        return redirecionar(res,
          `/admin/pacotes/${encontrado.id}?aviso=${encodeURIComponent('Pacote encontrado.')}`);
      }

      return enviar(res, 200, views.novoPacotePage(sess, numero, sess.csrf_token, null, 2));
    }

    if (caminho === '/admin/pacotes' && req.method === 'GET') {
      const filtro = String(url.searchParams.get('filtro') || 'todos');
      return enviar(res, 200, views.pacotesPage(sess, await pacotesMod.listarPacotes(filtro), filtro));
    }

    // Consulta usada pelo campo de numero: responde sem recarregar a pagina.
    if (caminho === '/admin/pacotes/consultar' && req.method === 'GET') {
      const numero = String(url.searchParams.get('numero') || '').trim();
      const encontrado = numero ? await pacotesMod.buscarPorNumero(numero) : null;
      return enviar(res, 200, JSON.stringify({
        encontrado: !!encontrado,
        id: encontrado ? encontrado.id : null,
        cd: encontrado ? encontrado.cd : null
      }), 'application/json; charset=utf-8');
    }

    if (caminho === '/admin/pacotes' && req.method === 'POST') {
      if (sess.perfil !== 'dev') {
        return enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'Somente o perfil DEV pode cadastrar pacotes.'
        ));
      }
      const dados = await formulario(req);
      const numero = String(dados.numero || '').trim();
      const cd = String(dados.cd || '').trim();

      let erro = null;
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) erro = 'Sessão expirada. Entre novamente.';
      else if (!numero) erro = 'Informe o número do pacote.';
      else if (!cd) erro = 'Informe o CD.';
      else if (await pacotesMod.buscarPorNumero(numero, true)) erro = 'Esse pacote já está cadastrado. Se ele estiver excluído, restaure-o pela lista de Excluídos.';

      if (erro) {
        return enviar(res, 400, views.novoPacotePage(sess, numero, sess.csrf_token, erro, 2));
      }

      const pacote = await pacotesMod.criarPacote(numero, cd, sess.usuario_id);
      await registrar(sess.usuario_id, pacote.id, 'pacote_criado',
        `Pacote ${numero} cadastrado com CD ${cd}.`);

      return redirecionar(res,
        `/admin/pacotes/${pacote.id}?aviso=${encodeURIComponent('Pacote cadastrado.')}`);
    }

    const editarPacote = caminho.match(/^\/admin\/pacotes\/(\d+)\/editar$/);
    if (editarPacote && req.method === 'POST') {
      if (sess.perfil !== 'dev') {
        return enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'Somente o perfil DEV pode editar pacotes.'
        ));
      }
      const pacoteId = Number(editarPacote[1]);
      const pacote = await pacotesMod.buscarPorId(pacoteId);
      if (!pacote) {
        return enviar(res, 404, views.erroPage(sess, 404, 'Não encontrado', 'Pacote não encontrado.'));
      }

      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return await renderPacote(pacoteId, null, 'Sessão expirada. Entre novamente.', 403);
      }

      const cd = String(dados.cd || '').trim();
      const relacoes = Number.parseInt(String(dados.relacoes || '').trim(), 10);
      const valorTexto = String(dados.valor || '').trim().replace(/\./g, '').replace(',', '.');
      const valorNumero = Number.parseFloat(valorTexto);
      const valorCents = Number.isNaN(valorNumero) ? 0 : Math.round(valorNumero * 100);

      let erro = null;
      if (!cd) erro = 'Informe o CD.';
      else if (!pacotesMod.ehRotaCd(cd)) erro = 'O CD deve conter a palavra "CD".';
      else if (Number.isNaN(relacoes) || relacoes < 0) erro = 'Informe uma quantidade válida de relações.';
      if (erro) return await renderPacote(pacoteId, null, erro, 400);

      await db.prepare(`
        UPDATE pacotes
           SET cd = ?, relacoes = ?, valor_cents = ?,
               atualizado_em = datetime('now', 'localtime')
         WHERE id = ?
      `).run(cd, relacoes, valorCents, pacoteId);

      await registrar(sess.usuario_id, pacoteId, 'pacote_editado',
        `CD: ${pacote.cd} → ${cd}. Relações: ${pacote.relacoes} → ${relacoes}. Valor: ${(pacote.valor_cents / 100).toFixed(2)} → ${(valorCents / 100).toFixed(2)}.`);

      return redirecionar(res,
        `/admin/pacotes/${pacoteId}?aviso=${encodeURIComponent('Pacote atualizado.')}`);
    }

    const detalhePacote = caminho.match(/^\/admin\/pacotes\/(\d+)$/);
    if (detalhePacote && req.method === 'GET') {
      return await renderPacote(Number(detalhePacote[1]), url.searchParams.get('aviso'), null);
    }

    const atribuirPacote = caminho.match(/^\/admin\/pacotes\/(\d+)\/atribuir$/);
    if (atribuirPacote && req.method === 'POST') {
      if (sess.perfil !== 'dev') {
        return enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'Somente o perfil DEV pode designar responsáveis.'
        ));
      }
      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'A solicitação não foi reconhecida.'
        ));
      }

      const pacoteId = Number(atribuirPacote[1]);
      if (!await pacotesMod.buscarPorId(pacoteId)) {
        return enviar(res, 404, views.erroPage(sess, 404, 'Não encontrado', 'Pacote não encontrado.'));
      }

      try {
        const resultado = await pacotesMod.atribuir(pacoteId, Number(dados.usuario_id), sess.usuario_id);
        if (resultado.mudou) {
          await registrar(sess.usuario_id, pacoteId,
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
        return await renderPacote(pacoteId, null, erro.message, 400);
      }
    }

    const devolver = caminho.match(/^\/admin\/pacotes\/(\d+)\/devolver$/);
    if (devolver && req.method === 'POST') {
      if (sess.perfil !== 'dev') {
        return enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'Somente o perfil DEV pode devolver pacotes.'
        ));
      }
      const pacoteId = Number(devolver[1]);
      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return await renderPacote(pacoteId, null, 'Sessão expirada. Entre novamente.', 403);
      }
      const motivo = String(dados.motivo || '').trim();
      if (!motivo) return await renderPacote(pacoteId, null, 'Informe o motivo da devolução.', 400);

      let resultado;
      try {
        resultado = await observacoesMod.devolverParaAberto(pacoteId);
      } catch (erro) {
        return await renderPacote(pacoteId, null, erro.message, 500);
      }
      if (!resultado.ok) return await renderPacote(pacoteId, null, resultado.motivo, 400);

      await registrar(sess.usuario_id, pacoteId, 'devolvido', `Motivo: ${motivo}`);
      if (resultado.observacao) {
        await registrar(sess.usuario_id, pacoteId, 'observacao_reaberta',
          'A observação voltou a ficar em aberto.');
      }
      return redirecionar(res,
        `/admin/pacotes/${pacoteId}?aviso=${encodeURIComponent('Pacote devolvido para Aberto.')}`);
    }

    const fechar = caminho.match(/^\/admin\/pacotes\/(\d+)\/fechar$/);
    if (fechar && req.method === 'POST') {
      if (sess.perfil !== 'dev') {
        return enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'Somente o perfil DEV pode fechar pacotes.'
        ));
      }
      const pacoteId = Number(fechar[1]);
      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return await renderPacote(pacoteId, null, 'Sessão expirada. Entre novamente.', 403);
      }

      let resultado;
      try {
        resultado = await observacoesMod.fecharPacote(pacoteId, sess.usuario_id);
      } catch (erro) {
        return await renderPacote(pacoteId, null, erro.message, 500);
      }
      if (!resultado.ok) return await renderPacote(pacoteId, null, resultado.motivo, 400);

      await registrar(sess.usuario_id, pacoteId, 'pacote_fechado',
        `Pacote fechado manualmente por ${sess.nome}.`);
      return redirecionar(res,
        `/admin/pacotes/${pacoteId}?aviso=${encodeURIComponent('Pacote fechado.')}`);
    }

    const excluir = caminho.match(/^\/admin\/pacotes\/(\d+)\/excluir$/);
    if (excluir && req.method === 'POST') {
      if (sess.perfil !== 'dev') {
        return enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'Somente o perfil DEV pode excluir pacotes.'
        ));
      }
      const pacoteId = Number(excluir[1]);
      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return await renderPacote(pacoteId, null, 'Sessão expirada. Entre novamente.', 403);
      }
      let resultado;
      try {
        resultado = await pacotesMod.excluirPacotePermanentemente(
          pacoteId,
          sess.usuario_id,
          'Exclusão permanente solicitada pelo administrador'
        );
      } catch (erro) {
        return await renderPacote(pacoteId, null, erro.message, 500);
      }
      if (!resultado.ok) return await renderPacote(pacoteId, null, resultado.motivo, 400);

      return redirecionar(res,
        '/admin/pacotes?aviso=' + encodeURIComponent('Pacote excluído permanentemente.'));
    }

    // ---------- Area do acertador ----------
    async function acessoAcertador(pacoteId) {
      if (!sess) { redirecionar(res, '/login'); return false; }
      if (sess.trocar_senha_primeiro_acesso) { redirecionar(res, '/trocar-senha'); return false; }
      if (sess.perfil !== 'acertador') {
        enviar(res, 403, views.erroPage(
          sess, 403, 'Acesso negado', 'Esta área é somente para acertadores.'
        ));
        return false;
      }
      const pacote = await pacotesMod.pacoteDoAcertador(pacoteId, sess.usuario_id);
      if (!pacote) {
        enviar(res, 404, views.erroPage(
          sess, 404, 'Não encontrado', 'Pacote não encontrado ou não designado para você.'
        ));
        return false;
      }
      return pacote;
    }

    async function renderPacoteAcertador(pacoteId, aviso, erro, status = 200) {
      const pacote = await pacotesMod.pacoteDoAcertador(pacoteId, sess.usuario_id);
      return enviar(res, status, views.pacoteAcertadorPage(
        sess,
        pacote,
        await observacoesMod.observacaoRecente(pacoteId),
        await pacotesMod.historicoDoPacote(pacoteId),
        sess.csrf_token,
        aviso,
        erro
      ));
    }

    const detalheAcertador = caminho.match(/^\/pacotes\/(\d+)$/);
    if (detalheAcertador && req.method === 'GET') {
      const pacoteId = Number(detalheAcertador[1]);
      if (!await acessoAcertador(pacoteId)) return;
      return await renderPacoteAcertador(pacoteId, url.searchParams.get('aviso'), null);
    }

    const observar = caminho.match(/^\/pacotes\/(\d+)\/observacao$/);
    if (observar && req.method === 'POST') {
      const pacoteId = Number(observar[1]);
      if (!await acessoAcertador(pacoteId)) return;

      const dados = await formulario(req);
      const texto = String(dados.texto || '').trim();
      let erro = null;
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) erro = 'Sessão expirada. Entre novamente.';
      else if (!texto) erro = 'Escreva o motivo antes de salvar.';
      else if ((await pacotesMod.buscarPorId(pacoteId)).estado !== 'aberto') erro = 'Este pacote não está mais aberto.';

      if (erro) return await renderPacoteAcertador(pacoteId, null, erro, 400);

      const anterior = await observacoesMod.observacaoEmAberta(pacoteId);
      const resultado = await observacoesMod.salvarObservacao(pacoteId, sess.usuario_id, texto);
      await registrar(sess.usuario_id, pacoteId,
        resultado.mudou && anterior ? 'observacao_atualizada' : 'observacao_criada',
        anterior ? `Texto anterior: ${anterior.texto}. Novo texto: ${texto}.` : `Observação: ${texto}.`);

      return redirecionar(res,
        `/pacotes/${pacoteId}?aviso=${encodeURIComponent('Observação salva.')}`);
    }

    const passar = caminho.match(/^\/pacotes\/(\d+)\/passar$/);
    if (passar && req.method === 'POST') {
      const pacoteId = Number(passar[1]);
      if (!await acessoAcertador(pacoteId)) return;

      const dados = await formulario(req);
      if (!sessaoMod.validarCsrf(sess, dados.csrf)) {
        return await renderPacoteAcertador(pacoteId, null, 'Sessão expirada. Entre novamente.', 403);
      }

      let resultado;
      try {
        resultado = await observacoesMod.passarParaCaixa(pacoteId, sess.usuario_id, dados.confirmacao);
      } catch (erro) {
        return await renderPacoteAcertador(pacoteId, null, erro.message, 500);
      }
      if (!resultado.ok) return await renderPacoteAcertador(pacoteId, null, resultado.motivo, 400);

      if (resultado.resolveu) {
        await registrar(sess.usuario_id, pacoteId, 'observacao_resolvida',
          `Pendência resolvida: ${resultado.observacao.texto}.`);
      }
      await registrar(sess.usuario_id, pacoteId, 'passado_caixa',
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
}

// No servidor local, as limpezas rodam na inicialização.
// Na Vercel, isso será tratado por uma rotina própria na Etapa 2.
if (require.main === module) {
  (async () => {
    try {
      const naoCd = await pacotesMod.limparPacotesNaoCd();
      if (naoCd > 0) console.log(`${naoCd} pacote(s) sem "CD" na Rota removido(s).`);
    } catch (erro) {
      console.error('[ERRO] Limpeza de pacotes não-CD:', erro.message);
    }

    try {
      const sessoes = await sessaoMod.limparSessoesExpiradas();
      if (sessoes > 0) console.log(`${sessoes} sessão(ões) expirada(s) removida(s).`);
    } catch (erro) {
      console.error('[ERRO] Limpeza de sessões:', erro.message);
    }

    const servidor = http.createServer(lidar);
    servidor.listen(PORTA, () => {
      console.log(`Caixa Log rodando em http://localhost:${PORTA}`);
      console.log('Para encerrar, pressione Ctrl + C.');
    });
  })();
}

module.exports = lidar;
