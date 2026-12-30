import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/worker.mjs';
import {integrationDB} from './fixtures/integration-db.mjs';
import {loadPlans} from '../server/catalog.mjs';
import {handleMessage} from '../server/whatsapp-gateway.mjs';
import {six7payReconcile} from '../server/six7pay.mjs';
import {readState} from '../server/state.mjs';
import {trialWhatsappMessage} from '../server/trial.mjs';
import {trialMessage} from '../dist/trial-guide.mjs';
import {CARD,billingInfo,cardRenewals,luhn,validCpf,cardBrand,parseCard} from '../server/card.mjs';

CARD.pollMs=0;
const KEY='ssp_test_'+'0'.repeat(40),DAY=86400000,origin='https://site.example.test',backend='https://worker.example.test',secret='a'.repeat(64);
const NUMBER='4111111111111111',CPF='52998224725';
const form=(over={})=>({plan:'mentra_mensal',acceptTerms:true,authorizeRenewal:true,
 card:{number:'4111 1111 1111 1111',holderName:'Ana Souza',expMonth:12,expYear:2030,cvv:'123'},
 client:{name:'Ana Souza',cpf:'529.982.247-25',phone:'(21) 98214-3394',address:{zip:'22775-042',street:'Rua Carlos Machado',number:'152',neighborhood:'Barra Olímpica',city:'Rio de Janeiro',state:'RJ'}},...over});

function setup(t){
 const DB=integrationDB();t.after(()=>DB.sql.close());
 const env={DB,PUBLIC_ORIGIN:origin,VERCEL_ORIGIN_SECRET:secret,SIX7PAY_API_KEY:KEY,SIX7PAY_CHECKOUT:'on',SIX7PAY_CARD:'on',SIX7PAY_ESTABLISHMENT:'440627'};
 const call=async(path,data,cookie,method)=>{const r=await worker.fetch(new Request(backend+'/api/'+path,{method:method||(data?'POST':'GET'),headers:{Origin:origin,'x-mentra-origin-secret':secret,'x-vercel-forwarded-for':'203.0.113.7',...(cookie?{Cookie:cookie}:{})},body:data?JSON.stringify(data):undefined}),env);return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const signup=async(email='ana@example.test')=>{const r=await call('register',{name:'Ana Souza',email,password:'synthetic-card-password',plan:'mentra_mensal',acceptTerms:true});assert.equal(r.status,200,JSON.stringify(r.body));return {...r,id:r.body.user.id};};
 return {DB,env,call,signup};
}
// Six7Pay falsa: guarda cada chamada (sem o corpo do cartão nos logs do teste) e responde conforme o cenário.
function six7pay(t,{verify='PAID',renew='PAID',token='tok_abc123456789',after='PAID',tokenOn='post',fee=0,reversal=()=>({status:200})}={}){
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  assert.equal(options.redirect,'manual');
  const {pathname}=new URL(url),body=options.body?JSON.parse(options.body):null;calls.push({method:options.method||'GET',path:pathname,body,key:options.headers?.['Idempotency-Key']});
  if(pathname==='/paytime/transactions'&&body.card?.create_token){
   if(verify==='UPSTREAM')return Response.json({error:{code:'PAYTIME_ERROR',message:'Falha na comunicacao com o provedor de pagamento',details:{card:'4111 1111 1111 1111',campo:'holder_document'}}},{status:422});
   if(verify==='HTTP402')return Response.json({error:{code:'CARD_REFUSED',message:'Saldo insuficiente'}},{status:402});
   return Response.json({_id:'cv'+calls.length+'x'.repeat(20),status:verify,amount:body.amount,original_amount:body.amount,establishment:{id:440627},card:{...(tokenOn==='post'?{token}:{}),first4:'4111',last4:'1111'}});
  }
  if(pathname==='/paytime/transactions'&&body.card?.token)return Response.json({_id:'rn'+calls.length+'x'.repeat(20),status:renew,amount:body.amount,original_amount:body.amount,establishment:{id:440627}});
  if(/\/reversal$/.test(pathname)){const {status}=reversal(body);return Response.json(status===200?{status:'REFUNDED'}:{error:{code:status===400?'VALIDATION_ERROR':'PAYTIME_ERROR',message:'x'}},{status});}
  if(/^\/paytime\/transactions\/[^/]+$/.test(pathname)){
   const id=pathname.split('/').pop(),sent=calls[Number(id.match(/^..(\d+)x/)?.[1])-1]?.body?.amount??100;
   return Response.json({_id:id,status:typeof after==='function'?after(calls.filter(c=>c.path===pathname).length):after,amount:sent-fee,original_amount:sent,establishment:{id:440627},card:{...(tokenOn==='none'?{}:{token}),first4_digits:'4111'}});
  }
  return new Response('{}',{status:404});
 });
 return calls;
}

