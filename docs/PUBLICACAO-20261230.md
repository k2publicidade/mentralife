# Publicação de 30/12/2026: Mentra Futuro

Conteúdo: `release/producao-20261228` + PR 7. Os ajustes do WhatsApp (PR 6) não entraram.

- **Banco:** `0021_future.sql` aplicada pelo console do D1 e registrada em `d1_migrations`.
- **Servidor:** publicado pelo painel ("Edit code"), com o arquivo gerado por `wrangler deploy --dry-run --outdir` a partir de 911e55e (branch `build/servidor-20261230`). Versão nova `3f776e6a`; a anterior, para voltar, é `e7603bcd`. Variáveis e secrets não mudaram.
- **Site:** a branch de produção da Vercel passou de `main` para esta, e a troca automática dos domínios foi desligada. Cada publicação nova precisa de "Promote".
- `MENTRA_FUTURO` não existe no servidor: só contas de administração veem a área.

Próximo deploy pelo Wrangler: usar `--keep-vars` e conferir `WHATSAPP_CLOUD_CHAT`, `SIX7PAY_CARD` e `SIX7PAY_CHECKOUT` em `on`.
