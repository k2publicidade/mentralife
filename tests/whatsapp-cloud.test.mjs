import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import worker from '../server/worker.mjs';
import {integrationDB} from './fixtures/integration-db.mjs';
import {readState} from '../server/state.mjs';
import {APOLOGY,channelProblems,cloudChatEnabled,monitorCloudChannel,processCloudJobs,readIncoming} from '../server/whatsapp-cloud.mjs';

const origin='https://mentra.test',PHONE_ID='123456789',ANA='5511911111111',BIA='5511922222222',ANA_ID='BR.13491208655302741918';
const seconds=(ago=0)=>String(Math.floor((Date.now()-ago)/1000));

async function environment(extra={}){
 const DB=integrationDB(),env={DB,WHATSAPP_CLOUD_CHAT:'on',WHATSAPP_APP_SECRET:'synthetic-secret',WHATSAPP_VERIFY_TOKEN:'synthetic-verify',WHATSAPP_PHONE_NUMBER_ID:PHONE_ID,WHATSAPP_ACCESS_TOKEN:'synthetic-token',WHATSAPP_GRAPH_VERSION:'v26.0',DEEPSEEK_API_KEY:'synthetic-key',...extra};
 async function call(path,{method='GET',data,cookie}={}){const r=await worker.fetch(new Request(origin+'/api/'+path,{method,headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:data?JSON.stringify(data):undefined}),env);return {status:r.status,body:await r.json().catch(()=>null),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 const users=[];for(const name of ['Ana','Bia']){const r=await call('register',{method:'POST',data:{name,email:name+'@cloud.test',password:'synthetic-cloud-password',plan:'plus',acceptTerms:true}});assert.equal(r.status,200);users.push({...r.body.user,cookie:r.cookie});}
 DB.sql.prepare("UPDATE subscriptions SET status='active'").run();
 // background:false simula o Worker encerrado antes de processar: só o cron resolve.
 async function hook(value,{background=true,sign='synthetic-secret',phoneId=PHONE_ID}={}){
  const raw=JSON.stringify({object:'whatsapp_business_account',entry:[{id:'1',changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:phoneId},...value}}]}]}),pending=[];
  const r=await worker.fetch(new Request(origin+'/api/whatsapp/webhook',{method:'POST',headers:{'X-Hub-Signature-256':'sha256='+createHmac('sha256',sign).update(raw).digest('hex')},body:raw}),env,background?{waitUntil:p=>pending.push(p)}:undefined);
  await Promise.all(pending);return {status:r.status,body:await r.json()};
 }
 // A Meta confirma a entrega de tudo o que foi enviado.
 const confirm=(status='delivered')=>hook({statuses:jobs().filter(j=>j.status==='sent').map(j=>({id:'wamid.x',status,timestamp:seconds(),biz_opaque_callback_data:j.id}))});
 let n=0;
 const message=(from,text,{options,...more}={})=>hook({messages:[{from,id:'wamid.'+(++n),timestamp:seconds(),type:'text',text:{body:text},...more}]},options);
 async function link(user,from,more){const r=await call('whatsapp/link',{method:'POST',cookie:user.cookie,data:{consent:true}});assert.equal(r.status,200);await message(from,r.body.command,more);return r;}
 const jobs=()=>DB.sql.prepare('SELECT * FROM whatsapp_jobs ORDER BY created_at,rowid').all(),due=()=>DB.sql.prepare("UPDATE whatsapp_jobs SET next_attempt=0 WHERE status='pending'").run();
 return {DB,env,call,users,hook,confirm,message,link,jobs,due,cron:()=>processCloudJobs(env)};
}
// Provedores simulados: Graph API (envio, mídia, saúde) e DeepSeek.
function providers({answer={content:'ok'},send,media,health,alert}={}){
 const prior=globalThis.fetch,sent=[],typing=[],ai=[],alerts=[],p={sent,typing,ai,alerts,answer,send,media,health,alert,restore(){globalThis.fetch=prior;}};
 globalThis.fetch=async(url,options={})=>{
  const u=new URL(url);
  if(u.hostname==='api.deepseek.com'){const body=JSON.parse(options.body);ai.push(body);const a=typeof p.answer==='function'?await p.answer(body):p.answer;return a instanceof Response?a:Response.json({choices:[{finish_reason:a.tool_calls?'tool_calls':'stop',message:a}]});}
  if(u.hostname==='alerta.test'){alerts.push(JSON.parse(options.body).text);return new Response('ok');}
  if(u.hostname==='lookaside.fbsbx.com')return new Response(p.media.bytes);
  assert.equal(u.hostname,'graph.facebook.com');assert.equal(options.headers.Authorization,'Bearer synthetic-token');
  if(u.pathname===`/v26.0/${PHONE_ID}/messages`){
   const body=JSON.parse(options.body);if(body.status==='read'){typing.push(body);return Response.json({success:true});}
   const custom=p.send?.(body);if(custom)return custom;sent.push(body);return Response.json({messaging_product:'whatsapp',messages:[{id:'wamid.out'+sent.length}]});
  }
  if(u.pathname===`/v26.0/${PHONE_ID}`)return p.health?p.health():Response.json({display_phone_number:'+55 11 90000-0000',verified_name:'Mentra Life',quality_rating:'GREEN',health_status:{can_send_message:'AVAILABLE',entities:[]}});
  return Response.json({url:'https://lookaside.fbsbx.com/x',mime_type:p.media.mime,file_size:p.media.size||p.media.bytes.length});
 };
 return p;
}
const graphError=(code,status=400)=>Response.json({error:{code,message:'x'}},{status});
const tool=(name,args)=>({content:null,tool_calls:[{id:'t1',type:'function',function:{name,arguments:JSON.stringify(args)}}]});
const run=async(options,body)=>{const {env:extra,...rest}=options,c=await environment(extra),p=providers(rest);try{await body(c,p,...c.users);}finally{p.restore();c.DB.sql.close();}};

