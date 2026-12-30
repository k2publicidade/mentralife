-- Autorização própria para registrar e consultar saúde pela conversa com a IA (AI_HEALTH), separada da autorização de guardar.
ALTER TABLE users ADD COLUMN ai_health_consent_at INTEGER;
-- consent_log passa a aceitar esse tipo. O histórico é copiado inteiro.
CREATE TABLE consent_log_novo(
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('terms','ai','health','ai_health')),
 granted INTEGER NOT NULL CHECK(granted IN (0,1)),
 version TEXT,
 created_at INTEGER NOT NULL
);
INSERT INTO consent_log_novo(id,user_id,kind,granted,version,created_at) SELECT id,user_id,kind,granted,version,created_at FROM consent_log;
DROP TABLE consent_log;
ALTER TABLE consent_log_novo RENAME TO consent_log;
CREATE INDEX consent_log_user ON consent_log(user_id,created_at);
