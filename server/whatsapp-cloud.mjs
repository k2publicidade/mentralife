// Conversa pela API oficial do WhatsApp (Cloud API da Meta), sem VPS e sem QR Code.
//
//   Meta ─► /api/whatsapp/webhook ─► whatsapp_jobs (D1) ─► 200 imediato
//                                        └─► waitUntil: conta → DeepSeek + ações → resposta pela Graph API
//                                        └─► cron a cada minuto: o que ficou pendente, até a janela de 24 h fechar
//
// Estados: pending → processing → sent (aceita pela Meta) → done (entrega confirmada). failed e ignored encerram.
//
// A identidade, o plano, as ações e o histórico são os mesmos do gateway (handleMessage em whatsapp-gateway.mjs).
import {digest,response,problem} from './integration-utils.mjs';
import {loadPlans} from './catalog.mjs';
import {handleMessage,validUserId} from './whatsapp-gateway.mjs';
import {readState} from './state.mjs';
import {createReceiptPdf} from '../dist/pdf.mjs';
import {downloadMedia,whatsappConfigured} from './whatsapp.mjs';

export const cloudChatEnabled=env=>env.WHATSAPP_CLOUD_CHAT==='on'&&whatsappConfigured(env);

const MINUTE=60000,WINDOW=23*60*MINUTE,MAX_AI_ATTEMPTS=6,MAX_QUEUED=20,KEEP=62*86400000;
const STATUS_KEY='whatsapp_cloud',ALERT_KEY='whatsapp_alert';
export const APOLOGY='Tive um problema para responder agora e não consegui concluir o seu pedido. Pode me mandar de novo, por favor?';
// https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes
const PASSING=new Set([1,2,4,80007,130429,131000,131016,131056,131057,133004]);
const OPERATOR=new Set([0,3,10,190,200,368,131005,131031,131042,131048,133010]);
const RESEND=[...PASSING,...OPERATOR].map(c=>`'meta_${c}'`).join(','),MAX_SENDS=12;
const COMMAND=/^\s*(PARAR|SAIR|STOP)\s*$/i;
const phone=v=>typeof v==='string'&&/^\d{7,20}$/.test(v)?v:null;
const graph=(env,path)=>`https://graph.facebook.com/${env.WHATSAPP_GRAPH_VERSION}/${path}`;
const auth=env=>({Authorization:'Bearer '+env.WHATSAPP_ACCESS_TOKEN,'Content-Type':'application/json'});
const list=v=>Array.isArray(v)?v:[];

/* ---------- Entrada ---------- */

/** Converte a mensagem da Meta no formato da fila. null = nada a fazer (reação, aviso do sistema, grupo). */
export function readIncoming(m){
 if(!m||typeof m.id!=='string'||!m.id||m.id.length>300||m.group_id||!/^\d{9,12}$/.test(String(m.timestamp)))return null;
 const from=phone(m.from),userId=validUserId(m.from_user_id)?m.from_user_id:null,sender=from||userId;if(!sender)return null;
 const base={id:m.id,from:sender,...(from&&userId?{alt:userId}:{}),timestamp:Number(m.timestamp)*1000};
 const text=v=>typeof v==='string'?v.slice(0,20000):'';
 if(m.type==='text')return {...base,kind:'text',text:text(m.text?.body)};
 if(m.type==='button')return {...base,kind:'text',text:text(m.button?.text)};
 if(m.type==='interactive')return {...base,kind:'text',text:text(m.interactive?.button_reply?.title||m.interactive?.list_reply?.title)};
 if(['audio','image','document'].includes(m.type)){
  const media=m[m.type]||{};
  return {...base,kind:m.type,mediaId:typeof media.id==='string'&&/^\d{1,100}$/.test(media.id)?media.id:null,mime:String(media.mime_type||'').slice(0,120),text:text(media.caption).slice(0,4000),filename:String(media.filename||'').slice(0,250)};
 }
 return ['video','sticker','location','contacts'].includes(m.type)?{...base,kind:'other'}:null;
}

