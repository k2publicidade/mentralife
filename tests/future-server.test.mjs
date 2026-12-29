import test from 'node:test';
import assert from 'node:assert/strict';
import {integrationDB} from './fixtures/integration-db.mjs';
import {futureRoutes,futureInfo,futureLimit,cleanInterpretation,numbersIn} from '../server/future.mjs';
const plans=[{id:'essencial'}],user={id:'a',role:'user'};
function setup(t,{on=true,consent=true}={}){const DB=integrationDB({consents:consent});t.after(()=>DB.sql.close());for(const id of ['a','b']){DB.sql.prepare('INSERT INTO users(id,email,name,password_hash,salt,created_at,ai_consent_at) VALUES(?,?,?,?,?,?,?)').run(id,id+'@test.test',id,'x','x',Date.now(),consent?1:null);DB.sql.prepare("INSERT INTO subscriptions(user_id,plan,status) VALUES(?,'premium','active')").run(id);}return {DB,DEEPSEEK_API_KEY:'synthetic-only',...(on?{MENTRA_FUTURO:'on'}:{})};}
const post=(path,data)=>new Request('https://app.test/api/future/'+path,{method:'POST',body:JSON.stringify(data)});
const call=(env,path,data,options,who=user)=>futureRoutes(post(path,data),env,who,plans,options);
const count=env=>env.DB.sql.prepare('SELECT COUNT(*) n FROM future_simulations').get().n;

test('desligado: clientes não veem nem usam; administração vê como prévia',async t=>{
 const env=setup(t,{on:false});assert.deepEqual(await futureInfo(env,user,plans),{enabled:false});await assert.rejects(call(env,'simulations',{requestId:'pedido-0001'}),{status:404});
 const admin=await futureInfo(env,{id:'a',role:'admin'},plans);assert.equal(admin.enabled,true);assert.equal(admin.preview,true);
});
test('tabela ausente não derruba o login',async t=>{const env=setup(t);env.DB.sql.exec('DROP TABLE future_simulations');t.mock.method(console,'error',()=>{});assert.deepEqual(await futureInfo(env,user,plans),{enabled:false});});
test('sem trava de plano por enquanto: conta sem assinatura simula, e repetir a mesma simulação conta uma vez',async t=>{
 const env=setup(t);env.DB.sql.exec("UPDATE subscriptions SET status='canceled' WHERE user_id='a'");
 const bodies=await Promise.all(['pedido-0001','pedido-0002','pedido-0001'].map(async requestId=>(await call(env,'simulations',{requestId})).json()));
 assert.ok(bodies.every(b=>b.limit===null&&b.remaining===null));assert.equal(count(env),2);assert.deepEqual(futureLimit(),{limit:null,period:'month'});
 assert.equal((await futureInfo(env,{id:'b',role:'user'})).used,0);await assert.rejects(call(env,'simulations',{requestId:'x'}),{status:400});
 const fetcher=()=>{throw Error('sem assinatura a IA não é chamada');};assert.equal((await (await call(env,'interpret',{question:'Quero viajar',today:'2026-12-29'},{fetcher})).json()).available,false);
});
test('IA recebe só a pergunta, com consentimento, e não acrescenta valores',async t=>{
 const env=setup(t);let sent;env.DB.sql.prepare('INSERT INTO user_states VALUES(?,?,1,?)').run('a',JSON.stringify({segredo:'saldo e saúde'}),1);
 const fetcher=async(_u,o)=>{sent=o.body;return Response.json({choices:[{message:{content:JSON.stringify({decision:'viagem',values:{custo:4000,dias:9,data:'2027-03-15',piso:500}})}}]});};
 const body=await (await call(env,'interpret',{question:'Quero viajar em março e gastar 4 mil',today:'2026-12-29'},{fetcher})).json();
 assert.deepEqual(body,{decision:'viagem',values:{custo:4000},available:true});assert.ok(!sent.includes('saldo e saúde'));
 const down=await (await call(env,'interpret',{question:'Quero viajar',today:'2026-12-29'},{fetcher:async()=>new Response('',{status:500})})).json();assert.equal(down.available,false);
 const none=setup(t,{consent:false});await assert.rejects(call(none,'interpret',{question:'Quero viajar',today:'2026-12-29'},{fetcher}),{status:428});
});
test('leitura de números escritos',()=>{assert.ok(numbersIn('cinco mil e 1.250,50').has(5000));assert.ok(numbersIn('1.250,50').has(1250.5));assert.deepEqual(cleanInterpretation({decision:'viagem',values:{data:'2027-03-15',dias:7}},'viajar dia 15 de março por 7 dias').values,{data:'2027-03-15',dias:7});assert.deepEqual(cleanInterpretation({decision:'__proto__',values:{}},'x'),{decision:null,values:{}});});