test('API oficial: só liga com a chave WHATSAPP_CLOUD_CHAT e exige assinatura e número certos',()=>run({},async(c,p)=>{
 assert.equal(cloudChatEnabled({...c.env,WHATSAPP_CLOUD_CHAT:'off'}),false);assert.equal(cloudChatEnabled({...c.env,WHATSAPP_ACCESS_TOKEN:''}),false);
 assert.equal((await c.hook({messages:[]},{sign:'outra'})).status,401);
 assert.equal((await c.message(ANA,'Oi',{options:{phoneId:'999999999'}})).body.accepted,0);assert.equal(c.jobs().length,0);
 const verify=await worker.fetch(new Request(origin+'/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=synthetic-verify&hub.challenge=123'),c.env);assert.equal(await verify.text(),'123');
}));

test('API oficial: vínculo, conversa por conta, ação gravada, histórico e PARAR',()=>run({answer:body=>/contador/.test(body.messages.at(-1).content)?tool('create_task',{title:'Ligar para o contador',category:'Pessoal',dueDate:null}):{content:'**Resposta** a '+body.messages.at(-1).content}},async(c,p,a,b)=>{
 await c.message(ANA,'Oi');assert.match(p.sent.at(-1).text.body,/Conectar meu WhatsApp/);assert.equal(p.ai.length,0);assert.equal(p.typing.length,0);
 await c.link(a,ANA);assert.match(p.sent.at(-1).text.body,/Tudo certo, Ana/);await c.link(b,BIA);
 await c.message(ANA,'O que tenho hoje?');
 const out=p.sent.at(-1);assert.equal(out.to,ANA);assert.equal(out.text.body,'*Resposta* a O que tenho hoje?');assert.equal(out.recipient_type,'individual');assert.equal(p.typing.at(-1).typing_indicator.type,'text');
 await c.message(ANA,'Me lembra de ligar para o contador');assert.equal(p.sent.at(-1).text.body,'Tarefa cadastrada: Ligar para o contador.');
 const sa=(await readState(c.DB,a.id)).data;assert.equal(sa.tasks.at(-1).title,'Ligar para o contador');assert.equal(sa.messages.filter(m=>m.channel==='whatsapp').length,4);assert.equal((await readState(c.DB,b.id)).data,null);
 await c.message(ANA,'PARAR');assert.match(p.sent.at(-1).text.body,/desconectado/);assert.equal(c.DB.sql.prepare('SELECT COUNT(*) AS n FROM whatsapp_links').get().n,1);
 assert.ok(c.jobs().every(j=>j.status==='sent'));await c.confirm();
 for(const j of c.jobs()){assert.equal(j.status,'done');assert.equal(j.payload,'{}');assert.equal(j.sender,null);assert.equal(j.reply,null);}
}));

