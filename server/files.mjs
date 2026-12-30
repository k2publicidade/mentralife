// Arquivos grandes de Documentos: o conteúdo fica no R2 e o controle (dono, tamanho, situação) no D1.
// Sem o binding FILES tudo aqui fica desligado e o app segue com o limite antigo de 500 KB dentro da conta.
import {problem} from './integration-utils.mjs';
import {LEGAL} from '../dist/legal.mjs';

const MB=1024*1024,HOUR=3600000,DAY=86400000,UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
/** Partes do download no aplicativo de celular. Múltiplo de 3 para o base64 de cada parte poder ser emendado. */
export const PART_BYTES=1572864;
const number=(value,fallback,max)=>{const n=Number(value);return Number.isFinite(n)&&n>0?Math.min(n,max):fallback;};
/** Para mudar os limites basta trocar as variáveis FILES_MAX_MB e FILES_QUOTA_MB do Worker.
 * FILES_QUOTA_MB é só um teto interno de segurança: por decisão da Larissa (30/12/2026), o app não fala dele. */
export const fileLimits=env=>({maxBytes:Math.floor(number(env.FILES_MAX_MB,10,50)*MB),quotaBytes:Math.floor(number(env.FILES_QUOTA_MB,100,100000)*MB)});
export const filesInfo=env=>env.FILES?{maxBytes:fileLimits(env).maxBytes,partBytes:PART_BYTES}:null;
const megabytes=bytes=>(bytes/MB).toLocaleString('pt-BR',{maximumFractionDigits:1})+' MB';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store, private'}});

function detect(b){
 if(String.fromCharCode(...b.slice(0,5))==='%PDF-')return 'application/pdf';
 if([137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x))return 'image/png';
 return b[0]===255&&b[1]===216&&b[2]===255?'image/jpeg':null;
}
export const storedFile=(db,userId,id)=>typeof id==='string'&&UUID.test(id)?db.prepare("SELECT * FROM stored_files WHERE id=? AND user_id=? AND status='ready'").bind(id,userId).first():null;
/** Lê do armazenamento principal e, se o arquivo sumiu dele, da cópia de segurança. */
export async function openStored(env,row,options){
 return await env.FILES?.get(row.object_key,options)||(row.backed_up_at?await env.FILES_BACKUP?.get(row.object_key,options):null)||null;
}

async function upload(req,env,user,id,url){
 const db=env.DB,{maxBytes,quotaBytes}=fileLimits(env),size=Number(url.searchParams.get('size')),sha256=url.searchParams.get('sha256')||'';
 if(!Number.isInteger(size)||size<8||!/^[a-f0-9]{64}$/.test(sha256)||!req.body)problem('Arquivo inválido.');
 if(size>maxBytes)problem(`Escolha um arquivo de até ${megabytes(maxBytes)}.`,413);
 const now=Date.now(),bucket=Math.floor(now/900000);
 const used=await db.prepare('INSERT INTO rate_limits VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count').bind(`files:${user.id}:${bucket}`,now+900000).first();
 if(used.count>60)problem('Muitos envios seguidos. Tente novamente em 15 minutos.',429);
 // A soma e a reserva acontecem na mesma instrução: dois envios ao mesmo tempo não passam do limite.
 await db.prepare('INSERT INTO stored_files(id,user_id,object_key,size,sha256,created_at) SELECT ?1,?2,?3,?4,?5,?6 WHERE (SELECT COALESCE(SUM(size),0) FROM stored_files WHERE user_id=?2)+?4<=?7 ON CONFLICT(id) DO NOTHING').bind(id,user.id,'files/'+crypto.randomUUID(),size,sha256,now,quotaBytes).run();
 const row=await db.prepare('SELECT * FROM stored_files WHERE id=?').bind(id).first();
 if(!row)problem('Não conseguimos guardar este arquivo agora. Escreva para contato@mentralife.com que a gente ajuda.',413);
 if(row.user_id!==user.id||row.sha256!==sha256||row.size!==size)problem('Este envio já foi usado para outro arquivo. Tente novamente.',409);
 const done=mime=>reply({fileId:id,fileSize:size,sha256,mime},201);
 if(row.status==='ready')return done(row.mime);
 const drop=()=>db.prepare('DELETE FROM stored_files WHERE id=? AND user_id=?').bind(id,user.id).run();
 let mime;
 try{
  // O arquivo passa direto para o R2, que confere o SHA-256. FixedLengthStream recusa tamanho diferente do declarado.
  const body=globalThis.FixedLengthStream?req.body.pipeThrough(new FixedLengthStream(size)):req.body;
  await env.FILES.put(row.object_key,body,{sha256});
  const head=await env.FILES.get(row.object_key,{range:{offset:0,length:8}});
  mime=head&&head.size===size?detect(new Uint8Array(await head.arrayBuffer())):null;
 }catch{await drop();problem('O arquivo não chegou inteiro. Confira sua conexão e tente novamente.',422);}
 if(!mime){await drop();problem('Envie um PDF, PNG ou JPEG.',422);}
 const saved=await db.prepare("UPDATE stored_files SET status='ready',mime=? WHERE id=? AND user_id=? RETURNING id").bind(mime,id,user.id).first();
 // A conta foi apagada durante o envio: a fila pode já ter passado por esta chave, então ela volta para a fila.
 if(!saved){await db.prepare('INSERT INTO file_deletions(object_key,queued_at) VALUES(?,?) ON CONFLICT(object_key) DO UPDATE SET primary_deleted_at=NULL').bind(row.object_key,now).run();problem('Este envio foi cancelado.',409);}
 return done(mime);
}

