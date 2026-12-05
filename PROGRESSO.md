# PROGRESSO.md — Memória do desenvolvimento

Este arquivo acompanha o estado do projeto. A fonte da verdade é o **código**. As instruções permanentes estão em `AGENTS.md`.

## Estado atual

- **Etapa:** desenvolvimento do MVP concluído; projeto em fase de manutenção e melhorias pontuais.
- **Situação do Git:** branch `main` sincronizada com `origin/main` até o commit `fd91147`.
- **Servidor:** inicia com `npm start` em `http://localhost:3000`. O servidor pode parar de forma inesperada no Windows; confirmar com uma requisição antes de continuar.
- **Banco local (snapshot recente):** 35 pacotes, 14 usuários (4 ativos), 8 importações, 1.041 linhas brutas e 276 registros de histórico. Os números mudam com o uso.

### Já está funcionando

- Login, dois perfis, senhas com hash, sessão de 8 horas, CSRF e troca de senha no primeiro acesso.
- Todos os administradores com as mesmas permissões. Acertador vê somente seus pacotes.
- Painel com contadores: **Abertos do Acerto**, **Aguardando fechamento no caixa**, Fechados e Sem responsável.
- Cadastro rápido por número do pacote, com preenchimento manual do CD quando não encontrado.
- Lista de pacotes com filtros e busca instantânea.
- Pesquisa por número, CD ou responsável, com todas as informações e histórico escondido até o clique em **"Ver histórico completo"**.
- Designação e troca de acertador; a tela de designação mostra todos os dados do pacote e não mostra observação/histórico.
- Acertador registra a observação do porquê o pacote não foi passado, inclusive a primeira.
- Botão "Passado para o caixa" com pergunta de resolução quando há observação; bloqueia se a resposta for "não".
- Devolução para Aberto com motivo e fechamento manual pelo administrador.
- Exclusão permanente, sem campo de motivo, apenas confirmação.
- Importação de CSV com as colunas `Pac`, `Rota` e `NumPedLib`, cópia bruta integral salva e limpeza automática após 5 meses.
- Tema escuro com menu lateral e interface responsiva.
- Página estática no GitHub Pages com a apresentação do projeto.

### Parcialmente implementado

- Importação aceita somente **CSV**; Excel (`.xlsx`) ainda não.
- Tabela `ocorrencias` existe, mas o processamento de ocorrências do Transflow não foi implementado.
- Integração com NetTerm: nenhuma. Não há API nem consulta automática.
- Não existe suíte de testes versionada no repositório; testes até agora foram scripts temporários fora dele.
- `docs/README.md` ainda começa com "primeiro corte" e tem uma seção "Próximas partes" desatualizada. `AGENTS.md` e `PROGRESSO.md` são a referência confiável.

### Ainda não desenvolvido / pendente

- Importação de arquivos Excel quando o usuário enviar um exemplo real.
- Ocorrências do Transflow completas.
- Integração autorizada com NetTerm (somente se a TI permitir; nunca consultas em massa).
- Definição de hospedagem real para rodar o sistema fora da máquina local (servidor interno ou hospedagem autorizada).
- Política de backup, retenção e LGPD a ser validada com a TI.
- Testes com usuários reais do setor.

## Últimas alterações

| Commit | Alteração |
|---|---|
| `fd91147` | Corrigiu a primeira observação do acertador, removeu o campo de motivo da exclusão e escondeu o histórico até o clique. |
| `de9bca3` | Tornou a exclusão permanente, inclusive para exclusões automáticas da importação. |
| `0c80744` | Moveu observação e histórico para a tela de Pesquisa e ampliou os dados na tela de designação. |
| `a30ac5b` | Reformulou o visual para tema escuro com menu lateral e criou a tela de Pesquisar. |
| `a0cd12b` | Adicionou importação de CSV, retenção de 5 meses e regras automáticas. |
| `10508ab` | Adicionou exclusão lógica (depois substituída por exclusão permanente). |
| `5b674ef` | Criou a página estática do GitHub Pages. |
| `41acc60` | Primeira versão funcional: login, perfis e bloqueio no servidor. |

### Correções recentes importantes