test('validação do cartão, CPF e bandeira',()=>{
 assert.equal(luhn(NUMBER),true);assert.equal(luhn('4111111111111112'),false);
 assert.equal(validCpf(CPF),true);assert.equal(validCpf('11111111111'),false);assert.equal(validCpf('52998224724'),false);
 assert.equal(cardBrand(NUMBER),'Visa');assert.equal(cardBrand('5555666677778884'),'Mastercard');assert.equal(cardBrand('6362970000457013'),'Elo');assert.equal(cardBrand('378282246310005'),'Amex');
 const parsed=parseCard(form(),{name:'Ana',email:'ana@example.test'},new Date('2026-11-26'));
 assert.deepEqual(parsed.client.address,{street:'Rua Carlos Machado',number:'152',neighborhood:'Barra Olímpica',city:'Rio de Janeiro',state:'RJ',zip_code:'22775042'});
 assert.equal(parsed.client.phone,'21982143394');assert.equal(parsed.card.holder_name,'ANA SOUZA');assert.equal(parsed.view.last4,'1111');
 for(const bad of [{card:{...form().card,number:'4111111111111112'}},{card:{...form().card,expYear:2025}},{card:{...form().card,cvv:'12'}},{client:{...form().client,cpf:'111.111.111-11'}},{client:{...form().client,phone:'123'}},{client:{...form().client,address:{...form().client.address,state:'XX'}}}])
  assert.throws(()=>parseCard(form(bad),{name:'Ana',email:'a@b'},new Date('2026-11-26')),e=>e.status===400,JSON.stringify(bad).slice(0,60));
});

test('cartão verificado com R$ 1,00 estornado libera 7 dias grátis com renovação; o número nunca é gravado',async t=>{
 const {DB,call,signup}=setup(t),user=await signup(),calls=six7pay(t);
 const r=await call('card/trial',form(),user.cookie);
 assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.card.last4,'1111');assert.equal(r.body.card.brand,'Visa');
 const charge=calls.find(c=>c.body?.card?.create_token);
 assert.equal(charge.body.payment_type,'CREDIT');assert.equal(charge.body.amount,100);assert.equal(charge.body.installments,1);assert.match(charge.key,/^mentra-cv-/);
 assert.equal(charge.body.client.document,CPF);assert.equal(charge.body.client.email,'ana@example.test');assert.equal(charge.body.client.address.zip_code,'22775042');
 assert.ok(calls.some(c=>/\/reversal$/.test(c.path)&&/^estorno-cv-/.test(c.key)),'verificação estornada');
 const sub=DB.sql.prepare('SELECT * FROM subscriptions WHERE user_id=?').get(user.id);
 assert.equal(sub.status,'active');assert.equal(sub.auto_renew,1);assert.ok(Math.abs(sub.current_period_end-(Date.now()+7*DAY))<60000);assert.equal(sub.offer,'mentra_mensal');assert.equal(sub.plan,'essencial');assert.equal(sub.trial_ends_at,sub.current_period_end);
 assert.equal(DB.sql.prepare('SELECT token FROM payment_methods WHERE user_id=?').get(user.id).token,'tok_abc123456789');
 assert.equal(DB.sql.prepare("SELECT status FROM card_verifications").get().status,'reversed');
 // Nenhuma tabela guarda o número do cartão, o CVV ou o CPF em texto.
 for(const {name} of DB.sql.prepare("SELECT name FROM sqlite_master WHERE type='table'").all())
  for(const row of DB.sql.prepare(`SELECT * FROM "${name}"`).all()){const dump=JSON.stringify(row);assert.ok(!dump.includes(NUMBER),name);assert.ok(!dump.includes('"123"'),name);if(name!=='payment_methods')assert.ok(!dump.includes(CPF),name);}
 const me=await call('me',null,user.cookie);
 assert.equal(me.body.billing.inTrial,true);assert.equal(me.body.billing.autoRenew,true);assert.equal(me.body.billing.card.last4,'1111');
 assert.equal(me.body.billing.nextCharge.cents,9900);assert.equal(me.body.billing.nextCharge.at,sub.trial_ends_at);assert.equal(me.body.billing.notice,null);assert.deepEqual(me.body.usage.limits,{app:null,whatsapp:null});assert.equal(me.body.billing.trialEligible,false);
 // Segundo pedido de teste na mesma conta: recusado sem nova cobrança.
 const before=calls.length;assert.equal((await call('card/trial',form(),user.cookie)).status,409);assert.equal(calls.length,before);
});

