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

## Para publicar

1. Texto da Resend no Aviso de Privacidade (`dist/legal.mjs`, nova `privacyVersion`, `scripts/legal-pages.mjs`), aprovado pela Larissa.
2. Aplicar `migrations/0025_senha_por_email.sql` **antes** do servidor: a troca de senha dentro do app também usa a tabela nova.
3. Publicar o Worker, depois o site.
4. Cadastrar `EMAIL_FROM` e `RESEND_API_KEY` e testar com uma conta real.
5. Para desligar: remover `RESEND_API_KEY`.
