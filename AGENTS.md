# AGENTS.md — Instruções permanentes do projeto

## 1. O que é este projeto

O site se chama **Caixa Log** e atende o setor **Acerto de CD** da **Tambasa Atacadista**. Ele centraliza o controle dos pacotes enviados aos Centros de Distribuição: cadastro pelo número do pacote, distribuição entre acertadores, registro do motivo de uma pendência, passagem para o caixa, devolução, fechamento e exclusão de pacotes.

O novo sistema é independente da planilha antiga de controle. O GitHub Pages serve apenas uma **página estática de apresentação**; o sistema funcional roda em um servidor Node.js.

## 2. Tecnologias e ferramentas

| Item | Uso |
|---|---|
| Node.js 24 | Execução do servidor e do código (sem frameworks externos) |
| `node:sqlite` | Banco de dados local (`storage/aplicacao.db`); usado somente quando não há `DATABASE_URL` |
| `node:http` | Servidor HTTP e rotas, escritos à mão em `server.js` |
| `node:crypto` | Hash de senha (scrypt) e tokens de sessão/CSRF |
| JavaScript CommonJS (`require`) | Padrão de módulos usado em todo o projeto |
| HTML5 + CSS3 + JavaScript puro | Duas interfaces: HTML gerado no servidor (`src/views.js`) e frontend estático em `web/`, que consome `/api` |
| Módulos JavaScript (`type="module"`) | Organização do frontend em `web/assets/js/` |
| `pg` | Conexão com Neon PostgreSQL quando `DATABASE_URL` existe |
| `@vercel/blob` (fixado em `2.4.0`) | Armazenamento de CSVs na nuvem; upload direto do navegador quando `BLOB_READ_WRITE_TOKEN` existe |
| Git + GitHub | Histórico e armazenamento do código |
| GitHub Pages | Página pública estática em `index.html` |

**Dependências externas apenas para a nuvem:** `pg` e `@vercel/blob@2.4.0`. Localmente o sistema roda com SQLite nativo; na Vercel essas duas bibliotecas são necessárias. Não adicionar outras dependências sem necessidade.

## 3. Estrutura de pastas e arquivos

```
.
├── AGENTS.md              # Instruções permanentes (este arquivo)
├── PROGRESSO.md           # Memória do desenvolvimento
├── .gitignore             # Ignora storage/, node_modules/, .env e logs
├── package.json           # Scripts: start, seed e migrate:neon (protegido)
├── index.html             # Página estática do GitHub Pages
├── server.js              # Rotas e autorização; exporta handler para Vercel
├── api/
│   └── index.js           # Ponto de entrada das Vercel Functions
├── migrations/
│   ├── 001_schema.sql     # Schema PostgreSQL equivalente ao SQLite
│   └── 002_retornos_sam.sql # Migration incremental (não executada em banco real)
├── scripts/
│   └── migrar-para-neon.js # Migração SQLite -> Neon (somente explícita)
├── vercel.json            # Rewrites e duração da função
├── .env.example           # Modelo das variáveis de ambiente
├── docs/
│   └── README.md          # Manual de uso (pode ter trechos antigos; AGENTS/PROGRESSO são a referência)
├── web/                   # Frontend em HTML/CSS/JS puro (interface nova)
│   ├── index.html         # Login
│   ├── pages/*.html       # Páginas do sistema
│   └── assets/
│       ├── css/style.css  # Mesmo tema escuro da interface original
│       └── js/            # api.js, ui.js e app.js (módulos)
├── src/
│   ├── db.js              # Escolhe SQLite local ou PostgreSQL; adaptador e db.transacao
│   ├── db-sqlite.js       # Código SQLite original (tabelas, índices e migrações simples)
│   ├── armazenamento.js   # Salva/le/apaga CSV no disco local ou no Vercel Blob
│   ├── seguranca.js       # Hash de senha, tokens, escape de HTML, comparação segura
│   ├── sessao.js          # Cookies, sessão e validação de CSRF
│   ├── views.js           # Todas as páginas HTML (funções que retornam strings)
│   ├── pacotes.js         # Consultas e regras de pacotes, atribuição e exclusão
│   ├── observacoes.js     # Regras de observação, passagem, devolução e fechamento
│   ├── importacao.js      # Leitura de CSV, regras automáticas e substituição completa da base
│   ├── sam.js             # Consulta e registro do retorno do SAM
│   ├── usuarios.js        # Apagamento de usuários preservando vínculos
│   ├── seed.js            # Cria contas iniciais e gera senhas locais
│   └── static/
│       ├── style.css      # Tema escuro, menu lateral, cartões e tabelas
│       └── app.js         # Melhorias leves: filtro de tabelas/menu, mostrar senha, modal
└── storage/               # NUNCA versionar
    ├── aplicacao.db       # Banco de dados
    ├── credenciais-iniciais.txt
    └── importacoes/       # Arquivos CSV enviados
```