/** Guarda o lote na fila e responde logo; o processamento continua depois da resposta. */
export async function cloudWebhook(body,env,ctx){
 const db=env.DB,now=Date.now(),jobs=[],statuses=[];
 for(const entry of list(body.entry))for(const change of list(entry?.changes)){
  const value=change?.value;if(change?.field!=='messages'||value?.metadata?.phone_number_id!==env.WHATSAPP_PHONE_NUMBER_ID)continue;
  for(const m of list(value.messages)){const job=readIncoming(m);if(job)jobs.push(job);}
  statuses.push(...list(value.statuses));
 }
 const fresh=[];
 for(let i=0;i<jobs.length;i+=50){
  const chunk=jobs.slice(i,i+50),rows=await Promise.all(chunk.map(async job=>{
   const late=job.timestamp<now-WINDOW||job.timestamp>now+5*MINUTE;
   return db.prepare(`INSERT OR IGNORE INTO whatsapp_jobs(id,sender,payload,status,error,sent_at,failed_at,created_at,updated_at)
    SELECT ?1,CASE WHEN q.blocked IS NULL THEN ?2 END,CASE WHEN q.blocked IS NULL THEN ?3 ELSE '{}' END,CASE WHEN q.blocked IS NULL THEN 'pending' ELSE 'ignored' END,q.blocked,?4,CASE WHEN q.blocked='fila_cheia' THEN ?5 END,?5,?5
    FROM (SELECT CASE WHEN ?6=1 THEN 'fora_da_janela' WHEN (SELECT COUNT(*) FROM whatsapp_jobs WHERE sender=?2 AND status IN('pending','processing'))>=?7 THEN 'fila_cheia' END AS blocked) q`)
    .bind(await digest(job.id),job.from,JSON.stringify(job),job.timestamp,now,late?1:0,COMMAND.test(job.text||'')?1000000:MAX_QUEUED);
  }));
  const results=await db.batch(rows);results.forEach((r,n)=>{if(r.meta.changes)fresh.push(chunk[n].from);});
 }
 await recordStatuses(db,statuses,now);
 const senders=[...new Set(fresh)];
 if(senders.length&&ctx?.waitUntil)ctx.waitUntil((async()=>{
  // O Worker tem até 30 s depois da resposta: o que não couber fica para o cron, com tempo de sobra.
  const stopAt=Date.now()+25000,plans=(await loadPlans(db)).plans;
  await Promise.all(senders.slice(0,10).map(sender=>drainSender(env,sender,plans,{stopAt,lease:45000,typing:true})));
 })().catch(()=>console.error('whatsapp_cloud_background_failed')));
 return response({ok:true,accepted:fresh.length});
}

