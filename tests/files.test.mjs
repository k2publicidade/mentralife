import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import worker from '../server/worker.mjs';
import {processFiles,PART_BYTES} from '../server/files.mjs';
import {integrationDB} from './fixtures/integration-db.mjs';
import {accountState} from '../dist/account-state.mjs';
import {parseAccountBackup} from '../dist/backup.mjs';

const origin='https://mentra.test',password='synthetic-files-password-2026',MB=1024*1024,DAY=86400000;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const pdf=(size,fill=1)=>{const b=Buffer.alloc(size,fill);b.write('%PDF-1.7\n');return b;};
// R2 de mentira com o que o servidor usa: confere o SHA-256, lê trechos e apaga em lote.
function bucket(){const items=new Map();return {items,
 async put(key,body,{sha256}={}){const bytes=Buffer.from(await new Response(body).arrayBuffer());if(sha256&&sha(bytes)!==sha256)throw Error('checksum');items.set(key,bytes);},
 async get(key,{range}={}){const all=items.get(key);if(!all)return null;const part=range?all.subarray(range.offset,range.offset+range.length):all;return {size:all.length,body:new Response(part).body,arrayBuffer:async()=>new Uint8Array(part).buffer};},
 async delete(keys){for(const key of [keys].flat())items.delete(key);}};}
