# Pagamentos com Six7Pay

**Desde 30/12/2026 o pagamento é só no cartão de crédito** (decisão da Larissa). O PIX saiu das telas e dos Termos, e `POST /api/six7pay/checkout` responde 410 sem `SIX7PAY_PIX=on`; o código do servidor ficou para pedidos antigos, estornos e uma eventual volta. As partes sobre PIX abaixo são histórico.

**Débito:** não disponível. A [criação de transação da Paytime](https://docs-parceiro.paytime.com.br/docs/criar-transa%C3%A7%C3%A3o-para-um-estabelecimento) só documenta `CREDIT` e `PIX`. A Larissa aceitou só crédito.

O gateway é a Six7Pay (API Paytime), estabelecimento **440627** — NEXO ENTRETENIMENTO E EVENTOS CULTURAIS LTDA. O guia de integração (PDF confidencial) fica com o proprietário e não entra no repositório.

## Como funciona

A Six7Pay não oferece link de pagamento nem webhook. Por isso a cobrança acontece dentro da tela **Assinatura**:

1. A pessoa escolhe o plano e toca em **Pagar com PIX**. O Worker lê o preço em centavos no catálogo administrável e registra o pedido em `six7pay_orders`.
2. O Worker cria a cobrança em `POST /paytime/transactions` com `payment_type: PIX`. O cabeçalho `Idempotency-Key` e o `reference_id` recebem o mesmo valor único (`mentra-<id>`). O QR Code vem de `GET /paytime/transactions/<id>/qrcode`.
3. A tela mostra o QR Code (quando a API devolve a imagem) e o código copia e cola. Ela consulta `/api/six7pay/order` a cada 5 s.
4. O Worker consulta `GET /paytime/transactions/<id>` no máximo a cada 10 s por pedido. O cron de cada minuto também confere os pedidos abertos: a cada 30 s na primeira hora e a cada 5 min depois. O plano é ativado mesmo que a pessoa feche a tela.
5. O status `PAID` com o valor igual ao do pedido libera os dias gravados no pedido (30 ou 365), somados ao maior valor entre agora e o fim da vigência atual. Fica registrado em `payment_events` (`six7pay:<transação>`). Uma confirmação repetida não estende o período.

### Plano, preço e período

- Um plano só, com tudo incluído, em três períodos: `mentra_anual` (R$ 588, em 12x de R$ 49 no cartão), `mentra_trimestral` (R$ 195, em 3x de R$ 65) e `mentra_mensal` (R$ 99). No PIX, o total é pago à vista.
- O valor é decidido só pelo servidor. O cliente envia apenas o id do período; qualquer valor enviado junto é ignorado. Só períodos marcados como "à venda" no /admin são aceitos.
- O parcelamento vai em `installments` na cobrança do cartão, com `interest: 'STORE'` (sem juros para o cliente). As parcelas são fixas no código, e o /admin só aceita preço que divida certo por elas. **A confirmar com a Six7Pay:** se a conta aceita 3x e 12x, a taxa de cada um e em quantos dias o valor é repassado.
- Quem assinou antes mantém preço e limites até o fim do período já pago; depois, só é cobrado se escolher um período do plano novo.
- O pedido grava `amount`, `days` e `offer` (migração `0022_planos.sql`). Mudar o catálogo depois não altera o que um pedido já criado libera.
- Mensagens sem limite no app e no WhatsApp, inclusive no teste grátis; o uso continua contado em `plan_usage` (`server/usage.mjs`). O painel aceita definir um limite por mês (campo vazio = sem limite). O Mentra Futuro também não tem limite.

### Regras de segurança

- **Nenhuma cobrança é reenviada.** Se a API devolver `202 UNKNOWN`, cair a conexão ou responder 5xx, o pedido fica `unknown`. O Worker procura a tentativa pelo `reference_id` em `GET /paytime/dashboard/transactions?q=` e só aceita o item do estabelecimento `SIX7PAY_ESTABLISHMENT`.
- Uma recusa definitiva (4xx) marca o pedido como `failed`. A pessoa pode tentar de novo.
- Cada conta tem no máximo um PIX aberto. Escolher o mesmo plano de novo mostra o mesmo código.
- Pedidos sem pagamento após 8 h passam a `canceled`.
- A chave da API existe somente como segredo do Worker. Ela não vai para o navegador, para o app ou para o git.
- Os apps Android/iOS não mostram nem iniciam checkout (regras das lojas).

## Configuração

| Variável | Onde | Valor |
| --- | --- | --- |
| `SIX7PAY_API_KEY` | segredo do Worker | chave `ssp_…` do guia |
| `SIX7PAY_ESTABLISHMENT` | `vars` do Worker | `440627` |
| `SIX7PAY_CHECKOUT` | `vars` do Worker | `on` mostra o botão **Pagar com PIX**. Sem ele, a conciliação continua e o botão fica desligado. |

```powershell
npx wrangler d1 migrations apply DB --remote --config wrangler.production.jsonc
npx wrangler secret put SIX7PAY_API_KEY --config wrangler.production.jsonc
```

Cópia local da chave: `.mentra-private/six7pay-api-key` (fora do git e do deploy).

## Antes de ligar o checkout (`SIX7PAY_CHECKOUT=on`)

Siga a ordem do guia:

1. Saldo `GET /paytime/establishments/balance` responde 200.
2. Um PIX de valor baixo é criado e pago de um celular real.
3. O pedido aparece como `PAID` e a assinatura ativa sozinha.
4. O valor entra no saldo.

### Homologação concluída em 23/11/2026

Um PIX real de R$ 1,00 foi criado pelo código da Mentra e pago de um celular. Resultado:

- A Six7Pay confirmou `PAID` (R$ 1,00 cobrado, R$ 0,99 líquido).
- O plano foi ativado sozinho por 30 dias.
- A confirmação repetida não estendeu o período.
- O valor cai em D+1, conforme o plano D1.

Depois disso, `SIX7PAY_CHECKOUT` foi para `on` em produção.

### O que a API exige na prática (descoberto em 23/11/2026)

- **`interest` é obrigatório também no PIX.** O exemplo do guia omite o campo. Sem ele, a API responde `422 PAYTIME_ERROR` ("Falha na comunicação com o provedor de pagamento") e registra a tentativa como `UPSTREAM_ERROR`. A Mentra envia `interest: "STORE"`: o cliente paga exatamente o preço do plano e a taxa PIX sai do recebido. Com `CLIENT`, um PIX de R$ 5,00 custa R$ 5,03 ao cliente.
- **Com `STORE`, `amount` é o valor líquido e `original_amount` é o valor cobrado.** A conferência usa `original_amount`.
- A criação já devolve `emv` (copia e cola). A imagem só vem em `GET /transactions/<id>/qrcode` (`{"qrcode":"data:image/png;base64,…"}`).
- A consulta devolve `establishment.id`. A Mentra só aceita a transação quando ele é igual a `SIX7PAY_ESTABLISHMENT`.
- `GET /paytime/dashboard/transactions`, que o guia descreve como exclusiva do estabelecimento, também lista transações do estabelecimento **335886**. Reporte esse vazamento à Six7Pay. Por isso a conciliação filtra por `SIX7PAY_ESTABLISHMENT`.

## Cartão de crédito: teste grátis de 7 dias e renovação automática (26/11/2026)

Código em `server/card.mjs`, tela em `dist/card-ui.mjs`, migrações `0018_card_trial.sql` e `0022_planos.sql`. Ligado por `SIX7PAY_CARD=on` (`vars` do Worker).

- **Teste grátis:** conta nova, sem pagamento anterior, cadastra o cartão em Planos e autoriza a renovação automática. Escolhe o período que começa depois e ganha 7 dias com tudo liberado (`LEGAL.trialDays`), com mensagens sem limite. Um teste por conta, por cartão e por CPF (`trial_claims`, só HMAC, apagado após 2 anos).
- **Verificação do cartão:** a Six7Pay só devolve o token numa cobrança real. O Worker cobra R$ 1,00 (`CREDIT`, `create_token: true`, `Idempotency-Key: mentra-cv-<id>`) e estorna na hora (`estorno-cv-<id>`). Estorno não confirmado fica `reversal_pending` em `card_verifications` e o cron tenta de novo. Verificação sem resposta é procurada pela referência e estornada se tiver sido aprovada.
- **E-mails da assinatura (desligados):** `server/email.mjs` envia a confirmação da adesão ao teste (início, primeira cobrança, valor, frequência, como cancelar) e o aviso 30 dias antes de renovar o anual. As regras da Visa pedem essa confirmação por e-mail ou SMS. Para ligar, com o sim da Larissa: conta na Resend (plano grátis: 3.000 por mês e 100 por dia, visto em 30/12/2026), domínio verificado por registros de DNS, segredo `RESEND_API_KEY` e variável `EMAIL_FROM` (opcional: `EMAIL_REPLY_TO`) no Worker, e a Resend na lista de fornecedores do Aviso de Privacidade. O envio da Cloudflare exige o DNS do domínio na Cloudflare e o plano pago.
- **Mensagens dos 7 dias:** uma por dia, da própria Mentra, sem falar de pagamento (decisão da Larissa, 30/12/2026). Textos em `dist/trial-guide.mjs`. Chegam na notificação das 8h, no lugar da frase do dia, ou junto da primeira resposta do dia no WhatsApp; também entram na conversa do app. Nada fica fixo na página. Quem desliga a mensagem diária não recebe. O WhatsApp não inicia conversa: isso exige modelo aprovado pela Meta e é pago. Valor e data da cobrança ficam em Planos.
- **Trocar de período:** `POST /api/card/plan` guarda a escolha em `renewal_offer`, sem cobrar na hora.
- **Cobrança:** no teste, só depois que os 7 dias terminam. Nas renovações, até 2 h antes do fim do período. O cron cobra o plano pelo token, com o mesmo pedido do PIX (`six7pay_orders.method='card'`). Por isso estorno, arrependimento (7 dias após cada cobrança), retenção após exclusão e /admin valem para o cartão.
- **Recusa:** novas tentativas em 1, 2 e 3 dias (`renewal_retry_days`). Depois disso para, e a pessoa vê o aviso em Planos e no pop-up. Trocar o cartão zera as tentativas.
- **Cancelar:** Planos ou Meu espaço → Cancelar renovação automática (`POST /api/card/renewal`), ou remover o cartão (`DELETE /api/card`). Nada mais é cobrado; o acesso vai até o fim do período.
- **Sem direito ao teste** (já pagou antes): "Assinar com cartão" (`POST /api/card` com `plan`) cobra o plano na hora e liga a renovação.
- **Dados guardados:** token da Six7Pay, bandeira, 4 últimos números, validade e dados do titular exigidos pela bandeira (nome, CPF, telefone, endereço) em `payment_methods`. Número e CVV passam pelo Worker só para a Six7Pay e nunca são gravados nem registrados em log (os testes conferem todas as tabelas).
- **CPF do titular dentro de `card`:** a [tokenização da Paytime](https://docs-parceiro.paytime.com.br/docs/tokenizacao-de-cartao-na-transacao) marca `card.holder_document` como obrigatório com `create_token`. As 4 primeiras tentativas reais (30/12/2026, dois cartões) foram sem ele e voltaram `422 PAYTIME_ERROR`. Com o campo, a tentativa seguinte foi aprovada pelo banco.
- **`PAYTIME_ERROR` não é recusa do banco:** a pessoa lê que o problema não é o cartão, o motivo fica em `card_verifications.detail` (sem números) e o cron procura a tentativa e estorna se tiver sido aprovada.
- **`PENDING` não é recusa:** no crédito a Six7Pay responde `PENDING` e confirma segundos depois. Visto no primeiro cartão aprovado (30/12/2026, 15:36): o banco aprovou e a versão da época mostrou "recusado", sem devolver o R$ 1,00. Agora o Worker consulta a transação por cerca de 20 segundos. Só `PAID` é aprovação e só status de encerramento (`FAILED`, `CANCELED`...) é recusa. Sem resposta final, a verificação fica `unknown` e o cron consulta e estorna se for aprovada; a cobrança do plano fica `pending` e a conciliação libera o acesso, sem cobrar de novo.
- **Sem cobrar R$ 1,00:** a Paytime tem a [validação Zero Dollar](https://docs-parceiro.paytime.com.br/docs/validacao-de-cartao-usando-zero-dollar), que devolve o token sem cobrança (`POST /v1/marketplace/cards/tokenize`, com o cartão cifrado no navegador pelo SDK do PagBank). Falta a Six7Pay dizer se oferece isso na API dela. Se oferecer, entra no lugar de `verifyCard`.
- **3DS (antifraude):** desligado. Se o banco exigir autenticação (`analyse_status: WAITING_AUTH`), a pessoa é orientada a usar outro cartão. Ligar o 3DS exige SDK e domínio autorizado pela Six7Pay.
- **Apps das lojas:** não mostram nem cadastram cartão (Apple 3.1.1).

| Variável | Onde | Valor |
| --- | --- | --- |
| `SIX7PAY_CARD` | `vars` do Worker | `on` liga o cartão |
| `CARD_FINGERPRINT_SECRET` | segredo do Worker | chave do HMAC de cartão e CPF (sem ela, usa a chave da Six7Pay) |

**Primeiro teste real:** com um cartão próprio, faça o cadastro do teste grátis em produção. Confira a cobrança de R$ 1,00 e o estorno na fatura e no painel da Six7Pay, e se o cartão aparece em Planos. A primeira renovação real acontece quando os 7 dias terminam.

## Ainda não implementado

- **PIX Automático (agendado):** a Six7Pay não oferece. O PIX está desligado.
- **Boleto.**
## Estornos e painel de pagamentos (/admin → Pagamentos)

- A tela lista os últimos 100 pedidos com conta, plano, valor e situação. Mostra também o saldo disponível e o saldo a liberar na Six7Pay e se o checkout está ligado.
- **Estornar** pede confirmação e chama `POST /paytime/transactions/<id>/reversal` com `Idempotency-Key: estorno-<pedido>-conta`. O corpo só com `amount` foi recusado em produção (`400 VALIDATION_ERROR`, 30/12/2026); a [Paytime](https://docs-parceiro.paytime.com.br/docs/estorno-de-transa%C3%A7%C3%A3o) pede `use_account: true`. Se a validação recusar um formato, o Worker tenta o seguinte e registra o motivo em `six7pay_reversal_invalid`. Repetir o pedido não gera um segundo estorno. Os dias liberados por aquele pagamento saem da assinatura (fica `canceled` se não sobrar período) e o estorno é registrado em `payment_events` e na Atividade.
- Estornos ou chargebacks feitos direto no painel da Six7Pay também são detectados. O cron reconsulta cada pagamento confirmado a cada 6 h durante 35 dias e aplica o mesmo ajuste uma única vez.

## Sem plano ativo, o app não abre

Decisão de 30/12/2026: depois do cadastro vem a página do cartão (`dist/access-gate.mjs`), e o app só abre quando os 7 dias começam ou um pagamento é aprovado.

- A trava é do servidor: `accessLocked` em `server/card.mjs`. Sem plano ativo, toda gravação responde 402, menos as rotas de `UNLOCKED` em `server/worker.mjs` (cartão, conta, sair, relato e abrir documento compartilhado). Leitura, exportação e exclusão continuam.
- Não trava: administração, acesso liberado sem data final, e qualquer conta enquanto `SIX7PAY_CARD` estiver desligado.
- No fim do teste, com cartão e renovação ligados, há até 2 horas de tolerância enquanto a cobrança não responde.
- No app das lojas a página não mostra preço, formulário nem link de compra.
