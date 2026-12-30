# Arquivos grandes em Documentos (R2)

Em Meus Arquivos, a pessoa guarda PDF, PNG ou JPEG de até 10 MB. O conteúdo fica no R2 da Cloudflare; o controle fica no D1 (`stored_files`, migração 0024). Sem o binding `FILES`, tudo segue como antes: 500 KB por arquivo.

## Ativar

A ordem importa. Se o servidor for publicado antes da migração, exportar e apagar dados falham.

1. Na conta Cloudflare do Worker, em **Storage & databases > R2 > Overview**, concluir a contratação do R2. Há uma cota grátis, mas a conta precisa de forma de pagamento.
2. Criar dois buckets privados, sem acesso público: `mentra-life-files` e `mentra-life-files-backup`.
3. Aplicar `migrations/0024_stored_files.sql` no D1. A 0023 já está no ar.
4. Publicar o servidor. Preservar as variáveis já ligadas no Worker (`AI_EDIT_ACTIONS`, `AI_MEMORY`, `AI_HEALTH`, `WHATSAPP_CLOUD_CHAT`): o arquivo de exemplo traz valores desligados. No Worker, criar os bindings R2 `FILES` (`mentra-life-files`) e `FILES_BACKUP` (`mentra-life-files-backup`).
5. Copiar os `r2_buckets` do `wrangler.production.example.jsonc` para o `wrangler.production.jsonc`. Sem isso, o próximo deploy pelo Wrangler remove os bindings.
6. Publicar o site e testar com uma conta: guardar um PDF de 10 MB, abrir, excluir de vez.

Não há chave nova: o acesso é pelo binding.

## Limites

Variáveis do Worker, sem mudar código: `FILES_MAX_MB` (padrão 10, máximo 50) e `FILES_QUOTA_MB` (padrão 100, por conta, contando a Lixeira). As telas mostram só o tamanho máximo por arquivo. O teto por conta é uma proteção interna e não aparece no app; quem chega nele vê um aviso neutro com o e-mail de contato. O texto dos Termos não muda sozinho.

## Como funciona

- Arquivos de até 500 KB continuam nos dados da conta e abrem sem internet. Quando a conta passa de 2,5 MB, os novos também vão para o R2, para não ocupar o espaço de tarefas e finanças.
- O documento guarda `fileId`, `fileSize`, `mime`, `ext` e `sha256`. O R2 confere o SHA-256 no envio. O nome do objeto é aleatório.
- Só a dona da conta baixa em `/api/files/:id`. Links privados seguem as regras de LINKS-PRIVADOS.md.
- O arquivo é apagado quando o documento sai de `state.documents` numa gravação da conta. Documento na Lixeira (`trashed`) mantém o arquivo.
- "Apagar meus dados" e excluir a conta apagam as linhas; um trigger põe os arquivos em `file_deletions`, e o cron os apaga do R2 em cerca de um minuto.
- Envio que não virou documento é apagado em 7 dias.

## Cópia de segurança

O R2 não oferece versões de objetos. O cron copia cada arquivo para `FILES_BACKUP`, até 5 por minuto. Se o original sumir, o app abre a cópia. Depois da exclusão, a cópia fica 90 dias (`LEGAL.backupRetentionDays`) e é apagada.

A cópia fica na mesma conta Cloudflare: protege contra exclusão acidental, não contra a perda da conta. O backup do D1 não contém os arquivos, só o controle. "Baixar cópia para restauração" também não os contém: eles são baixados um a um.

## O que foi testado

Em 30/12/2026: testes automáticos e, com o Worker e o R2 locais do Wrangler, um PDF de exatamente 10 MB pela tela (guardar, baixar igual, extrair texto, excluir a conta). Pelo endereço público, a Vercel repassou 11 MB ao servidor atual. Falta testar no R2 real, no celular e com internet lenta.