test('o mesmo cartão ou CPF não ganha outro teste grátis em outra conta',async t=>{
 const {call,signup}=setup(t),one=await signup('a@example.test'),two=await signup('b@example.test');six7pay(t);
 assert.equal((await call('card/trial',form(),one.cookie)).status,200);
 const again=await call('card/trial',form(),two.cookie);assert.equal(again.status,409);assert.match(again.body.error,/já usou o teste grátis/);
 const otherCard=await call('card/trial',form({card:{...form().card,number:'5555666677778884'}}),two.cookie);assert.equal(otherCard.status,409,'mesmo CPF');
});

test('falha da operadora não culpa o cartão, guarda o motivo sem números e fica para conferência',async t=>{
 const {DB,call,signup}=setup(t),user=await signup();const calls=six7pay(t,{verify:'UPSTREAM'});
 const r=await call('card/trial',form(),user.cookie);assert.equal(r.status,502);assert.doesNotMatch(r.body.error,/recusado|outro cartão/);assert.match(r.body.error,/não é com o seu cartão/);
 assert.equal(calls[0].body.card.holder_document,CPF);
 const row=DB.sql.prepare('SELECT status,detail FROM card_verifications').get();assert.equal(row.status,'unknown');assert.match(row.detail,/PAYTIME_ERROR.*holder_document/);assert.doesNotMatch(row.detail,/4111|1111/);
 assert.equal((await call('me',null,user.cookie)).body.accessLocked,true);
});

// Caso real de 30/12/2026: a Six7Pay responde PENDING, o banco aprova e a confirmação só aparece na consulta.
test('PENDING seguido de aprovação libera os 7 dias, devolve o R$ 1,00 e aceita o token vindo da consulta',async t=>{
 const {DB,call,signup}=setup(t),user=await signup(),calls=six7pay(t,{verify:'PENDING',tokenOn:'get',after:n=>n<3?'PENDING':'PAID'});
 const r=await call('card/trial',form(),user.cookie);assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(calls.filter(c=>c.body?.card?.create_token).length,1);assert.equal(calls.filter(c=>/\/reversal$/.test(c.path)).length,1);
 assert.equal(DB.sql.prepare('SELECT status FROM card_verifications').get().status,'reversed');
 assert.equal(DB.sql.prepare('SELECT token FROM payment_methods').get().token,'tok_abc123456789');
 assert.equal((await call('me',null,user.cookie)).body.accessLocked,false);
});

test('sem confirmação no prazo não vira recusa, e o cron devolve o R$ 1,00 quando o banco aprova',async t=>{
 const {DB,env,call,signup}=setup(t),user=await signup();let calls=six7pay(t,{verify:'PENDING',after:'PENDING'});
 const r=await call('card/trial',form(),user.cookie);assert.equal(r.status,502);assert.doesNotMatch(r.body.error,/recusad/);
 assert.equal(DB.sql.prepare('SELECT status FROM card_verifications').get().status,'unknown');
 const later=Date.now()+3*60000;await cardRenewals(env,later);assert.equal(calls.filter(c=>/\/reversal$/.test(c.path)).length,0,'ainda em processamento: nada a devolver');
 // A linha que a versão anterior gravou como recusa também é conferida.
 DB.sql.exec("UPDATE card_verifications SET status='failed',detail='PENDING'");
 t.mock.restoreAll();calls=six7pay(t,{after:'PAID'});
 await cardRenewals(env,later+60000);assert.equal(calls.filter(c=>/\/reversal$/.test(c.path)).length,1);
 assert.equal(DB.sql.prepare('SELECT status FROM card_verifications').get().status,'reversed');
 await cardRenewals(env,later+300000);assert.equal(calls.filter(c=>/\/reversal$/.test(c.path)).length,1,'devolve uma vez só');
});

