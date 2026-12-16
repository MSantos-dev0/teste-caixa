// Fallback visual: evita tela branca se os módulos da aplicação não carregarem.
// Não interfere na lógica de login, banco ou APIs — atua apenas enquanto o
// conteúdo de carregamento ainda estiver na página.
(function () {
  function mostrarErro() {
    const bloco = document.getElementById('carregando');
    if (!bloco) return; // A interface real já substituiu o fallback.

    document.title = 'Erro ao carregar — Caixa Log';
    bloco.innerHTML = `
      <section class="cartao central">
        <h1>Caixa Log</h1>
        <p class="aviso aviso-erro">Não foi possível carregar o sistema. Verifique sua conexão e tente novamente em instantes.</p>
        <button type="button" class="botao primario" id="tentar-novamente">Tentar novamente</button>
      </section>`;

    const botao = document.getElementById('tentar-novamente');
    if (botao) botao.addEventListener('click', function () { window.location.reload(); });
  }

  // Captura falhas no carregamento dos módulos e erros não tratados.
  window.addEventListener('error', mostrarErro, true);
  window.addEventListener('unhandledrejection', mostrarErro);
})();