## 4. Como executar localmente

No PowerShell, dentro da pasta do projeto:

```
node src/seed.js
npm start
```

Depois abrir:

- **`http://localhost:3000/app/` — link único do sistema.**
- `http://localhost:3000/` agora apenas redireciona para `/app/`; a interface antiga não deve ser usada.

- `seed.js` cria as contas iniciais e grava senhas geradas em `storage/credenciais-iniciais.txt`.
- O arquivo de credenciais **não é servido pelo navegador** e **não vai para o Git**.
- Trocar a senha no primeiro acesso é obrigatório.
- Em produção, definir `HTTPS=1` para cookies seguros.
- Para testar a nuvem, configurar `DATABASE_URL` (poolada, com `-pooler`) e `BLOB_READ_WRITE_TOKEN` no painel da Vercel. **Nunca** pedir para colar segredos no chat nem salvá-los em arquivos versionados.
- Sem `DATABASE_URL`, o sistema usa SQLite local. Na Vercel, a ausência de `DATABASE_URL` gera erro: nunca cair para SQLite de forma silenciosa.

## 5. Como testar

Não existe suíte de testes automatizada versionada. Os testes feitos até agora foram scripts temporários fora do projeto, usando `fetch` do Node para:

- login e troca de senha;
- criação, designação e pesquisa de pacotes;
- observação do acertador e botão "Passado para o caixa";
- devolução, fechamento e exclusão;
- importação de CSV com substituição completa da base e aba Retorno do SAM.

Ao alterar uma regra, refazer um teste equivalente antes de considerar a mudança concluída. Conferir também o visual no navegador quando a alteração mexer na interface.

## 6. Padrões de programação

- `server.js` é o único ponto de entrada. Rotas são verificadas no servidor.
- Toda decisão de permissão é feita no servidor, nunca escondendo apenas botões na tela.
- `views.js` concentra o HTML; funções recebem dados e devolvem strings.
- Usar *prepared statements* (`db.prepare(...).run/get/all`) para todo acesso ao banco, sempre com `await` (as consultas são assíncronas nos dois modos).
- Agrupar escritas relacionadas com `await db.transacao(fn)`; não usar `BEGIN`/`COMMIT`/`ROLLBACK` soltos nos módulos de regra. A transação usa um único cliente PostgreSQL e libera a conexão.
- Escapar texto vindo do navegador com `esc()` antes de colocar no HTML.
- Formulários POST usam token CSRF; sempre validar com `sessaoMod.validarCsrf`.
- Consultas com `LIKE` em SQLite devem usar aspas simples: `'315%'`.
- Preferir mudanças pequenas e localizadas. Não reescrever módulos sem necessidade.
- Explicar ao usuário, em linguagem simples, qualquer mudança importante antes de fazê-la.

## 7. Regras e cuidados

