# "Esqueci minha senha" por e-mail

- **Tela:** no login, "Esqueci minha senha" pede o e-mail. O link do e-mail abre `/#/nova-senha/<token>`, onde a pessoa cria outra senha. O código de recuperação do cadastro continua valendo.
- **Desligado** até existirem `RESEND_API_KEY` (secret) e `EMAIL_FROM` no Worker. Sem eles, a tela mostra só o código, como antes.
- **As mesmas duas variáveis ligam os e-mails da assinatura** (`processEmails`): quem está no teste grátis com renovação ligada recebe a confirmação na primeira execução do cron.
- **Segurança:** link de uso único, vale 60 minutos, só o hash fica no banco. A resposta é igual com ou sem conta. Um e-mail por minuto e cinco por dia para cada conta; dez pedidos por IP a cada 15 minutos. Trocar a senha encerra as sessões, os vínculos (WhatsApp, agenda, notificações) e os links compartilhados, como já acontecia nas outras duas formas.
- **Limite conhecido:** o cadastro não confirma o e-mail. Quem errou o próprio e-mail ao se cadastrar não recebe o link e depende do código.

## Resend (conferido na documentação em 30/12/2026)

- Plano gratuito: 100 e-mails por dia, 3.000 por mês. Acima disso o envio falha e o log mostra `password_reset_email_failed http_429`.
- Domínio `mentralife.com`, região São Paulo (`sa-east-1`). Os dados da conta ficam nos Estados Unidos em qualquer região.
- Registros na GoDaddy: só acrescentar os que a Resend mostrar. Para este domínio são três nomes novos: `resend._domainkey` (TXT), `send` e `rsend` (CNAME). Não ligar "Receiving" e não alterar MX, SPF, DKIM ou DMARC que já existem.
- `EMAIL_FROM`: `Mentra Life <contato@mentralife.com>`. Chave com permissão só de envio, restrita a esse domínio.

## Publicação (30/12/2026)

- **Banco:** `0025_senha_por_email.sql` aplicada pelo console do D1 e registrada em `d1_migrations`. A `0024` (PR 18) ainda não foi aplicada.
- **Servidor:** versão `c8f6496f`, publicada pelo painel. Para voltar: `6d4bf360`. Variáveis e secrets não mudaram.
- **Site:** Aviso de Privacidade 2026-12-30.2, com a Resend (texto aprovado pela Larissa). "Promote" na Vercel. Para voltar: Instant Rollback.
- **Envio desligado** até cadastrar `EMAIL_FROM` e `RESEND_API_KEY` no Worker. Depois, testar com uma conta real. Para desligar: remover `RESEND_API_KEY`.
