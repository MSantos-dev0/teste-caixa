// Comunicação com a API. JavaScript puro, sem bibliotecas.
export async function api(caminho, opcoes = {}) {
  const resposta = await fetch('/api' + caminho, {
    credentials: 'same-origin',
    ...opcoes
  });

  let dados = {};
  try { dados = await resposta.json(); } catch (erro) { dados = {}; }

  if (!resposta.ok) {
    const falha = new Error(dados.erro || 'Não foi possível concluir a operação.');
    falha.status = resposta.status;
    falha.destino = dados.destino || null;
    throw falha;
  }

  return dados;
}

export function postForm(dados) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(dados).toString()
  };
}

export async function post(caminho, dados) {
  return api(caminho, postForm(dados));
}

export async function sessao() {
  return api('/sessao');
}

export async function login(dados) {
  return post('/login', dados);
}

export async function logout(csrf) {
  return post('/logout', { csrf });
}

export async function trocarSenha(dados) {
  return post('/trocar-senha', dados);
}

export async function enviarArquivo(formData) {
  return api('/importar', { method: 'POST', body: formData });
}
