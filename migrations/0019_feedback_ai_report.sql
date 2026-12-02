-- Denúncia de resposta da IA (política de conteúdo gerado por IA do Google Play).
-- O SQLite não altera CHECK, então a tabela é recriada com o novo tipo 'ia'.
PRAGMA defer_foreign_keys = true;
CREATE TABLE feedback_new (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('sugestao','problema','elogio','ia')),
 page TEXT NOT NULL CHECK(length(page) <= 80),
 message TEXT NOT NULL CHECK(length(message) BETWEEN 3 AND 2000),
 status TEXT NOT NULL DEFAULT 'novo' CHECK(status IN ('novo','lido','resolvido')),
 created_at INTEGER NOT NULL
);
INSERT INTO feedback_new(id,user_id,kind,page,message,status,created_at) SELECT id,user_id,kind,page,message,status,created_at FROM feedback;
DROP TABLE feedback;
ALTER TABLE feedback_new RENAME TO feedback;
CREATE INDEX IF NOT EXISTS feedback_user ON feedback(user_id,created_at);
CREATE INDEX IF NOT EXISTS feedback_inbox ON feedback(status,created_at);
PRAGMA defer_foreign_keys = false;