test('API oficial: reenvio do mesmo webhook não duplica resposta, cobrança nem registro',()=>run({answer:tool('record_transaction',{title:'Almoço',type:'expense',cents:3500,date:'2026-12-20',category:'Alimentação',accountName:null,paymentMethod:'pix'})},async(c,p,a)=>{
 await c.link(a,ANA);const value={messages:[{from:ANA,id:'wamid.same',timestamp:seconds(),type:'text',text:{body:'gastei 35 no almoço'}}]},before=p.sent.length;
 assert.equal((await c.hook(value)).body.accepted,1);assert.equal((await c.hook(value)).body.accepted,0);await c.cron();
 assert.equal(p.sent.length,before+1);assert.equal((await readState(c.DB,a.id)).data.records.length,1);assert.equal(c.DB.sql.prepare('SELECT requests FROM ai_usage WHERE user_id=?').get(a.id).requests,1);
}));

test('API oficial: se o servidor parar depois do recebimento, o cron responde',()=>run({},async(c,p,a)=>{
 await c.link(a,ANA);const before=p.sent.length;await c.message(ANA,'Oi',{options:{background:false}});assert.equal(p.sent.length,before);
 c.DB.sql.prepare("UPDATE whatsapp_jobs SET status='processing',attempts=1,lease_until=? WHERE status='pending'").run(Date.now()+60000);await c.cron();assert.equal(p.sent.length,before);
 c.DB.sql.prepare("UPDATE whatsapp_jobs SET lease_until=1 WHERE status='processing'").run();await c.cron();assert.equal(p.sent.length,before+1);await c.cron();assert.equal(p.sent.length,before+1);
}));

test('API oficial: IA fora do ar tenta de novo; depois do limite pede desculpas uma vez',()=>run({},async(c,p,a)=>{
 await c.link(a,ANA);const before=p.sent.length;let down=true;p.answer=()=>down?new Response('x',{status:500}):{content:'voltei'};
 await c.message(ANA,'Oi');assert.equal(p.sent.length,before);let job=c.jobs().at(-1);assert.equal(job.status,'pending');assert.equal(job.error,'http_502');assert.ok(job.next_attempt>Date.now()+50000);
 await c.cron();assert.equal(c.jobs().at(-1).attempts,1);
 down=false;c.due();await c.cron();assert.equal(p.sent.at(-1).text.body,'voltei');job=c.jobs().at(-1);assert.equal(job.status,'sent');assert.equal(job.error,null);
 down=true;await c.message(ANA,'De novo');for(let i=0;i<8;i++){c.due();await c.cron();}
 assert.equal(p.sent.filter(s=>s.text.body===APOLOGY).length,1);await c.confirm();job=c.jobs().at(-1);assert.equal(job.status,'failed');assert.equal(job.error,'http_502');assert.equal(job.payload,'{}');
 assert.equal(c.DB.sql.prepare('SELECT requests FROM ai_usage WHERE user_id=?').get(a.id).requests,1);
}));