async function fixture(vars={}){
 const DB=integrationDB(),env={DB,FILES:bucket(),FILES_BACKUP:bucket(),...vars};
 const raw=(path,{method='GET',body,cookie,type='application/json'}={})=>worker.fetch(new Request(origin+'/api/'+path,{method,headers:{Origin:origin,'Content-Type':type,...(cookie?{Cookie:cookie}:{})},body,...(body?{duplex:'half'}:{})}),env);
 const call=async(path,{data,...options}={})=>{const r=await raw(path,{...options,body:data?JSON.stringify(data):undefined});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const users=[];for(const name of ['Dona','Outra']){const r=await call('register',{method:'POST',data:{name,email:name.toLowerCase()+'@files.test',password,plan:'plus',acceptTerms:true}});users.push({...r.body.user,cookie:r.cookie});}
 const upload=async(bytes,{user=users[0],id=crypto.randomUUID(),size=bytes.length,hash=sha(bytes)}={})=>{const r=await raw(`files/${id}?size=${size}&sha256=${hash}`,{method:'PUT',body:bytes,cookie:user.cookie,type:'application/octet-stream'});return {status:r.status,id,body:await r.json()};};
 const doc=(file,extra={})=>({id:'doc-'+file.id.slice(0,8),title:'Contrato grande',category:'Outros acordos',ext:'PDF',originalName:'contrato.pdf',trashed:false,...file.body,...extra});
 let revision=0;const save=async documents=>{const state=accountState(null,users[0]);state.documents=documents;const r=await call('state',{method:'PUT',cookie:users[0].cookie,data:{data:state,revision}});assert.equal(r.status,200);revision=r.body.revision;};
 return {DB,env,raw,call,users,upload,doc,save,row:id=>DB.sql.prepare('SELECT * FROM stored_files WHERE id=?').get(id)};
}
const later=(c,ms)=>processFiles(c.env,Date.now()+ms);

test('arquivo de 10 MB entra, volta igual e só para a própria conta',async()=>{
 const c=await fixture(),bytes=pdf(10*MB),file=await c.upload(bytes);
 assert.equal(file.status,201);assert.equal(file.body.mime,'application/pdf');
 assert.equal((await c.upload(bytes,{id:file.id})).status,201,'reenvio igual não duplica');assert.equal(c.env.FILES.items.size,1);
 assert.equal((await c.upload(pdf(900),{id:file.id})).status,409);assert.equal((await c.upload(bytes,{id:file.id,user:c.users[1]})).status,409);
 const got=await c.raw('files/'+file.id,{cookie:c.users[0].cookie});assert.equal(got.status,200);assert.match(got.headers.get('cache-control'),/no-store/);assert.equal(got.headers.get('x-content-type-options'),'nosniff');
 assert.ok(bytes.equals(Buffer.from(await got.arrayBuffer())));
 const parts=[];for(let i=0;i*PART_BYTES<bytes.length;i++)parts.push(Buffer.from((await c.call(`files/${file.id}?part=${i}`,{cookie:c.users[0].cookie})).body.data,'base64'));
 assert.ok(bytes.equals(Buffer.concat(parts)));
 assert.equal((await c.call(`files/${file.id}?part=${parts.length}`,{cookie:c.users[0].cookie})).status,400);
 assert.equal((await c.call('files/'+file.id,{cookie:c.users[1].cookie})).status,404);assert.equal((await c.call('files/'+file.id)).status,401);
});
test('recusa tamanho acima do limite, conteúdo trocado, formato errado e conta cheia, sem deixar sobras',async()=>{
 const c=await fixture({FILES_QUOTA_MB:'3'});
 assert.equal((await c.upload(pdf(10*MB+1))).status,413);
 assert.equal((await c.upload(pdf(900),{hash:'a'.repeat(64)})).status,422);
 assert.equal((await c.upload(Buffer.alloc(900,65))).status,422);
 assert.equal((await c.upload(pdf(2*MB))).status,201);const full=await c.upload(pdf(2*MB,2));assert.equal(full.status,413);assert.match(full.body.error,/^Não conseguimos guardar/);assert.doesNotMatch(full.body.error,/MB|espaço|limite|exclu/i);
 assert.equal((await c.upload(pdf(2*MB),{user:c.users[1]})).status,201,'o limite é por conta');
 await later(c,0);assert.equal(c.env.FILES.items.size,2);assert.equal(c.DB.sql.prepare('SELECT COUNT(*) n FROM stored_files').get().n,2);
});
test('sem o R2 ativado o app avisa e nada muda',async()=>{
 const c=await fixture({FILES:undefined,FILES_BACKUP:undefined});
 assert.equal((await c.upload(pdf(900))).status,503);assert.equal((await c.call('me',{cookie:c.users[0].cookie})).body.files,null);await c.save([]);await processFiles(c.env);
 const on=await fixture({FILES_MAX_MB:'12',FILES_QUOTA_MB:'200'});assert.deepEqual((await on.call('me',{cookie:on.users[0].cookie})).body.files,{maxBytes:12*MB,partBytes:PART_BYTES});
});
test('Lixeira mantém o arquivo; excluir de vez apaga na hora e a cópia de segurança sai em 90 dias',async()=>{
 const c=await fixture(),a=await c.upload(pdf(MB)),b=await c.upload(pdf(MB,2));
 await c.save([c.doc(a)]);assert.ok(c.row(a.id).linked_at);assert.equal(c.row(b.id).linked_at,null,'envio em andamento não é apagado por outra gravação');
 await later(c,0);assert.equal(c.env.FILES_BACKUP.items.size,2);
 await c.save([c.doc(a,{trashed:true}),c.doc(b)]);await later(c,8*DAY);assert.equal(c.env.FILES.items.size,2);
 const key=c.row(a.id).object_key;await c.save([c.doc(b)]);await later(c,0);
 assert.equal(c.env.FILES.items.has(key),false);assert.equal(c.env.FILES_BACKUP.items.has(key),true);
 await later(c,89*DAY);assert.equal(c.env.FILES_BACKUP.items.has(key),true);await later(c,91*DAY);assert.equal(c.env.FILES_BACKUP.items.has(key),false);assert.equal(c.env.FILES_BACKUP.items.size,1);
 assert.equal(c.DB.sql.prepare('SELECT COUNT(*) n FROM file_deletions').get().n,0);
});
test('arquivo perdido no armazenamento principal ainda abre pela cópia de segurança',async()=>{
 const c=await fixture(),bytes=pdf(MB),a=await c.upload(bytes);await c.save([c.doc(a)]);await later(c,0);c.env.FILES.items.clear();
 const got=await c.raw('files/'+a.id,{cookie:c.users[0].cookie});assert.equal(got.status,200);assert.ok(bytes.equals(Buffer.from(await got.arrayBuffer())));
});
test('envio que não virou documento pode ser desfeito e é limpo sozinho em 7 dias',async()=>{
 const c=await fixture(),a=await c.upload(pdf(900)),b=await c.upload(pdf(901)),used=await c.upload(pdf(902));await c.save([c.doc(used)]);
 for(const id of [a.id,used.id])assert.equal((await c.call('files/'+id,{method:'DELETE',cookie:c.users[0].cookie})).status,200);
 assert.equal(c.row(a.id),undefined);assert.ok(c.row(used.id),'documento em uso não sai por aqui');
 await later(c,6*DAY);assert.ok(c.row(b.id));await later(c,8*DAY);assert.equal(c.row(b.id),undefined);await later(c,8*DAY);assert.equal(c.env.FILES.items.size,1);
});
test('apagar meus dados e excluir a conta apagam os arquivos do R2',async()=>{
 for(const [path,method] of [['account/erase','POST'],['account','DELETE']]){
  const c=await fixture(),a=await c.upload(pdf(MB)),other=await c.upload(pdf(MB),{user:c.users[1]});await c.save([c.doc(a)]);await later(c,0);
  const exported=(await c.call('account/export',{cookie:c.users[0].cookie})).body.storedFiles;assert.equal(exported.length,1);assert.equal(exported[0].object_key,undefined);
  assert.equal((await c.call(path,{method,cookie:c.users[0].cookie,data:{password,confirmed:true}})).status,200);
  await later(c,0);assert.deepEqual([...c.env.FILES.items.keys()],[c.row(other.id).object_key]);assert.equal(c.env.FILES_BACKUP.items.size,2);const gone=[...c.env.FILES_BACKUP.items.keys()].find(k=>!c.env.FILES.items.has(k));await later(c,91*DAY);assert.equal(c.env.FILES_BACKUP.items.has(gone),false);
 }
});
test('link privado entrega o arquivo grande e deixa de valer quando o documento vai para a Lixeira',async()=>{
 const c=await fixture(),bytes=pdf(2*MB),a=await c.upload(bytes),[dona,outra]=c.users;await c.save([c.doc(a)]);
 const p=await c.call('document-shares/preview',{method:'POST',cookie:dona.cookie,data:{documentId:c.doc(a).id,recipientEmail:outra.email,hours:1}});assert.equal(p.status,200);assert.equal(p.body.document.size,2*MB);
 const made=await c.call('document-shares',{method:'POST',cookie:dona.cookie,data:{documentId:c.doc(a).id,recipientId:outra.id,revision:p.body.revision,signature:p.body.signature,hours:1,confirmed:true}});assert.equal(made.status,201);
 const token=new URL(made.body.url).hash.slice(1),get=()=>c.raw('document-shares/download',{method:'POST',cookie:outra.cookie,body:JSON.stringify({token,confirmed:true})});
 const got=await get();assert.equal(got.status,200);assert.ok(bytes.equals(Buffer.from(await got.arrayBuffer())));
 await c.save([c.doc(a,{title:'Outro nome'})]);assert.equal((await get()).status,200);
 await c.save([c.doc(a,{trashed:true})]);assert.equal((await get()).status,404);
 const stolen={...c.doc(a),id:'roubado'};const state=accountState(null,outra);state.documents=[stolen];assert.equal((await c.call('state',{method:'PUT',cookie:outra.cookie,data:{data:state,revision:0}})).status,200);
 assert.equal((await c.call('document-shares/preview',{method:'POST',cookie:outra.cookie,data:{documentId:'roubado',recipientEmail:dona.email,hours:1}})).status,422,'citar o arquivo de outra conta não dá acesso');
});
test('cópia para restauração aceita a referência ao arquivo e recusa referência adulterada',async()=>{
 const c=await fixture(),a=await c.upload(pdf(900)),user=c.users[0],state=accountState(null,user);
 const pack=doc=>JSON.stringify({format:'mentra-life-recovery-v1',ownerId:user.id,data:{...state,documents:[doc]}});
 assert.equal((await parseAccountBackup(pack(c.doc(a)),user)).documents[0].fileId,a.id);
 for(const bad of [{fileId:'../me'},{sha256:'x'},{fileSize:-1},{mime:'text/html'}])await assert.rejects(parseAccountBackup(pack(c.doc(a,bad)),user),/Documento inválido/);
});