- **Nunca** colocar senhas, tokens ou chaves no código ou em documentos versionados.
- **Nunca** versionar `storage/`.
- Branch de nuvem: `vercel-neon`. **Não migrar dados, não apagar SQLite e não contratar planos pagos sem autorização.**
- A migração para Neon só roda com `EXECUTAR_MIGRACAO=1`; nunca executar por acidente e nunca em inicialização de função serverless.
- Na Vercel, ausência de `DATABASE_URL` gera erro claro; não tentar SQLite como fallback.
- Não expor senhas, tokens ou URLs completas em logs. O store do Blob deve ser privado; o upload direto usa `/api/blob-token` e `/api/importar-url` com CSRF.
- **Não fazer push sem autorização explícita** do usuário.
- Não executar operações destrutivas do Git (`reset --hard`, `clean -fd`, etc.) sem autorização.
- Não apagar arquivos ou funcionalidades que já funcionam sem pedir.
- Pacote **fechado não volta** para outro estado; a trava existe no banco.
- Exclusão de pacote é **permanente**: apaga pacote, atribuições, observações e histórico daquele pacote. Fica um registro global da exclusão.
- Na importação, relações vêm da coluna **NumPed**; a antiga `NumPedLib` não é usada.
- **NumPed = 0** é apagado permanentemente. Rotas sem "CD" **não são importadas**; pacotes antigos sem "CD" foram removidos do banco.
- Coluna **Valor** vira valor em reais do pacote (`valor_cents`).
- **Acert Ini** preenchido passa o pacote para "Aguardando fechamento no caixa"; **Fecham caixa** preenchido fecha o pacote na seção "Fechados no caixa". Nunca reabrir um pacote fechado.
- **Abertos no Acerto** conta somente pacotes com responsável ativo.
- **Fechados** conta todo pacote com `estado = 'fechado'`, inclusive os fechados pela planilha (`fechado_por` vazio).
- Pacotes sem responsável ficam **fora da listagem normal** e **não têm aba de filtro**, mas continuam no banco, na contagem **Sem responsável** do painel e na Pesquisa.
- **Somente o perfil DEV** cria/apaga usuários, cria/edita pacotes e designa/troca responsáveis. Administradores apenas consultam, inclusive a tela de Acertadores; podem importar planilha.
- A importação aceita somente **CSV** por enquanto.
- **Cada planilha importada substitui integralmente a base operacional anterior**, em uma única transação: pacotes ausentes são excluídos junto com histórico, atribuições, observações, ocorrências e retornos do SAM; importações, linhas brutas, erros e todo o histórico anterior (inclusive registros globais) são apagados. Pacotes presentes mantêm atribuições, observações e retorno do SAM. Usuários, senhas, permissões e sessões são preservados. Não existe mais limpeza automática após 5 meses.
- **Retorno do SAM:** aba exclusiva de **administrador e DEV** (acertador recebe 403 no backend), com pesquisa de pacote e registro/edição de data (`DD/MM/YYYY`) e horário (`HH:MM`), sem duplicidade e sem alterar estado/fechamento/atribuições.
- NetTerm **não tem integração automática**. Não fazer consultas em massa de números de pacote.
- Transflow é alimentado por exportação manual de CSV; ocorrências completas ainda não foram implementadas.
- Respeitar LGPD: armazenar o mínimo necessário e não expor dados corporativos sem autorização da TI.
- O GitHub Pages é estático: não tentar rodar login/banco nele.
- Sempre que concluir uma etapa relevante, atualizar `PROGRESSO.md` e ajustar `AGENTS.md` se alguma regra, tecnologia ou estrutura mudou.

## 8. Funcionalidades existentes