const RANK="CASE COALESCE(delivery,'') WHEN 'read' THEN 5 WHEN 'delivered' THEN 4 WHEN 'failed' THEN 3 WHEN 'sent' THEN 2 WHEN 'accepted' THEN 1 ELSE 0 END";
// A Meta pode aceitar a mensagem e só depois avisar que falhou. O conteúdo fica guardado até essa confirmação:
// falha passageira ou de configuração volta para a fila, sem chamar a IA de novo; o resto é encerrado e apagado.
const settleSent=(db,ids,now)=>ids.flatMap(id=>[
 db.prepare(`UPDATE whatsapp_jobs SET status='pending',delivery=NULL,next_attempt=?2,lease_until=0,updated_at=?3 WHERE id=?1 AND status='sent' AND delivery='failed' AND error IN(${RESEND}) AND attempts<${MAX_SENDS}`).bind(id,now+5*MINUTE,now),
 db.prepare(`UPDATE whatsapp_jobs SET status=CASE WHEN delivery='failed' OR failed_at IS NOT NULL THEN 'failed' ELSE 'done' END,failed_at=CASE WHEN delivery='failed' THEN COALESCE(failed_at,?2) ELSE failed_at END,sender=NULL,payload='{}',reply=NULL,updated_at=?2 WHERE id=?1 AND (status IN('sent','done') AND delivery='failed' OR status='sent' AND delivery IN('delivered','read'))`).bind(id,now)
]);
async function recordStatuses(db,statuses,now){
 const rank={sent:2,failed:3,delivered:4,read:5},updates=[];
 for(const s of statuses){
  if(!rank[s?.status]||!/^[a-f0-9]{64}$/.test(s.biz_opaque_callback_data||''))continue;
  const code=Number(s.errors?.[0]?.code),error=s.status==='failed'?'meta_'+(Number.isSafeInteger(code)?code:'desconhecido'):null;
  if(error)console.error('whatsapp_delivery_failed',error);
  const label=v=>typeof v==='string'&&/^[a-z_-]{1,40}$/.test(v)?v:null;
  updates.push(db.prepare(`UPDATE whatsapp_jobs SET delivery=CASE WHEN ${RANK}<?2 THEN ?3 ELSE delivery END,price_type=COALESCE(?4,price_type),category=COALESCE(?5,category),error=CASE WHEN ${RANK}<?2 THEN COALESCE(?6,error) ELSE error END,updated_at=?7 WHERE id=?1`)
   .bind(s.biz_opaque_callback_data,rank[s.status],s.status,label(s.pricing?.type),label(s.pricing?.category),error,now),...settleSent(db,[s.biz_opaque_callback_data],now));
 }
 for(let i=0;i<updates.length;i+=60)await db.batch(updates.slice(i,i+60));
}

/* ---------- Processamento ---------- */

// A resposta guardada na fila pode levar o recibo a enviar junto: texto comum ou, com esta marca, texto + documento.
const MARK='\u0001';
const packReply=(text,receipt)=>receipt?MARK+JSON.stringify({text,receipt}):text;
const unpackReply=value=>value.startsWith(MARK)?JSON.parse(value.slice(1)):{text:value};

// Uma mensagem por pessoa de cada vez, na ordem em que foram enviadas.
async function claim(db,sender,lease){
 const now=Date.now();
 return db.prepare(`UPDATE whatsapp_jobs SET status='processing',lease_until=?1,attempts=attempts+1,updated_at=?2 WHERE id=(
   SELECT id FROM whatsapp_jobs WHERE sender=?3 AND ((status='pending' AND next_attempt<=?2) OR (status='processing' AND lease_until<=?2)) ORDER BY sent_at,created_at,rowid LIMIT 1)
  AND NOT EXISTS(SELECT 1 FROM whatsapp_jobs b WHERE b.sender=?3 AND b.status='processing' AND b.lease_until>?2) RETURNING *`).bind(now+lease,now,sender).first();
}
async function drainSender(env,sender,plans,{stopAt,lease,typing}){
 while(Date.now()<stopAt){
  const row=await claim(env.DB,sender,lease);if(!row)return;
  await processJob(env,row,plans,{stopAt:typing?stopAt:null,typing});
 }
}
/** Cron: mensagens que não couberam no processamento imediato ou que esperam nova tentativa. */
export async function processCloudJobs(env,{limit=60,concurrency=6,budget=50000}={}){
 if(!cloudChatEnabled(env))return;
 // Sem confirmação da Meta em uma hora: encerra e apaga o conteúdo.
 await env.DB.prepare("UPDATE whatsapp_jobs SET status=CASE WHEN failed_at IS NULL THEN 'done' ELSE 'failed' END,sender=NULL,payload='{}',reply=NULL WHERE status='sent' AND updated_at<?").bind(Date.now()-60*MINUTE).run();
 const now=Date.now(),stopAt=now+budget,senders=(await env.DB.prepare("SELECT sender FROM whatsapp_jobs WHERE sender IS NOT NULL AND ((status='pending' AND next_attempt<=?1) OR (status='processing' AND lease_until<=?1)) GROUP BY sender ORDER BY MIN(sent_at) LIMIT ?2").bind(now,limit).all()).results.map(r=>r.sender);
 if(!senders.length)return;
 const plans=(await loadPlans(env.DB)).plans;
 await Promise.all(Array.from({length:Math.min(concurrency,senders.length)},async()=>{for(let sender;(sender=senders.shift())&&Date.now()<stopAt;)await drainSender(env,sender,plans,{stopAt,lease:4*MINUTE});}));
}

