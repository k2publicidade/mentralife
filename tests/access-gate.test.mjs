import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/worker.mjs';
import {integrationDB} from './fixtures/integration-db.mjs';
import {gateMarkup} from '../dist/access-gate.mjs';
import {needsPlanPrompt} from '../dist/plan-prompt.mjs';

const origin='https://site.example.test',DAY=86400000,password='synthetic-gate-password';
const state={tasks:[],events:[],records:[],documents:[],inbox:[],messages:[],profile:{}};
async function setup(t,card='on'){
 const DB=integrationDB();t.after(()=>DB.sql.close());
 const env={DB,SIX7PAY_API_KEY:'ssp_test_'+'0'.repeat(40),SIX7PAY_CHECKOUT:'on',SIX7PAY_CARD:card,DEEPSEEK_API_KEY:'x',MENTRA_FUTURO:'on'};let cookie='';
 const call=async(path,data,method)=>{const r=await worker.fetch(new Request(origin+'/api/'+path,{method:method||(data?'POST':'GET'),headers:{Origin:origin,Cookie:cookie},body:data?JSON.stringify(data):undefined}),env);const set=r.headers.get('set-cookie');if(set)cookie=set.split(';')[0];return {status:r.status,body:await r.json()};};
 assert.equal((await call('register',{name:'Ana Souza',email:'ana@example.test',password,plan:'mentra_mensal',acceptTerms:true})).status,200);
 return {DB,env,call,sub:(status,end,extra='')=>DB.sql.prepare(`UPDATE subscriptions SET status=?,current_period_end=?${extra}`).run(status,end)};
}
const locked=async call=>(await call('me')).body.accessLocked;

test('conta sem cartão não grava nem usa nenhuma área no servidor, mas cuida da conta e dos dados',async t=>{
 const {call}=await setup(t);assert.equal(await locked(call),true);
 for(const [path,data,method] of [['state',{data:state,revision:0},'PUT'],['chat',{message:'oi'}],['future/simulations',{}],['future/interpret',{question:'viajar'}],['whatsapp/link',{}],['document-shares',{}],['calendar/connect',{}],['push/settings',{enabled:true},'PUT']])
  assert.equal((await call(path,data,method)).status,402,path);
 for(const path of ['state','account/export','feedback'])assert.equal((await call(path)).status,200,path);
 assert.notEqual((await call('card/trial',{})).status,402);
 assert.equal((await call('account/consents',{ai:true})).status,200);
 assert.equal((await call('account/erase',{password,confirmed:true})).status,200);
 assert.equal((await call('account',{password,confirmed:true},'DELETE')).status,200);
});

test('teste ou plano ativo abre; vencido, cancelado e cobrança recusada fecham; administração nunca trava',async t=>{
 const {DB,call,sub}=await setup(t),now=Date.now();
 sub('active',now+DAY);assert.equal(await locked(call),false);assert.equal((await call('state',{data:state,revision:0},'PUT')).status,200);
 sub('active',null);assert.equal(await locked(call),false);
 sub('active',now-60000);assert.equal(await locked(call),true,'sem cartão, venceu');
 sub('canceled',null);assert.equal(await locked(call),true);
 const id=DB.sql.prepare('SELECT id FROM users').get().id;
 DB.sql.prepare("INSERT INTO payment_methods(user_id,token,brand,last4,exp_month,exp_year,holder_name,fingerprint,client,authorized_at,created_at,updated_at) VALUES(?,'tok','Visa','1111',12,2030,'ANA','f','{}',1,1,1)").run(id);
 sub('active',now-60000,',auto_renew=1,renewal_error=NULL');assert.equal(await locked(call),false,'cobrança do fim do teste ainda em curso');
 sub('active',now-3*3600000);assert.equal(await locked(call),true);
 sub('active',now-60000,",renewal_error='Cartão recusado.'");assert.equal(await locked(call),true);
 DB.sql.prepare("UPDATE users SET role='admin'").run();assert.equal(await locked(call),false);
});

test('com o cartão desligado nada trava',async t=>{const {call}=await setup(t,'off');assert.equal(await locked(call),false);assert.equal((await call('state',{data:state,revision:0},'PUT')).status,200);});

test('a página pede o cartão no site e não vende no app das lojas',async t=>{
 const {call,sub}=await setup(t),me=(await call('me')).body;
 const web=gateMarkup(me);assert.match(web,/Falta só um passo, Ana/);assert.match(web,/data-mode="trial"/);assert.match(web,/data-gate-mode="subscribe"/);assert.match(web,/id="platform-delete"/);assert.match(web,/data-account="export"/);assert.match(web,/data-gate="logout"/);
 assert.match(gateMarkup(me,{mode:'subscribe'}),/data-mode="subscribe"/);
 const app=gateMarkup(me,{native:true});assert.doesNotMatch(app,/R\$|card-form|href=|\bpagar|comprar/i);assert.match(app,/Verificar de novo/);assert.match(app,/id="platform-delete"/);
 assert.equal(needsPlanPrompt(me),false);
 sub('canceled',null,',trial_ends_at=1');const old=gateMarkup((await call('me')).body);assert.match(old,/Seu acesso está pausado/);assert.match(old,/data-mode="subscribe"/);
 assert.doesNotMatch(gateMarkup({...me,user:{...me.user,name:'<b>x</b>'}}),/<b>x/);
});
