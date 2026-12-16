# PROGRESSO.md — Memória do desenvolvimento

Este arquivo acompanha o estado do projeto. A fonte da verdade é o **código**. As instruções permanentes estão em `AGENTS.md`.

## Estado atual

- **Etapa:** arquitetura de nuvem na branch **`vercel-neon`** (Vercel Functions + Neon PostgreSQL + Vercel Blob). O nome do site é **Caixa Log**. A aplicação local com SQLite continua funcionando normalmente.
- **Situação do Git:** branch `vercel-neon`, último commit `9864f42`; alterações da Etapa 2 ainda não commitadas. Tag `antes-migracao-web-pura` marca o estado anterior. **Sem push.**
- **Banco na nuvem:** não migrado. `DATABASE_URL` e `BLOB_READ_WRITE_TOKEN` configurados no painel da Vercel; não disponíveis neste computador. Nenhum segredo foi colado no chat.
- **Servidor:** inicia com `npm start` em `http://localhost:3000`. O servidor pode parar de forma inesperada no Windows; confirmar com uma requisição antes de continuar.
- **Banco local (snapshot recente):** 1.867 pacotes (1.865 abertos, 1 aguardando, 1 fechado), 18 usuários, 14 importações e 14.317 registros no histórico. Os números mudam com o uso.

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
- Importação de CSV com as colunas `Pac`, `Rota`, `NumPed`, `Valor`, `Acert Ini` e `Fecham caixa`, cópia bruta integral salva e limpeza automática após 5 meses.
- Tema escuro com menu lateral e interface responsiva.
- Página estática no GitHub Pages com a apresentação do projeto.
- Frontend em HTML/CSS/JavaScript puro em `/app/`, usando a API em `/api`.
- Nome **Caixa Log**, menu fixo, botão voltar ao topo, scroll reveal e realce no hover.
- Planilha usa **NumPed** para relações, **Valor** para valor do pacote, **Acert Ini** para passar ao caixa e **Fecham caixa** para fechar.
- Seção **Fechados no caixa** e contagem de **Abertos no Acerto** apenas com responsável designado.
- Tela de **Acertadores** com contagem por pessoa e símbolo ⚠ quando há observação.
- Perfil **DEV**: acesso total e exclusividade para criar/editar pacotes, designar responsáveis e gerenciar usuários; administrador apenas consulta e importa.
- Importação traz somente pacotes com "CD" na Rota; 10.027 pacotes antigos sem CD foram removidos do banco após backup.
- Pacotes sem responsável fora da listagem normal, mas presentes na contagem e na pesquisa.
- Tela por acertador com todos os pacotes (inclusive fechados) e totais de pacotes, relações e valor.
- Símbolo de atenção por observação removido; observações e histórico intactos.
- Camada de banco com dois modos: SQLite local e PostgreSQL na Vercel, escolhidos por `DATABASE_URL`. Falta variável na nuvem gera erro claro, sem cair para SQLite.
- Consultas adaptadas para `async/await`; transações usam um único cliente PostgreSQL do início ao fim e liberam a conexão.
- Upload de CSV na nuvem vai direto do navegador para o Vercel Blob (evita o limite de 4,5 MB da Vercel); leitura de blob privado é autenticada.
- Testes locais com SQLite (4 scripts temporários) passaram após a adaptação; teste do adaptador PostgreSQL com banco falso também passou.

### Parcialmente implementado

- Importação aceita somente **CSV**; Excel (`.xlsx`) ainda não.
- Tabela `ocorrencias` existe, mas o processamento de ocorrências do Transflow não foi implementado.
- Integração com NetTerm: nenhuma. Não há API nem consulta automática.
- Não existe suíte de testes versionada no repositório; testes até agora foram scripts temporários fora dele.
- `docs/README.md` ainda começa com "primeiro corte" e tem uma seção "Próximas partes" desatualizada. `AGENTS.md` e `PROGRESSO.md` são a referência confiável.
- Conexão real com Neon e execução na Vercel ainda não foram testadas; dependem das variáveis configuradas no painel e/ou deploy de preview autorizado.
- Limpeza de importações antigas na nuvem acontece após cada importação; não há rotina automática separada na Vercel.

### Ainda não desenvolvido / pendente

- Importação de arquivos Excel quando o usuário enviar um exemplo real.
- Ocorrências do Transflow completas.
- Integração autorizada com NetTerm (somente se a TI permitir; nunca consultas em massa).
- Política de backup, retenção e LGPD a ser validada com a TI, incluindo a confirmação de que o store do Blob é privado.
- Testes com usuários reais do setor.

## Últimas alterações

