const fs = require('node:fs');
const path = require('node:path');
const { pastaStorage } = require('./db');

const usarBlob = Boolean(process.env.BLOB_READ_WRITE_TOKEN && process.env.VERCEL);

function nomeSeguro(nome) {
  return String(nome || 'arquivo.csv').replace(/[^a-zA-Z0-9._-]/g, '_');
}

// Salva um CSV e devolve o caminho/URL que deve ser guardado no banco.
async function salvar(nomeOriginal, conteudo) {
  if (usarBlob) {
    const { put } = require('@vercel/blob');
    const objeto = await put(`importacoes/${Date.now()}-${nomeSeguro(nomeOriginal)}`, conteudo, {
      access: 'private',
      token: process.env.BLOB_READ_WRITE_TOKEN,
      contentType: 'text/csv'
    });
    return objeto.url;
  }

  const pasta = path.join(pastaStorage, 'importacoes');
  fs.mkdirSync(pasta, { recursive: true });
  const caminho = path.join(pasta, `${Date.now()}-${nomeSeguro(nomeOriginal)}`);
  fs.writeFileSync(caminho, conteudo);
  return caminho;
}

// Lê um CSV a partir de um caminho local ou de uma URL do Blob.
// Blobs privados exigem autenticação; a SDK resolve isso com o token configurado.
async function ler(caminhoOuUrl) {
  const texto = String(caminhoOuUrl || '');
  if (texto.startsWith('http')) {
    const url = new URL(texto);
    if (!/\.blob\.vercel-storage\.com$/i.test(url.hostname)) {
      throw new Error('Endereço de arquivo não reconhecido.');
    }

    const { get } = require('@vercel/blob');
    const acesso = /\.private\./i.test(url.hostname) ? 'private' : 'public';
    const resultado = await get(texto, {
      access: acesso,
      token: process.env.BLOB_READ_WRITE_TOKEN
    });
    if (!resultado || !resultado.stream) {
      throw new Error('Não foi possível baixar o arquivo do armazenamento.');
    }
    return Buffer.from(await new Response(resultado.stream).arrayBuffer());
  }
  return fs.readFileSync(caminhoOuUrl);
}

// Apaga um CSV local ou do Blob.
async function apagar(caminhoOuUrl) {
  if (!caminhoOuUrl) return;
  if (String(caminhoOuUrl).startsWith('http')) {
    if (!usarBlob) return;
    const { del } = require('@vercel/blob');
    await del(caminhoOuUrl, { token: process.env.BLOB_READ_WRITE_TOKEN });
    return;
  }
  if (!String(caminhoOuUrl).startsWith(pastaStorage)) return;
  try { fs.unlinkSync(caminhoOuUrl); } catch (erro) { /* arquivo já ausente */ }
}

module.exports = { salvar, ler, apagar, usarBlob };
