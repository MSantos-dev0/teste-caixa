// Pequeno reforco de usabilidade._sem bibliotecas externas.
// Tudo aqui e opcional: se o JavaScript falhar, os formularios continuam funcionando.
(function () {
  'use strict';

  function mostrarSenha() {
    document.querySelectorAll('[data-senha-toggle]').forEach(botao => {
      botao.addEventListener('click', () => {
        const campo = document.getElementById(botao.getAttribute('data-senha-toggle'));
        if (!campo) return;
        const estavaVisivel = campo.type === 'text';
        campo.type = estavaVisivel ? 'password' : 'text';
        botao.textContent = estavaVisivel ? 'Mostrar senha' : 'Ocultar senha';
        botao.setAttribute('aria-pressed', String(!estavaVisivel));
      });
    });
  }

  function filtrarTabelas() {
    document.querySelectorAll('input[data-filtro-tabela]').forEach(input => {
      const tabelas = input.getAttribute('data-filtro-tabela')
        .split(/\s+/)
        .map(id => document.getElementById(id))
        .filter(Boolean);
      if (tabelas.length === 0) return;
      input.addEventListener('input', () => {
        const termo = input.value.trim().toLocaleLowerCase('pt-BR');
        tabelas.forEach(tabela => {
          tabela.querySelectorAll('tbody tr').forEach(linha => {
            if (linha.querySelector('td[colspan]')) return;
            linha.hidden = !linha.textContent.toLocaleLowerCase('pt-BR').includes(termo);
          });
        });
      });
    });
  }

  function confirmacoes() {
    document.querySelectorAll('[data-confirmar]').forEach(formulario => {
      formulario.addEventListener('submit', evento => {
        if (!window.confirm(formulario.getAttribute('data-confirmar'))) {
          evento.preventDefault();
        }
      });
    });
  }

  function buscaPacote() {
    const campo = document.getElementById('numero');
    const status = document.getElementById('status-busca');
    if (!campo || !status) return;

    let temporizador = null;
    let sequencia = 0;

    campo.addEventListener('input', () => {
      window.clearTimeout(temporizador);
      const numero = campo.value.trim();
      const atual = ++sequencia;

      if (!numero) {
        status.textContent = '';
        status.className = 'status-busca';
        return;
      }

      status.textContent = 'Procurando...';
      status.className = 'status-busca procurando';

      temporizador = window.setTimeout(async () => {
        try {
          const resposta = await fetch('/admin/pacotes/consultar?numero=' + encodeURIComponent(numero), {
            headers: { Accept: 'application/json' }
          });
          if (!resposta.ok) throw new Error('consulta falhou');
          const dados = await resposta.json();
          if (atual !== sequencia) return;

          if (dados.encontrado) {
            status.textContent = 'Pacote encontrado. CD: ' + dados.cd + '. Clique em Buscar para abrir.';
            status.className = 'status-busca encontrado';
          } else {
            status.textContent = 'Não encontrado. Você poderá preencher o CD manualmente.';
            status.className = 'status-busca nao-encontrado';
          }
        } catch (erro) {
          if (atual === sequencia) {
            status.textContent = '';
            status.className = 'status-busca';
          }
        }
      }, 250);
    });
  }

  function filtrarMenu() {
    const campo = document.querySelector('[data-filtro-menu]');
    if (!campo) return;
    const links = document.querySelectorAll('.menu-lateral a');
    campo.addEventListener('input', () => {
      const termo = campo.value.trim().toLocaleLowerCase('pt-BR');
      links.forEach(link => {
        link.hidden = !link.textContent.toLocaleLowerCase('pt-BR').includes(termo);
      });
    });
  }

  function contadorObservacao() {
    const campo = document.getElementById('texto-observacao');
    const contador = document.getElementById('contador-observacao');
    if (!campo || !contador) return;
    const atualizar = () => { contador.textContent = campo.value.length + ' caracteres'; };
    campo.addEventListener('input', atualizar);
    atualizar();
  }

  function passarCaixa() {
    const botoes = document.querySelectorAll('[data-passar]');
    const modal = document.getElementById('modal-passar');
    if (!modal || botoes.length === 0) return;

    const formulario = document.getElementById('form-passar');
    const confirmacao = document.getElementById('confirmacao-passar');

    botoes.forEach(botao => {
      botao.addEventListener('click', evento => {
        if (botao.getAttribute('data-passar') === 'com-observacao') {
          evento.preventDefault();
          modal.hidden = false;
        } else if (!window.confirm('Confirmar que o pacote foi passado para o caixa?')) {
          evento.preventDefault();
        }
      });
    });

    modal.querySelectorAll('[data-modal-fechar]').forEach(botao => {
      botao.addEventListener('click', () => { modal.hidden = true; });
    });

    modal.querySelectorAll('[data-modal-sim]').forEach(botao => {
      botao.addEventListener('click', () => {
        confirmacao.value = 'sim';
        formulario.submit();
      });
    });
  }

  function revelarAoRolar() {
    const elementos = document.querySelectorAll('.cartao, .cartao-contador, .resultado-topo, .info-item, table');
    if (!('IntersectionObserver' in window)) {
      elementos.forEach(elemento => elemento.classList.add('visivel'));
      return;
    }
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
  }

  function botaoVoltarTopo() {
    const botao = document.getElementById('botao-topo');
    if (!botao) return;
    const atualizar = () => botao.classList.toggle('visivel', window.scrollY > 150);
    window.addEventListener('scroll', atualizar, { passive: true });
    atualizar();
    botao.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }

  document.addEventListener('DOMContentLoaded', () => {
    mostrarSenha();
    filtrarTabelas();
    confirmacoes();
    filtrarMenu();
    buscaPacote();
    contadorObservacao();
    passarCaixa();
    revelarAoRolar();
    botaoVoltarTopo();
  });
})();