| Commit | Alteração |
|---|---|
| ver `git log` | Migração para HTML/CSS/JS puro, nome Caixa Log, novas colunas da planilha, perfil DEV, apagamento de usuários, tela de Acertadores e efeitos visuais. |
| ver `git log` | Limpeza dos pacotes sem CD, ocultação dos sem responsável na listagem, tela por acertador com totais, remoção do ⚠ e permissões de edição/designação exclusivas do DEV. |
| `9864f42` | Etapa 1 da nuvem: branch `vercel-neon`, dependências `pg` e `@vercel/blob@2.4.0`, handler da Vercel, `vercel.json`, `.env.example`, abstração de armazenamento de CSVs, schema PostgreSQL e script de migração protegido. |
| em andamento | Etapa 2: adaptador PostgreSQL em `src/db.js`, SQLite isolado em `src/db-sqlite.js`, consultas `async/await`, transações com `db.transacao`, upload direto para o Blob e testes locais. |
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
- Corrigido loop de redirecionamento do perfil DEV entre `painel.html` e `meus-pacotes.html`, que deixava a tela em branco após o login.
- Contador **Fechados** passou a incluir todos os pacotes com estado `fechado`, inclusive os fechados pela planilha (antes só contava fechamentos manuais).
- Confirmado que o filtro **Sem responsável** traz 3.359 pacotes; a tela foi validada no navegador.
- Site passou a ter **um único link**: `/app/`. A raiz e `/login` redirecionam para ele.
- Aba de filtro **Sem responsável** removida da tela de Pacotes; pacotes continuam no banco, na contagem do painel e na Pesquisa.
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

1. Testar a conexão real com o Neon e a execução na Vercel (preview), sem migrar dados.
2. Confirmar no painel da Vercel que `DATABASE_URL` é a string poolada (`-pooler`) e que o store do Blob é privado; não pedir para colar segredos no chat.
3. Migrar os dados somente após autorização explícita, com `EXECUTAR_MIGRACAO=1` e `DIRECT_URL`.
4. Confirmar se a planilha Excel (`.xlsx`) será enviada e, se sim, adicionar esse formato mantendo as regras de `Pac`, `Rota`, `NumPed`, `Valor`, `Acert Ini` e `Fecham caixa`.
5. Definir com a TI hospedagem, HTTPS, backup e retenção antes de pensar em produção.
6. Criar uma suíte de testes versionada, pelo menos para login/permissões, importação e regras de pacote.
7. Realizar testes com acertadores reais do setor e ajustar textos/fluxos conforme o retorno.
8. Revisar se o usuário técnico interno deve continuar oculto ou virar um perfil visível apenas para auditoria.

## Decisões técnicas

| Decisão | Motivo |
|---|---|
| Node.js puro + SQLite nativo | PHP/Composer não estavam disponíveis; assim não há instalação de dependências. |
| Monólito com rotas em `server.js` | Simples de manter e adequado ao porte do sistema. |
| Permissões por perfil, não por usuário | DEV tem acesso total; administrador tem os demais recursos; acertador vê só seus pacotes. |
| Exclusão permanente | Pedido explícito do usuário; substituiu a exclusão lógica anterior. |
| Registro global da exclusão no histórico | Mantém auditoria mesmo depois de apagar o pacote e seu histórico. |
| Retenção de 5 meses para arquivo e linhas brutas | Pedido do usuário; os pacotes permanecem no sistema. |
| "CD" como palavra na Rota | Regra encontrada nos dados reais do CSV de exemplo. |
| Histórico só após clique | Evita poluir as telas de pesquisa e do acertador. |
| GitHub como histórico permanente | Usuário solicitou; push somente mediante autorização. |
| `storage/` fora do Git | Contém banco e senhas locais; nunca deve ser publicado. |
| Somente DEV cria/apaga usuários | Pedido do usuário; perfis comuns não gerenciam contas. |
| Usuário técnico interno ao apagar contas | Preserva atribuições, observações, importações e histórico sem apagar dados reais. |
| Frontend estático + API Node | Permite HTML/CSS/JS puro no navegador sem perder login, banco, CSRF, upload e regras. |
| Relações em `NumPed` e valor em `Valor` | Novo layout da planilha informado pelo usuário. |
| `Acert Ini` e `Fecham caixa` movem o pacote automaticamente | Novo fluxo solicitado; pacote fechado nunca volta. |
| Nome Caixa Log e efeitos visuais | Identidade nova pedida pelo usuário; mantido o tema escuro anterior. |
| SQLite local + PostgreSQL na Vercel | Mesmo código de regras nos dois ambientes; `DATABASE_URL` escolhe o modo, sem fallback silencioso na nuvem. |
| `db.transacao(fn)` para agrupar escritas | Garante que `BEGIN`, consultas e `COMMIT`/`ROLLBACK` usem o mesmo cliente PostgreSQL e liberem a conexão. |
| Upload direto navegador → Vercel Blob | Arquivos grandes não passam pelo limite de 4,5 MB da Vercel Function; token de cliente com validade curta e tipo/size limitados. |
| `@vercel/blob` fixado em `2.4.0` | Versão sem vulnerabilidades no `npm audit`; evita atualização automática que as reintroduza. |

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
