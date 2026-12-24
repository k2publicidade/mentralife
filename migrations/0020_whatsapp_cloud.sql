-- Conversa pela API oficial do WhatsApp (server/whatsapp-cloud.mjs).
-- O texto, o remetente e a resposta são apagados quando a entrega é confirmada (ou em uma hora); ficam só os dados de entrega.
-- user_id: conta reconhecida no primeiro atendimento. Uma nova tentativa nunca muda de conta.
CREATE TABLE whatsapp_jobs(
 id TEXT PRIMARY KEY,
 sender TEXT,
 user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
 payload TEXT NOT NULL,
 reply TEXT,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','processing','sent','done','failed','ignored')),
 attempts INTEGER NOT NULL DEFAULT 0,
 next_attempt INTEGER NOT NULL DEFAULT 0,
 lease_until INTEGER NOT NULL DEFAULT 0,
 delivery TEXT,
 price_type TEXT,
 category TEXT,
 error TEXT,
 sent_at INTEGER NOT NULL,
 answered_at INTEGER,
 failed_at INTEGER,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE INDEX whatsapp_jobs_queue ON whatsapp_jobs(status,next_attempt);
CREATE INDEX whatsapp_jobs_sender ON whatsapp_jobs(sender,status);
CREATE INDEX whatsapp_jobs_age ON whatsapp_jobs(created_at);
CREATE INDEX whatsapp_jobs_failures ON whatsapp_jobs(failed_at);
CREATE INDEX whatsapp_jobs_owner ON whatsapp_jobs(user_id);
-- Quem usa nome de usuário no WhatsApp pode chegar sem telefone, só com este identificador da Meta.
CREATE TABLE whatsapp_identities(user_id TEXT PRIMARY KEY REFERENCES whatsapp_links(user_id) ON DELETE CASCADE,wa_user_id TEXT NOT NULL UNIQUE);
