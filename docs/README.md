# Caixa Log — sistema web interno

O site se chama **Caixa Log** e atende o setor de Acerto de CD da Tambasa Atacadista.

**Link único do sistema:** `http://localhost:3000/app/`

## Preparação para nuvem (em andamento)

A branch `vercel-neon` contém a preparação para hospedar tudo na Vercel:

- `api/index.js` — ponto de entrada das Vercel Functions;
- `vercel.json` — regras para servir o frontend estático e rotear `/api/*`;
- `src/armazenamento.js` — salva CSVs no disco local ou no Vercel Blob;
- `migrations/001_schema.sql` — schema PostgreSQL equivalente ao SQLite;
- `scripts/migrar-para-neon.js` — migração somente mediante autorização explícita;
- `.env.example` — modelo das variáveis `DATABASE_URL`, `DIRECT_URL` e `BLOB_READ_WRITE_TOKEN`.

**Nada disso está concluído ainda:** faltam a camada PostgreSQL ativa, testes reais de conexão com o Neon e deploy na Vercel. O SQLite original continua intacto.

### Armazenamento escolhido

Comparado Cloudflare R2 e Vercel Blob. Escolhemos **Vercel Blob**:

- free tier: 1 GB de armazenamento, 10 GB de transferência, 2.000 operações de escrita/mês;
- os 17 CSVs atuais somam 34 MB;
- menos complexidade, pois tudo fica dentro da Vercel;
- Cloudflare R2 tem 10 GB grátis, mas exige cartão cadastrado e configuração S3.

Uploads grandes devem ir direto do navegador para o Blob, pois a Vercel limita o corpo da requisição a 4,5 MB no plano gratuito.

A interface é HTML5, CSS3 e JavaScript puro e consome a API em `/api`. A interface antiga em `/` foi descontinuada: `http://localhost:3000/` redireciona para o link único. O backend Node.js continua necessário para login, banco, regras e importação de arquivos.

## Como rodar

1. Abra o Prompt de Comando ou o PowerShell dentro da pasta do projeto.
2. Crie os usuários iniciais:

```
node src/seed.js
```

3. Inicie o sistema:

```
npm start
```

4. Abra no navegador:

```
http://localhost:3000/app/
```

Não é preciso instalar nada: o projeto usa apenas o que já vem com o Node.js.

## Usuários iniciais

O `seed` cria:

| Login | Perfil |
|---|---|
| `alessandro` | Administrador |
| `mateus.dev@caixalog.com` | DEV (cria e apaga usuários) |

As senhas são geradas automaticamente e salvas em:

```
storage/credenciais-iniciais.txt
```

Esse arquivo **não é acessível pelo navegador**. Copie as senhas, faça o primeiro login, troque as senhas e **apague o arquivo**.

## Nome e aparência

O nome exibido em telas, títulos, menu e rodapé é **Caixa Log**. O visual usa menu fixo, botão **voltar ao topo**, revelação dos cartões ao rolar a página e realce no hover de cartões, botões, linhas e links.

## Perfis

- **DEV**: acesso total e **é o único perfil que cria/apaga usuários, edita pacotes e designa ou troca responsáveis**.
- **Administrador**: consulta pacotes, pesquisa, importação, acertadores e o resumo de cada um. Não edita pacotes, não designa responsáveis e não gerencia usuários.
- **Acertador**: vê somente os pacotes designados a ele.

Ao apagar um usuário, os vínculos dele são transferidos para o usuário técnico interno, para não perder histórico, observações nem atribuições.

## Regras da planilha (CSV)

- As relações vêm da coluna **NumPed** (a antiga `NumPedLib` não é mais usada).
- A coluna **Valor** é salva como valor em reais do pacote.
- Se **Acert Ini** tiver qualquer conteúdo, o pacote vai automaticamente para **Aguardando fechamento no caixa**.
- Se **Fecham caixa** tiver qualquer conteúdo, o pacote é fechado e vai para a seção **Fechados no caixa**. Um pacote fechado nunca volta.
- **NumPed = 0** é apagado automaticamente. Rotas sem "CD" **não são importadas** e os pacotes antigos sem "CD" foram removidos do banco.
- **Abertos no Acerto** conta somente pacotes que já foram designados a um acertador.

## Interface em HTML/CSS/JavaScript puro

A versão migrada fica em `web/`:

```
web/index.html            login
web/pages/*.html          páginas do sistema
web/assets/css/style.css  tema escuro
web/assets/js/api.js      comunicação com /api
web/assets/js/ui.js       layout, mensagens e helpers
web/assets/js/app.js      lógica de cada página
```

Acesso: `http://localhost:3000/app/`.

Ela usa `fetch` com credenciais para a API em `/api`. O servidor continua responsável por autenticação, sessão, CSRF, banco de dados, regras de negócio, importação CSV e retenção dos arquivos. As rotas antigas permanecem funcionando.

## O que já funciona

