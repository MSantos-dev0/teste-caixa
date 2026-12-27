-- Migration incremental: tabela de retorno do SAM.
-- Aplicável ao Neon Preview já existente, sem reaplicar 001_schema.sql.
-- Idempotente: não altera nem apaga tabelas ou dados existentes.

CREATE TABLE IF NOT EXISTS retornos_sam (
  pacote_id INTEGER PRIMARY KEY REFERENCES pacotes(id) ON DELETE CASCADE,
  data_retorno TEXT NOT NULL,
  hora_retorno TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'),
  atualizado_em TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS')
);