async function processJob(env,row,plans,{stopAt,typing}){
 const db=env.DB,held=[row.id,row.lease_until];
 const update=(sql,...args)=>db.prepare(`UPDATE whatsapp_jobs SET ${sql},updated_at=? WHERE id=? AND status='processing' AND lease_until=? RETURNING id`).bind(...args,Date.now(),...held).first();
 // Encerrar apaga o conteúdo: ficam só o estado e os dados de entrega.
 const close=(status,error=null)=>update("status=?,error=?,failed_at=CASE WHEN ?='failed' THEN COALESCE(failed_at,?) ELSE failed_at END,sender=NULL,payload='{}',reply=NULL,lease_until=0",status,error,status,Date.now());
 const later=(error,wait=Math.min(15*MINUTE,30000*2**row.attempts))=>update("status='pending',lease_until=0,error=?,next_attempt=?",error,Date.now()+wait);
 const job=JSON.parse(row.payload);let reply=row.reply,owner=row.user_id,receipt=null;
 if(Date.now()-row.sent_at>WINDOW){console.error('whatsapp_cloud_window_closed');return close('failed',row.error||'fora_da_janela');}
 if(reply===null){
  try{
   reply=await handleMessage(env,{...job,...(job.kind==='text'?{}:{load:async limit=>(await downloadMedia(env,job,limit)).bytes})},plans,{
    onReceipt:id=>{receipt=id;},freshWindow:WINDOW+MINUTE,retryable:true,retrying:row.attempts>1,
    ...(stopAt?{timeoutMs:()=>Math.max(2000,stopAt-Date.now())}:{}),
    // A mensagem pertence à conta vinculada quando ela foi enviada: troca de vínculo no meio do caminho encerra sem gravar nada.
    onAdmitted:async user=>{
     const link=await db.prepare('SELECT linked_at FROM whatsapp_links WHERE user_id=?').bind(user.id).first();
     if(!link||link.linked_at>row.sent_at+30000||owner&&owner!==user.id)return false;
     if(!owner&&!await update('user_id=?',user.id))return false;
     owner=user.id;if(typing)void showTyping(env,job.id);return true;
    }});
  }catch(error){
   const code=error.status?'http_'+error.status:'interno_'+error.name;console.error('whatsapp_cloud_job_failed',code);
   if(row.attempts<MAX_AI_ATTEMPTS)return later(code);
   receipt=null;reply=APOLOGY;await update('failed_at=?,error=?',Date.now(),code);
  }
  if(reply===null)return close('done');
  // A resposta fica gravada antes do envio: se o envio falhar, a IA não é chamada de novo.
  reply=packReply(reply,receipt);if(!await update('reply=?',reply))return;
 }else{
  // Envio interrompido, mas a Meta já confirmou: nada a repetir.
  if(row.delivery&&row.delivery!=='failed')return close(row.failed_at?'failed':'done',row.error);
  // A resposta tem dados da conta: se a pessoa desconectou nesse meio tempo, ela não sai mais.
  if(owner&&!await db.prepare('SELECT 1 AS ok FROM whatsapp_links l WHERE l.user_id=?1 AND l.linked_at<=?2 AND (l.phone IN(?3,?4) OR EXISTS(SELECT 1 FROM whatsapp_identities i WHERE i.user_id=l.user_id AND i.wa_user_id IN(?3,?4)))').bind(owner,row.sent_at+30000,job.from,job.alt||job.from).first())return close('ignored','vinculo_mudou');
 }
 const answer=unpackReply(reply),sent=answer.receipt&&await sendReceipt(env,owner,job.from,answer,row.id)||await sendText(env,job.from,answer.text,row.id),now=Date.now();
 if(sent.ok){
  if(await update("status='sent',lease_until=0,delivery=COALESCE(delivery,'accepted'),answered_at=CASE WHEN failed_at IS NULL THEN ? ELSE answered_at END,error=CASE WHEN failed_at IS NOT NULL OR delivery='failed' THEN error END",now))await db.batch(settleSent(db,[row.id],now));
  return;
 }
 console.error('whatsapp_cloud_send_failed',sent.error);
 if(sent.retry)return later(sent.error);
 await update("delivery='failed'");return close('failed',sent.error);
}