test('API oficial: falha no envio repete só o envio, sem chamar a IA de novo; erro definitivo encerra',()=>run({},async(c,p,a)=>{
 await c.link(a,ANA);const calls=()=>p.ai.length;let code=190;p.send=()=>code?graphError(code,code===190?401:400):null;
 await c.message(ANA,'Oi');assert.equal(calls(),1);let job=c.jobs().at(-1);assert.equal(job.status,'pending');assert.equal(job.error,'meta_190');assert.equal(job.reply,'ok');
 code=0;c.due();await c.cron();assert.equal(calls(),1);assert.equal(p.sent.at(-1).text.body,'ok');assert.equal(c.jobs().at(-1).status,'sent');
 code=131026;await c.message(ANA,'Outra');job=c.jobs().at(-1);assert.equal(job.status,'failed');assert.equal(job.delivery,'failed');assert.equal(job.error,'meta_131026');assert.equal(job.reply,null);
}));

test('API oficial: mensagens da mesma pessoa são atendidas em ordem, uma por vez',()=>run({},async(c,p,a)=>{
 await c.link(a,ANA);let active=0,most=0;p.answer=async body=>{active++;most=Math.max(most,active);await new Promise(r=>setTimeout(r,5));active--;return {content:'re: '+body.messages.at(-1).content};};
 const before=p.sent.length;await Promise.all(['um','dois','três'].map((t,i)=>c.hook({messages:[{from:ANA,id:'ord-'+i,timestamp:String(Number(seconds())-10+i),type:'text',text:{body:t}}]})));await c.cron();
 assert.equal(most,1);assert.deepEqual(p.sent.slice(before).map(s=>s.text.body).sort(),['re: dois','re: três','re: um']);
 await c.hook({messages:['quatro','cinco'].map((t,i)=>({from:ANA,id:'ord2-'+i,timestamp:String(Number(seconds())-5+i),type:'text',text:{body:t}}))});assert.deepEqual(p.sent.slice(-2).map(s=>s.text.body),['re: quatro','re: cinco']);
}));

test('API oficial: áudio, foto e PDF são lidos; tipos sem suporte recebem orientação',()=>run({},async(c,p,a)=>{
 await c.link(a,ANA);
 const ogg=new Uint8Array(64);ogg.set(new TextEncoder().encode('OggS'));p.media={bytes:ogg,mime:'audio/ogg; codecs=opus'};c.env.AI={run:async()=>({text:'Quanto gastei?'}),toMarkdown:async()=>({format:'markdown',data:'## Contents\nBoleto de energia, vencimento 20/12/2026, R$ 187,45, linha digitável'})};
 await c.message(ANA,'',{type:'audio',text:undefined,audio:{id:'11',mime_type:'audio/ogg; codecs=opus',voice:true}});assert.equal(p.ai.at(-1).messages.at(-1).content,'Quanto gastei?');
 const png=readFileSync(new URL('fixtures/document-scan.png',import.meta.url));p.media={bytes:png,mime:'image/png'};p.answer=tool('save_document',{title:'Comprovante',area:'documentos',category:'Comprovantes',note:null,importantDate:null});
 await c.message(ANA,'',{type:'image',text:undefined,image:{id:'12',mime_type:'image/png',caption:'guarda isso'}});
 const content=p.ai.at(-1).messages.at(-1).content;assert.match(content[0].text,/guarda isso/);assert.match(content[1].image_url.url,/^data:image\/png;base64,/);assert.match(p.sent.at(-1).text.body,/Documento guardado: Comprovante/);
 let state=(await readState(c.DB,a.id)).data;assert.equal(state.documents.length,1);assert.match(state.messages.at(-2).text,/^guarda isso\n📎 foto-whatsapp\.png$/);
 p.media={bytes:new TextEncoder().encode('%PDF-1.4 conteudo'),mime:'application/pdf'};p.answer={content:'É um boleto.'};
 await c.message(ANA,'',{type:'document',text:undefined,document:{id:'13',mime_type:'application/pdf',filename:'luz.pdf'}});assert.match(p.ai.at(-1).messages.at(-1).content[0].text,/Boleto de energia/);assert.equal(p.sent.at(-1).text.body,'É um boleto.');
 state=(await readState(c.DB,a.id)).data;assert.match(state.messages.at(-2).text,/📎 luz\.pdf$/);
 p.media={bytes:png,size:3*1024*1024,mime:'image/png'};const calls=p.ai.length;await c.message(ANA,'',{type:'image',text:undefined,image:{id:'14'}});assert.match(p.sent.at(-1).text.body,/passa de 2 MB/);
 await c.message(ANA,'',{type:'sticker',text:undefined,sticker:{id:'15'}});assert.match(p.sent.at(-1).text.body,/texto, áudios, fotos e PDFs/);assert.equal(p.ai.length,calls);
 const before=p.sent.length;await c.message(ANA,'',{type:'reaction',text:undefined,reaction:{emoji:'👍'}});assert.equal(p.sent.length,before);
}));

