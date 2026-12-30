import test from 'node:test';
import assert from 'node:assert/strict';
import {integrationDB} from './fixtures/integration-db.mjs';
import {chat} from '../server/chat.mjs';
import {readState} from '../server/state.mjs';
import {handleMessage} from '../server/whatsapp-gateway.mjs';
import {recordConsent} from '../server/account.mjs';
import {accountState} from '../dist/account-state.mjs';

const plans=[{id:'plus',monthlyRequests:100}],user={id:'a',name:'Ana'};
const call=(name,args)=>({type:'function',id:'x',function:{name,arguments:JSON.stringify(args)}});
const PHONE='5521999990000';
function seed(){
 const s=accountState(null,user);
 s.accounts=[{id:'nu',name:'Nubank',kind:'bank',archived:false},{id:'it',name:'Itaú',kind:'bank',archived:false}];
 s.tasks=[{id:'task-1',title:'Comprar pão',category:'Pessoal',dueDate:'2027-01-10',done:false,priority:true},{id:'task-2',title:'Ligar para o banco',category:'Dinheiro',dueDate:'',done:false}];
 s.events=[{id:'ev-1',title:'Dentista',date:'2099-01-10',time:'14:00',duration:30,timeZone:'America/Sao_Paulo',seriesId:'s'},{id:'ev-2',title:'Dentista',date:'2099-02-10',time:'14:00',duration:30,timeZone:'America/Sao_Paulo',seriesId:'s'}];
 s.records=[{id:'rec-1',title:'Almoço',type:'expense',cents:3500,date:'2026-12-20',category:'Alimentação',accountId:'nu',paymentMethod:'pix',status:'actual',source:'mentra',idempotencyKey:'k1'},{id:'rec-2',title:'Pagamento luz',type:'expense',cents:9000,date:'2026-12-19',category:'Moradia',accountId:'nu',paymentMethod:'pix',status:'actual',obligationId:'ob-2'}];
 s.obligations=[{id:'ob-1',title:'Aluguel',kind:'payable',cents:150000,dueDate:'2027-01-05',category:'Moradia',accountId:null,settledCents:0,settlementIds:[],status:'open'},{id:'ob-2',title:'Luz',kind:'payable',cents:9000,dueDate:'2026-12-19',category:'Moradia',accountId:null,settledCents:9000,settlementIds:['rec-2'],status:'settled'}];
 s.documents=[{id:'doc-old',title:'Exame particular',trashed:false},{id:'doc-1',title:'CNH',trashed:false},{id:'doc-r',title:'Rascunho de recibo',recordId:'rec-1',payload:{},trashed:false}];
 s.messages=[{id:'m1',role:'user',text:'guarda minha CNH'},{id:'m2',role:'assistant',text:'Documento guardado: CNH.',actions:[{type:'save_document',id:'doc-1',collection:'documents'}]}];
 return s;
}
function setup(t,flag='on'){
 const DB=integrationDB();t.after(()=>DB.sql.close());
 for(const id of ['a','b']){DB.sql.prepare(`INSERT INTO users(id,email,name,password_hash,salt,created_at,terms_version) VALUES(?,?,?,?,?,?,'9999-12-31.1')`).run(id,id+'@test.test',id,'fixture','fixture',Date.now());DB.sql.prepare("INSERT INTO subscriptions(user_id,plan,status) VALUES(?,'plus','active')").run(id);DB.sql.prepare('INSERT INTO user_states VALUES(?,?,1,?)').run(id,JSON.stringify(seed()),Date.now());}
 return {DB,DEEPSEEK_API_KEY:'synthetic-only',AI_EDIT_ACTIONS:flag};
}
// Simula a IA: recebe a lista enviada, escolhe pela descrição e devolve as chamadas.
const ai=choose=>async(_url,options)=>{
 const p=JSON.parse(options.body),raw=p.messages.map(m=>m.content).find(c=>typeof c==='string'&&c.includes('<registros_editaveis>'));
 const view=raw&&JSON.parse(raw.split('<registros_editaveis>')[1].split('</registros_editaveis>')[0]);
 const find=(collection,match)=>view[collection].included.find(v=>Object.entries(match).every(([k,x])=>v[k]===x))?.ref;
 return Response.json({choices:[{finish_reason:'tool_calls',message:{tool_calls:choose(find,view,p)}}]});
};
const ask=async(env,content,choose,extra={})=>chat(env,user,{requestId:crypto.randomUUID(),revision:(await readState(env.DB,'a')).revision,messages:[{role:'user',content}],...extra},plans,{fetcher:ai(choose)});
const data=async(env,id='a')=>(await readState(env.DB,id)).data;

