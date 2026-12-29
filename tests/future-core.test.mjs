import test from 'node:test';
import assert from 'node:assert/strict';
import {TODAY,TRIP,fictionalAccount,simulation} from './fixtures/future-account.mjs';
import {createObligation,applyFinancialEntry,settleObligation} from '../dist/finance.mjs';
import {reminderPlan} from '../server/reminder-plan.mjs';
import {mergeStates} from '../dist/sync-merge.mjs';
import {simulate,financialBase,confirmPlan,planDraft,planProgress,planReview,saveSimulation,futureState,setConsent,consented,setStepDone,setStepDate,addPlanStep,removePlanStep,removePlan,readValues,decisionFromText,conflicts,DECISIONS,installment,clearHealthArea,reality,setStepTitle} from '../dist/future-core.mjs';
const settings={timeZone:'America/Sao_Paulo',tasks:true,events:true,moments:false,taskTime:'09:00',eventMinutes:10,quietStart:'22:00',quietEnd:'07:00'};
const now=Date.parse(TODAY+'T12:00:00Z');
const opts=(s,sim,key,extra={})=>({title:'Viagem',selected:planDraft(s,sim,key,TODAY,{planId:extra.planId||null}).items.map(i=>i.key),today:TODAY,...extra});
const trip=(values={},areas={health:true})=>simulation('viagem',{...TRIP,...values},areas);

