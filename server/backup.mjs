// Cópia de segurança diária: o cron lê o banco inteiro, compacta, criptografa e manda por e-mail para BACKUP_TO.
// Desligada até existirem BACKUP_TO, o envio de e-mails (Resend) e a chave criada em /admin.
// O servidor só tem a parte pública da chave: consegue fechar a cópia, nunca abrir.
import {emailConfigured,sendEmail} from './email.mjs';
import {sealBackup,toBase64,fromBase64} from '../dist/backup-key.mjs';
const minute=60000,MB=1024*1024,MAX_ATTEMPTS=5,FROM_HOUR=3,PIECE=20000;
// Tudo fica na memória do Worker (128 MB) e o e-mail aceita 40 MB já em base64. Acima disto, a cópia precisa ir para o R2.
export const MAX_DATABASE=20*MB,WARN_DATABASE=14*MB;
// Acessos temporários: a estrutura vai, o conteúdo não. A restauração já os apagaria.
const TEMPORARY=new Set(['sessions','rate_limits','password_resets','calendar_oauth','whatsapp_link_codes']);
const name=value=>'"'+value.replaceAll('"','""')+'"';
const problem=(code)=>Object.assign(Error(code),{backup:code});
const local=now=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));return {day:`${parts.year}-${parts.month}-${parts.day}`,hour:Number(parts.hour)};};
const brDay=day=>day.split('-').reverse().join('/');
const mb=bytes=>(bytes/MB).toLocaleString('pt-BR',{maximumFractionDigits:1})+' MB';

function literal(value){
 if(value===null||value===undefined)return 'NULL';
 if(typeof value==='number'){if(!Number.isFinite(value))throw problem('valor_invalido');return String(value);}
 if(typeof value!=='string')throw problem('tipo_nao_suportado');
 if(value.includes('\0'))throw problem('texto_com_nulo');
 return "'"+value.replaceAll("'","''")+"'";
}
/** O D1 recusa importar comandos acima de 100 KB: textos longos entram em pedaços. */
function* insert(table,columns,keys,row){
 const first={...row},rest=[];
 if(keys.length)for(const c of columns)if(typeof row[c]==='string'&&row[c].length>PIECE&&!keys.includes(c)){
  const pieces=[];for(let i=0;i<row[c].length;){let end=Math.min(i+PIECE,row[c].length);const code=row[c].charCodeAt(end-1);if(end<row[c].length&&code>=0xD800&&code<=0xDBFF)end--;pieces.push(row[c].slice(i,end));i=end;}
  first[c]=pieces.shift();for(const piece of pieces)rest.push([c,piece]);
 }
 yield `INSERT INTO ${name(table)}(${columns.map(name).join(',')}) VALUES(${columns.map(c=>literal(first[c])).join(',')});\n`;
 for(const [c,piece] of rest)yield `UPDATE ${name(table)} SET ${name(c)}=${name(c)}||${literal(piece)} WHERE ${keys.map(k=>`${name(k)}=${literal(row[k])}`).join(' AND ')};\n`;
}
/** Lê tudo em um único batch (uma transação), para a cópia ser de um mesmo instante. */
async function readDatabase(db,maxBytes){
 const listing=await db.prepare("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY rowid").all();
 const objects=listing.results,size=listing.meta?.size_after||0;if(size>maxBytes)throw problem('banco_grande');
 const tables=objects.filter(o=>o.type==='table').map(o=>o.name);if(!tables.length)throw problem('banco_vazio');
 const found=await db.batch(tables.flatMap(t=>[db.prepare(`PRAGMA table_info(${name(t)})`),db.prepare(`SELECT * FROM ${name(t)}${TEMPORARY.has(t)?' WHERE 0':''}`)]));
 return {size,objects,tables:tables.map((table,i)=>({table,info:found[i*2].results,rows:found[i*2+1].results}))};
}
function* sqlOf({objects,tables}){
 yield 'PRAGMA defer_foreign_keys=TRUE;\n';
 for(const o of objects)if(o.type==='table')yield o.sql+';\n';
 for(const t of tables){const columns=t.info.map(c=>c.name),keys=t.info.filter(c=>c.pk).map(c=>c.name);for(const row of t.rows)yield* insert(t.table,columns,keys,row);t.rows=[];}
 // Índices e gatilhos por último: um gatilho não pode mudar os dados que estão sendo restaurados.
 for(const o of objects)if(o.type!=='table')yield o.sql+';\n';
}
async function gzip(text){
 const stream=new CompressionStream('gzip'),writer=stream.writable.getWriter(),encoder=new TextEncoder(),done=new Response(stream.readable).arrayBuffer();
 const writing=(async()=>{let buffer='';for(const part of text){buffer+=part;if(buffer.length>65536){await writer.write(encoder.encode(buffer));buffer='';}}await writer.write(encoder.encode(buffer));await writer.close();})();
 writing.catch(error=>writer.abort(error).catch(()=>{}));
 const [,bytes]=await Promise.all([writing,done]);return new Uint8Array(bytes);
}
export async function createBackup(db,key,{now=Date.now(),maxBytes=MAX_DATABASE}={}){
 const data=await readDatabase(db,maxBytes),rows=data.tables.reduce((n,t)=>n+t.rows.length,0),size=data.size;
 return {file:await sealBackup(await gzip(sqlOf(data)),key,{format:'mentra-d1-sql-v2',createdAt:new Date(now).toISOString()}),rows,size};
}

