# Acerto de CD — primeiro corte

Este é o primeiro pedacinho do sistema: **login, dois perfis e bloqueio das áreas administrativas no servidor**.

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
http://localhost:3000
```

Não é preciso instalar nada: o projeto usa apenas o que já vem com o Node.js.

## Usuários iniciais

O `seed` cria:

| Login | Perfil |
|---|---|
| `alessandro` | Administrador |
| `mateus.dev@caixalog.com` | Administrador (conta do dev) |

As senhas são geradas automaticamente e salvas em:

```
storage/credenciais-iniciais.txt
```

Esse arquivo **não é acessível pelo navegador**. Copie as senhas, faça o primeiro login, troque as senhas e **apague o arquivo**.

## Perfis

Não existe nada de especial no login `alessandro`. O que existe é o **perfil administrador**.

Todas as contas com perfil **administrador** têm exatamente as mesmas funções: painel, pacotes, cadastro, designação de acertador, importação da planilha, usuários, observações, devolução e fechamento. Isso vale para o Alessandro, para a conta do dev (`mateus.dev@caixalog.com`) e para qualquer outro administrador que você criar pela tela de usuários.

A única regra que vale para **todos** os administradores, sem exceção, é não poder desativar a própria conta. O perfil **acertador** continua limitado aos próprios pacotes.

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
- Exclusão **permanente** de pacote pelo administrador, sem campo de motivo: aparece apenas uma confirmação perguntando se tem certeza. O pacote, os dados ligados a ele e o histórico daquele pacote são apagados. Não existe restauração; fica apenas um registro global da exclusão para auditoria.
- Importação de arquivos **CSV** exportados pelo sistema. Por enquanto, somente CSV; Excel pode ser acrescentado depois.
- Da planilha, usamos somente **Pac**, **Rota** (nome do CD) e **NumPedLib** (relações). As 118 colunas completas são salvas em cópia bruta para uso futuro.
- Pacote repetido é **atualizado** (CD e relações), sem mexer em responsável, observação, estado nem histórico.
- **NumPedLib = 0** e rotas que não contêm "CD" são **apagados permanentemente** na importação. Se o pacote tiver responsável, observação ou não estiver aberto, ele **não** é apagado: o motivo vira aviso na importação.
- Cada arquivo fica salvo em `storage/importacoes/`. Após **5 meses**, o arquivo e a cópia bruta são apagados automaticamente (na inicialização e a cada importação). Os pacotes e o histórico permanecem.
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

- importação da planilha com as colunas `pacote` e `CD`;
- ocorrências do Transflow;
- ajustes visuais conforme o retorno do setor.
