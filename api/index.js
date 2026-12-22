// Ponto de entrada das funções da Vercel.
// Reutiliza exatamente o mesmo tratamento de rotas do servidor local.
const lidar = require('../server.js');

module.exports = function (req, res) {
  const recebido = new URL(req.url || '/', 'http://localhost');

  // Em alguns deploys a Vercel entrega o destino do rewrite (/api/index.js)
  // em vez do caminho original. O rewrite também envia o caminho original na
  // query "caminho"; quando ele existe, reconstrói a URL antes de despachar.
  const original = recebido.searchParams.get('caminho');
  if (original) {
    const destino = new URL(original, 'http://localhost');
    for (const [chave, valor] of recebido.searchParams) {
      if (chave !== 'caminho') destino.searchParams.append(chave, valor);
    }
    req.url = destino.pathname + destino.search;
  }

  return lidar(req, res);
};
