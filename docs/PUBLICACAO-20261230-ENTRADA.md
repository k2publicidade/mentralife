# Publicação de 30/12/2026: nova página de entrada

Conteúdo: `release/producao-20261230` + a página de entrada aprovada pela Larissa. Só o site muda: servidor, banco e variáveis ficam iguais.

- **Onde está:** `dist/entrada.mjs` e `dist/entrada.css`, ligados em `dist/platform.mjs` (função `portal`). Fotos das telas em `dist/assets/telas`.
- **Rosto:** na entrada, `face-alive.mjs` troca quadros pintados (`dist/assets/viva`). Depois do login nada mudou.
- **Mentra Futuro** não é anunciado: hoje só contas de administração veem a área. Incluir quando `MENTRA_FUTURO=on`; `tests/entrada.test.mjs` guarda essa regra.
- **Voltar atrás:** Instant Rollback na Vercel.
