import test from 'node:test';
import assert from 'node:assert/strict';
import {integrationDB} from './fixtures/integration-db.mjs';
import {chat} from '../server/chat.mjs';
import {readState} from '../server/state.mjs';
import {recordConsent} from '../server/account.mjs';
import {handleMessage} from '../server/whatsapp-gateway.mjs';
import {digestText,sendDigests} from '../server/whatsapp-digest.mjs';
import {pdfPages} from '../server/vision.mjs';
import {centsInWords,formatTaxId} from '../dist/receipt-core.mjs';
import {accountState} from '../dist/account-state.mjs';
import {dateInZone} from '../dist/time.mjs';

const plans=[{id:'plus',monthlyRequests:100}],user={id:'a',name:'Ana'},today=dateInZone(new Date(),'America/Sao_Paulo');
function setup(t,flags={},edit=()=>{}){
 const DB=integrationDB();t.after(()=>DB.sql.close());
 DB.sql.prepare(`INSERT INTO users(id,email,name,password_hash,salt,created_at,terms_version) VALUES(?,?,?,?,?,?,'9999-12-31.1')`).run('a','a@test.test','Ana Souza','x','x',Date.now());
 DB.sql.prepare("INSERT INTO subscriptions(user_id,plan,status) VALUES('a','plus','active')").run();
 const s=accountState(null,user);s.accounts=[{id:'nu',name:'Nubank',kind:'bank',archived:false}];
 s.records=[{id:'rec-1',title:'Almoço',type:'expense',cents:3500,date:today,category:'Alimentação',accountId:'nu',paymentMethod:'pix',status:'actual',source:'mentra',idempotencyKey:'k1'}];
 s.obligations=[{id:'ob-1',title:'Aluguel',kind:'payable',cents:150000,dueDate:today,category:'Moradia',accountId:null,settledCents:0,settlementIds:[],status:'open'}];edit(s);
 DB.sql.prepare('INSERT INTO user_states VALUES(?,?,1,?)').run('a',JSON.stringify(s),Date.now());
 return {DB,DEEPSEEK_API_KEY:'synthetic-only',...flags};
}
const block=(p,tag)=>{const raw=p.messages.map(m=>m.content).find(c=>typeof c==='string'&&c.includes('<'+tag+'>'));return raw&&JSON.parse(raw.split('<'+tag+'>')[1].split('</'+tag+'>')[0]);};
// Simula a IA: "choose" vê o que foi enviado e devolve [ferramenta, argumentos] ou um texto.
async function ask(env,content,choose){
 let sent;const fetcher=async(_url,options)=>{sent=JSON.parse(options.body);const out=choose(sent);return Response.json({choices:[typeof out==='string'?{finish_reason:'stop',message:{content:out}}:{finish_reason:'tool_calls',message:{tool_calls:out.map(([name,args])=>({type:'function',id:'x',function:{name,arguments:JSON.stringify(args)}}))}}]});};
 const reply=await chat(env,user,{requestId:crypto.randomUUID(),revision:(await readState(env.DB,'a')).revision,messages:[{role:'user',content}]},plans,{fetcher});
 return {reply,sent,data:(await readState(env.DB,'a')).data,tools:sent.tools.map(t=>t.function.name),system:sent.messages[0].content};
}
const ref=(p,collection,title)=>block(p,'registros_editaveis')[collection].included.find(v=>v.title===title||v.nome===title||Object.values(v).includes(title)).ref;