async function download(env,user,id,url){
 const row=await storedFile(env.DB,user.id,id),missing=()=>problem('O original deste documento não está mais guardado.',404);
 if(!row)missing();
 // O aplicativo de celular só recebe JSON: o arquivo vai em partes, em base64.
 if(url.searchParams.has('part')){
  const part=Number(url.searchParams.get('part')),offset=part*PART_BYTES;
  if(!Number.isInteger(part)||part<0||offset>=row.size)problem('Parte inválida.');
  const object=await openStored(env,row,{range:{offset,length:Math.min(PART_BYTES,row.size-offset)}});if(!object)missing();
  const bytes=new Uint8Array(await object.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return reply({data:btoa(binary)});
 }
 const object=await openStored(env,row);if(!object)missing();
 return new Response(object.body,{headers:{'Content-Type':row.mime,'Content-Length':String(row.size),'Content-Disposition':'attachment','Cache-Control':'no-store, private'}});
}

export async function fileRoutes(req,env,user){
 const url=new URL(req.url),id=url.pathname.match(/^\/api\/files\/([^/]+)$/)?.[1];
 if(!id)return null;
 if(!UUID.test(id))problem('Arquivo não encontrado.',404);
 if(!env.FILES)problem('O espaço para arquivos grandes ainda não está ativo.',503);
 if(req.method==='PUT')return upload(req,env,user,id,url);
 if(req.method==='GET')return download(env,user,id,url);
 // Só desfaz um envio que nenhum documento usou. Os demais saem quando o documento é excluído de vez.
 if(req.method==='DELETE'){await env.DB.prepare('DELETE FROM stored_files WHERE id=? AND user_id=? AND linked_at IS NULL').bind(id,user.id).run();return reply({ok:true});}
 problem('Método inválido.',405);
}

/**
 * Entram na mesma transação que grava a conta: marcam os arquivos em uso e apagam os que deixaram de ser usados.
 * Um arquivo recém-enviado, que ainda não apareceu em nenhuma gravação, não é apagado aqui.
 */
export function fileStatements(env,userId,data,manifest){
 if(!env.FILES)return [];
 const ids=JSON.stringify([...new Set(data.documents.map(d=>d?.fileId).filter(id=>typeof id==='string'&&UUID.test(id)))]);
 const guard='EXISTS(SELECT 1 FROM user_states WHERE user_id=? AND data=?)';
 return [
  env.DB.prepare(`UPDATE stored_files SET linked_at=? WHERE user_id=? AND linked_at IS NULL AND id IN (SELECT value FROM json_each(?)) AND ${guard}`).bind(Date.now(),userId,ids,userId,manifest),
  env.DB.prepare(`DELETE FROM stored_files WHERE user_id=? AND linked_at IS NOT NULL AND id NOT IN (SELECT value FROM json_each(?)) AND ${guard}`).bind(userId,ids,userId,manifest)
 ];
}

/** Roda a cada minuto: limpa envios abandonados, apaga do R2 o que saiu do banco e faz a cópia de segurança. */
export async function processFiles(env,now=Date.now()){
 if(!env.FILES)return;
 const db=env.DB;
 await db.batch([
  db.prepare("DELETE FROM stored_files WHERE linked_at IS NULL AND status='uploading' AND created_at<?").bind(now-HOUR),
  db.prepare('DELETE FROM stored_files WHERE linked_at IS NULL AND created_at<?').bind(now-7*DAY)
 ]);
 const pending=(await db.prepare('SELECT object_key FROM file_deletions WHERE primary_deleted_at IS NULL ORDER BY queued_at LIMIT 100').all()).results.map(r=>r.object_key);
 if(pending.length){
  await env.FILES.delete(pending);
  await db.prepare('UPDATE file_deletions SET primary_deleted_at=? WHERE object_key IN (SELECT value FROM json_each(?))').bind(now,JSON.stringify(pending)).run();
 }
 await db.prepare('DELETE FROM file_deletions WHERE primary_deleted_at IS NOT NULL AND backed_up=0').run();
 if(!env.FILES_BACKUP)return;
 const expired=(await db.prepare('SELECT object_key FROM file_deletions WHERE primary_deleted_at IS NOT NULL AND queued_at<? LIMIT 100').bind(now-LEGAL.backupRetentionDays*DAY).all()).results.map(r=>r.object_key);
 if(expired.length){
  await env.FILES_BACKUP.delete(expired);
  await db.prepare('DELETE FROM file_deletions WHERE object_key IN (SELECT value FROM json_each(?))').bind(JSON.stringify(expired)).run();
 }
 const rows=(await db.prepare("SELECT id,object_key,sha256 FROM stored_files WHERE backed_up_at IS NULL AND status='ready' ORDER BY created_at LIMIT 5").all()).results;
 for(const row of rows){
  const object=await env.FILES.get(row.object_key);
  if(!object){console.error('file_missing_before_backup');continue;}
  await env.FILES_BACKUP.put(row.object_key,object.body,{sha256:row.sha256});
  // Excluído enquanto era copiado: a cópia não pode ficar para trás.
  if(!await db.prepare('UPDATE stored_files SET backed_up_at=? WHERE id=? RETURNING id').bind(now,row.id).first())await env.FILES_BACKUP.delete(row.object_key);
 }
}
