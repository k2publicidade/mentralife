-- "Esqueci minha senha": links de uso único enviados por e-mail (server/password-reset.mjs).
-- Só o hash do link fica guardado. A migração 0024 é a dos arquivos grandes (PR 18); a ordem entre as duas não importa.
CREATE TABLE password_resets(
 token_hash TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL
);
CREATE INDEX password_resets_user ON password_resets(user_id,created_at);
