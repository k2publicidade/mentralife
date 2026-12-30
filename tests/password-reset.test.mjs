import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/worker.mjs';
import {requestReset} from '../server/password-reset.mjs';
import {integrationDB} from './fixtures/integration-db.mjs';
const origin='https://mentra.test',old='senha-antiga-de-teste',fresh='senha-nova-de-teste',email='ana@example.test';
async function setup(t,{on=true}={}){
 const DB=integrationDB();t.after(()=>DB.sql.close());const sent=[],state={status:200},env={DB,...(on?{RESEND_API_KEY:'chave-de-teste',EMAIL_FROM:'Mentra Life <contato@example.test>'}:{})};
 t.mock.method(globalThis,'fetch',async(url,o)=>{assert.equal(url,'https://api.resend.com/emails');sent.push({...JSON.parse(o.body),key:o.headers['Idempotency-Key']});return Response.json({},{status:state.status});});
 const call=async(path,data,{cookie,source=origin}={})=>{const r=await worker.fetch(new Request(origin+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:source,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:data?JSON.stringify(data):undefined}),env);return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const account=await call('register',{name:'<b>Ana</b> Souza',email,password:old,plan:'mentra_mensal',acceptTerms:true});assert.equal(account.status,200);
 const token=()=>sent.at(-1).text.match(/#\/nova-senha\/([a-f0-9]{64})/)[1];
 return {DB,env,call,sent,state,account,token};
}
test('sem chave de e-mail: a tela não oferece e o pedido responde indisponível',async t=>{
 const {call,sent}=await setup(t,{on:false});assert.equal((await call('plans')).body.passwordEmail,false);assert.equal((await call('password/forgot',{email})).status,503);assert.equal(sent.length,0);
});
test('caminho completo: link por e-mail troca a senha uma vez e derruba os acessos; o código do cadastro continua valendo',async t=>{
 const {DB,call,sent,account,token}=await setup(t);assert.equal((await call('plans')).body.passwordEmail,true);
 DB.sql.prepare("INSERT INTO whatsapp_links(user_id,phone,linked_at) VALUES(?,'5521999990000',1)").run(account.body.user.id);
 assert.deepEqual((await call('password/forgot',{email:' ANA@example.test '})).body,{ok:true});assert.equal(sent.length,1);
 const m=sent[0];assert.deepEqual(m.to,[email]);assert.match(m.text,/60 minutos/);assert.match(m.html,/href="https:\/\/mentralife\.com\.br\/#\/nova-senha\/[a-f0-9]{64}"/);assert.doesNotMatch(m.html,/<b>Ana/);
 const secret=token();assert.equal(JSON.stringify(DB.sql.prepare('SELECT * FROM password_resets').all()).includes(secret),false,'o banco só guarda o hash');assert.equal(m.key.includes(secret),false);
 assert.equal((await call('password/reset',{token:secret,password:'curta'})).status,400,'senha curta não gasta o link');
 assert.equal((await call('password/reset',{token:secret,password:fresh},{source:'https://attacker.example'})).status,403);
 assert.equal((await call('password/reset',{token:secret,password:fresh})).status,200);
 assert.equal((await call('password/reset',{token:secret,password:'outra-senha-de-teste'})).status,410);
 assert.equal((await call('me',null,{cookie:account.cookie})).status,401);assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM whatsapp_links').get().n,0);
 assert.equal((await call('login',{email,password:old})).status,401);assert.equal((await call('login',{email,password:fresh})).status,200);
 assert.equal((await call('recover',{email,recoveryCode:account.body.recoveryCode,password:'senha-pelo-codigo-1'})).status,200);
});
test('conta inexistente recebe a mesma resposta e nada é enviado',async t=>{
 const {call,sent}=await setup(t),known=await call('password/forgot',{email}),unknown=await call('password/forgot',{email:'ninguem@example.test'});
 assert.deepEqual([known.status,known.body],[unknown.status,unknown.body]);assert.equal(sent.length,1);assert.equal((await call('password/forgot',{email:'x'})).status,400);
});
test('link vencido e token inválido não trocam a senha; limpeza diária apaga pedidos antigos',async t=>{
 const {DB,env,call,token}=await setup(t);await call('password/forgot',{email});DB.sql.prepare('UPDATE password_resets SET expires_at=?,created_at=?').run(Date.now()-1,Date.now()-2*86400000);
 for(const value of [token(),'a'.repeat(64),"' OR 1=1",null])assert.equal((await call('password/reset',{token:value,password:fresh})).status,410);assert.equal((await call('login',{email,password:old})).status,200);
 await worker.scheduled({},env);assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM password_resets').get().n,0);
});
test('trocar a senha dentro do app cancela links pendentes',async t=>{
 const {call,account,token}=await setup(t);await call('password/forgot',{email});assert.equal((await call('account/password',{currentPassword:old,password:fresh},{cookie:account.cookie})).status,200);assert.equal((await call('password/reset',{token:token(),password:'terceira-senha-teste'})).status,410);
});
test('limites: um por minuto e cinco por dia por conta; dez pedidos por endereço em 15 minutos',async t=>{
 const {env,call,sent}=await setup(t),hash=async s=>'h'+s,random=(()=>{let n=0;return()=>String(++n).padStart(64,'0');})(),now=Date.now();
 for(let i=0;i<8;i++)await requestReset(env,email,{hash,random,now:now+i*30000});assert.equal(sent.length,4,'um por minuto');
 for(let i=0;i<8;i++)await requestReset(env,email,{hash,random,now:now+(10+i*2)*60000});assert.equal(sent.length,5);
 for(let i=0;i<10;i++)assert.equal((await call('password/forgot',{email:'ninguem@example.test'})).status,200);assert.equal((await call('password/forgot',{email:'ninguem@example.test'})).status,429);
});
test('falha da Resend: tenta mais uma vez e libera novo pedido na hora',async t=>{
 const {DB,env,sent,state}=await setup(t);t.mock.method(console,'error',()=>{});state.status=500;const options={hash:async s=>s,random:()=>crypto.randomUUID(),wait:0};
 await requestReset(env,email,options);assert.equal(sent.length,2);assert.equal(sent[0].key,sent[1].key);assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM password_resets').get().n,0);
 state.status=422;await requestReset(env,email,options);assert.equal(sent.length,3,'recusa definitiva não repete');state.status=200;await requestReset(env,email,options);assert.equal(sent.length,4);
});
