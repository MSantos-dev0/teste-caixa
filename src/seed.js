const fs = require('node:fs');
const path = require('node:path');
const { db, pastaStorage } = require('./db');
const seguranca = require('./seguranca');

// Cria os usuários iniciais. As senhas são geradas na hora e nunca ficam no código.
const usuariosIniciais = [
  { nome: 'Alessandro', login: 'alessandro', perfil: 'administrador' },
  { nome: 'Mateus', login: 'mateus.dev@caixalog.com', perfil: 'dev' }
];

async function executar() {
  const criados = [];

  for (const usuario of usuariosIniciais) {
    const existe = await db.prepare('SELECT id FROM usuarios WHERE login = ?').get(usuario.login);
    if (existe) {
      console.log(`Usuario ${usuario.login} ja existe. Nada foi alterado.`);
      continue;
    }

    const senha = seguranca.senhaAleatoria();
    const hash = seguranca.hashSenha(senha);

    await db.prepare(`
      INSERT INTO usuarios (nome, login, senha_hash, perfil, ativo, trocar_senha_primeiro_acesso)
      VALUES (?, ?, ?, ?, 1, 1)
    `).run(usuario.nome, usuario.login, hash, usuario.perfil);

    criados.push({ ...usuario, senha });
  }

  if (criados.length > 0) {
    const linhas = [
      'CREDENCIAIS INICIAIS — CAIXA LOG',
      'Apague este arquivo depois do primeiro acesso de cada usuario.',
      'Cada usuario sera obrigado a trocar a senha no primeiro login.',
      ''
    ];

    for (const usuario of criados) {
      linhas.push(`Usuario: ${usuario.login}`);
      linhas.push(`Nome:    ${usuario.nome}`);
      linhas.push(`Perfil:  ${usuario.perfil}`);
      linhas.push(`Senha:   ${usuario.senha}`);
      linhas.push('');
    }

    fs.mkdirSync(pastaStorage, { recursive: true });
    const caminho = path.join(pastaStorage, 'credenciais-iniciais.txt');
    fs.writeFileSync(caminho, linhas.join('\r\n'), 'utf8');
    console.log(`Usuarios criados. Senhas salvas em: ${caminho}`);
    console.log('Nao compartilhe esse arquivo e apague-o apos o primeiro acesso.');
  } else {
    console.log('Nenhum usuario novo foi criado.');
  }
}

executar().catch(erro => {
  console.error('FALHA NO SEED:', erro);
  process.exit(1);
});
