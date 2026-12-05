const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const raiz = path.join(__dirname, '..');
const pastaStorage = path.join(raiz, 'storage');

fs.mkdirSync(pastaStorage, { recursive: true });

const db = new DatabaseSync(path.join(pastaStorage, 'aplicacao.db'));

db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA journal_mode = WAL');

// Estrutura definida na Etapa 4. As tabelas que ainda nao sao usadas
// ja estao criadas para nao precisarmos refazer o banco depois.
db.exec(`
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  login TEXT NOT NULL COLLATE NOCASE UNIQUE,
  senha_hash TEXT NOT NULL,
  perfil TEXT NOT NULL CHECK (perfil IN ('administrador', 'acertador')),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  trocar_senha_primeiro_acesso INTEGER NOT NULL DEFAULT 1 CHECK (trocar_senha_primeiro_acesso IN (0, 1)),
  criado_por INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS sessoes (
  token TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  expira_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pacotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero TEXT NOT NULL UNIQUE,
  cd TEXT NOT NULL,
  relacoes INTEGER NOT NULL DEFAULT 0,
  estado TEXT NOT NULL DEFAULT 'aberto' CHECK (estado IN ('aberto', 'aguardando_fechamento', 'fechado')),
  importacao_id INTEGER,
  criado_por INTEGER REFERENCES usuarios(id),
  fechado_em TEXT,
  fechado_por INTEGER REFERENCES usuarios(id),
  excluido INTEGER NOT NULL DEFAULT 0 CHECK (excluido IN (0, 1)),
  excluido_em TEXT,
  excluido_por INTEGER REFERENCES usuarios(id),
  motivo_exclusao TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS atribuicoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pacote_id INTEGER NOT NULL REFERENCES pacotes(id),
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  atribuido_por INTEGER NOT NULL REFERENCES usuarios(id),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS observacoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pacote_id INTEGER NOT NULL REFERENCES pacotes(id),
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  texto TEXT NOT NULL,
  situacao TEXT NOT NULL DEFAULT 'em_aberto' CHECK (situacao IN ('em_aberto', 'resolvida')),
  resolvida_por INTEGER REFERENCES usuarios(id),
  resolvida_em TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS historico (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pacote_id INTEGER REFERENCES pacotes(id),
  usuario_id INTEGER REFERENCES usuarios(id),
  acao TEXT NOT NULL,
  detalhes TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS importacoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT NOT NULL,
  nome_arquivo_original TEXT NOT NULL,
  caminho_arquivo TEXT NOT NULL,
  cabecalhos_json TEXT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  situacao TEXT NOT NULL DEFAULT 'processando' CHECK (situacao IN ('processando', 'concluido', 'com_erros', 'falhou')),
  inseridos INTEGER NOT NULL DEFAULT 0,
  atualizados INTEGER NOT NULL DEFAULT 0,
  ignorados INTEGER NOT NULL DEFAULT 0,
  erros INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  finalizado_em TEXT
);

CREATE TABLE IF NOT EXISTS importacao_erros (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  importacao_id INTEGER NOT NULL REFERENCES importacoes(id),
  linha INTEGER,
  mensagem TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS importacao_linhas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  importacao_id INTEGER NOT NULL REFERENCES importacoes(id),
  numero_linha INTEGER NOT NULL,
  dados_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_importacao_linhas ON importacao_linhas(importacao_id);

CREATE TABLE IF NOT EXISTS ocorrencias (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pacote_id INTEGER NOT NULL REFERENCES pacotes(id),
  tipo TEXT,
  dados TEXT,
  identificador_origem TEXT,
  importacao_id INTEGER REFERENCES importacoes(id),
  criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  UNIQUE (identificador_origem, importacao_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_atribuicao_ativa ON atribuicoes(pacote_id) WHERE ativo = 1;
CREATE UNIQUE INDEX IF NOT EXISTS idx_observacao_aberta ON observacoes(pacote_id) WHERE situacao = 'em_aberto';
CREATE INDEX IF NOT EXISTS idx_pacote_estado ON pacotes(estado);
CREATE INDEX IF NOT EXISTS idx_pacote_fechado_em ON pacotes(fechado_em);
CREATE INDEX IF NOT EXISTS idx_historico_pacote ON historico(pacote_id, criado_em);

CREATE TRIGGER IF NOT EXISTS impedir_reabertura
BEFORE UPDATE ON pacotes
WHEN OLD.estado = 'fechado' AND NEW.estado <> 'fechado'
BEGIN
  SELECT RAISE(ABORT, 'Pacote fechado nao pode voltar para outro estado.');
END;

CREATE TRIGGER IF NOT EXISTS historico_impedir_edicao
BEFORE UPDATE ON historico
BEGIN
  SELECT RAISE(ABORT, 'O historico nao pode ser editado.');
END;

CREATE TRIGGER IF NOT EXISTS historico_impedir_exclusao
BEFORE DELETE ON historico
BEGIN
  SELECT RAISE(ABORT, 'O historico nao pode ser apagado.');
END;
`);

// Bancos criados antes da exclusão lógica recebem as colunas novas.
const colunasPacotes = db.prepare('PRAGMA table_info(pacotes)').all().map(coluna => coluna.name);
if (!colunasPacotes.includes('excluido')) {
  db.exec(`
    ALTER TABLE pacotes ADD COLUMN excluido INTEGER NOT NULL DEFAULT 0 CHECK (excluido IN (0, 1));
    ALTER TABLE pacotes ADD COLUMN excluido_em TEXT;
    ALTER TABLE pacotes ADD COLUMN excluido_por INTEGER REFERENCES usuarios(id);
    ALTER TABLE pacotes ADD COLUMN motivo_exclusao TEXT;
  `);
}
if (!colunasPacotes.includes('relacoes')) {
  db.exec('ALTER TABLE pacotes ADD COLUMN relacoes INTEGER NOT NULL DEFAULT 0');
}

const colunasImportacoes = db.prepare('PRAGMA table_info(importacoes)').all().map(coluna => coluna.name);
if (!colunasImportacoes.includes('cabecalhos_json')) {
  db.exec('ALTER TABLE importacoes ADD COLUMN cabecalhos_json TEXT');
}

module.exports = { db, raiz, pastaStorage };
