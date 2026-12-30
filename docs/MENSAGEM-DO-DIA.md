# Mensagem do dia no celular

Uma notificação por dia, às 8h no fuso da pessoa, com a frase inteira no aviso. Ligada por padrão para quem autorizar o aparelho; desliga em Caixa de entrada > Lembretes.

- Frases em `dist/daily-message.mjs`, usadas pelo servidor e pela página `#/momentos/dia`. Trocar uma frase exige publicar os dois.
- No teste grátis, do 2º ao 7º dia, a mensagem da Mentra (`dist/trial-guide.mjs`) ocupa o lugar da frase e abre a conversa (`#/mentra`).
- O convite "Quero receber" fica na tela Hoje. No iPhone, só funciona com a Mentra adicionada à Tela de Início ([WebKit](https://webkit.org/?p=13878)).
- Sem migração e sem chave nova: usa `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` e o cron de um minuto.
- `POST /api/push/test` manda a frase de hoje só para o aparelho que pediu (5 a cada 15 minutos).

**Publicação:** primeiro o site (o `push-sw.js` antigo recusa `#/momentos/dia` e `#/mentra`), depois o servidor. Confirmar em Settings as duas chaves VAPID e o cron, só pelos nomes.

**Limite conhecido:** a fila envia 30 avisos por minuto e descarta o que passar de uma hora. São cerca de 1.800 aparelhos às 8h; aumentar antes de chegar perto disso.