- Login, sessão de 8 horas, hash de senha, CSRF e troca obrigatória no primeiro acesso.
- Três perfis: **DEV** (acesso total e único que cria/apaga usuários), **administrador** (demais recursos) e **acertador** (somente seus pacotes).
- Permissão é por perfil, não por nome de usuário.
- Painel com contadores: **Abertos no Acerto** (somente designados), **Aguardando fechamento no caixa**, Fechados, **Fechados no caixa** e Sem responsável.
- Cadastro rápido de pacote pelo número; preenchimento manual do CD quando não encontrado.
- Lista de pacotes com filtros e busca instantânea nas tabelas.
- Tela de **Pesquisar** por número, CD ou responsável, com todas as informações do pacote; histórico aparece só ao clicar em **"Ver histórico completo"**.
- Designação/troca de acertador; tela mostra todos os dados do pacote e não mostra observação/histórico.
- Acertador registra a observação "Por que não foi passado?", inclusive a primeira.
- Botão **"Passado para o caixa"**: sem observação passa direto; com observação pergunta se a pendência foi resolvida e barra se a resposta for "não".
- Devolução para Aberto só pelo administrador, com motivo; fechamento manual; pacote fechado não volta.
- Exclusão permanente sem campo de motivo, apenas confirmação.
- Importação de CSV: colunas `Pac`, `Rota`, `NumPed`, `Valor`, `Acert Ini` e `Fecham caixa`; cópia bruta integral das linhas da planilha atual salva no banco.
- Substituição completa da base a cada importação: somente os pacotes da planilha mais recente permanecem, com seus dados operacionais; históricos e importações anteriores são removidos atomicamente.
- Aba **Retorno do SAM** (administrador e DEV): pesquisa de pacote, registro e correção de data/horário do retorno do SAM.
- Tela de **Acertadores** com nomes clicáveis; cada acertador mostra todos os seus pacotes (inclusive fechados) e totais de pacotes, relações e valor. Sem símbolo de atenção por observação.
- Edição de pacotes e designação de responsáveis exclusivas do DEV, com verificação no servidor.
- Apagamento de usuários pelo DEV, preservando vínculos com usuário técnico interno.
- Nome do site **Caixa Log**, menu fixo, botão voltar ao topo, scroll reveal e realce no hover.

## 9. Banco de dados

Local: `storage/aplicacao.db` (SQLite). Nuvem: Neon PostgreSQL, definido por `DATABASE_URL`. Tabelas principais (iguais nos dois modos):

| Tabela | Finalidade |
|---|---|
| `usuarios` | nome, login, senha com hash, perfil, situação |
| `sessoes` | token, CSRF, validade |
| `pacotes` | número, CD, relações (`NumPed`), valor em centavos (`Valor`), estado, datas, fechamento, exclusão |
| `atribuicoes` | histórico de responsáveis; uma ativa por pacote |
| `observacoes` | texto do acertador, situação (em aberto/resolvida) |
| `historico` | auditoria das operações |
| `importacoes` | arquivo recebido, contadores e situação |
| `importacao_linhas` | cópia bruta de cada linha do CSV |
| `importacao_erros` | avisos e falhas da importação |
| `ocorrencias` | reservada para o Transflow (ainda não usada) |
| `retornos_sam` | data e horário de retorno do SAM por pacote (FK `ON DELETE CASCADE`) |

`src/db-sqlite.js` cria tabelas e colunas faltantes em bancos antigos; `migrations/001_schema.sql` é o equivalente PostgreSQL e `migrations/002_retornos_sam.sql` é a migration incremental para bancos já existentes (não executada em banco real sem autorização). `src/db.js` escolhe o modo e traduz o SQL SQLite para PostgreSQL (datas em TEXT, `?` para `$1`, `INSERT OR IGNORE` para `ON CONFLICT DO NOTHING`). Antes de mexer no esquema, conferir esses arquivos.

## 10. Integrações

- **NetTerm:** sem API e sem automação. Nada de consultas em massa.
- **Transflow:** importação manual de CSV exportado. Ocorrências completas pendentes.
- **Neon PostgreSQL:** ativo quando `DATABASE_URL` existe; conexão poolada na aplicação, direta (`DIRECT_URL`) apenas na migração.
- **Vercel Blob:** CSVs enviados na nuvem, preferencialmente em store privado; leitura autenticada pela SDK.
- **GitHub:** repositório `MSantos-dev0/teste-caixa`, branch `main`, remoto `origin`; branch de nuvem `vercel-neon`.
- **GitHub Pages:** apenas `index.html` estático.

## 11. Orientação para futuras alterações

1. Ler `AGENTS.md` e `PROGRESSO.md`.
2. Rodar `git status` e `git log --oneline -10`.
3. Comparar o código com o que está documentado.
4. Explicar a mudança proposta ao usuário.
5. Fazer a alteração menor possível.
6. Testar o fluxo afetado.
7. Atualizar `PROGRESSO.md` (e `AGENTS.md` se algo estrutural mudou).
8. Só fazer commit/push se o usuário pedir ou autorizar.
