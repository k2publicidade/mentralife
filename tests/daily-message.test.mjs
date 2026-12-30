import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/worker.mjs';
import {integrationDB} from './fixtures/integration-db.mjs';
import {DAILY_COUNT,DAILY_URL,dailyMessage} from '../dist/daily-message.mjs';
import {processPush} from '../server/push.mjs';
import {reminderPlan} from '../server/reminder-plan.mjs';
import {sendNativePush} from '../server/native-push-provider.mjs';
const b64=v=>Buffer.from(v).toString('base64url');

test('mensagem do dia: 30 frases sem repetir dentro do ciclo e curtas o bastante para o aviso',()=>{
 const start=Date.parse('2026-12-31T00:00:00Z'),all=Array.from({length:DAILY_COUNT},(_,i)=>dailyMessage(new Date(start+i*864e5).toISOString().slice(0,10)));
 assert.equal(DAILY_COUNT,30);assert.equal(new Set(all).size,30);assert.ok(all.every(t=>t.length<=90));assert.throws(()=>dailyMessage('x'));
});
test('mensagem do dia: ligada por padrão, uma por dia às 8h no fuso da pessoa, e desligável',()=>{
 const now=Date.parse('2026-12-30T13:00:00Z'),state={tasks:[],events:[],documents:[]},plan=reminderPlan(state,{timeZone:'America/Sao_Paulo'},now);
 assert.equal(plan.length,7);assert.equal(new Date(plan[0].dueAt).toISOString(),'2026-12-31T11:00:00.000Z');
 assert.equal(plan[0].body,dailyMessage('2026-12-31'));assert.ok(plan.every(p=>p.url===DAILY_URL));
 assert.equal(reminderPlan(state,{daily:false},now).length,0);
 const both=reminderPlan(state,{moments:true},now).map(p=>p.url);assert.ok(!both.includes('/#/momentos/morning'));assert.ok(both.includes('/#/momentos/night'));
});
async function fixture(){
 const DB=integrationDB(),env={DB},origin='https://mentra.test',vapid=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']),client=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']),auth=crypto.getRandomValues(new Uint8Array(16)),pub=new Uint8Array(await crypto.subtle.exportKey('raw',client.publicKey));
 Object.assign(env,{VAPID_PUBLIC_KEY:b64(await crypto.subtle.exportKey('raw',vapid.publicKey)),VAPID_PRIVATE_KEY:(await crypto.subtle.exportKey('jwk',vapid.privateKey)).d,VAPID_SUBJECT:'mailto:ops@example.test'});
 const call=async(path,{method='GET',data,cookie}={})=>{const r=await worker.fetch(new Request(origin+'/api/'+path,{method,headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:data?JSON.stringify(data):undefined}),env);return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const users=[];for(const name of ['a','b']){const r=await call('register',{method:'POST',data:{name,email:name+'@daily.test',password:'synthetic-daily-password',plan:'plus',acceptTerms:true}});users.push({...r.body.user,cookie:r.cookie});}
 DB.sql.prepare("UPDATE subscriptions SET status='active'").run();
 const subscription={endpoint:'https://web.push.apple.com/daily-fixture',keys:{p256dh:b64(pub),auth:b64(auth)}};
 async function open(body){body=new Uint8Array(body);const te=new TextEncoder(),salt=body.slice(0,16),n=body[20],sender=body.slice(21,21+n),peer=await crypto.subtle.importKey('raw',sender,{name:'ECDH',namedCurve:'P-256'},false,[]),shared=await crypto.subtle.deriveBits({name:'ECDH',public:peer},client.privateKey,256);
  const hkdf=async(ikm,s,info,len)=>crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt:s,info},await crypto.subtle.importKey('raw',ikm,'HKDF',false,['deriveBits']),len*8);
  const ikm=await hkdf(shared,auth,Buffer.concat([te.encode('WebPush: info\0'),pub,sender]),32),cek=await hkdf(ikm,salt,te.encode('Content-Encoding: aes128gcm\0'),16),iv=await hkdf(ikm,salt,te.encode('Content-Encoding: nonce\0'),12);
  const clear=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv},await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['decrypt']),body.slice(21+n)));let end=clear.length-1;while(clear[end]===0)end--;return JSON.parse(new TextDecoder().decode(clear.slice(0,end)));}
 return {DB,env,call,users,subscription,open};
}
test('aviso das 8h leva a frase inteira, espera aparelho desligado e não se repete',async()=>{
 const c=await fixture(),[a]=c.users,prior=globalThis.fetch,sent=[];
 // Conta nova, que ainda não salvou nada: a mensagem do dia também precisa chegar.
 await c.call('push/subscription',{method:'POST',cookie:a.cookie,data:c.subscription});
 assert.equal((await c.call('push/settings',{method:'PUT',cookie:a.cookie,data:{enabled:true,settings:{}}})).status,200);
 const job=c.DB.sql.prepare('SELECT * FROM reminder_jobs ORDER BY due_at').get(),day=new Date(job.due_at-3*36e5).toISOString().slice(0,10);
 globalThis.fetch=async(url,o)=>{sent.push({url,...o});return new Response('',{status:201});};
 try{await processPush(c.env,{now:job.due_at+1000});await processPush(c.env,{now:job.due_at+61000});}finally{globalThis.fetch=prior;}
 assert.equal(sent.length,1);const h=new Headers(sent[0].headers);assert.equal(h.get('ttl'),'21600');
 assert.deepEqual(await c.open(sent[0].body),{title:'Mentra Life',body:dailyMessage(day),url:DAILY_URL,tag:job.id});
});
test('aviso de teste vai só para o aparelho da própria conta e tem limite',async()=>{
 const c=await fixture(),[a,b]=c.users,prior=globalThis.fetch;let sends=0,status=201;
 await c.call('push/subscription',{method:'POST',cookie:a.cookie,data:c.subscription});const data={endpoint:c.subscription.endpoint};
 globalThis.fetch=async()=>{sends++;return new Response('',{status});};
 try{assert.equal((await c.call('push/test',{method:'POST',data})).status,401);assert.equal((await c.call('push/test',{method:'POST',cookie:b.cookie,data})).status,404);assert.equal(sends,0);
  assert.equal((await c.call('push/test',{method:'POST',cookie:a.cookie,data})).status,200);assert.equal(sends,1);
  for(let i=0;i<4;i++)await c.call('push/test',{method:'POST',cookie:a.cookie,data});assert.equal((await c.call('push/test',{method:'POST',cookie:a.cookie,data})).status,429);assert.equal(sends,5);
  c.DB.sql.prepare('DELETE FROM rate_limits').run();status=410;assert.equal((await c.call('push/test',{method:'POST',cookie:a.cookie,data})).status,410);assert.equal(c.DB.sql.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n,0);
 }finally{globalThis.fetch=prior;}
});
test('app nativo: só a mensagem do dia mostra texto; lembrete continua discreto',async()=>{
 const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']),env={APNS_TEAM_ID:'ABCDEFGHIJ',APNS_KEY_ID:'KLMNOPQRSA',APNS_TOPIC:'app.mentralife.mobile',APNS_ENVIRONMENT:'sandbox',APNS_PRIVATE_KEY:`-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8',keys.privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`},bodies=[];
 const send=url=>sendNativePush(env,{platform:'ios',token:'a'.repeat(64)},{url,tag:'b'.repeat(64),body:'Frase'},{fetcher:async(_,o)=>{bodies.push(JSON.parse(o.body).aps.alert.body);return new Response('');}});
 await send(DAILY_URL);await send('/#/vida/tarefas');assert.deepEqual(bodies,['Frase','Você tem um lembrete na sua conta.']);
});