test('estorno: só pedido inválido tenta outro formato; outra recusa fica pendente e o cron tenta de novo',async t=>{
 const {DB,env,call,signup}=setup(t),user=await signup();
 let calls=six7pay(t,{reversal:body=>({status:body.amount?200:400})});assert.equal((await call('card/trial',form(),user.cookie)).status,200);
 let sent=calls.filter(c=>/\/reversal$/.test(c.path));assert.deepEqual(sent.map(c=>c.body),[{use_account:true},{amount:100}]);assert.equal(new Set(sent.map(c=>c.key)).size,2);
 assert.equal(DB.sql.prepare('SELECT status FROM card_verifications').get().status,'reversed');
 t.mock.restoreAll();calls=six7pay(t,{reversal:()=>({status:422})});DB.sql.exec("UPDATE card_verifications SET status='reversal_pending'");
 await cardRenewals(env,Date.now()+3*60000);sent=calls.filter(c=>/\/reversal$/.test(c.path));assert.equal(sent.length,1);
 assert.equal(DB.sql.prepare('SELECT status FROM card_verifications').get().status,'reversal_pending');
});

test('aprovado sem token devolve o valor e não diz que o cartão foi recusado',async t=>{
 const {DB,call,signup}=setup(t),user=await signup(),calls=six7pay(t,{verify:'PENDING',tokenOn:'none'});
 const r=await call('card/trial',form(),user.cookie);assert.equal(r.status,502);assert.match(r.body.error,/aprovou/);assert.doesNotMatch(r.body.error,/recusad/);
 assert.equal(calls.filter(c=>/\/reversal$/.test(c.path)).length,1);assert.deepEqual({...DB.sql.prepare('SELECT status,detail FROM card_verifications').get()},{status:'reversed',detail:'sem token'});
});

test('cobrança cheia (anual, 12x): PENDING seguido de aprovação libera na hora; sem confirmação fica em análise e o cron conclui',async t=>{
 for(const quick of [true,false]){
  const {DB,env,call,signup}=setup(t),user=await signup();let status=quick?'PAID':'PENDING';
  // A verificação de R$ 1,00 é confirmada; a cobrança do plano segue o cenário.
  const calls=six7pay(t,{renew:'PENDING',after:()=>status,fee:900});
  DB.sql.prepare("INSERT INTO payment_events(event_id,user_id,payload,created_at) VALUES('old',?,'{}',1)").run(user.id);
  const r=await call('card',form({plan:'mentra_anual'}),user.cookie);assert.equal(r.status,200,JSON.stringify(r.body));
  const charge=calls.filter(c=>c.body?.card?.token);assert.equal(charge.length,1);assert.equal(charge[0].body.amount,58800);assert.equal(charge[0].body.installments,12);
  assert.equal(r.body.charged,quick);assert.equal(r.body.pending,!quick);
  if(!quick){
   assert.equal(DB.sql.prepare('SELECT status FROM six7pay_orders').get().status,'pending');
   status='PAID';DB.sql.exec('UPDATE six7pay_orders SET checked_at=0');await six7payReconcile(env);
   assert.equal(calls.filter(c=>c.body?.card?.token).length,1,'nunca cobra de novo');
  }
  assert.equal(DB.sql.prepare('SELECT status FROM six7pay_orders').get().status,'paid');
  const me=await call('me',null,user.cookie);assert.equal(me.body.accessLocked,false);assert.equal(me.body.billing.renewalError,null);
  t.mock.restoreAll();
 }
});

test('no fim do teste, cobrança em análise não tranca o app; se o banco recusar depois, o aviso muda',async t=>{
 const {DB,env,call,signup}=setup(t),user=await signup();six7pay(t);await call('card/trial',form(),user.cookie);
 DB.sql.prepare('UPDATE subscriptions SET current_period_end=?,trial_ends_at=? WHERE user_id=?').run(Date.now()-1000,Date.now()-1000,user.id);
 t.mock.restoreAll();const calls=six7pay(t,{renew:'PENDING',after:'FAILED'});await cardRenewals(env);
 let me=await call('me',null,user.cookie);assert.match(me.body.billing.renewalError,/análise/);assert.equal(me.body.accessLocked,false);
 DB.sql.exec('UPDATE six7pay_orders SET checked_at=0');await six7payReconcile(env);
 me=await call('me',null,user.cookie);assert.equal(me.body.billing.renewalError,'Cartão recusado.');assert.equal(me.body.accessLocked,true);assert.equal(calls.filter(c=>c.body?.card?.token).length,1);
});

