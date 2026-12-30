import test from 'node:test';
import assert from 'node:assert/strict';
import {integrationDB} from './fixtures/integration-db.mjs';
import {processEmails,subscriptionEmail,emailConfigured} from '../server/email.mjs';

const DAY=86400000,now=Date.parse('2027-01-10T15:00:00Z');
function setup(t,{status=200}={}){
 const DB=integrationDB();t.after(()=>DB.sql.close());const env={DB,RESEND_API_KEY:'chave-de-teste',EMAIL_FROM:'Mentra Life <contato@example.test>'},sent=[],state={status};
 t.mock.method(globalThis,'fetch',async(url,o)=>{assert.equal(url,'https://api.resend.com/emails');sent.push({...JSON.parse(o.body),key:o.headers['Idempotency-Key']});return Response.json({id:'x'},{status:state.status});});
 DB.sql.prepare("INSERT INTO users(id,email,name,password_hash,salt,role,created_at) VALUES('u','ana@example.test','<b>Ana Souza','h','s','user',0)").run();
 DB.sql.prepare("INSERT OR REPLACE INTO subscriptions(user_id,plan,offer,status,current_period_end,trial_ends_at,auto_renew) VALUES('u','premium','mentra_anual','active',?,?,1)").run(now+7*DAY,now+7*DAY);
 DB.sql.prepare("INSERT INTO payment_methods(user_id,token,brand,last4,exp_month,exp_year,holder_name,fingerprint,client,authorized_at,created_at,updated_at) VALUES('u','t','Visa','1111',12,2030,'A','f','{}',0,0,0)").run();
 return {DB,env,sent,state};
}
test('e-mail desligado sem chave: nada sai',async t=>{const {env,sent}=setup(t);assert.equal(emailConfigured({}),false);await processEmails({...env,RESEND_API_KEY:''},{now});assert.equal(sent.length,0);});
test('confirmação da adesão: início, data, valor, frequência e cancelamento, uma vez só',async t=>{
 const {env,sent}=setup(t);assert.deepEqual(await processEmails(env,{now}),{sent:1});await processEmails(env,{now:now+DAY});assert.equal(sent.length,1);
 const m=sent[0];assert.deepEqual(m.to,['ana@example.test']);for(const x of [/10\/01\/2027/,/17\/01\/2027/,/12x de R\$\s49/,/588/,/a cada ano/,/final 1111/,/cancelar/,/#\/planos/])assert.match(m.text,x);
 assert.doesNotMatch(m.html,/<b>Ana/);assert.match(m.html,/&lt;b&gt;Ana/);
});
test('quem cancelou não recebe; falha passageira tenta de novo, com espera e limite',async t=>{
 const {DB,env,sent,state}=setup(t,{status:503});await processEmails(env,{now});await processEmails(env,{now:now+60000});assert.equal(sent.length,1,'espera antes de repetir');
 state.status=200;assert.equal((await processEmails(env,{now:now+41*60000})).sent,1);assert.equal(sent[0].key,sent[1].key,'mesma chave: a Resend não duplica');
 DB.sql.prepare('DELETE FROM subscription_emails').run();DB.sql.prepare('UPDATE subscriptions SET auto_renew=0').run();assert.equal((await processEmails(env,{now})).sent,0);
});
test('anual: aviso 30 dias antes de renovar; mensal não recebe',async t=>{
 const {DB,env,sent}=setup(t);DB.sql.prepare('UPDATE subscriptions SET trial_ends_at=?,current_period_end=?').run(now-DAY,now+31*DAY);await processEmails(env,{now});assert.equal(sent.length,0);
 await processEmails(env,{now:now+DAY});assert.equal(sent.length,1);assert.match(sent[0].subject,/renova em 10\/02\/2027/);assert.match(sent[0].text,/cancele antes dessa data/);
 DB.sql.prepare("UPDATE subscriptions SET offer='mentra_mensal'").run();DB.sql.prepare('DELETE FROM subscription_emails').run();await processEmails(env,{now:now+2*DAY});assert.equal(sent.length,1);
 assert.ok(subscriptionEmail('annual',{name:'Ana',plan:{name:'Anual',days:365,priceCents:58800,installments:12},at:now}).html);
});
