# Cópia de segurança diária

Todo dia, a partir das 3h de Brasília, o cron do Worker lê o banco inteiro, compacta, criptografa e envia por e-mail (Resend) para `BACKUP_TO`. Código: `server/backup.mjs`, `dist/backup-key.mjs`, cartão em /admin. Sem migração: chave e situação ficam em `product_settings` (`backup_key`, `backup_status`).

## Ligar

1. Publicar servidor e site.
2. No Worker, criar a variável `BACKUP_TO` com um único e-mail (não é segredo). Quem publicar pelo Wrangler precisa repetir esse valor na configuração.
3. Em /admin, cartão "Cópia de segurança": criar a chave e guardar em dois lugares, fora da caixa de e-mail que recebe as cópias.
4. "Fazer uma cópia agora" e conferir se o arquivo `.mlbk` chegou.

Desligar: remover `BACKUP_TO`.

## Segurança

- A chave é criada no navegador. O servidor recebe a parte pública (RSA-OAEP 3072) e a privada trancada com o código (PBKDF2 + AES-GCM). O código nunca é enviado: sem ele, ninguém abre as cópias.
- O endereço fica fora do painel: uma sessão de administração roubada não consegue desviar as cópias.
- Sessões, códigos temporários e limites de tentativa não entram na cópia.
- Prazo do Aviso de Privacidade: 90 dias. A Resend guarda os envios por 30 dias; **na caixa de e-mail, quem recebe precisa apagar** (ou criar uma regra).

## Limites

- O banco pode ter até 20 MB (memória do Worker e 40 MB por e-mail na Resend). A partir de 14 MB o e-mail avisa. Acima do limite a cópia não sai e chega um aviso: passar para o R2.
- Na falha, 5 tentativas no dia, com intervalo crescente; a última manda um aviso. Se o próprio e-mail estiver fora do ar, só o painel mostra "Atrasada" (mais de 36 horas).
- No plano gratuito da Cloudflare, o cron tem 10 ms de CPU. Se o painel mostrar `interrompida`, este é o primeiro suspeito.
- O D1 já guarda sozinho o histórico de 7 dias (plano gratuito) ou 30 dias (pago) pelo Time Travel, na mesma conta. A cópia diária cobre a perda da conta ou do banco.

## Abrir e restaurar

Coloque a chave em `MENTRA_BACKUP_PASSPHRASE` (ambiente ou `.dev.vars.backup`) e use `npm run backup:decrypt -- --input ARQUIVO.mlbk --out .mentra-private/restauracao.sql`. Depois siga [BACKUP-RESTAURACAO.md](BACKUP-RESTAURACAO.md) a partir de "Restaurar somente em base isolada". Textos longos entram em pedaços, porque o D1 recusa comandos acima de 100 KB; a exportação manual pelo Wrangler não faz isso e pode falhar na importação de contas grandes.
