-- Arquivos grandes de Documentos: o conteúdo fica no R2 (binding FILES) e aqui fica só o controle.
-- Só acrescenta tabelas: o código anterior continua funcionando com este banco.
-- A migração 0023 é a da conversa com a IA (PR 6).

-- object_key é aleatório e não identifica a pessoa. linked_at: quando um documento da conta passou a usar o arquivo.
CREATE TABLE stored_files(
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 object_key TEXT NOT NULL UNIQUE,
 size INTEGER NOT NULL CHECK(size>0),
 sha256 TEXT NOT NULL,
 mime TEXT,
 status TEXT NOT NULL DEFAULT 'uploading' CHECK(status IN ('uploading','ready')),
 created_at INTEGER NOT NULL,
 linked_at INTEGER,
 backed_up_at INTEGER
);
CREATE INDEX stored_files_user ON stored_files(user_id);
CREATE INDEX stored_files_unlinked ON stored_files(created_at) WHERE linked_at IS NULL;
CREATE INDEX stored_files_backup ON stored_files(created_at) WHERE backed_up_at IS NULL;

-- Fila de exclusão no R2. Sobrevive à conta: excluir a conta apaga as linhas acima e enfileira os arquivos aqui.
CREATE TABLE file_deletions(
 object_key TEXT PRIMARY KEY,
 queued_at INTEGER NOT NULL,
 backed_up INTEGER NOT NULL DEFAULT 0,
 primary_deleted_at INTEGER
);
CREATE INDEX file_deletions_pending ON file_deletions(primary_deleted_at,queued_at);

CREATE TRIGGER stored_files_deleted AFTER DELETE ON stored_files
BEGIN
 INSERT OR IGNORE INTO file_deletions(object_key,queued_at,backed_up)
 VALUES(OLD.object_key,CAST(strftime('%s','now') AS INTEGER)*1000,CASE WHEN OLD.backed_up_at IS NULL THEN 0 ELSE 1 END);
END;