test('cartão recusado ou sem autorização de renovação não libera nada',async t=>{
 const {DB,call,signup}=setup(t),user=await signup();
 let calls=six7pay(t,{verify:'HTTP402'});
 const refused=await call('card/trial',form(),user.cookie);assert.equal(refused.status,402);assert.match(refused.body.error,/recusado: Saldo insuficiente/);
 assert.equal(DB.sql.prepare('SELECT status FROM subscriptions WHERE user_id=?').get(user.id).status,'pending');assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM payment_methods').get().n,0);
 t.mock.restoreAll();calls=six7pay(t,{verify:'PENDING',after:'FAILED'});
 const pending=await call('card/trial',form(),user.cookie);assert.equal(pending.status,402);assert.match(pending.body.error,/recusado pelo banco/);
 const before=calls.length;
 assert.equal((await call('card/trial',form({authorizeRenewal:false}),user.cookie)).status,400);
 assert.equal((await call('card/trial',form({card:{...form().card,number:'4111111111111112'}}),user.cookie)).status,400);
 assert.equal(calls.length,before,'dados inválidos não chegam à Six7Pay');
});

test('no fim do teste a renovação cobra o plano pelo token e soma o período; antes do fim não cobra nada',async t=>{
 const {DB,env,call,signup}=setup(t),user=await signup(),calls=six7pay(t);
 await call('card/trial',form(),user.cookie);
 const end=DB.sql.prepare('SELECT trial_ends_at t FROM subscriptions WHERE user_id=?').get(user.id).t;
 // Uma hora antes do fim ainda é teste grátis: nenhuma cobrança.
 await cardRenewals(env,end-3600000);assert.equal(calls.filter(c=>c.body?.card?.token).length,0);
 await cardRenewals(env,end+1);
 const charge=calls.find(c=>c.body?.card?.token);
 assert.equal(charge.body.amount,9900);assert.deepEqual(charge.body.card,{token:'tok_abc123456789'});assert.equal(charge.body.client.document,CPF);
 const order=DB.sql.prepare("SELECT * FROM six7pay_orders WHERE method='card'").get();assert.equal(order.status,'paid');assert.equal(order.amount,9900);assert.equal(order.offer,'mentra_mensal');
 const sub=DB.sql.prepare('SELECT * FROM subscriptions WHERE user_id=?').get(user.id);assert.equal(sub.current_period_end,end+1+30*DAY);assert.equal(sub.renewal_attempts,0);
 // Cron de novo antes do vencimento: nada é cobrado. Nas renovações, a cobrança sai até 2 h antes.
 const count=calls.length;await cardRenewals(env,end+DAY);assert.equal(calls.length,count);
 await cardRenewals(env,sub.current_period_end-3600000);assert.equal(calls.filter(c=>c.body?.card?.token).length,2);
 // A renovação no cartão entra no direito de arrependimento como qualquer pagamento.
 const w=await call('six7pay/withdraw',{confirm:true},user.cookie);assert.equal(w.status,200,JSON.stringify(w.body));
});

test('renovação recusada tenta de novo em 1, 2 e 3 dias e depois para; cancelar evita a cobrança',async t=>{
 const {DB,env,call,signup}=setup(t),user=await signup();let calls=six7pay(t);
 await call('card/trial',form(),user.cookie);t.mock.restoreAll();calls=six7pay(t,{renew:'REFUSED'});
 const now=Date.now();DB.sql.prepare('UPDATE subscriptions SET current_period_end=? WHERE user_id=?').run(now-1000,user.id);
 for(const [attempt,wait] of [[1,1],[2,2],[3,3],[4,null]]){
  const at=DB.sql.prepare('SELECT renewal_next_at FROM subscriptions WHERE user_id=?').get(user.id).renewal_next_at??now;
  await cardRenewals(env,at+1);
  const sub=DB.sql.prepare('SELECT * FROM subscriptions WHERE user_id=?').get(user.id);
  assert.equal(sub.renewal_attempts,attempt);assert.match(sub.renewal_error,/recusado/);
  if(wait)assert.equal(sub.renewal_next_at,at+1+wait*DAY);else assert.equal(sub.renewal_next_at,null);
 }
 const tries=calls.filter(c=>c.body?.card?.token).length;assert.equal(tries,4);
 await cardRenewals(env,now+30*DAY);assert.equal(calls.filter(c=>c.body?.card?.token).length,4,'parou depois da 4ª tentativa');
 const me=await call('me',null,user.cookie);assert.match(me.body.billing.renewalError,/recusado/);
 // Outra conta: cancela a renovação durante o teste e nada é cobrado no fim.
 const other=setup(t),u2=await other.signup('c@example.test');t.mock.restoreAll();const c2=six7pay(t);
 await other.call('card/trial',form({card:{...form().card,number:'5555666677778884'},client:{...form().client,cpf:'11144477735'}}),u2.cookie);
 assert.equal((await other.call('card/renewal',{autoRenew:false},u2.cookie)).status,200);
 assert.equal((await other.call('me',null,u2.cookie)).body.billing.nextCharge,null);
 other.DB.sql.prepare('UPDATE subscriptions SET current_period_end=? WHERE user_id=?').run(Date.now()-1,u2.id);await cardRenewals(other.env);
 assert.equal(c2.filter(c=>c.body?.card?.token).length,0);
 assert.equal((await other.call('card',null,u2.cookie,'DELETE')).status,200);assert.equal(other.DB.sql.prepare('SELECT COUNT(*) n FROM payment_methods').get().n,0);
});