/* ---------- Saída ---------- */

async function send(env,to,content,reference){
 let result,data=null;
 try{
  result=await fetch(graph(env,env.WHATSAPP_PHONE_NUMBER_ID+'/messages'),{method:'POST',redirect:'manual',headers:auth(env),signal:AbortSignal.timeout(15000),
   body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',...(phone(to)?{to}:{recipient:to}),...content,biz_opaque_callback_data:reference})});
  data=await result.json().catch(()=>null);
 }catch{return {ok:false,retry:true,error:'sem_conexao'};}
 if(result.ok)return {ok:true};
 const code=data?.error?.code,known=Number.isSafeInteger(code);
 return {ok:false,retry:known?PASSING.has(code)||OPERATOR.has(code):result.status===429||result.status>=500,error:known?'meta_'+code:'http_'+result.status};
}
export const sendText=(env,to,text,reference)=>send(env,to,{type:'text',text:{preview_url:false,body:text}},reference);
/** Manda o recibo em PDF com a resposta na legenda. null = não deu: a resposta segue só em texto, que diz onde o recibo está. */
async function sendReceipt(env,userId,to,{text,receipt},reference){
 if(text.length>1024)return null;
 try{
  const document=(await readState(env.DB,userId)).data?.documents?.find(d=>d?.id===receipt&&!d.trashed);if(!document?.payload)return null;
  const form=new FormData();form.append('messaging_product','whatsapp');form.append('type','application/pdf');form.append('file',new Blob([createReceiptPdf(document.payload)],{type:'application/pdf'}),'recibo.pdf');
  const upload=await fetch(graph(env,env.WHATSAPP_PHONE_NUMBER_ID+'/media'),{method:'POST',redirect:'manual',headers:{Authorization:auth(env).Authorization},signal:AbortSignal.timeout(15000),body:form}),id=String((await upload.json().catch(()=>null))?.id||'');
  if(!upload.ok||!/^\d{1,100}$/.test(id))throw Error('envio_'+upload.status);
  const sent=await send(env,to,{type:'document',document:{id,filename:'recibo.pdf',caption:text}},reference);
  // Falha passageira volta para a fila com o recibo; recusa definitiva cai no texto.
  return sent.ok||sent.retry?sent:null;
 }catch(error){console.error('whatsapp_receipt_failed',error.message);return null;}
}
// Marca como lida e mostra "digitando…" enquanto a resposta é preparada. É só cortesia: falha não interfere.
async function showTyping(env,messageId){
 try{await fetch(graph(env,env.WHATSAPP_PHONE_NUMBER_ID+'/messages'),{method:'POST',redirect:'manual',headers:auth(env),signal:AbortSignal.timeout(5000),body:JSON.stringify({messaging_product:'whatsapp',status:'read',message_id:messageId,typing_indicator:{type:'text'}})});}catch{}
}

/* ---------- Monitoramento ---------- */

const setting=async(db,key)=>{const row=await db.prepare('SELECT value FROM product_settings WHERE key=?').bind(key).first();return row?JSON.parse(row.value):null;};
const saveSetting=(db,key,value)=>db.prepare('INSERT INTO product_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(key,JSON.stringify(value),Date.now()).run();
export const cloudNumber=async db=>(await setting(db,STATUS_KEY))?.number||null;

// Pergunta à Meta se o número pode enviar: descobre token vencido, conta bloqueada ou pagamento pendente sem esperar um cliente reclamar.
async function checkChannel(env,previous){
 const next={...(previous||{}),checkedAt:Date.now()};
 try{
  const r=await fetch(graph(env,env.WHATSAPP_PHONE_NUMBER_ID+'?fields=display_phone_number,verified_name,quality_rating,health_status'),{headers:auth(env),redirect:'manual',signal:AbortSignal.timeout(15000)}),data=await r.json().catch(()=>null);
  if(!r.ok)throw Object.assign(Error(),{code:Number.isSafeInteger(data?.error?.code)?'meta_'+data.error.code:'http_'+r.status});
  const label=v=>['AVAILABLE','LIMITED','BLOCKED'].includes(v)?v:null;
  Object.assign(next,{number:phone(String(data.display_phone_number||'').replace(/\D/g,''))||next.number||null,name:String(data.verified_name||'').slice(0,120),quality:String(data.quality_rating||'').slice(0,20),send:label(data.health_status?.can_send_message),error:null,failures:0,
   blocked:list(data.health_status?.entities).flatMap(e=>list(e?.errors).map(x=>x?.error_code)).filter(Number.isSafeInteger).slice(0,5)});
 }catch(error){next.error=error.code||'sem_conexao';next.failures=(previous?.failures||0)+1;}
 return next;
}
/** Problemas que deixam pessoas sem resposta. Só códigos, sem dados de ninguém. */
export async function channelProblems(db,now=Date.now()){
 const status=await setting(db,STATUS_KEY),problems=[];
 const row=await db.prepare(`SELECT
   (SELECT COUNT(*) FROM whatsapp_jobs WHERE status IN('pending','processing') AND created_at<?1) AS waiting,
   (SELECT COUNT(*) FROM whatsapp_jobs WHERE failed_at>?2) AS failed,
   (SELECT COUNT(*) FROM whatsapp_jobs WHERE status IN('pending','processing') AND error IN('meta_0','meta_3','meta_10','meta_190','meta_131005','meta_131031','meta_131042','meta_133010')) AS refused`).bind(now-10*MINUTE,now-60*MINUTE).first();
 if(!status?.checkedAt||now-status.checkedAt>30*MINUTE)problems.push('monitor_parado');
 if(row.refused)problems.push('envio_recusado:'+row.refused);
 if(status?.failures>=2)problems.push('meta_recusou:'+status.error);
 if(status?.send==='BLOCKED')problems.push('numero_bloqueado'+(status.blocked?.length?':'+status.blocked.join('/'):''));
 if(row.waiting)problems.push('sem_resposta:'+row.waiting);
 if(row.failed>=3)problems.push('falhas_na_ultima_hora:'+row.failed);
 return problems;
}
const EXPLAIN={envio_recusado:'a Meta recusou respostas por falta de acesso, registro ou pagamento',monitor_parado:'a verificação automática parou',meta_recusou:'a Meta recusou o acesso',numero_bloqueado:'o número está bloqueado para enviar',sem_resposta:'há mensagens sem resposta há mais de 10 minutos',falhas_na_ultima_hora:'houve falhas de resposta ou entrega na última hora'};
/** Cron: confere o canal a cada 10 minutos e avisa o operador quando algo quebra e quando volta. */
export async function monitorCloudChannel(env,{now=Date.now()}={}){
 if(!cloudChatEnabled(env))return;
 const previous=await setting(env.DB,STATUS_KEY);
 // Depois de uma falha confere de novo no minuto seguinte, para não alarmar por uma oscilação.
 if(!previous?.checkedAt||now-previous.checkedAt>=(previous.failures===1?MINUTE/2:10*MINUTE))await saveSetting(env.DB,STATUS_KEY,await checkChannel(env,previous));
 const problems=await channelProblems(env.DB),key=problems.map(p=>p.split(':')[0]).join(','),last=await setting(env.DB,ALERT_KEY)||{key:'',at:0};
 if(key===last.key&&(!key||now-last.at<6*60*MINUTE))return;
 // Só diz que voltou depois de uma resposta entregue com sucesso após a última falha.
 if(!key){const seen=await env.DB.prepare('SELECT (SELECT MAX(failed_at) FROM whatsapp_jobs WHERE failed_at>?1) AS failed,(SELECT MAX(answered_at) FROM whatsapp_jobs WHERE answered_at>?1) AS answered').bind(now-24*60*MINUTE).first();if(seen.failed&&!(seen.answered>seen.failed))return;}
 const text=key?'WhatsApp da Mentra com problema: '+problems.map(p=>EXPLAIN[p.split(':')[0]]+(p.includes(':')?` (${p.slice(p.indexOf(':')+1)})`:'')).join('; ')+'.':'WhatsApp da Mentra voltou ao normal.';
 if(key)console.error('whatsapp_channel_problem',key);
 // Grava antes de avisar: duas execuções simultâneas do cron não mandam o mesmo aviso.
 const before=JSON.stringify(last);await env.DB.prepare('INSERT OR IGNORE INTO product_settings(key,value,updated_at) VALUES(?,?,?)').bind(ALERT_KEY,before,now).run();
 const swap=(from,to)=>env.DB.prepare('UPDATE product_settings SET value=?,updated_at=? WHERE key=? AND value=?').bind(to,Date.now(),ALERT_KEY,from).run(),after=JSON.stringify({key,at:now});
 if((await swap(before,after)).meta.changes&&!await notifyOperator(env,text))await swap(after,before);
}
// Endereço opcional (Slack, Discord, Google Chat ou automação própria) que recebe o texto do aviso.
async function notifyOperator(env,text){
 let url;try{url=new URL(env.WHATSAPP_ALERT_URL);}catch{return true;}
 if(url.protocol!=='https:')return true;
 try{return (await fetch(url,{method:'POST',redirect:'manual',headers:{'Content-Type':'application/json'},body:JSON.stringify(url.hostname.endsWith('discord.com')?{content:text}:{text}),signal:AbortSignal.timeout(10000)})).ok;}catch{return false;}
}
/** Público e sem dados pessoais: um monitor externo consulta e avisa inclusive se o servidor inteiro cair. */
export async function cloudHealth(req,env){
 if(req.method!=='GET')problem('Método inválido.',405);
 if(!cloudChatEnabled(env))return response({status:'desligado'});
 const problems=await channelProblems(env.DB);
 return response({status:problems.length?'problema':'ok',problems:problems.map(p=>p.split(':')[0])},problems.length?503:200);
}
/** Resumo do painel administrativo. "Cobradas" segue o que a própria Meta informa em cada entrega. */
export async function cloudSummary(env,now=Date.now()){
 if(!cloudChatEnabled(env))return null;
 const start=Date.parse(new Date(now).toISOString().slice(0,7)+'-01T00:00:00Z'),status=await setting(env.DB,STATUS_KEY)||{};
 const month=await env.DB.prepare(`SELECT COUNT(*) AS received,SUM(CASE WHEN answered_at IS NOT NULL AND failed_at IS NULL THEN 1 ELSE 0 END) AS answered,
  SUM(CASE WHEN price_type='regular' AND delivery IN('delivered','read') THEN 1 ELSE 0 END) AS billed,SUM(CASE WHEN failed_at IS NOT NULL THEN 1 ELSE 0 END) AS failed,SUM(CASE WHEN status IN('pending','processing') THEN 1 ELSE 0 END) AS waiting FROM whatsapp_jobs WHERE created_at>=?`).bind(start).first();
 const categories=(await env.DB.prepare("SELECT category,COUNT(*) AS total FROM whatsapp_jobs WHERE created_at>=? AND category IS NOT NULL GROUP BY category ORDER BY total DESC").bind(start).all()).results;
 return {number:status.number||null,name:status.name||null,quality:status.quality||null,checkedAt:status.checkedAt||null,problems:await channelProblems(env.DB,now),month:{received:month.received,answered:month.answered||0,billed:month.billed||0,failed:month.failed||0,waiting:month.waiting||0,categories}};
}
export const cloudCleanup=(db,now)=>db.prepare('DELETE FROM whatsapp_jobs WHERE created_at<?').bind(now-KEEP);
