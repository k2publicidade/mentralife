# Lista da IA (30/12/2026)

Conteúdo: PR 6 sobre a `release/producao-20261230`.

- **Banco:** `0023_ia_saude.sql` aplicada pelo console do D1 e registrada em `d1_migrations`. As 12 linhas de `consent_log` foram conferidas antes e depois.
- **Servidor:** versão `87f1fc51`, montada do commit 6200590 e publicada pelo painel. Para voltar: `371724f9`. Variáveis e secrets não mudaram.
- **Site:** "Promote" na Vercel. Para voltar: Instant Rollback.
- **Desligado até os novos Termos:** `AI_EDIT_ACTIONS`, `AI_MEMORY` e `AI_HEALTH` não existem no servidor. Ver `docs/ACOES-DA-IA.md`.