test('excluir a conta apaga o cartão, mas mantém o bloqueio de novo teste (só HMAC)',async t=>{
 const {DB,call,signup}=setup(t),user=await signup();six7pay(t);
 await call('card/trial',form(),user.cookie);
 const del=await call('account',{password:'synthetic-card-password',confirmed:true},user.cookie,'DELETE');assert.equal(del.status,200,JSON.stringify(del.body));
 assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM payment_methods').get().n,0);
 const claims=DB.sql.prepare('SELECT key FROM trial_claims').all();assert.equal(claims.length,2);for(const c of claims)assert.match(c.key,/^[a-f0-9]{64}$/);
});

test('sem SIX7PAY_CARD=on o cartão fica desligado',async t=>{
 const {env,call,signup}=setup(t);env.SIX7PAY_CARD='off';const user=await signup();six7pay(t);
 assert.equal((await call('card/trial',form(),user.cookie)).status,503);
 assert.equal((await call('me',null,user.cookie)).body.billing.cardEnabled,false);
});

test('quem já pagou antes não ganha teste: "Assinar com cartão" cobra o plano na hora e liga a renovação',async t=>{
 const {DB,call,signup}=setup(t),user=await signup();const calls=six7pay(t);
 DB.sql.prepare("INSERT INTO payment_events(event_id,user_id,payload,created_at) VALUES('old',?,'{}',0)").run(user.id);
 const me=await call('me',null,user.cookie);assert.equal(me.body.billing.trialEligible,false);
 assert.equal((await call('card/trial',form(),user.cookie)).status,409);
 const r=await call('card',form({plan:'mentra_mensal'}),user.cookie);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.charged,true);
 assert.equal(calls.filter(c=>c.body?.card?.token).at(-1).body.amount,9900,'preço normal: já pagou antes');
 const sub=DB.sql.prepare('SELECT * FROM subscriptions WHERE user_id=?').get(user.id);
 assert.equal(sub.status,'active');assert.equal(sub.auto_renew,1);assert.ok(sub.current_period_end>Date.now()+29*DAY);assert.equal(sub.trial_ends_at,null);
 // Sem plano escolhido e sem acesso ativo, nada é cobrado.
 const other=setup(t),u2=await other.signup('d@example.test');
 assert.equal((await other.call('card',form({plan:undefined,card:{...form().card,number:'5555666677778884'}}),u2.cookie)).status,400);
});