test('API oficial: arquivo de número sem conta não é baixado',()=>run({},async(c,p)=>{
 await c.message(ANA,'',{type:'image',text:undefined,image:{id:'12'}});assert.match(p.sent.at(-1).text.body,/Conectar meu WhatsApp/); // p.media ausente: baixar falharia
}));

test('API oficial: quem usa nome de usuário (sem telefone) conecta, conversa e continua reconhecido',()=>run({},async(c,p,a,b)=>{
 await c.link(a,undefined,{from_user_id:ANA_ID});assert.match(p.sent.at(-1).text.body,/Tudo certo, Ana/);assert.equal(p.sent.at(-1).recipient,ANA_ID);assert.equal(p.sent.at(-1).to,undefined);
 await c.message(ANA,'com telefone',{from_user_id:ANA_ID});assert.equal(p.sent.at(-1).to,ANA);assert.equal(p.sent.at(-1).text.body,'ok');
 await c.link(b,BIA);await c.message(BIA,'oi',{from_user_id:'BR.222'});await c.message(undefined,'agora sem telefone',{from_user_id:'BR.222'});assert.equal(p.ai.at(-1).messages.at(-1).content,'agora sem telefone');assert.equal(p.sent.at(-1).text.body,'ok');
 await c.message(undefined,'PARAR',{from_user_id:'BR.222'});assert.match(p.sent.at(-1).text.body,/desconectado/);assert.equal(c.DB.sql.prepare('SELECT COUNT(*) AS n FROM whatsapp_identities').get().n,1);
 assert.equal(readIncoming({id:'x',timestamp:seconds(),type:'text',text:{body:'oi'}}),null);
}));

test('API oficial: mensagem fora da janela de 24 h e excesso de uma mesma pessoa não são processados',()=>run({},async(c,p,a)=>{
 await c.link(a,ANA);const before=p.sent.length;await c.message(ANA,'velha',{timestamp:seconds(24*3600000)});assert.equal(p.sent.length,before);assert.equal(c.jobs().at(-1).error,'fora_da_janela');assert.equal(c.jobs().at(-1).payload,'{}');
 await c.hook({messages:Array.from({length:25},(_,i)=>({from:ANA,id:'flood-'+i,timestamp:seconds(),type:'text',text:{body:'x'+i}}))},{background:false});
 assert.equal(c.jobs().filter(j=>j.status==='pending').length,20);assert.equal(c.jobs().filter(j=>j.error==='fila_cheia').length,5);
}));

test('API oficial: status de entrega registra falha e o que a Meta cobra, sem voltar atrás',()=>run({},async(c,p,a)=>{
 await c.link(a,ANA);await c.message(ANA,'Oi');const id=p.sent.at(-1).biz_opaque_callback_data,status=(s,more={})=>c.hook({statuses:[{id:'wamid.out',status:s,timestamp:seconds(),recipient_id:ANA,biz_opaque_callback_data:id,...more}]}),row=()=>c.jobs().find(j=>j.id===id);
 await status('read',{pricing:{billable:true,type:'regular',category:'service',pricing_model:'PMP'}});await status('delivered');assert.equal(row().delivery,'read');assert.equal(row().category,'service');assert.equal(row().price_type,'regular');
 await status('failed',{errors:[{code:131026}]});assert.equal(row().delivery,'read');assert.equal(row().status,'done');
 await c.message(ANA,'Outra');const other=p.sent.at(-1).biz_opaque_callback_data;await c.hook({statuses:[{id:'w',status:'failed',timestamp:seconds(),biz_opaque_callback_data:other,errors:[{code:131026}]}]});
 const lost=c.jobs().find(j=>j.id===other);assert.deepEqual([lost.status,lost.delivery,lost.error,lost.reply],['failed','failed','meta_131026',null]);
 c.DB.sql.prepare("UPDATE users SET role='admin' WHERE id=?").run(a.id);await monitorCloudChannel(c.env);
 const view=(await c.call('admin/whatsapp',{cookie:a.cookie})).body.cloud;assert.equal(view.number,'5511900000000');assert.deepEqual(view.month.categories,[{category:'service',total:1}]);assert.equal(view.month.failed,1);assert.equal(view.month.answered,2);assert.ok(!JSON.stringify(view).includes(ANA));
}));