test('desligado: nenhuma ferramenta nem lista de edição é enviada, e uma chamada forjada é recusada',async t=>{
 for(const flag of ['','off']){
  const env=setup(t,flag);
  await assert.rejects(ask(env,'apaga a tarefa do pão',(_f,view,p)=>{assert.equal(view,undefined);assert.equal(p.tools.length,7);assert.match(p.messages[0].content,/Exclusões, alterações/);return [call('delete_item',{ref:'t1'})];}),{status:422});
  assert.equal((await data(env)).tasks.length,2);
 }
});

test('corrige lançamento sem criar outro, avisa o que mudou e preserva origem',async t=>{
 const env=setup(t);
 const r=await ask(env,'o almoço foi 45, no Itaú',(f,_v,p)=>{assert.doesNotMatch(p.messages[0].content,/Exclusões, alterações/);return [call('update_transaction',{ref:f('records',{title:'Almoço'}),cents:4500,accountName:'itau'})];});
 const s=await data(env),rec=s.records.find(x=>x.id==='rec-1');
 assert.equal(s.records.length,2);assert.equal(rec.cents,4500);assert.equal(rec.accountId,'it');assert.equal(rec.idempotencyKey,'k1');assert.equal(rec.date,'2026-12-20');
 assert.match(r.text,/35,00 para R\$\s45,00/);assert.match(r.text,/“?Nubank para Itaú/);assert.match(r.text,/PDF já gerado não muda/);
 assert.deepEqual((await data(env,'b')).records,accountState(seed(),user).records);
});

test('tarefa: conclui, reabre, troca e retira prazo',async t=>{
 const env=setup(t),pao=f=>f('tasks',{title:'Comprar pão'});
 assert.match((await ask(env,'já comprei o pão',f=>[call('update_task',{ref:pao(f),done:true})])).text,/situação de aberta para concluída/);
 let task=(await data(env)).tasks.find(x=>x.id==='task-1');assert.equal(task.done,true);assert.equal(task.priority,false);
 await ask(env,'reabre o pão, sem prazo',f=>[call('update_task',{ref:pao(f),done:false,dueDate:null})]);
 task=(await data(env)).tasks.find(x=>x.id==='task-1');assert.equal(task.done,false);assert.equal(task.dueDate,'');
});

test('compromisso remarcado ou cancelado muda só a data escolhida da série e pode ser restaurado',async t=>{
 const env=setup(t);
 await ask(env,'passa o dentista de janeiro para as 16h',f=>[call('update_event',{ref:f('events',{date:'2099-01-10'}),time:'16:00'})]);
 const r=await ask(env,'cancela o dentista de fevereiro',f=>[call('delete_item',{ref:f('events',{date:'2099-02-10'})})]);
 const s=await data(env);assert.equal(s.events[0].time,'16:00');assert.equal(s.events[0].cancelled,undefined);assert.equal(s.events[1].time,'14:00');assert.equal(s.events[1].cancelled,true);assert.match(r.text,/desfazer/);
});

test('apagar diz exatamente o que saiu; conta a pagar fica como cancelada; documento recente vai para a lixeira',async t=>{
 const env=setup(t);
 const r=await ask(env,'apaga o almoço, o pão, o aluguel e esse documento',f=>[call('delete_item',{ref:f('records',{title:'Almoço'})}),call('delete_item',{ref:f('tasks',{title:'Comprar pão'})}),call('delete_item',{ref:f('obligations',{title:'Aluguel'})}),call('delete_item',{ref:f('documents',{title:'CNH'})})]);
 const s=await data(env);assert.equal(s.records.some(x=>x.id==='rec-1'),false);assert.equal(s.tasks.length,1);assert.equal(s.obligations.find(o=>o.id==='ob-1').status,'cancelled');assert.equal(s.documents.find(d=>d.id==='doc-1').trashed,true);
 assert.match(r.text,/Almoço, R\$\s35,00, despesa de 20\/12\/2026, na conta “Nubank”/);assert.match(r.text,/Comprar pão, prazo 10\/01\/2027/);
});