const setting=async(db,key)=>{const row=await db.prepare('SELECT value,updated_at FROM product_settings WHERE key=?').bind(key).first();return row?{value:JSON.parse(row.value),at:row.updated_at}:null;};
const saveStatus=(db,value,now)=>db.prepare("UPDATE product_settings SET value=?,updated_at=? WHERE key='backup_status'").bind(JSON.stringify(value),now).run();
export const backupConfigured=env=>Boolean(emailConfigured(env)&&/^[^\s<>@,]+@[^\s<>@,]+$/.test(env.BACKUP_TO||''));
const MESSAGES={banco_grande:'O banco passou do tamanho que cabe por e-mail. É hora de guardar as cópias em outro lugar.'};

/** Faz a cópia do dia, a partir das 3h de Brasília. Até 5 tentativas; a última falha vira um aviso por e-mail. */
export async function dailyBackup(env,{now=Date.now(),force=false,maxBytes}={}){
 if(!backupConfigured(env))return {status:'off'};
 const db=env.DB,key=await setting(db,'backup_key');if(!key)return {status:'off'};
 const saved=await setting(db,'backup_status'),previous=saved?.value||{},{day,hour}=local(now),attempts=previous.day===day?previous.attempts:0;
 if(!force&&(hour<FROM_HOUR||previous.okDay===day||attempts>=MAX_ATTEMPTS||attempts&&now<previous.next))return {status:'idle'};
 // Reserva antes de começar. Se o Worker for interrompido no meio, a tentativa já conta e o motivo fica escrito.
 const claim={...previous,day,attempts:attempts+1,next:now+10*minute*2**attempts,error:'interrompida'},stamp=Math.max(now,(saved?.at||0)+1);
 const mine=await db.prepare("INSERT INTO product_settings(key,value,updated_at) VALUES('backup_status',?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE product_settings.updated_at=?3 RETURNING updated_at").bind(JSON.stringify(claim),stamp,saved?.at??-1).first();
 if(!mine)return {status:'busy'};
 const id=crypto.randomUUID();
 try{
  const copy=await createBackup(db,key.value,{now,maxBytes}),large=copy.size>WARN_DATABASE;
  const text=[`Cópia de segurança da Mentra de ${brDay(day)}. O arquivo está em anexo, trancado: só abre com o código que você guardou.`,`Banco: ${mb(copy.size)}. Registros: ${copy.rows.toLocaleString('pt-BR')}.`,...(large?[`Atenção: por e-mail cabem até ${mb(MAX_DATABASE)}. Está perto do limite.`]:[]),'Guarde esta mensagem por até 90 dias e depois apague. Não encaminhe.'].join('\n\n');
  const result=await sendEmail(env,env.BACKUP_TO,{subject:`${large?'[Atenção] ':''}Cópia de segurança da Mentra, ${brDay(day)}`,text,attachments:[{filename:`mentra-${day}.mlbk`,content:toBase64(copy.file)}]},'backup:'+id,60000);
  if(!result.ok)throw problem('email_'+result.error);
  await saveStatus(db,{...claim,error:null,okDay:day,okAt:now,bytes:copy.file.length,size:copy.size,rows:copy.rows},stamp);return {status:'sent',bytes:copy.file.length,rows:copy.rows};
 }catch(error){
  const code=error.backup||'erro_interno';console.error('backup_failed',code);await saveStatus(db,{...claim,error:code},stamp);
  if(!force&&claim.attempts===MAX_ATTEMPTS)await sendEmail(env,env.BACKUP_TO,{subject:`[Atenção] A cópia de segurança de ${brDay(day)} falhou`,text:[`A Mentra tentou ${MAX_ATTEMPTS} vezes e não conseguiu fazer a cópia de hoje.`,MESSAGES[code]||'Os dados do aplicativo não foram alterados.',`Motivo técnico: ${code}.`].join('\n\n')},'backup-alerta:'+id);
  return {status:'failed',error:code};
 }
}
export async function backupInfo(env){
 const key=await setting(env.DB,'backup_key'),s=(await setting(env.DB,'backup_status'))?.value||{};
 return {configured:backupConfigured(env),to:env.BACKUP_TO||null,key:key?{...key.value,createdAt:key.at}:null,last:s.okAt?{at:s.okAt,bytes:s.bytes,rows:s.rows,size:s.size}:null,error:s.error||null,limit:MAX_DATABASE};
}
/** Confere que a parte pública é mesmo uma chave RSA e guarda só os campos esperados. */
export async function saveBackupKey(db,key,now=Date.now()){
 const bad=()=>{throw Object.assign(Error('Chave de cópia inválida.'),{status:400});},base64=/^[A-Za-z0-9+/]{16,4000}={0,2}$/;
 if(!key||!['publicKey','locked','salt','iv'].every(f=>typeof key[f]==='string'&&base64.test(key[f]))||!Number.isInteger(key.iterations)||key.iterations<100000||key.iterations>2000000)bad();
 try{const rsa=await crypto.subtle.importKey('spki',fromBase64(key.publicKey),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);if(rsa.algorithm.modulusLength<3072)bad();}catch{bad();}
 const value=JSON.stringify({publicKey:key.publicKey,locked:key.locked,salt:key.salt,iv:key.iv,iterations:key.iterations});
 await db.prepare("INSERT INTO product_settings(key,value,updated_at) VALUES('backup_key',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(value,now).run();
}
