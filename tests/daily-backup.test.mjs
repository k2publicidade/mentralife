import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import worker from '../server/worker.mjs';
import {dailyBackup,createBackup} from '../server/backup.mjs';
import {createBackupKey,newBackupCode,normalizeCode,unlockBackupKey} from '../dist/backup-key.mjs';
import {decryptBackup} from '../scripts/private-backup.mjs';
import {integrationDB} from './fixtures/integration-db.mjs';
const code=newBackupCode(),key=await createBackupKey(code),at=Date.parse('2026-12-31T06:05:00Z'),minute=60000; // 3h05 em Brasília
function fixture(t){
 const DB=integrationDB();t.after(()=>DB.sql.close());const s=DB.sql,sent=[],state={status:200};
 s.exec(`INSERT INTO users(id,email,name,password_hash,salt,created_at) VALUES('u1','ana@example.test','Ana d''Ávila','h','s',1),('u2','bia@example.test','Bia','h','s',2)`);
 const long=JSON.stringify({notas:"aspas ' e \" quebra\n; emoji 🌿 ".repeat(9000)});
 s.prepare('INSERT INTO user_states VALUES(?,?,?,?)').run('u1','{"__mentraChunks":true}',3,1);s.prepare('INSERT INTO user_state_chunks VALUES(?,?,?)').run('u1',0,long);
 s.prepare('INSERT INTO sessions VALUES(?,?,?)').run('hash-de-sessao','u1',at*2);s.prepare('INSERT INTO audio_daily_claims VALUES(?,?,?)').run('u1','a','2026-12-31');
 const env={DB,RESEND_API_KEY:'chave-de-teste',EMAIL_FROM:'Mentra Life <contato@example.test>',BACKUP_TO:'copias@example.test'};
 t.mock.method(globalThis,'fetch',async(url,o)=>{assert.equal(url,'https://api.resend.com/emails');sent.push(JSON.parse(o.body));return Response.json({},{status:state.status});});
 const saveKey=()=>s.prepare("INSERT INTO product_settings VALUES('backup_key',?,1)").run(JSON.stringify(key)),status=()=>JSON.parse(s.prepare("SELECT value FROM product_settings WHERE key='backup_status'").get().value);
 return {DB,env,sent,state,long,saveKey,status};
}
async function restore(t,file,secret=code){const root=mkdtempSync(join(tmpdir(),'mentra-daily-'));t.after(()=>rmSync(root,{recursive:true}));mkdirSync(join(root,'.mentra-private'));mkdirSync(join(root,'dist'));const input=join(root,'.mentra-private','a.mlbk'),output=join(root,'.mentra-private','a.sql');writeFileSync(input,file);await decryptBackup(input,output,secret,{root});return readFileSync(output,'utf8');}
test('código: 32 caracteres sem ambíguos, aceita minúsculas e espaços, recusa outro código',async()=>{
 assert.match(code,/^([A-HJ-NP-Z2-9]{4}-){7}[A-HJ-NP-Z2-9]{4}$/);assert.equal(normalizeCode(code.toLowerCase().replaceAll('-',' ')),code.replaceAll('-',''));
 assert.ok(await unlockBackupKey(key,code.toLowerCase()));await assert.rejects(unlockBackupKey(key,newBackupCode()),/não abre/);
});
test('ida e volta: a cópia do e-mail restaura todas as tabelas iguais, sem sessões e sem comando acima de 100 KB',async t=>{
 const {DB,env,sent,long,saveKey}=fixture(t);saveKey();assert.equal((await dailyBackup(env,{now:at})).status,'sent');
 assert.deepEqual(sent[0].to,['copias@example.test']);assert.equal(sent[0].attachments[0].filename,'mentra-2026-12-31.mlbk');
 const file=Buffer.from(sent[0].attachments[0].content,'base64');assert.equal(file.includes('ana@example.test'),false);
 const sql=await restore(t,file);assert.equal(sql.includes('hash-de-sessao'),false);for(const statement of sql.split(/;\n(?=INSERT|UPDATE|CREATE)/))assert.ok(Buffer.byteLength(statement)<100000);
 const copy=new DatabaseSync(':memory:');t.after(()=>copy.close());copy.exec('BEGIN;'+sql+'COMMIT;');
 const schema="SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type,name";assert.deepEqual(copy.prepare(schema).all(),DB.sql.prepare(schema).all());
 for(const {name} of DB.sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN('sessions','product_settings')").all())assert.deepEqual(copy.prepare(`SELECT * FROM "${name}" ORDER BY 1`).all(),DB.sql.prepare(`SELECT * FROM "${name}" ORDER BY 1`).all(),name);
 assert.equal(copy.prepare('SELECT data FROM user_state_chunks').get().data,long);assert.deepEqual(copy.prepare('PRAGMA foreign_key_check').all(),[]);
 copy.exec(readFileSync(new URL('../scripts/restore-quarantine.sql',import.meta.url),'utf8'));
 await assert.rejects(restore(t,file,newBackupCode()),/recusada/);const damaged=Buffer.from(file);damaged[damaged.length-1]^=1;await assert.rejects(restore(t,damaged),/recusada/);
});
test('uma por dia, depois das 3h; volta no dia seguinte; desligada sem endereço ou sem chave',async t=>{
 const {env,sent,saveKey}=fixture(t);assert.equal((await dailyBackup(env,{now:at})).status,'off');saveKey();
 assert.equal((await dailyBackup({...env,BACKUP_TO:undefined},{now:at})).status,'off');
 assert.equal((await dailyBackup(env,{now:at-10*minute})).status,'idle','2h55');
 assert.deepEqual((await Promise.all([dailyBackup(env,{now:at}),dailyBackup(env,{now:at})])).map(r=>r.status).sort(),['busy','sent']);
 assert.equal((await dailyBackup(env,{now:at+minute})).status,'idle');assert.equal((await dailyBackup(env,{now:at+20*3600000})).status,'idle','23h05');
 assert.equal((await dailyBackup(env,{now:at+24*3600000})).status,'sent');assert.equal(sent.length,2);
});
test('falha: espera, tenta 5 vezes, avisa uma vez por e-mail e mantém a última cópia boa no registro',async t=>{
 const {env,sent,state,saveKey,status}=fixture(t);t.mock.method(console,'error',()=>{});saveKey();await dailyBackup(env,{now:at-86400000});state.status=500;let now=at,tries=0;
 for(let i=0;i<20*60;i++,now+=minute)if((await dailyBackup(env,{now})).status==='failed')tries++;
 assert.equal(tries,5);assert.equal(sent.filter(m=>/falhou/.test(m.subject)).length,1);assert.equal(status().okDay,'2026-12-30');assert.equal(status().error,'email_http_500');
});
test('banco acima do limite: não envia dados, só o aviso',async t=>{
 const {DB,env,sent,saveKey}=fixture(t);t.mock.method(console,'error',()=>{});saveKey();const prepare=DB.prepare.bind(DB);DB.prepare=text=>{const s=prepare(text);if(text.includes('sqlite_master')){const all=s.all.bind(s);s.all=async()=>({...await all(),meta:{size_after:21*1024*1024}});}return s;};
 for(let i=0,now=at;i<5;i++,now+=6*3600000/2)await dailyBackup(env,{now});assert.equal(sent.length,1);assert.equal(sent[0].attachments,undefined);assert.match(sent[0].text,/outro lugar/);
 await assert.rejects(createBackup(DB,key),/banco_grande/);
});
test('painel: só administração, senha obrigatória para trocar a chave, cópia na hora, e o cron faz a do dia',async t=>{
 const {DB,env,sent}=fixture(t),origin='https://mentra.test';
 const call=async(path,method='GET',data,cookie)=>{const r=await worker.fetch(new Request(origin+'/api/'+path,{method,headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:data?JSON.stringify(data):undefined}),env);return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const {cookie}=await call('register','POST',{name:'Larissa',email:'adm@example.test',password:'senha-de-teste-123',plan:'mentra_mensal',acceptTerms:true});
 assert.equal((await call('admin/backup')).status,401);for(const [p,m,d] of [['admin/backup','GET'],['admin/backup','PUT',{password:'senha-de-teste-123',key}],['admin/backup/run','POST',{}]])assert.equal((await call(p,m,d,cookie)).status,403);
 DB.sql.exec("UPDATE users SET role='admin' WHERE email='adm@example.test'");assert.equal((await call('admin/backup','GET',null,cookie)).body.key,null);assert.equal((await call('admin/backup/run','POST',{},cookie)).status,409);
 assert.equal((await call('admin/backup','PUT',{password:'errada',key},cookie)).status,403);assert.equal((await call('admin/backup','PUT',{password:'senha-de-teste-123',key:{...key,publicKey:'A'.repeat(40)}},cookie)).status,400);
 assert.equal((await call('admin/backup','PUT',{password:'senha-de-teste-123',key},cookie)).status,200);
 const ran=await call('admin/backup/run','POST',{},cookie);assert.equal(ran.body.result,'sent');assert.ok(ran.body.last.bytes>0);assert.equal(sent.length,1);
 DB.sql.exec("DELETE FROM product_settings WHERE key='backup_status'");t.mock.timers.enable({apis:['Date'],now:at});await worker.scheduled({},env);assert.equal(sent.length,2);
});