test('API oficial: painel, código de vínculo e app usam o número confirmado pela Meta',()=>run({},async(c,p,a)=>{
 assert.equal((await c.call('whatsapp/link',{method:'POST',cookie:a.cookie,data:{consent:true}})).body.url,undefined);await monitorCloudChannel(c.env);
 assert.match((await c.call('whatsapp/link',{method:'POST',cookie:a.cookie,data:{consent:true}})).body.url,/^https:\/\/wa\.me\/5511900000000\?text=VINCULAR/);
 const inbox=(await c.call('integrations/inbox',{cookie:a.cookie})).body;assert.equal(inbox.chat,true);assert.equal(inbox.number,'5511900000000');
}));

test('API oficial: monitor avisa uma vez quando o canal para e uma quando volta',()=>run({env:{WHATSAPP_ALERT_URL:'https://alerta.test/x'}},async(c,p,a)=>{
 const health=()=>c.call('whatsapp/health'),at=m=>monitorCloudChannel(c.env,{now:Date.now()+m*60000});
 assert.equal((await health()).status,503);await at(0);assert.deepEqual((await health()).body,{status:'ok',problems:[]});assert.equal(p.alerts.length,0);
 p.health=()=>graphError(190,401);await at(11);assert.equal(p.alerts.length,0);await at(12);assert.equal(p.alerts.length,1);assert.match(p.alerts[0],/a Meta recusou o acesso \(meta_190\)/);assert.equal((await health()).status,503);
 await at(13);assert.equal(p.alerts.length,1);
 p.health=null;await at(25);assert.equal(p.alerts.length,2);assert.match(p.alerts[1],/voltou ao normal/);
 await c.link(a,ANA);p.answer=()=>new Response('x',{status:500});await c.message(ANA,'Oi');c.DB.sql.prepare("UPDATE whatsapp_jobs SET created_at=created_at-660000 WHERE status='pending'").run();
 assert.deepEqual(await channelProblems(c.DB),['sem_resposta:1']);await at(26);assert.match(p.alerts[2],/sem resposta há mais de 10 minutos/);
 const off=await worker.fetch(new Request(origin+'/api/whatsapp/health'),{...c.env,WHATSAPP_CLOUD_CHAT:'off'});assert.deepEqual(await off.json(),{status:'desligado'});
}));

test('API oficial: o cron do Worker processa a fila e confere o canal',()=>run({},async(c,p,a)=>{
 await c.link(a,ANA);const before=p.sent.length;await c.message(ANA,'Oi',{options:{background:false}});await worker.scheduled({},c.env);assert.equal(p.sent.length,before+1);assert.equal((await c.call('whatsapp/health')).status,200);
}));

test('API oficial: falha avisada depois pela Meta (pagamento, instabilidade) reenvia a resposta guardada',()=>run({},async(c,p,a)=>{
 await c.link(a,ANA);await c.message(ANA,'Oi');const id=p.sent.at(-1).biz_opaque_callback_data,row=()=>c.jobs().find(j=>j.id===id),sent=p.sent.length;
 await c.hook({statuses:[{id:'w',status:'failed',timestamp:seconds(),biz_opaque_callback_data:id,errors:[{code:131042}]}]});assert.equal(row().status,'pending');assert.equal(row().reply,'ok');
 await monitorCloudChannel(c.env);assert.ok((await channelProblems(c.DB)).includes('envio_recusado:1'));
 c.due();await c.cron();assert.equal(p.sent.length,sent+1);assert.equal(p.ai.length,1);await c.confirm();assert.equal(row().status,'done');assert.equal(row().reply,null);assert.deepEqual(await channelProblems(c.DB),[]);
}));