- O acertador não conseguia salvar a **primeira** observação porque o formulário só aparecia quando já existia uma. Corrigido.
- A exclusão antes era lógica e permitia restauração. Agora é permanente e apaga também os registros ligados ao pacote.
- O histórico antes aparecia junto com os resultados. Agora aparece somente ao clicar em "Ver histórico completo".
- Textos do painel ajustados para "Abertos do Acerto" e "Aguardando fechamento no caixa".
- As 174 exclusões lógicas antigas do arquivo de exemplo foram convertidas em exclusões permanentes.

## Problemas encontrados e soluções

| Problema | Solução adotada |
|---|---|
| PHP e Composer não instalados no computador | Mudança para Node.js puro com SQLite nativo (`node:sqlite`), sem dependências externas. |
| GitHub Pages retornava 404 | Criação de `index.html` na raiz. Pages continua estático, sem login nem banco. |
| CSV com 118 colunas e separador `;` | Leitor CSV próprio em `src/importacao.js`, com aspas e delimitador detectado. |
| Como identificar rotas que são CD | Rota é CD quando contém "CD" como palavra. `PRACA`, `CONDE`, `FILIAL` etc. são descartadas. |
| Evitar apagar trabalho manual na importação | Pacotes com responsável, observação ou estado diferente de aberto não são apagados automaticamente; viram aviso na importação. |
| Servidor Node encerrando inesperadamente | Verificar com `Invoke-WebRequest http://localhost:3000/login` e reiniciar com `npm start`. Causa ainda não investigada a fundo. |
| Consultas SQLite com `LIKE` usando aspas duplas falhavam | Usar aspas simples nas consultas. |

## Próximas tarefas

1. Confirmar com o usuário se deseja manter apenas CSV ou adicionar `.xlsx` quando houver exemplo real.
2. Se autorizado, implementar importação de Excel preservando as regras atuais de `Pac`, `Rota` e `NumPedLib`.
3. Definir com a TI hospedagem, HTTPS, backup e retenção antes de pensar em produção.
4. Criar uma suíte de testes versionada, pelo menos para login/permissões, importação e regras de pacote.
5. Atualizar `docs/README.md` para remover o texto "primeiro corte" e a seção "Próximas partes" desatualizada.
6. Realizar testes com acertadores reais do setor e ajustar textos/fluxos conforme o retorno.

## Decisões técnicas

| Decisão | Motivo |
|---|---|
| Node.js puro + SQLite nativo | PHP/Composer não estavam disponíveis; assim não há instalação de dependências. |
| Monólito com rotas em `server.js` | Simples de manter e adequado ao porte do sistema. |
| Permissões por perfil, não por usuário | Todos os administradores devem ter exatamente as mesmas funções. |
| Exclusão permanente | Pedido explícito do usuário; substituiu a exclusão lógica anterior. |
| Registro global da exclusão no histórico | Mantém auditoria mesmo depois de apagar o pacote e seu histórico. |
| Retenção de 5 meses para arquivo e linhas brutas | Pedido do usuário; os pacotes permanecem no sistema. |
| "CD" como palavra na Rota | Regra encontrada nos dados reais do CSV de exemplo. |
| Histórico só após clique | Evita poluir as telas de pesquisa e do acertador. |
| GitHub como histórico permanente | Usuário solicitou; push somente mediante autorização. |
| `storage/` fora do Git | Contém banco e senhas locais; nunca deve ser publicado. |

## Continuidade entre sessões

Ao iniciar uma nova sessão, seguir esta ordem:

1. Ler `AGENTS.md`.
2. Ler `PROGRESSO.md`.
3. Listar arquivos e conferir `git status --short --branch`.
4. Rodar `git log --oneline -10`.
5. Comparar o código com este documento.
6. Resumir para o usuário: projeto, etapa, concluído, pendente e próxima tarefa.
7. Só então propor alterações.

## Observações sobre este documento

- Não registrar senhas, tokens, chaves ou conteúdo de `storage/`.
- Atualizar este arquivo sempre que uma etapa relevante for concluída.
- Não registrar conversas inteiras; manter apenas informações úteis para continuar o trabalho.