test('mensagens do teste no WhatsApp: uma por dia, junto da resposta, sem repetir o que chegou no celular',async t=>{
 const {DB,env,call,signup}=setup(t),user=await signup();six7pay(t);
 await call('card/trial',form({plan:'mentra_anual'}),user.cookie);
 const plans=(await loadPlans(DB)).plans,person={id:user.id,name:'Ana Souza'},end=DB.sql.prepare('SELECT trial_ends_at t FROM subscriptions').get().t;
 // Meio-dia em São Paulo, no 5º dia do calendário.
 const start=new Date(end-7*DAY-3*3600000).toISOString().slice(0,10),noon=Date.parse(start+'T15:00:00Z'),fifth=noon+4*DAY,state={messages:[]};
 const info=await billingInfo(env,person,plans,fifth);assert.equal(info.notice,null,'nada na página');assert.equal(info.nextCharge.cents,58800);assert.equal(info.nextCharge.installments,12);
 const m=await trialWhatsappMessage(env,person,state,fifth);assert.equal(m.text,trialMessage(5,{name:'Ana'}));
 assert.equal(await trialWhatsappMessage(env,person,{messages:[m]},fifth),null,'uma vez só');
 assert.equal(await trialWhatsappMessage(env,person,state,fifth-6*3600000),null,'antes das 8h, não');
 assert.equal(await trialWhatsappMessage(env,person,state,noon+7*DAY),null,'depois do teste, não');
 const due=fifth-4*3600000;DB.sql.prepare("INSERT INTO reminder_jobs(id,user_id,due_at,url,status,created_at) VALUES('j',?,?,'/#/mentra','pending',0)").run(user.id,due);
 DB.sql.prepare("INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,created_at) VALUES('s',?,'https://x.test','p','a',0)").run(user.id);DB.sql.prepare("INSERT INTO push_deliveries(job_id,subscription_id,status) VALUES('j','s','accepted')").run();
 assert.equal(await trialWhatsappMessage(env,person,state,fifth),null,'já chegou no celular hoje');assert.ok(await trialWhatsappMessage(env,person,state,fifth-2*DAY));
 DB.sql.prepare("INSERT INTO reminder_settings VALUES(?,1,'{\"daily\":false}',0)").run(user.id);assert.equal(await trialWhatsappMessage(env,person,state,fifth-2*DAY),null,'quem desligou não recebe');
 // Anual já pago: aviso 30 dias antes de renovar.
 DB.sql.prepare('UPDATE subscriptions SET auto_renew=1,current_period_end=?').run(end+365*DAY);
 assert.equal((await billingInfo(env,person,plans,end+334*DAY)).notice,null);assert.equal((await billingInfo(env,person,plans,end+335*DAY)).notice.kind,'annual');
});

test('trocar de plano: no teste muda a primeira cobrança; com plano pago vale na próxima, sem mexer nos dias atuais',async t=>{
 const {DB,env,call,signup}=setup(t),user=await signup(),calls=six7pay(t),choose=(plan,extra={})=>call('card/plan',{plan,authorizeRenewal:true,...extra},user.cookie);
 assert.equal((await choose('mentra_trimestral')).status,409,'sem cartão');
 await call('card/trial',form(),user.cookie);
 assert.equal((await choose('premium')).status,400,'fora da venda');assert.equal((await choose('mentra_trimestral',{authorizeRenewal:false})).status,400);
 assert.equal((await choose('mentra_trimestral')).status,200);
 let me=(await call('me',null,user.cookie)).body;assert.equal(me.billing.nextCharge.cents,19500);assert.equal(me.billing.inTrial,true);assert.equal(me.usage.limits.whatsapp,null,'segue no teste');
 const end=me.billing.trialEndsAt;await cardRenewals(env,end+1);
 let sub=DB.sql.prepare('SELECT * FROM subscriptions').get();assert.equal(sub.offer,'mentra_trimestral');
 // Já no plano pago (fim do teste no passado).
 DB.sql.prepare('UPDATE subscriptions SET trial_ends_at=1').run();
 const change=await choose('mentra_mensal');assert.equal(change.status,200);assert.equal(change.body.startsAt,sub.current_period_end);
 me=(await call('me',null,user.cookie)).body;assert.equal(me.subscription.plan,'mentra_trimestral');assert.equal(me.usage.limits.whatsapp,null);assert.equal(me.billing.nextCharge.cents,9900);
 await cardRenewals(env,sub.current_period_end-1000);
 sub=DB.sql.prepare('SELECT * FROM subscriptions').get();assert.equal(sub.offer,'mentra_mensal');assert.equal(sub.renewal_offer,null);
 assert.deepEqual(calls.filter(c=>c.body?.card?.token).map(c=>c.body.amount),[19500,9900]);
});

