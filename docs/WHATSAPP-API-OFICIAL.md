# WhatsApp pela API oficial da Meta (Cloud API)

A Mentra conversa pelo WhatsApp sem VPS, sem Hermes e sem QR Code. A Meta entrega cada mensagem direto no Worker, e o cérebro continua o mesmo: DeepSeek, com as mesmas ações, cota do plano, histórico e isolamento por conta do chat do aplicativo.

```
Pessoa ─► número da Mentra ─► Meta ─► POST assinado /api/whatsapp/webhook
                                          │ grava em whatsapp_jobs (D1) e responde 200
                                          ├─► na hora: conta → DeepSeek + ações → resposta pela Graph API
                                          └─► cron a cada minuto: o que ficou pendente
```

Código em `server/whatsapp-cloud.mjs`; a conversa em si é `handleMessage`, em `server/whatsapp-gateway.mjs`, a mesma do modo QR Code.

## O que está coberto

- **Vínculo e segurança:** o código `VINCULAR` e o `PARAR` funcionam como antes. Só o número vinculado acessa a conta. Se a operadora repassar o número a outra pessoa, a Meta manda outro identificador e a conta antiga não abre. Quem usa nome de usuário no WhatsApp pode chegar sem telefone e é reconhecido pelo identificador da Meta (`whatsapp_identities`).
- **Mensagens:** texto, áudio (até 2 MB), foto e PDF (até 2 MB para ler, até 500 KB para guardar na conta).
- **Repetição:** a Meta pode reenviar o mesmo aviso por até 7 dias. O identificador da mensagem impede resposta, cobrança e registro em dobro.
- **Falhas:** IA, transcrição ou envio que falham voltam para a fila, com espera crescente. Depois de seis tentativas da IA, a pessoa recebe um pedido de desculpas. Se só o envio falhou, mesmo que a Meta avise depois, a resposta pronta é reenviada sem chamar a IA de novo, até a janela de 24 horas fechar.
- **Ordem:** cada pessoa é atendida uma mensagem por vez, com até 20 na fila.
- **Troca de vínculo:** mensagem ou resposta pendente nunca passa para outra conta nem sai depois que a pessoa desconecta ou apaga os dados.
- **Privacidade:** texto, remetente e resposta saem da fila quando a entrega é confirmada, ou em até uma hora depois do envio. Ficam o estado, o código de erro e a categoria de cobrança, por 62 dias.

## Monitoramento

- A cada 10 minutos o Worker pergunta à Meta se o número pode enviar. Isso revela token recusado, conta bloqueada e outros impedimentos que a Meta informe.
- `GET /api/whatsapp/health`, no endereço do Worker, responde 200 (`ok` ou `desligado`) ou 503 (`problema`), sem dados pessoais. Cadastre esse endereço num monitor externo: ele avisa inclusive se o servidor inteiro cair.
- `WHATSAPP_ALERT_URL` (secret opcional) recebe um texto quando o canal para e quando volta. Funciona com webhook do Slack, Discord ou Google Chat.
- `/admin`, no cartão **WhatsApp da Mentra**, mostra respostas do mês, falhas, fila e a categoria que a Meta informou em cada entrega.

## Configuração

| Onde | Nome | Valor |
| --- | --- | --- |
| `vars` | `WHATSAPP_CLOUD_CHAT` | `on` liga a conversa; qualquer outro valor mantém o modo anterior |
| `vars` | `WHATSAPP_GRAPH_VERSION` | versão da Graph API, por exemplo `v26.0` |
| secret | `WHATSAPP_PHONE_NUMBER_ID` | ID do número (não é o telefone) |
| secret | `WHATSAPP_ACCESS_TOKEN` | token permanente do usuário do sistema |
| secret | `WHATSAPP_APP_SECRET` | chave secreta do app da Meta |
| secret | `WHATSAPP_VERIFY_TOKEN` | texto longo e aleatório, repetido no painel da Meta |
| secret | `WHATSAPP_ALERT_URL` | opcional |

Cadastre cada secret com `npx wrangler secret put NOME --config wrangler.production.jsonc`, direto no terminal.

## Ligar em produção

1. Fazer o backup e aplicar a migração: `npm run db:production` (cria `whatsapp_jobs` e `whatsapp_identities`). A migração vem **antes** do deploy.
2. Publicar com `WHATSAPP_CLOUD_CHAT` em `off`: `npm run deploy:production`. O modo atual segue igual.
3. Cadastrar os secrets, mudar `WHATSAPP_CLOUD_CHAT` para `on` e publicar de novo.
4. No painel da Meta, cadastrar o webhook `https://ENDERECO-DO-WORKER/api/whatsapp/webhook`, assinar o campo `messages` e deixar o app publicado.
5. Testar com um celular: vincular, texto, "gastei 35 no almoço", áudio, foto e `PARAR`. Conferir o cartão em `/admin`.
6. Com tudo respondendo, desligar o Hermes na VPS e remover ou trocar o `WHATSAPP_GATEWAY_SECRET`.

Use o endereço do Worker, e não o da Vercel, no webhook e no monitor.

**Voltar atrás:** `WHATSAPP_CLOUD_CHAT` em `off` e publicar. As tabelas novas podem ficar.

## Limites conhecidos

- A Mentra responde a quem escreve. Mensagem iniciada por ela (lembrete, cobrança) fora da janela de 24 horas exige modelo aprovado pela Meta, é cobrada à parte e não faz parte desta entrega.
- Se a conexão cair no instante em que a Meta aceita a resposta e a confirmação demorar, a pessoa pode receber o mesmo texto duas vezes. O registro na conta não duplica.
- O identificador da Meta vale para um portfólio empresarial. Se o número mudar de portfólio, as pessoas precisam vincular de novo: cadastre o número desde o início no portfólio do cliente.
- O plano pago do Workers é recomendado: o gratuito limita cada chamada a 50 subrequisições e o cron a 10 ms de CPU.
- Os testes usam Meta e DeepSeek simulados. Entrega real só se confirma com o número ligado.

## Testes

`node --test tests/whatsapp-cloud.test.mjs`
