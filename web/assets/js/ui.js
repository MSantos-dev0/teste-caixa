// Helpers de interface: escapar texto, montar layout e mensagens.
export function esc(valor) {
  return String(valor ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function mensagem(tipo, texto) {
  if (!texto) return '';
  return `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`;
}

export function seloEstado(estado) {
  const estados = {
    aberto: ['Aberto', 'azul'],
    aguardando_fechamento: ['Aguardando fechamento', 'amarelo'],
    fechado: ['Fechado', 'verde']
  };
  const [nome, classe] = estados[estado] || [estado, 'neutro'];
  return `<span class="selo ${classe}">${esc(nome)}</span>`;
}

export function campoInfo(rotulo, valor) {
  const texto = valor === null || valor === undefined || valor === '' ? '—' : esc(valor);
  return `<div class="info-item"><span>${esc(rotulo)}</span><strong>${texto}</strong></div>`;
}

export function iniciais(nome) {
  return String(nome || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(parte => parte.charAt(0))
    .join('')
    .toLocaleUpperCase('pt-BR');
}

export function saudacao() {
  const hora = new Date().getHours();
  if (hora < 12) return 'Bom dia';
  if (hora < 18) return 'Boa tarde';
  return 'Boa noite';
}

export function layout(titulo, sessao, conteudo) {
  const baseAdmin = [
    ['/app/pages/painel.html', 'Painel'],
    ['/app/pages/pacotes.html', 'Pacotes'],
    ['/app/pages/pesquisa.html', 'Pesquisar'],
    ['/app/pages/acertadores.html', 'Acertadores'],
    ['/app/pages/importar.html', 'Importar'],
    ['/app/pages/retorno-sam.html', 'Retorno do SAM']
  ];
  const itens = sessao.perfil === 'dev'
    ? [...baseAdmin, ['/app/pages/usuarios.html', 'Usuários']]
    : sessao.perfil === 'administrador'
      ? baseAdmin
      : [['/app/pages/meus-pacotes.html', 'Meus pacotes']];

  const links = itens.map(([href, nome]) => `<a href="${href}">${nome}</a>`).join('');
  const seloPerfil = sessao.perfil === 'dev'
    ? '<span class="perfil perfil-dev">DEV</span>'
    : sessao.perfil === 'administrador'
      ? '<span class="perfil perfil-admin">Administrador</span>'
      : '<span class="perfil perfil-acertador">Acertador</span>';

  document.title = `${titulo} — Caixa Log`;
  document.body.innerHTML = `
    <div class="app">
      <aside class="lateral">
        <a class="logo" href="/app/"><span>Caixa</span> Log</a>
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
            <button class="botao-sair" id="sair">Sair</button>
          </div>
        </header>
        <main class="container">${conteudo}</main>
      </div>
    </div>
    <button class="botao-topo" id="botao-topo" aria-label="Voltar ao topo">↑</button>`;

  document.getElementById('sair').addEventListener('click', async () => {
    if (!window.confirm('Deseja sair do sistema?')) return;
    try {
      await fetch('/api/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-csrf-token': window.CSRF || '' },
        body: new URLSearchParams({ csrf: window.CSRF || '' })
      });
    } catch (erro) { /* encerra localmente de qualquer forma */ }
    window.location.href = '/app/';
  });

  const campoMenu = document.getElementById('busca-menu');
  campoMenu.addEventListener('input', () => {
    const termo = campoMenu.value.trim().toLocaleLowerCase('pt-BR');
    document.querySelectorAll('.menu-lateral a').forEach(link => {
      link.hidden = !link.textContent.toLocaleLowerCase('pt-BR').includes(termo);
    });
  });
}

export function paginaErro(titulo, texto, destino) {
  document.title = `${titulo} — Caixa Log`;
  document.body.innerHTML = `
    <main class="area-login">
      <section class="cartao central">
        <h1>${esc(titulo)}</h1>
        ${mensagem('erro', texto)}
        <a class="botao secundario" href="${destino || '/app/'}">Voltar</a>
      </section>
    </main>`;
}

export function confirmar(texto) {
  return window.confirm(texto);
}

export function irPara(caminho) {
  window.location.href = caminho;
}

// Scroll reveal, botão voltar ao topo e feedback dehover já vêm do CSS.
export function aplicarEfeitos() {
  const elementos = document.querySelectorAll('.cartao, .cartao-contador, .resultado-topo, .info-item, table');
  if ('IntersectionObserver' in window) {
    elementos.forEach(elemento => elemento.classList.add('reveal'));
    const observador = new IntersectionObserver(entradas => {
      entradas.forEach(entrada => {
        if (entrada.isIntersecting) {
          entrada.target.classList.add('visivel');
          observador.unobserve(entrada.target);
        }
      });
    }, { threshold: 0.08 });
    elementos.forEach(elemento => observador.observe(elemento));
  } else {
    elementos.forEach(elemento => elemento.classList.add('visivel'));
  }

  const botao = document.getElementById('botao-topo');
  if (botao) {
    const atualizar = () => botao.classList.toggle('visivel', window.scrollY > 150);
    window.addEventListener('scroll', atualizar, { passive: true });
    atualizar();
    botao.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }
}
