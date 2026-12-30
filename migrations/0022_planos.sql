-- Um plano em três períodos (mensal, trimestral e anual), teste grátis de 7 dias e limites separados de app e WhatsApp.
-- Só acrescenta colunas e uma tabela: o código anterior continua funcionando com este banco.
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