test('API oficial: resposta já entregue não é reenviada se o servidor parou antes de anotar',()=>run({},async(c,p,a)=>{
 await c.link(a,ANA);await c.message(ANA,'Oi');const sent=p.sent.length,id=p.sent.at(-1).biz_opaque_callback_data;
 c.DB.sql.prepare("UPDATE whatsapp_jobs SET status='processing',lease_until=1,delivery='sent' WHERE id=?").run(id);await c.cron();assert.equal(p.sent.length,sent);assert.equal(c.jobs().at(-1).status,'done');
}));

test('API oficial: PARAR e VINCULAR repetidos depois de uma parada continuam valendo e confirmam',()=>run({},async(c,p,a)=>{
 const redo=()=>c.DB.sql.prepare("UPDATE whatsapp_jobs SET status='pending',reply=NULL,delivery=NULL,next_attempt=0 WHERE rowid=(SELECT MAX(rowid) FROM whatsapp_jobs)").run();
 await c.link(a,ANA);redo();await c.cron();assert.match(p.sent.at(-1).text.body,/Tudo certo, Ana/);assert.equal(c.DB.sql.prepare('SELECT COUNT(*) AS n FROM whatsapp_links').get().n,1);
 await c.message(ANA,'PARAR');redo();await c.cron();assert.match(p.sent.at(-1).text.body,/desconectado/);
 // Um PARAR antigo, processado com atraso, não desfaz um vínculo novo.
 c.DB.sql.prepare('INSERT INTO whatsapp_links VALUES(?,?,?)').run(a.id,ANA,Date.now()+5000);redo();await c.cron();assert.equal(c.DB.sql.prepare('SELECT COUNT(*) AS n FROM whatsapp_links').get().n,1);
}));

test('API oficial: número repassado a outra pessoa não abre a conta anterior',()=>run({answer:{content:'dados da conta'}},async(c,p,a,b)=>{
 await c.link(a,ANA,{from_user_id:ANA_ID});await c.message(ANA,'Oi',{from_user_id:'BR.999'});assert.match(p.sent.at(-1).text.body,/Conectar meu WhatsApp/);assert.equal(p.ai.length,0);
 await c.link(b,ANA,{from_user_id:'BR.999'});assert.match(p.sent.at(-1).text.body,/Tudo certo, Bia/);assert.deepEqual(c.DB.sql.prepare('SELECT user_id FROM whatsapp_links').all().map(r=>r.user_id),[b.id]);
}));

test('API oficial: pendência não muda de conta nem sai depois de desconectar ou apagar os dados',()=>run({},async(c,p,a,b)=>{
 await c.link(a,ANA);p.answer=()=>new Response('x',{status:500});await c.message(ANA,'anota comprar pão');
 c.DB.sql.prepare('DELETE FROM whatsapp_links').run();c.DB.sql.prepare('INSERT INTO whatsapp_links VALUES(?,?,?)').run(b.id,ANA,Date.now());
 p.answer=tool('create_task',{title:'Comprar pão',category:'Pessoal',dueDate:null});const sent=p.sent.length;c.due();await c.cron();assert.equal(p.sent.length,sent);assert.equal((await readState(c.DB,b.id)).data,null);
 c.DB.sql.prepare('DELETE FROM whatsapp_links').run();await c.link(a,ANA);p.send=()=>graphError(190,401);p.answer={content:'saldo da Ana'};await c.message(ANA,'saldo?');assert.equal(c.jobs().at(-1).reply,'saldo da Ana');p.send=null;
 c.DB.sql.prepare('DELETE FROM whatsapp_links').run();const before=p.sent.length;c.due();await c.cron();assert.equal(p.sent.length,before);assert.equal(c.jobs().at(-1).status,'ignored');assert.equal(c.jobs().at(-1).reply,null);
 await c.link(a,ANA);p.send=()=>graphError(190,401);await c.message(ANA,'e agora?');p.send=null;
 assert.equal((await c.call('account/erase',{method:'POST',cookie:a.cookie,data:{password:'synthetic-cloud-password',confirmed:true}})).status,200);assert.equal(c.jobs().filter(j=>j.user_id===a.id).length,0);
}));