test('quem assinou antes não é cobrado sem escolher um plano novo',async t=>{
 const {DB,env,call,signup}=setup(t),user=await signup(),calls=six7pay(t);
 await call('card/trial',form(),user.cookie);
 // Assinante anterior: anual em vigor, renovação automática ligada, sem oferta.
 const end=Date.now()+DAY;DB.sql.prepare("UPDATE subscriptions SET plan='premium',offer=NULL,trial_ends_at=NULL,current_period_end=?").run(end);
 let me=(await call('me',null,user.cookie)).body;assert.equal(me.billing.nextCharge,null);assert.equal(me.billing.notice.kind,'legacy');assert.equal(me.usage.limits.app,2000);
 await cardRenewals(env,end+1);assert.equal(calls.filter(c=>c.body?.card?.token).length,0);
 assert.equal((await call('card/renewal',{autoRenew:true},user.cookie)).status,409);
 // Escolhe: vale ao fim do período contratado.
 assert.equal((await call('card/plan',{plan:'mentra_trimestral',authorizeRenewal:true},user.cookie)).body.startsAt,end);
 await cardRenewals(env,end+1);assert.equal(calls.filter(c=>c.body?.card?.token).at(-1).body.amount,19500);
 // Sem acesso ativo, a escolha cobra na hora.
 DB.sql.prepare("UPDATE subscriptions SET offer=NULL,current_period_end=?").run(Date.now()-DAY);
 const now=await call('card/plan',{plan:'mentra_mensal',authorizeRenewal:true},user.cookie);assert.equal(now.status,200,JSON.stringify(now.body));assert.equal(now.body.charged,true);
 assert.equal(DB.sql.prepare('SELECT offer FROM subscriptions').get().offer,'mentra_mensal');
});

test('os 7 dias do teste de ponta a ponta: cadastro, cartão, app, WhatsApp, aviso, cobrança e limites do plano',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse(new Date().toISOString().slice(0,10)+'T15:00:00Z')}); // meio-dia em São Paulo
 const {DB,env,call,signup}=setup(t),user=await signup(),payments=six7pay(t),pay=globalThis.fetch;
 Object.assign(env,{DEEPSEEK_API_KEY:'x'});
 t.mock.method(globalThis,'fetch',async(url,options)=>String(url).includes('deepseek')?Response.json({choices:[{finish_reason:'stop',message:{content:'ok'}}]}):pay(url,options));
 const chat=()=>call('chat',{messages:[{role:'user',content:'Oi'}]},user.cookie);
 assert.equal((await call('six7pay/checkout',{plan:'mentra_mensal',acceptTerms:true},user.cookie)).status,410,'PIX desligado');
 assert.equal((await chat()).status,402,'sem cartão, sem teste');
 assert.equal((await call('card/trial',form({plan:'mentra_trimestral'}),user.cookie)).status,200);
 assert.equal((await chat()).body.usage.app,1);
 const plans=(await loadPlans(DB)).plans,end=DB.sql.prepare('SELECT trial_ends_at t FROM subscriptions').get().t;let n=0;
 DB.sql.prepare('INSERT INTO whatsapp_links(user_id,phone,linked_at) VALUES(?,?,0)').run(user.id,'5521900000000');
 const whatsapp=()=>handleMessage(env,{id:'m'+(++n),from:'5521900000000',timestamp:Date.now(),kind:'text',text:'Oi'},plans);
 assert.equal(await whatsapp(),'ok');
 // Quinto dia: a resposta leva a mensagem da Mentra uma vez, e ela fica na conversa.
 DB.sql.prepare('UPDATE subscriptions SET current_period_end=?,trial_ends_at=?').run(Date.now()+3*DAY,Date.now()+3*DAY);
 assert.match(await whatsapp(),/^ok\n\nAna, estou adorando/);assert.equal(await whatsapp(),'ok');assert.match(JSON.stringify((await readState(DB,user.id)).data.messages),/estou adorando/);
 DB.sql.prepare('UPDATE plan_usage SET whatsapp=9000,app=9000').run();
 assert.equal(await whatsapp(),'ok','sem limite no teste');assert.equal((await chat()).status,200);
 // Fim do teste: cobra o trimestral em 3x e continua sem limite.
 DB.sql.prepare('UPDATE subscriptions SET current_period_end=?,trial_ends_at=?').run(Date.now()-1,Date.now()-1);
 assert.equal((await chat()).status,403);await cardRenewals(env);
 assert.equal(payments.filter(c=>c.body?.card?.token).at(-1).body.amount,19500);assert.equal(payments.filter(c=>c.body?.card?.token).at(-1).body.installments,3);
 const after=await chat();assert.equal(after.body.usage.app,1);assert.deepEqual(after.body.usage.limits,{app:null,whatsapp:null});
 assert.equal(await whatsapp(),'ok');assert.ok(end);
});
