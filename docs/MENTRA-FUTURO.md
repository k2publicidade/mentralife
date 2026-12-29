# Mentra Futuro

Simula uma decisão (viagem, carro, negócio, curso ou meta) com os registros da conta, compara três cenários e, só depois da confirmação, cria tarefas e compromissos.

## Para publicar

1. Aplicar as migrações antes do deploy: `npm run db:production` (cria `future_simulations`, em `0021_future.sql`). Depois, `npm run deploy:production` e o site na Vercel. O servidor precisa ir antes do site.
2. Deixar `MENTRA_FUTURO` sem valor. Nesse estado, só contas de administração veem a área, com o aviso de prévia.
3. Fazer o teste obrigatório abaixo em produção, com dados fictícios numa conta de administração criada só para isso.
4. Ligar para todos: `"MENTRA_FUTURO": "on"` em `vars` do `wrangler.production.jsonc` e novo deploy do servidor. Para desligar, retirar a variável. Planos e simulações continuam guardados.

## Teste obrigatório (Larissa, 27/12/2026)

- Conta fictícia com receitas, contas futuras, compromissos e uma meta.
- Simular uma viagem, conferir os valores e ver pelo menos dois cenários.
- Transformar um cenário em plano e conferir as tarefas em Minha Rotina, o compromisso na Agenda e os lembretes.
- Mudar um dado: o plano avisa, mas não muda sozinho. Atualizar e conferir que nada foi duplicado.

`tests/future-core.test.mjs` faz esse roteiro com `tests/fixtures/future-account.mjs`.

## Como funciona

- **Contas:** `dist/future-core.mjs`, em centavos, dia a dia. Usa saldo das contas, contas a pagar e receber, recorrências e a média dos lançamentos avulsos de até três meses completos. Baixas de contas não entram duas vezes. O que falta aparece como não informado.
- **Recomendação:** regra fixa. Exige manter o saldo mínimo escolhido pela pessoa; depois pesam os conflitos e a distância do pedido original.
- **IA:** `POST /api/future/interpret` envia só o texto da pergunta, com o consentimento de IA já existente, para reconhecer o tipo de decisão e copiar números escritos. Valores que não estão na frase são descartados. Nenhum registro da conta é enviado. Sem a IA, a pessoa escolhe o tipo e preenche.
- **Saúde:** desligada por padrão. Exige o consentimento de saúde e usa só tipo e data de consultas, no aparelho.
- **Plano:** as etapas são itens de `state.tasks` e `state.events` com `planId`. O plano guarda só a referência. Os lembretes saem de `server/reminder-plan.mjs`, conforme as preferências da pessoa.
- **Dados:** `state.future` (`consent`, `simulations`, `plans`). `future_simulations` guarda apenas quem, quando e o identificador, e é apagada em “Apagar meus dados”.

## Limite por plano

`futureLimit()` em `server/future.mjs` é o único lugar que decide. Plano com `futureMonthly` no catálogo tem esse número por mês; os demais têm uma simulação no total. O antigo `premium` (Anual) não recebe 30. Os planos novos vêm em outro PR: quando os dois se juntarem, ler o limite de `entitlement(...)`.

Mudar valores, reavaliar ou atualizar um plano usa a mesma simulação e não conta de novo. A contagem é do servidor; o cálculo é feito no aparelho.

## Pendências

- Aviso de Privacidade e Termos ainda não citam o Mentra Futuro. O texto precisa de aprovação da Larissa e revisão jurídica antes de ligar para todos.