test('API oficial: PDF interrompido volta a ser lido mesmo que o texto do OCR mude um pouco',()=>run({},async(c,p,a)=>{
 await c.link(a,ANA);let n=0;p.media={bytes:new TextEncoder().encode('%PDF-1.4 conteudo'),mime:'application/pdf'};c.env.AI={toMarkdown:async()=>({format:'markdown',data:'## Contents\nBoleto de energia, vencimento 20/12/2026, R$ 187,45, leitura '+(++n)})};
 await c.message(ANA,'',{type:'document',text:undefined,document:{id:'13',filename:'luz.pdf'},options:{background:false}});
 p.answer=()=>new Response('x',{status:500});await c.cron();
 // A identificação do pedido vem do arquivo, não do texto lido.
 const fp=[];const real=c.DB.prepare;c.DB.prepare=text=>{const s=real(text);if(/INSERT INTO ai_requests/.test(text)){const bind=s.bind;s.bind=function(...v){fp.push(v[2]);return bind.apply(this,v);};}return s;};
 c.due();await c.cron();p.answer={content:'É um boleto.'};c.due();await c.cron();assert.equal(p.sent.at(-1).text.body,'É um boleto.');assert.equal(new Set(fp).size,1);assert.ok(n>=3);
}));

test('API oficial: aviso de "voltou" espera uma resposta que deu certo; cron duplo não repete aviso',()=>run({env:{WHATSAPP_ALERT_URL:'https://alerta.test/x'}},async(c,p,a)=>{
 await c.link(a,ANA);await monitorCloudChannel(c.env);p.answer=()=>new Response('x',{status:500});await c.message(ANA,'Oi');
 c.DB.sql.prepare("UPDATE whatsapp_jobs SET created_at=created_at-660000 WHERE status='pending'").run();await Promise.all([monitorCloudChannel(c.env),monitorCloudChannel(c.env)]);assert.equal(p.alerts.length,1);
 for(let i=0;i<7;i++){c.due();await c.cron();}assert.equal(p.sent.at(-1).text.body,APOLOGY);await monitorCloudChannel(c.env);assert.equal(p.alerts.length,1);
 await new Promise(r=>setTimeout(r,3));p.answer={content:'ok'};await c.message(ANA,'E agora?');await monitorCloudChannel(c.env);assert.equal(p.alerts.length,2);assert.match(p.alerts[1],/voltou ao normal/);
}));

test('API oficial: o recibo chega em PDF na conversa; sem o envio do arquivo, a resposta segue em texto',()=>run({answer:tool('create_receipt',{title:'Pintura',type:'income',cents:25000,date:'2026-12-20',payer:'João',payee:'Ana',category:'Serviços',accountName:null,paymentMethod:'pix'})},async(c,p,a)=>{
 await c.link(a,ANA);const base=globalThis.fetch;let upload=null,ok=true;
 globalThis.fetch=async(url,options)=>{if(!String(url).endsWith('/media'))return base(url,options);upload=options.body;return ok?Response.json({id:'777'}):Response.json({error:{code:100}},{status:400});};
 await c.message(ANA,'faz um recibo');
 assert.equal(p.sent.at(-1).type,'document');assert.equal(p.sent.at(-1).document.id,'777');assert.match(p.sent.at(-1).document.caption,/Recibo pronto: Pintura/);
 assert.equal(new TextDecoder().decode((await upload.get('file').arrayBuffer()).slice(0,5)),'%PDF-');
 ok=false;await c.message(ANA,'faz outro recibo');assert.equal(p.sent.at(-1).type,'text');assert.match(p.sent.at(-1).text.body,/Documentos › Recibos/);
}));