- Tela de login com usuário e senha.
- Senhas salvas como código irreversível (nunca em texto puro).
- Sessão com validade de 8 horas.
- Proteção contra envio de formulário por outro site (CSRF).
- Perfil **administrador**: painel com contadores e tela de usuários (criar, ativar, desativar).
- Perfil **acertador**: tela "Meus pacotes", sem acesso às áreas administrativas.
- Um acertador que digite `/admin/usuarios` recebe **403 — Acesso negado**.
- Ninguém pode desativar a própria conta.
- O sistema obriga a trocar a senha no primeiro acesso.
- Histórico registra criação de usuário, troca de senha e mudança de situação.
- Cadastro rápido: o administrador digita só o número do pacote. Se o número já estiver na base, o pacote é aberto; se não estiver, ele preenche somente o CD.
- Designação de acertador e troca de responsável, sem apagar a atribuição anterior. A tela de designação mostra **todos os dados do pacote**; observação e histórico ficam somente na tela de Pesquisa, com um atalho para ela.
- O pacote designado aparece na hora na tela "Meus pacotes" do acertador.
- Lista de pacotes com filtros: todos, abertos, aguardando, fechados e sem responsável.
- Pesquisa por número do pacote, CD ou responsável, mostrando todas as informações. O histórico completo fica escondido e aparece somente ao clicar em **"Ver histórico completo"**.
- Histórico de cada pacote na tela de Pesquisa.
- Aba "Por que não foi passado?" para o acertador registrar e atualizar a observação.
- Botão "Passado para o caixa": sem observação passa direto; com observação pergunta se a pendência foi resolvida e barra se a resposta for "não".
- Observação marcada como resolvida, com data e quem confirmou.
- Devolução para Aberto somente pelo administrador e com motivo; a observação volta a ficar editável.
- Fechamento manual pelo administrador. Pacote fechado não volta: a trava também existe no banco.
- Exclusão **permanente** de pacote pelo **DEV**, sem campo de motivo: aparece apenas uma confirmação perguntando se tem certeza. O pacote, os dados ligados a ele e o histórico daquele pacote são apagados. Não existe restauração; fica apenas um registro global da exclusão para auditoria.
- Importação de arquivos **CSV** exportados pelo sistema. Por enquanto, somente CSV; Excel pode ser acrescentado depois.
- Da planilha, usamos **Pac**, **Rota** (nome do CD), **NumPed** (relações), **Valor**, **Acert Ini** e **Fecham caixa**. As colunas completas são salvas em cópia bruta para uso futuro.
- Pacote repetido é **atualizado** (CD e relações), preservando responsável, observação, estado, histórico e retorno do SAM.
- **NumPed = 0** é apagado permanentemente. Rotas sem "CD" **não são importadas**; os pacotes antigos sem "CD" foram removidos do banco.
- **Acert Ini** preenchido passa o pacote para **Aguardando fechamento no caixa**; **Fecham caixa** preenchido fecha o pacote na seção **Fechados no caixa**.
- Pacotes **sem responsável ficam fora da listagem normal** e não têm mais aba de filtro, mas continuam na contagem **Sem responsável** do painel e aparecem na **Pesquisa**. Ao receber um acertador, passam a aparecer na listagem.
- **Abertos no Acerto** só conta pacotes designados a um acertador.
- Tela de **Acertadores** com nomes clicáveis e resumo de cada um: total de pacotes, total de relações e valor total. Inclui pacotes fechados. Não há símbolo de atenção por observação.
- **Cada planilha importada substitui integralmente a base operacional anterior**, em uma única transação: pacotes que não aparecem na nova planilha são apagados permanentemente junto com histórico, atribuições, observações, ocorrências e retorno do SAM. Importações, linhas brutas, erros e todo o histórico anterior (inclusive registros globais) também são removidos, permanecendo somente os dados da planilha atual. Usuários, senhas, permissões e sessões são preservados. Não há mais exclusão automática após 5 meses: a permanência é determinada pela planilha mais recente. Se ocorrer qualquer erro, a transação é desfeita e a base anterior permanece intacta.
- Aba **Retorno do SAM**, disponível para **administrador e DEV** (acertador bloqueado com 403 no servidor): permite pesquisar um pacote da base atual e registrar ou corrigir a data (`DD/MM/YYYY`) e o horário (`HH:MM`) em que ele retornou do SAM, sem duplicidade e sem alterar estado, fechamento ou atribuições. O registro acompanha o pacote nas próximas importações e é apagado junto com ele se o pacote sair da planilha.
- Busca instantânea nas listas, consulta do número enquanto digita e mostrar/ocultar senha.

## Visual

O layout foi refeito com mais cor, mantendo a simplicidade:

- tema escuro, com **menu lateral** e barra superior com usuário, perfil e avatar;
- cartões com faixa de cor por área: azul (pacotes e pesquisa), amarelo (observação e importação), verde (fechamento), roxo (usuários), vermelho (erros);
- tela de **Pesquisar** Mostra todos os pacotes e, para cada um, CD, relações, responsável, datas, importação, observação e histórico;
- botões coloridos por ação: azul (principal), verde (concluir), amarelo (devolver), roxo (usuários);
- tabelas com cabeçalho claro, linhas alternadas e destaque ao passar o mouse;
- selos de situação com cores diferentes para aberto, aguardando, fechado, ativo e inativo.

## Banco de dados

O arquivo fica em `storage/aplicacao.db`. Ele já contém todas as tabelas aprovadas na Etapa 4, mesmo as que ainda não estão em uso.

Regras gravadas no próprio banco:

- número de pacote e login são únicos;
- um pacote fechado não pode voltar a outro estado;
- só uma atribuição ativa por pacote;
- só uma observação em aberto por pacote;
- quando o pacote é excluído, seus registros ligados (atribuições, observações e histórico do pacote) são apagados junto, restando o registro global da exclusão.

## Segurança

- Todo o conteúdo é validado no servidor.
- Cabeçalhos de segurança em todas as respostas.
- Somente o arquivo local `src/static/app.js` roda nas páginas; nada de código externo.
- Nenhuma senha aparece no código-fonte.

Quando o sistema for colocar em produção, defina a variável `HTTPS=1` para que os cookies sejam enviados somente por conexão segura. Exemplo no PowerShell:

```
$env:HTTPS = "1"
npm start
```

## Próximas partes

- importação de arquivos Excel (`.xlsx`), quando houver exemplo real;
- ocorrências do Transflow;
- integração autorizada com NetTerm;
- hospedagem real e política de backup/backup com a TI;
- ajustes visuais conforme o retorno do setor.