test('conta em aberto é corrigida; com pagamento registrado, conta e baixa são protegidas',async t=>{
 const env=setup(t);
 await ask(env,'o aluguel vence dia 8 e é 1600',f=>[call('update_obligation',{ref:f('obligations',{title:'Aluguel'}),cents:160000,dueDate:'2027-01-08'})]);
 const o=(await data(env)).obligations.find(x=>x.id==='ob-1');assert.equal(o.cents,160000);assert.equal(o.dueDate,'2027-01-08');assert.equal(o.status,'open');
 for(const choose of [f=>[call('update_obligation',{ref:f('obligations',{title:'Luz'}),cents:1})],f=>[call('delete_item',{ref:f('obligations',{title:'Luz'})})],f=>[call('update_transaction',{ref:f('records',{title:'Pagamento luz'}),cents:1})],f=>[call('delete_item',{ref:f('records',{title:'Pagamento luz'})})]])await assert.rejects(ask(env,'luz',choose),{status:422});
 assert.equal((await data(env)).records.find(x=>x.id==='rec-2').cents,9000);
});

test('referência inventada, tipo trocado, campo inválido ou item repetido recusam o pedido inteiro e devolvem a cota',async t=>{
 const env=setup(t),before=await data(env),pao=f=>f('tasks',{title:'Comprar pão'});
 for(const choose of [()=>[call('delete_item',{ref:'t99'})],()=>[call('delete_item',{ref:'task-1'})],f=>[call('update_event',{ref:pao(f),title:'X'})],f=>[call('update_task',{ref:pao(f)})],f=>[call('update_task',{ref:pao(f),title:'Comprar pão'})],f=>[call('update_task',{ref:pao(f),userId:'b'})],f=>[call('update_task',{ref:pao(f),dueDate:'2027-02-30'})],f=>[call('delete_item',{ref:pao(f)}),call('delete_item',{ref:pao(f)})]])await assert.rejects(ask(env,'pão',choose),{status:422});
 assert.deepEqual(await data(env),before);assert.equal(env.DB.sql.prepare("SELECT requests FROM ai_usage WHERE user_id='a'").get().requests,0);
});

test('a lista enviada não traz identificadores, saúde nem documentos fora da conversa, e prioriza o que foi citado',async t=>{
 const env=setup(t),s=seed();for(let i=0;i<40;i++)s.records.unshift({id:'extra-'+i,title:'Mercado '+i,type:'expense',cents:1000+i,date:'2026-12-27',category:'Casa',accountId:'nu',paymentMethod:'pix',status:'actual'});
 env.DB.sql.prepare("UPDATE user_states SET data=? WHERE user_id='a'").run(JSON.stringify(s));
 await ask(env,'corrige o almoço para 40',(f,view)=>{
  const raw=JSON.stringify(view);assert.doesNotMatch(raw,/rec-1|task-1|Exame particular|health/);assert.equal(view.records.total,42);assert.equal(view.records.included.length,15);assert.equal(view.documents.included[0].recente,1);
  return [call('update_transaction',{ref:f('records',{title:'Almoço'}),cents:4000})];});
 assert.equal((await data(env)).records.find(x=>x.id==='rec-1').cents,4000);
});

test('WhatsApp: "apaga esse" age no registro recém-criado, e a mesma mensagem repetida não apaga outro',async t=>{
 const env=setup(t);await recordConsent(env.DB,'a','ai',true);env.DB.sql.prepare('INSERT INTO whatsapp_links(user_id,phone,linked_at) VALUES(?,?,?)').run('a',PHONE,Date.now()-1000);
 const send=(id,text,choose)=>handleMessage(env,{id,from:PHONE,kind:'text',text,timestamp:Date.now()},plans,{retryable:true,fetcher:ai(choose)});
 await send('w1','gastei 20 no café',()=>[call('record_transaction',{title:'Café',type:'expense',cents:2000,date:'2026-12-28',category:'Alimentação',accountName:null,paymentMethod:'other'})]);
 const remove=(_f,view)=>{assert.equal(view.records.included[0].title,'Café');return [call('delete_item',{ref:view.records.included[0].ref})];};
 const reply=await send('w2','apaga esse',remove);assert.match(reply,/Apaguei o lançamento: Café, R\$\s20,00/);
 assert.equal(await send('w2','apaga esse',()=>{throw Error('Não deve consultar de novo');}),reply);
 const s=await data(env);assert.equal(s.records.length,2);assert.equal(s.messages.at(-1).channel,'whatsapp');
});