test('teste obrigatório: conta fictícia, viagem, três cenários e valores conferidos à mão',()=>{
 const state=fictionalAccount(),before=structuredClone(state),r=simulate(state,trip(),TODAY),[a,b,c]=r.scenarios;
 // Janeiro: 4.850 + 5.800 - 4.150 - 500 - 620 = 5.380. Fevereiro soma 1.150.
 assert.equal(r.base.income,580000);assert.equal(r.base.expense,415000);assert.equal(r.base.freeCents,115000);
 assert.equal(r.base.balance[33]|0,538000);
 assert.equal(a.minCents,118000);assert.equal(a.level,'low');assert.equal(a.conflicts.length,2);
 assert.equal(b.start,'2027-02-12');assert.equal(b.end,'2027-02-18');assert.equal(b.minCents,233000);assert.equal(b.conflicts.length,0);
 assert.equal(c.costCents,273000);assert.equal(c.end,'2027-01-18');assert.equal(c.minCents,265000);
 assert.equal(r.recommended,'adiar');assert.deepEqual(state,before,'simular não muda registros');
 assert.ok(r.provenance.records.some(x=>x.includes('IPTU')));assert.ok(r.provenance.missing.length);
});
test('teste obrigatório: plano cria tarefas, compromisso e lembretes nas áreas certas, sem duplicar',()=>{
 let state=fictionalAccount();const sim=trip(),remindersBefore=reminderPlan(state,settings,now).length;
 const made=confirmPlan(state,sim,'adiar',opts(state,sim,'adiar'));state=made.state;
 assert.deepEqual(made.created,{tasks:4,events:1,updated:0,linked:0});assert.equal(state.tasks.length,6);assert.equal(state.events.length,4);
 assert.equal(reminderPlan(state,settings,now).length-remindersBefore,5);
 assert.equal(state.events.at(-1).title,'Viagem: 12 a 18 de fevereiro');assert.equal(state.events.at(-1).date,'2027-02-12');
 const plan=futureState(state).plans[0];assert.equal(plan.minCents,233000);assert.equal(planReview(state,plan,TODAY).changed,false);
 // Uma conta nova muda os números: o plano avisa e não se altera sozinho.
 const added=createObligation(state,{title:'Conserto',kind:'payable',cents:90000,dueDate:'2027-01-25',accountId:'conta'}).state;
 const review=planReview(added,plan,TODAY);assert.equal(review.changed,true);assert.equal(review.minCents,143000);assert.deepEqual(futureState(added).plans[0],plan);
 // Atualizar com 3.500: mesmos registros, atualizados no lugar.
 const cheaper={...trip({custo:3500})},again=confirmPlan(added,cheaper,'adiar',opts(added,cheaper,'adiar',{planId:plan.id}));
 assert.equal(futureState(again.state).plans.length,1);assert.equal(futureState(again.state).plans[0].minCents,213000);
 assert.equal(again.state.tasks.length,6);assert.equal(again.state.events.filter(e=>!e.cancelled).length,4);
 assert.deepEqual(new Set(again.state.tasks.map(t=>t.id)),new Set(added.tasks.map(t=>t.id)));assert.equal(again.created.tasks+again.created.events,0);
});
test('atualizar o plano preserva etapa concluída, etapa própria e nome mudado na Rotina',()=>{
 let state=fictionalAccount();const sim=trip();state=confirmPlan(state,sim,'adiar',opts(state,sim,'adiar')).state;let plan=futureState(state).plans[0];
 const done=planProgress(state,plan).steps[0];state=setStepDone(state,plan.id,done.id,true);assert.equal(state.tasks.find(t=>t.id===done.refId).done,true);
 state=addPlanStep(state,plan.id,{title:'Avisar a vizinha',date:'2027-02-01'});
 const other=planProgress(state,futureState(state).plans[0]).steps.find(s=>s.key==='documentos');state={...state,tasks:state.tasks.map(t=>t.id===other.refId?{...t,title:'Conferir passaporte'}:t)};
 state=confirmPlan(state,sim,'desejada',opts(state,sim,'desejada',{planId:plan.id})).state;plan=futureState(state).plans[0];const p=planProgress(state,plan);
 assert.equal(p.total,6);assert.equal(p.done,1);assert.ok(p.steps.some(s=>s.title==='Avisar a vizinha'));assert.equal(p.steps.find(s=>s.key==='documentos').title,'Conferir passaporte');assert.equal(p.steps.find(s=>s.key==='documentos').date,'2027-01-08');
});
test('progresso segue a Rotina e a Agenda, inclusive quando a pessoa apaga por lá',()=>{
 let state=fictionalAccount();const sim=trip();state=confirmPlan(state,sim,'adiar',opts(state,sim,'adiar')).state;const plan=()=>futureState(state).plans[0],step=planProgress(state,plan()).steps[1];
 state={...state,tasks:state.tasks.filter(t=>t.id!==step.refId)};assert.equal(planProgress(state,plan()).total,4);
 const event=planProgress(state,plan()).steps.find(s=>s.kind==='event');state=setStepDate(state,plan().id,event.id,'2027-02-13');assert.equal(state.events.find(e=>e.id===event.refId).date,'2027-02-13');
 state=removePlanStep(state,plan().id,event.id);assert.equal(state.events.find(e=>e.id===event.refId).cancelled,true);
});
test('excluir o plano tira só o que ele criou e ainda está pendente',()=>{
 const start=fictionalAccount(),sim=trip();let state=confirmPlan(start,sim,'adiar',opts(start,sim,'adiar')).state;const plan=futureState(state).plans[0],first=planProgress(state,plan).steps[0];
 state=setStepDone(state,plan.id,first.id,true);
 const kept=removePlan(state,plan.id,{keepItems:true});assert.equal(kept.tasks.length,6);
 const removed=removePlan(state,plan.id);assert.equal(removed.tasks.length,3);assert.ok(removed.tasks.some(t=>t.id==='ta1'));assert.equal(removed.events.filter(e=>!e.cancelled).length,3);assert.equal(futureState(removed).plans.length,0);
});
test('tarefa igual que já existe é vinculada, nunca duplicada nem apagada com o plano',()=>{
 let state=fictionalAccount();state.documents=[{id:'d1',title:'CNH',category:'CNH',ext:'PDF',importantDate:'2027-02-14'}];state.tasks.push({id:'cnh',title:'Renovar a CNH',category:'Pessoal',dueDate:'2027-02-01',done:false});
 const sim=simulation('carro',{preco:48000,entrada:3000,parcelas:48,juros:1.9,manter:650,economia:300,piso:2000});const made=confirmPlan(state,sim,'agora',{...opts(state,sim,'agora'),title:'Carro'});
 assert.equal(made.created.linked,1);assert.equal(made.state.tasks.filter(t=>t.title==='Renovar a CNH').length,1);assert.equal(made.state.tasks.find(t=>t.id==='cnh').dueDate,'2027-02-01');
 assert.ok(removePlan(made.state,made.plan.id).tasks.some(t=>t.id==='cnh'));
});
test('sem saldo ou sem movimentos, a análise fica incompleta e nada é inventado',()=>{
 const empty=fictionalAccount();empty.accounts=empty.accounts.map(a=>({...a,openingBalanceCents:null,openingBalanceDate:null}));
 const r=simulate(empty,trip(),TODAY);assert.equal(r.finance,false);assert.equal(r.recommended,null);assert.ok(r.scenarios.every(s=>s.minCents===null&&s.level==='unknown'));assert.deepEqual(r.base.needs,['saldo']);
 const informed=simulate(empty,trip({saldo:4850}),TODAY);assert.equal(informed.scenarios[0].minCents,118000);assert.ok(informed.provenance.estimates.some(x=>x.startsWith('Saldo de hoje informado')));
 const off=simulate(fictionalAccount(),trip({}, {finance:false}),TODAY);assert.equal(off.recommended,null);assert.ok(off.provenance.missing.some(x=>x.includes('não autorizou')));assert.ok(off.notConsulted.includes('finance'));
});
test('média de avulsos usa meses completos e não conta de novo a baixa de uma conta',()=>{
 let state=fictionalAccount();const entry=(title,cents,date)=>{state=applyFinancialEntry(state,{title,type:'expense',cents,date,accountId:'conta',category:'Outros'}).state;};
 state.accounts=state.accounts.map(a=>a.id==='conta'?{...a,openingBalanceDate:'2026-09-01'}:a);
 entry('Padaria',9000,'2026-10-03');entry('Padaria',9000,'2026-11-20');entry('Padaria',9000,'2026-12-10');entry('Mercado',50000,'2026-11-11');
 const paid=createObligation(state,{title:'Multa',kind:'payable',cents:30000,dueDate:'2026-11-05',accountId:'conta'});state=settleObligation(paid.state,paid.obligation.id,{cents:30000,date:'2026-11-05',accountId:'conta',idempotencyKey:'k1'}).state;
 const base=financialBase(state,TODAY,{});assert.equal(base.averageMonths,1);assert.equal(base.average.expense,9000);assert.equal(base.expense,424000);
});
test('conta vencida pesa hoje; valor a receber vencido não é contado',()=>{
 let state=fictionalAccount();state=createObligation(state,{title:'Luz',kind:'payable',cents:20000,dueDate:'2026-12-20',accountId:'conta'}).state;state=createObligation(state,{title:'Empréstimo ao amigo',kind:'receivable',cents:70000,dueDate:'2026-12-20',accountId:'conta'}).state;
 assert.equal(financialBase(state,TODAY,{}).balance[0],465000);
});
test('planos ativos de outras decisões entram na conta',()=>{
 let state=fictionalAccount();const sim=trip();state=confirmPlan(state,sim,'adiar',opts(state,sim,'adiar')).state;
 const r=simulate(state,simulation('curso',{matricula:200,mensalidade:390,meses:6,data:'2027-02-01',turma:'tq',piso:0}),TODAY);assert.deepEqual(r.base.otherPlans,['Viagem']);
});
test('todas as decisões trazem três cenários com números finitos e recomendação só quando segura',()=>{
 const samples={viagem:TRIP,carro:{preco:48000,entrada:3000,parcelas:48,juros:1.9,manter:650,economia:300,piso:2000},negocio:{investimento:6000,custo:300,renda:800,espera:3,horas:10,livres:12,piso:2000},curso:{matricula:200,mensalidade:390,meses:6,horas:6,data:'2027-02-01',turma:'tq',piso:2000},meta:{alvo:12000,tem:3000,prazo:12,guarda:500,corte:150,piso:2000}};
 for(const [k,values] of Object.entries(samples))for(const areas of [{}, {finance:false,agenda:false}]){
  const state=fictionalAccount(),sim=simulation(k,values,areas),r=simulate(state,sim,TODAY);assert.equal(r.scenarios.length,3,k);assert.equal(new Set(r.scenarios.map(s=>s.key)).size,3);
  for(const s of r.scenarios){assert.doesNotMatch(JSON.stringify(s),/NaN|undefined|Infinity/);if(areas.finance!==false)assert.ok(Number.isSafeInteger(s.minCents),k);const made=confirmPlan(state,sim,s.key,{...opts(state,sim,s.key),title:'Plano'});assert.ok(made.plan.steps.length>=4);assert.ok(made.state.tasks.every(t=>!t.dueDate||t.dueDate>TODAY));}
  if(r.recommended)assert.equal(r.scenarios.find(s=>s.key===r.recommended).level,'ok');
 }
 const optional=simulate(fictionalAccount(),simulation('negocio',{investimento:1000,piso:0}),TODAY);assert.ok(optional.provenance.missing.some(x=>x.startsWith('Renda mensal')));assert.ok(optional.scenarios[0].cons.some(c=>c.includes('só os gastos')));
});
test('parcela bate com a fórmula de prestações fixas',()=>{assert.equal(installment(4000000,0,48),83333);assert.equal(installment(1000000,2,12),94560);});
test('saúde: só data e tipo, só com autorização, e sai do histórico quando retirada',()=>{
 const state=fictionalAccount();assert.equal(conflicts(state,'2027-01-15','2027-01-21',{health:false}).length,0);
 const [c]=conflicts(state,'2027-01-15','2027-01-21',{health:true});assert.equal(c.text,'Consulta, 21 de janeiro');
 const saved=saveSimulation(state,trip());assert.equal(JSON.stringify(futureState(saved)).includes('Motivo'),false);assert.equal(futureState(clearHealthArea(saved)).simulations[0].areas.health,false);
});
test('aceite tem data, versão e histórico, e pode ser retirado',()=>{
 let s=setConsent({},true,'2026-12-29T12:00:00Z');assert.equal(consented(s),true);s=setConsent(s,false);assert.equal(consented(s),false);assert.equal(futureState(s).consent.log.length,2);assert.equal(consented({future:{consent:{acceptedAt:'x',version:'0'}}}),false);
});
test('campos: vírgula brasileira, obrigatórios e limites; em branco é não informado',()=>{
 const r=readValues('viagem',{custo:'4.200,50',data:'2027-01-15',dias:'7',piso:'0',guarda:''},TODAY);assert.equal(r.ok,true);assert.equal(r.values.custo,4200.5);assert.equal('guarda' in r.values,false);
 for(const bad of [{custo:'42.00'},{custo:'0'},{custo:'abc'},{data:'2026-01-01'},{dias:'2,5'},{piso:''}])assert.equal(readValues('viagem',{custo:'10',data:'2027-01-15',dias:'7',piso:'0',...bad},TODAY).ok,false,JSON.stringify(bad));
 assert.equal(readValues('viagem',{custo:'10',data:'2027-01-15',dias:'7',piso:'0',saldo:'-150,00'},TODAY).values.saldo,-150);
});
test('perguntas da especificação caem na decisão certa',()=>{
 for(const [text,key] of [['Quero viajar no próximo mês','viagem'],['Consigo comprar um carro sem comprometer minhas contas?','carro'],['Quero começar um negócio. Por onde começo?','negocio'],['Quero fazer um curso, mas será que tenho tempo e dinheiro?','curso'],['Como posso organizar minha vida para alcançar essa meta?','meta'],['Quero comprar um celular novo','compra'],['Quero comprar um carro','carro'],['Bom dia','']])assert.equal(decisionFromText(text)||'',key,text);
 for(const d of Object.values(DECISIONS))assert.equal(DECISIONS[decisionFromText(d.question)].label,d.label);
});
test('dois aparelhos: planos e simulações novos dos dois lados são mantidos',()=>{
 const base=fictionalAccount(),a=saveSimulation(base,{...trip(),id:'a1'}),b=saveSimulation(base,{...trip(),id:'b1'});const merged=mergeStates(base,a,b);const value=merged.state||merged.data||merged.merged||merged;assert.deepEqual(new Set(futureState(value).simulations.map(s=>s.id)),new Set(['a1','b1']));
});
test('compra: três caminhos, opção mais barata informada e etapas em Rotina e Agenda',()=>{
 const state=fictionalAccount(),sim=simulation('compra',{custo:4200,data:'2027-01-19',barato:1500,piso:2000}),r=simulate(state,sim,TODAY),[agora,esperar,barata]=r.scenarios;
 assert.equal(agora.conflicts.length,1);assert.equal(esperar.level,'ok');assert.equal(esperar.conflicts.length,0);assert.ok(esperar.start>agora.start);assert.equal(barata.costCents,150000);assert.equal(r.recommended,'esperar');
 assert.equal(simulate(state,simulation('compra',{custo:1000,data:'2027-01-19',piso:0}),TODAY).scenarios[2].costCents,65000);
 const made=confirmPlan(state,sim,'esperar',{title:'Compra',today:TODAY,selected:['pesquisa','orcamento','decidir']});assert.deepEqual([made.created.tasks,made.created.events],[2,1]);
 const step=made.plan.steps.find(s=>s.key==='decidir'),renamed=setStepTitle(made.state,made.plan.id,step.id,'Decidir com calma');assert.equal(renamed.events.find(e=>e.id===step.refId).title,'Decidir com calma');assert.throws(()=>setStepTitle(made.state,made.plan.id,step.id,' '));
});
test('minha realidade: valores vêm dos registros e o que falta fica como não informado',()=>{
 const r=reality(fictionalAccount(),TODAY);assert.equal(r.balanceCents,485000);assert.deepEqual(r.income,{date:'2027-01-05',cents:580000});assert.equal(r.billsCents,477000);
 const empty=reality({},TODAY);assert.equal(empty.balanceCents,null);assert.equal(empty.income,null);assert.equal(empty.billsCents,null);
});
test('meta: os três caminhos nunca saem iguais',()=>{for(const [prazo,guarda] of [[12,500],[12,0],[1,9000],[6,1500]]){const r=simulate(fictionalAccount(),simulation('meta',{alvo:12000,tem:3000,prazo,guarda,piso:0}),TODAY);assert.equal(new Set(r.scenarios.map(s=>s.when+s.monthlyCents)).size,3,JSON.stringify([prazo,guarda]));}});
