-- Um plano em três períodos (mensal, trimestral e anual), teste grátis de 7 dias e contagem separada de app e WhatsApp.
-- Acrescenta colunas e uma tabela e troca o limite diário de áudios: o código anterior continua funcionando com este banco.
-- A migração 0021 é a do Mentra Futuro.

-- Oferta contratada (ex.: mentra_mensal). NULL = contratou antes dos planos novos e mantém preço e
-- limites até o fim do período já pago. subscriptions.plan segue preenchido por causa do CHECK antigo.
ALTER TABLE subscriptions ADD COLUMN offer TEXT;
-- Troca de plano agendada: vale a partir da próxima cobrança.
ALTER TABLE subscriptions ADD COLUMN renewal_offer TEXT;
-- Aviso do fim do teste já visto no app ou enviado junto de uma resposta do WhatsApp.
ALTER TABLE subscriptions ADD COLUMN trial_notice_at INTEGER;

ALTER TABLE six7pay_orders ADD COLUMN offer TEXT;

-- Respostas da IA por canal. period: AAAA-MM ou trial:<fim do teste>.
CREATE TABLE plan_usage(
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 period TEXT NOT NULL,
 app INTEGER NOT NULL DEFAULT 0,
 whatsapp INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(user_id,period)
);

-- Mensagens sem limite, áudios também. Fica só uma proteção contra envio automático em massa.
DROP TRIGGER audio_daily_limit;
CREATE TRIGGER audio_daily_limit BEFORE INSERT ON audio_daily_claims
BEGIN
 SELECT CASE WHEN COALESCE((SELECT requests FROM transcription_usage WHERE user_id=NEW.user_id AND day=NEW.day),0)>=500
 THEN RAISE(ABORT,'audio_daily_limit') END;
END;