test('marcar como paga cria um lançamento só, e desfazer volta tudo',async t=>{
 const env=setup(t,{AI_EDIT_ACTIONS:'on'});
 const paid=await ask(env,'paguei o aluguel',p=>[['settle_obligation',{ref:ref(p,'obligations','Aluguel')}]]);
 assert.match(paid.reply.text,/Marquei como paga: Aluguel/);assert.equal(paid.data.records.length,2);assert.equal(paid.data.obligations[0].status,'settled');
 const back=await ask(env,'desfaz',p=>[['undo_action',{ref:block(p,'registros_editaveis').desfazer[0].ref}]]);
 assert.match(back.reply.text,/desfiz/);assert.equal(back.data.records.length,1);assert.equal(back.data.obligations[0].settledCents,0);assert.equal(back.data.obligations[0].status,'open');
});
test('desfazer recupera o que foi apagado; se o registro mudou depois, nada é perdido',async t=>{
 const env=setup(t,{AI_EDIT_ACTIONS:'on'});
 const gone=await ask(env,'apaga o almoço',p=>[['delete_item',{ref:ref(p,'records','Almoço')}]]);assert.equal(gone.data.records.length,0);
 const back=await ask(env,'volta',p=>[['undo_action',{ref:'u1'}]]);assert.equal(back.data.records[0].cents,3500);
 await ask(env,'foi 45',p=>[['update_transaction',{ref:ref(p,'records','Almoço'),cents:4500}]]);
 const {data,revision}=await readState(env.DB,'a');data.records[0].cents=9900;env.DB.sql.prepare('UPDATE user_states SET data=? WHERE user_id=?').run(JSON.stringify(data),'a');assert.ok(revision);
 await assert.rejects(()=>ask(env,'desfaz',()=>[['undo_action',{ref:'u1'}]]),/mudou depois disso/);
 assert.equal((await readState(env.DB,'a')).data.records[0].cents,9900);
});
test('memória: desligada não existe; ligada lembra, usa, esquece e respeita quem desligou',async t=>{
 const off=setup(t);assert.doesNotMatch((await ask(off,'oi',()=>'Oi!')).tools.join(),/remember|forget/);
 const env=setup(t,{AI_MEMORY:'on'});
 const learned=await ask(env,'minha filha Bia faz prova dia 12',()=>[['remember',{fact:'A filha se chama Bia e faz prova dia 12.',replaces:null,reply:'Vou torcer pela Bia!'}]]);
 assert.equal(learned.reply.text,'Vou torcer pela Bia!');assert.equal(learned.data.aiMemories.length,1);
 const used=await ask(env,'oi',()=>'Oi!');assert.match(block(used.sent,'lembrancas')[0].texto,/Bia/);
 const secret=await ask(env,'minha senha é 1234',()=>[['remember',{fact:'A senha do banco é 1234.',replaces:null,reply:'Essa eu não guardo.'}]]);assert.equal(secret.data.aiMemories.length,1);
 const gone=await ask(env,'esquece isso',()=>[['forget',{ref:'m1',reply:'Esquecido.'}]]);assert.equal(gone.data.aiMemories.length,0);
 const quiet=setup(t,{AI_MEMORY:'on'},s=>{s.profile.learnFromChat=false;s.aiMemories=[{id:'x',text:'Gosta de café',at:today}];});
 const none=await ask(quiet,'oi',()=>'Oi!');assert.doesNotMatch(none.tools.join(),/remember/);assert.doesNotMatch(JSON.stringify(none.sent.messages),/Gosta de café/);
});
test('jeito de falar: honestidade e ajuda em crise sempre; palavra de fé só para quem quer',async t=>{
 const env=setup(t),first=await ask(env,'não quero mensagem religiosa',()=>[['set_faith_messages',{enabled:false,reply:'Combinado.'}]]);
 assert.match(first.system,/inteligência artificial/);assert.match(first.system,/188/);assert.match(first.system,/inspirada na mensagem da Bíblia/);
 assert.equal(first.reply.text,'Combinado.');assert.equal(first.data.profile.faithMessages,false);
 const after=await ask(env,'estou triste',()=>'Estou aqui.');assert.doesNotMatch(after.system,/inspirada na mensagem da Bíblia/);assert.match(after.system,/188/);
});
test('saúde: só com a chave ligada e as duas autorizações; ao revogar, some do que vai à IA',async t=>{
 const args={type:'consulta',title:'Cardiologista',date:'2099-01-10',time:'14:00',note:null},env=setup(t,{AI_HEALTH:'on',AI_EDIT_ACTIONS:'on'});
 const asks=await ask(env,'marca cardiologista',()=>'Precisa autorizar.');assert.doesNotMatch(asks.tools.join(),/save_health/);assert.match(asks.system,/depende de uma autorização própria/);
 await assert.rejects(()=>ask(env,'marca',()=>[['save_health_appointment',args]]));
 await recordConsent(env.DB,'a','ai_health',true);
 const saved=await ask(env,'marca cardiologista',()=>[['save_health_appointment',args]]);assert.match(saved.reply.text,/Anotei em Saúde: Cardiologista/);assert.equal(saved.data.health.appointments.length,1);
 const seen=await ask(env,'que consulta eu tenho?',()=>'Cardiologista.');assert.match(JSON.stringify(seen.sent.messages),/Cardiologista/);
 await recordConsent(env.DB,'a','ai_health',false);
 const hidden=await ask(env,'oi',()=>'Oi!');assert.doesNotMatch(JSON.stringify(hidden.sent.messages),/Cardiologista/);
 assert.deepEqual(env.DB.sql.prepare("SELECT granted FROM consent_log WHERE kind='ai_health' ORDER BY rowid").all().map(r=>r.granted),[1,0]);
 const off=setup(t);await recordConsent(off.DB,'a','ai_health',true);assert.doesNotMatch((await ask(off,'oi',()=>'Oi!')).tools.join(),/save_health/);
});
test('PDF no WhatsApp: até 5 páginas, 500 KB e o limite do mês; maior vai para o aplicativo',async t=>{
 const env=setup(t,{WHATSAPP_PDF_MONTHLY:'1',AI:{toMarkdown:async()=>({format:'markdown',data:'Boleto de energia, vencimento 20/12/2026, R$ 187,45, linha digitável'})}});
 env.DB.sql.prepare('INSERT INTO whatsapp_links(user_id,phone,linked_at) VALUES(?,?,?)').run('a','5521999990000',Date.now());
 const prior=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({choices:[{finish_reason:'stop',message:{content:'É um boleto.'}}]});};t.after(()=>{globalThis.fetch=prior;});
 const pdf=(pages,size=0)=>new TextEncoder().encode('%PDF-1.4\n1 0 obj<</Type/Pages/Count '+pages+'>>endobj\n'+'<</Type /Page >>\n'.repeat(pages)+' '.repeat(size)+'%%EOF');
 let n=0;const send=bytes=>handleMessage(env,{id:'pdf-'+(++n),from:'5521999990000',timestamp:Date.now(),kind:'document',mime:'application/pdf',filename:'x.pdf',text:'',load:async max=>{if(bytes.length>max)throw Object.assign(Error('grande'),{status:413});return bytes;}},plans);
 assert.equal(await pdfPages(pdf(6)),6);
 assert.match(await send(pdf(6)),/direto em Documentos.*#\/arquivos\/documentos/s);assert.match(await send(pdf(1,600*1024)),/passa de 500 KB/);env.FILES={};assert.match(await send(pdf(1,600*1024)),/direto em Documentos/);assert.equal(calls,0);
 assert.equal(await send(pdf(5)),'É um boleto.');assert.match(await send(pdf(1)),/já li 1 PDFs/);assert.equal(calls,1);
});
test('dia cheio: um único aviso, só com quantidades, de manhã e para quem conversou nas últimas 23 horas',async t=>{
 const tasks=Array.from({length:5},(_,i)=>({id:'t'+i,title:'Segredo '+i,dueDate:today,done:false})),noon=new Date(today+'T13:00:00Z').getTime();
 const text=digestText({tasks,events:[],obligations:[]},{},today,'Ana','https://x');assert.match(text,/5 tarefas/);assert.doesNotMatch(text,/Segredo/);assert.equal(digestText({tasks:tasks.slice(1)},{},today,'Ana','https://x'),null);
 const env=setup(t,{WHATSAPP_CLOUD_CHAT:'on',WHATSAPP_APP_SECRET:'synthetic-secret',WHATSAPP_VERIFY_TOKEN:'synthetic-verify',WHATSAPP_PHONE_NUMBER_ID:'123456789',WHATSAPP_ACCESS_TOKEN:'synthetic-token',WHATSAPP_GRAPH_VERSION:'v26.0'},s=>{s.tasks=tasks;});
 env.DB.sql.prepare('INSERT INTO whatsapp_links(user_id,phone,linked_at) VALUES(?,?,?)').run('a','5521999990000',noon-86400000*3);
 const sent=[],prior=globalThis.fetch;globalThis.fetch=async(_u,o)=>{sent.push(JSON.parse(o.body));return Response.json({messages:[{id:'wamid.1'}]});};t.after(()=>{globalThis.fetch=prior;});
 assert.equal(await sendDigests(env,{now:noon}),0);
 const columns=env.DB.sql.prepare('PRAGMA table_info(whatsapp_jobs)').all(),row={id:'j1',user_id:'a',phone:'5521999990000',sent_at:noon-3600000,payload:'{}',status:'sent'};
 const names=columns.filter(c=>c.name in row||c.notnull&&c.dflt_value===null).map(c=>c.name);
 env.DB.sql.prepare(`INSERT INTO whatsapp_jobs(${names}) VALUES(${names.map(()=>'?')})`).run(...names.map(k=>row[k]??(columns.find(c=>c.name===k).type==='INTEGER'?noon-3600000:'x')));
 assert.equal(await sendDigests(env,{now:noon+4*3600000}),0,'à tarde não manda');
 assert.equal(await sendDigests({...env,WHATSAPP_DIGEST:'off'},{now:noon}),0);
 assert.equal(await sendDigests(env,{now:noon}),1);assert.equal(await sendDigests(env,{now:noon+60000}),0);assert.equal(sent.length,1);assert.match(sent[0].text.body,/dia está cheio/);
});
test('recibo: valor por extenso e CPF/CNPJ conferidos',()=>{
 assert.equal(centsInWords(13050),'cento e trinta reais e cinquenta centavos');assert.equal(centsInWords(100),'um real');assert.equal(centsInWords(100000000),'um milhão de reais');assert.equal(centsInWords(121000),'mil duzentos e dez reais');assert.equal(centsInWords(0),'');
 assert.equal(formatTaxId('52998224725'),'529.982.247-25');assert.equal(formatTaxId('52998224724'),null);assert.equal(formatTaxId('11.222.333/0001-81'),'11.222.333/0001-81');assert.equal(formatTaxId('12ABC34501DE35'),'12.ABC.345/01DE-35');assert.equal(formatTaxId(' '),'');
});

test('corrigir, memória e saúde esperam o aceite dos Termos novos',async t=>{
 const env=setup(t,{AI_EDIT_ACTIONS:'on',AI_MEMORY:'on',AI_HEALTH:'on'});env.DB.sql.prepare("UPDATE users SET terms_version='2026-12-30.4'").run();await recordConsent(env.DB,'a','ai_health',true);await recordConsent(env.DB,'a','health',true);
 const before=await ask(env,'apaga o almoço',()=>'Falta aceitar.');assert.doesNotMatch(before.tools.join(),/delete_item|settle_obligation|remember|save_health/);assert.match(before.system,/aceitar os Termos novos/);
 await recordConsent(env.DB,'a','terms',true);
 const after=await ask(env,'oi',()=>'Oi!');for(const name of ['delete_item','settle_obligation','remember','save_health_log'])assert.ok(after.tools.includes(name),name);assert.doesNotMatch(after.system,/aceitar os Termos novos/);
});
