/**
 * Mentra Futuro: simulação de decisões com os registros da conta.
 * Todo cálculo acontece aqui, em centavos, a partir do estado salvo. A IA não estima valor nenhum.
 * Simular nunca altera o estado: só createPlan, updateStep, removePlan e afins devolvem um estado novo.
 */
import {id as newId,money} from './core.mjs';
import {accountBalances,obligationRemaining,recurrenceDate} from './finance.mjs';
import {addDays,moveMonth,validCalendarDate,taskDraft,eventDraft} from './organizer.mjs';

export const FUTURE_VERSION=1;
export const CONSENT_VERSION='1';
const list=value=>Array.isArray(value)?value:[];
const clone=value=>structuredClone(value);
const normal=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const reais=value=>Math.round(Number(value||0)*100);
const MONTHS=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
export const daysBetween=(from,to)=>Math.round((Date.parse(to+'T12:00:00Z')-Date.parse(from+'T12:00:00Z'))/86400000);
export const shortDate=date=>date.split('-').reverse().join('/');
export const longDate=date=>`${Number(date.slice(8))} de ${MONTHS[Number(date.slice(5,7))-1]}`;
export const monthName=date=>`${MONTHS[Number(date.slice(5,7))-1]} de ${date.slice(0,4)}`;
const monthStart=date=>date.slice(0,8)+'01';
const monthEnd=date=>addDays(moveMonth(monthStart(date),1),-1);
export const plural=(n,one,many)=>`${n} ${n===1?one:many}`;
const brl=cents=>money(cents).replace(/\u00a0/g,' ');

export const emptyFuture=()=>({version:FUTURE_VERSION,consent:{acceptedAt:null,version:null,log:[]},reserve:null,simulations:[],plans:[]});
export function futureState(state){
 const raw=state?.future;if(!raw||typeof raw!=='object'||Array.isArray(raw))return emptyFuture();
 const consent=raw.consent&&typeof raw.consent==='object'?raw.consent:{};
 return {version:FUTURE_VERSION,consent:{acceptedAt:typeof consent.acceptedAt==='string'?consent.acceptedAt:null,version:typeof consent.version==='string'?consent.version:null,log:list(consent.log).filter(x=>x&&typeof x.id==='string')},
  reserve:Number.isFinite(raw.reserve)&&raw.reserve>=0&&raw.reserve<=9999999?raw.reserve:null,
  simulations:list(raw.simulations).filter(s=>s&&typeof s.id==='string'&&Object.hasOwn(DECISIONS,s.decision)&&s.values&&s.areas),
  plans:list(raw.plans).filter(p=>p&&typeof p.id==='string'&&Object.hasOwn(DECISIONS,p.decision)&&Array.isArray(p.steps)&&Array.isArray(p.flow)&&p.values&&p.areas)};
}
const withFuture=(state,future)=>({...state,future});
export function setConsent(state,granted,now=new Date().toISOString()){
 const future=futureState(state);
 return withFuture(state,{...future,consent:{acceptedAt:granted?now:null,version:granted?CONSENT_VERSION:null,log:[...future.consent.log,{id:newId(),at:now,granted:Boolean(granted),version:CONSENT_VERSION}].slice(-50)}});
}
/** Reserva que a pessoa quer manter em conta, em reais. Só preenche o formulário: cada simulação guarda a sua. */
export const setReserve=(state,reserve)=>withFuture(state,{...futureState(state),reserve});
export const consented=state=>{const c=futureState(state).consent;return Boolean(c.acceptedAt)&&c.version===CONSENT_VERSION;};

export const AREAS=Object.freeze({
 finance:{label:'Organização Financeira',hint:'Saldos, receitas, despesas e contas a pagar',icon:'wallet'},
 agenda:{label:'Agenda',hint:'Compromissos no período',icon:'calendar'},
 routine:{label:'Tarefas',hint:'Tarefas com prazo no período',icon:'check'},
 documents:{label:'Meus Arquivos',hint:'Só o tipo e a validade. Nunca o conteúdo nem as senhas',icon:'lock'},
 impulso:{label:'Impulso',hint:'Planos que você já tem em andamento',icon:'idea'},
 health:{label:'Saúde e bem-estar',hint:'Só a data de consultas e exames, sem o motivo. Não vai para a IA',icon:'life'}
});

/* ---------- Dinheiro: base diária ---------- */
function occurrences(recurrence,from,to){
 const out=[],count=recurrence.count??Infinity,end=[recurrence.endDate||recurrence.until,to].filter(Boolean).sort()[0];
 for(let i=0;i<count&&i<4000;i++){const date=recurrenceDate(recurrence.startDate,recurrence.frequency,recurrence.interval??1,i);if(!date||date>end)break;if(date>=from)out.push(date);}
 return out;
}
/**
 * Projeção sem a decisão. balance[d] é o saldo previsto no fim do dia hoje+d.
 * Usa: saldo conhecido das contas, contas a pagar e a receber em aberto, recorrências e a média dos
 * lançamentos avulsos dos últimos meses completos. O que não existe fica marcado, nunca inventado.
 */
export function financialBase(state,today,values={},{horizonMonths=60,exceptPlans=()=>false}={}){
 const end=monthEnd(moveMonth(today,horizonMonths)),size=daysBetween(today,end)+1,flow=new Array(size).fill(0);
 const put=(date,cents)=>{const d=Math.max(0,daysBetween(today,date));if(d<size)flow[d]+=cents;};
 const accounts=accountBalances(state,{throughDate:today}).filter(a=>!a.archived),known=accounts.filter(a=>a.known);
 const missingAccounts=accounts.filter(a=>!a.known&&(a.movementCents||a.beforeOpeningCents)).map(a=>a.name);
 const informedBalance=values.saldo!==undefined&&values.saldo!==null;
 const balanceCents=informedBalance?reais(values.saldo):known.length?known.reduce((t,a)=>t+a.balanceCents,0):null;
 const manualIncome=values.receitas!==undefined&&values.receitas!==null,manualExpense=values.despesas!==undefined&&values.despesas!==null;
 const manual={income:manualIncome,expense:manualExpense},sign={income:1,expense:-1},yearEnd=addDays(today,365);
 const recurring={income:0,expense:0},future=[],overdue=[];
 const active=list(state.recurrences).filter(r=>r&&r.active!==false&&r.template&&r.startDate);
 const activeIds=new Set(active.map(r=>r.id)),generated=new Set(list(state.obligations).map(o=>o?.occurrenceKey).filter(Boolean)),kindOf=k=>k==='receivable'?'income':'expense';
 for(const o of list(state.obligations)){
  if(!o||o.status==='cancelled')continue;const cents=obligationRemaining(o);if(!cents||!validCalendarDate(o.dueDate))continue;
  const kind=kindOf(o.kind),repeats=Boolean(o.recurrenceId)&&activeIds.has(o.recurrenceId);
  if(o.dueDate<today){overdue.push({title:o.title,cents,kind,date:o.dueDate});if(kind==='expense')put(today,-cents);continue;}
  if(repeats){if(manual[kind])continue;if(o.dueDate<=yearEnd)recurring[kind]+=cents;}
  else future.push({title:o.title,cents,kind,date:o.dueDate});
  put(o.dueDate,sign[kind]*cents);
 }
 for(const r of active){
  const kind=kindOf(r.template.kind),cents=Number(r.template.cents);if(manual[kind]||!Number.isSafeInteger(cents)||cents<=0)continue;
  const from=r.generatedThrough&&r.generatedThrough>=today?addDays(r.generatedThrough,1):today;
  for(const date of occurrences(r,from,end)){if(generated.has(r.id+':'+date))continue;if(date<=yearEnd)recurring[kind]+=cents;put(date,sign[kind]*cents);}
 }
 for(const r of list(state.records))if(r&&r.date>today&&['income','expense'].includes(r.type)&&!r.obligationId&&validCalendarDate(r.date)){future.push({title:r.title,cents:r.cents,kind:r.type,date:r.date});put(r.date,sign[r.type]*r.cents);}
 // Média dos avulsos: até três meses completos. Baixas de contas e itens que repetem uma recorrência não contam de novo.
 const titles=new Set(active.map(r=>kindOf(r.template.kind)+':'+normal(r.template.title)));
 const past=list(state.records).filter(r=>r&&r.status==='actual'&&['income','expense'].includes(r.type)&&r.date<monthStart(today));
 const first=past.reduce((m,r)=>r.date<m?r.date:m,today),start3=moveMonth(monthStart(today),-3);
 const firstFull=first.slice(8)==='01'||first<start3?monthStart(first):moveMonth(monthStart(first),1),from=firstFull>start3?firstFull:start3;
 let averageMonths=0;for(let m=from;m<monthStart(today);m=moveMonth(m,1))averageMonths++;
 const average={income:0,expense:0};
 if(averageMonths)for(const r of past)if(r.date>=from&&!r.obligationId&&!titles.has(r.type+':'+normal(r.title)))average[r.type]+=r.cents;
 for(const k of ['income','expense'])average[k]=averageMonths?Math.round(average[k]/averageMonths):0;
 const spread={income:manualIncome?reais(values.receitas):average.income,expense:manualExpense?reais(values.despesas):average.expense};
 const saved=reais(values.guarda);
 for(let d=1;d<size;d++){const date=addDays(today,d),days=Number(monthEnd(date).slice(8));flow[d]+=(spread.income-spread.expense)/days;if(date===monthEnd(date)&&date.slice(0,7)>today.slice(0,7))flow[d]-=saved;}
 const otherPlans=[];
 for(const plan of futureState(state).plans){if(plan.decision==='meta'||exceptPlans(plan))continue;let used=false;for(const [date,cents] of plan.flow)if(date>=today){put(date,cents);used=true;}if(used)otherPlans.push(plan.title);}
 const income=manualIncome?spread.income:Math.round(recurring.income/12)+average.income,expense=manualExpense?spread.expense:Math.round(recurring.expense/12)+average.expense;
 const hasFlow=income>0||expense>0||future.length>0||otherPlans.length>0;
 let total=balanceCents??0;const balance=flow.map(v=>total+=v);
 return {today,end,size,balance,ready:balanceCents!==null&&hasFlow,balanceCents,informedBalance,missingAccounts,income,expense,manualIncome,manualExpense,averageMonths,average,hasRecurring:active.length>0,savedCents:saved,freeCents:income-expense-saved,future:future.sort((a,b)=>a.date.localeCompare(b.date)),overdue,otherPlans,
  needs:[...(balanceCents===null?['saldo']:[]),...(hasFlow?[]:['receitas','despesas'])]};
}
/** Entradas e saídas previstas até uma data, para a tela Minha realidade. Vencidas ficam à parte. */
export function upcomingMoney(state,today,to){
 const out=[],active=list(state.recurrences).filter(r=>r&&r.active!==false&&r.template&&r.startDate),generated=new Set(list(state.obligations).map(o=>o?.occurrenceKey).filter(Boolean)),add=(title,cents,income,date)=>{if(validCalendarDate(date)&&date>=today&&date<=to&&cents>0)out.push({title,cents,kind:income?'income':'expense',date});};
 for(const o of list(state.obligations))if(o&&o.status!=='cancelled')add(o.title,obligationRemaining(o),o.kind==='receivable',o.dueDate);
 for(const r of active){const cents=Number(r.template.cents);if(!Number.isSafeInteger(cents))continue;for(const date of occurrences(r,r.generatedThrough&&r.generatedThrough>=today?addDays(r.generatedThrough,1):today,to))if(!generated.has(r.id+':'+date))add(r.template.title,cents,r.template.kind==='receivable',date);}
 for(const r of list(state.records))if(r&&r.date>today&&['income','expense'].includes(r.type)&&!r.obligationId)add(r.title,r.cents,r.type==='income',r.date);
 return out.sort((a,b)=>a.date.localeCompare(b.date));
}
/** Resumo do que já existe na conta. O que falta volta como null, nunca como zero. */
export function reality(state,today){
 const base=financialBase(state,today,{},{horizonMonths:2}),to=addDays(today,30),money=upcomingMoney(state,today,to),incomes=money.filter(m=>m.kind==='income'),bills=money.filter(m=>m.kind==='expense'),next=incomes[0]?.date||null;
 return {to,balanceCents:base.balanceCents,missingAccounts:base.missingAccounts,overdue:base.overdue.filter(o=>o.kind==='expense'),money,
  income:next?{date:next,cents:incomes.filter(i=>i.date===next).reduce((t,i)=>t+i.cents,0)}:null,billsCents:bills.length?bills.reduce((t,b)=>t+b.cents,0):null,
  agenda:conflicts(state,today,to,{agenda:true,routine:true}),reserve:futureState(state).reserve};
}
/** Soma os movimentos da decisão ao saldo previsto. */
export function applyFlow(base,flow){
 const delta=new Map();for(const [date,cents] of flow){if(date<base.today||date>base.end)continue;const d=daysBetween(base.today,date);delta.set(d,(delta.get(d)||0)+cents);}
 let extra=0,min=Infinity,minDay=0;const balance=new Array(base.size);
 for(let d=0;d<base.size;d++){if(delta.has(d))extra+=delta.get(d);const v=base.balance[d]+extra;balance[d]=v;if(v<min-.5){min=v;minDay=d;}}
 return {balance,minCents:Math.round(min),minDate:addDays(base.today,minDay)};
}
export function monthSeries(base,balance,months){
 const out=[];for(let m=0;m<months;m++){const date=monthEnd(moveMonth(monthStart(base.today),m));if(date>base.end)break;out.push({date,cents:Math.round(balance[daysBetween(base.today,date)])});}return out;
}

/* ---------- Agenda, tarefas, saúde e documentos ---------- */
export function conflicts(state,from,to,areas,{ignorePlans=()=>false}={}){
 const found=[],skip=new Set(futureState(state).plans.filter(ignorePlans).flatMap(p=>p.steps.map(s=>s.refId)));
 if(areas.agenda)for(const e of list(state.events))if(e&&!e.cancelled&&e.date>=from&&e.date<=to&&!skip.has(e.id))found.push({area:'Agenda',date:e.date,text:`${e.title}, ${longDate(e.date)}${e.time?' às '+e.time:''}`});
 if(areas.routine)for(const t of list(state.tasks))if(t&&!t.done&&t.dueDate&&t.dueDate>=from&&t.dueDate<=to&&!skip.has(t.id))found.push({area:'Tarefas',date:t.dueDate,text:`${t.title}, ${longDate(t.dueDate)}`});
 if(areas.health)for(const a of list(state.health?.appointments))if(a&&!a.done&&a.date>=from&&a.date<=to)found.push({area:'Saúde e bem-estar',date:a.date,private:true,text:`${({consulta:'Consulta',exame:'Exame',retorno:'Retorno'})[a.type]||'Compromisso de saúde'}, ${longDate(a.date)}`});
 return found.sort((a,b)=>a.date.localeCompare(b.date));
}
const TURMAS=Object.freeze({tq:{label:'terça e quinta à noite',days:[2,4],from:'18:00',to:'22:30'},sq:{label:'segunda e quarta à noite',days:[1,3],from:'18:00',to:'22:30'},sab:{label:'sábado de manhã',days:[6],from:'08:00',to:'13:00'},on:{label:'online, sem horário fixo',days:[],from:'',to:''}});
function courseConflicts(state,start,months,key,areas,ignorePlans){
 const slot=TURMAS[key];if(!areas.agenda||!slot.days.length)return [];
 const to=moveMonth(start,Math.min(3,Math.max(1,months))),skip=new Set(futureState(state).plans.filter(ignorePlans).flatMap(p=>p.steps.map(s=>s.refId)));
 const clock=(e)=>{const [h,m]=String(e.time||'00:00').split(':').map(Number),a=h*60+m;return [a,a+(e.duration||30)];},min=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
 const hits=list(state.events).filter(e=>{if(!e||e.cancelled||skip.has(e.id)||!validCalendarDate(e.date)||e.date<start||e.date>to)return false;const [a,b]=clock(e);return slot.days.includes(new Date(e.date+'T12:00:00Z').getUTCDay())&&a<min(slot.to)&&b>min(slot.from);});
 const groups=new Map();for(const e of hits)groups.set(normal(e.title),[...(groups.get(normal(e.title))||[]),e]);
 return [...groups.values()].map(g=>({area:'Agenda',date:g[0].date,text:g.length>1?`${g[0].title}, ${g.length} vezes nesse horário`:`${g[0].title}, ${longDate(g[0].date)} às ${g[0].time}`}));
}
function documentNotes(state,today,decision){
 const wanted={viagem:['Identidade'],carro:['CNH'],negocio:['Identidade','Comprovantes'],curso:['Identidade','Certificados']}[decision]||[],out=[];
 for(const category of wanted){
  const docs=list(state.documents).filter(d=>d&&!d.trashed&&d.category===category).sort((a,b)=>String(b.importantDate||'').localeCompare(String(a.importantDate||''))),doc=docs[0];
  if(!doc)out.push({status:'missing',category,text:`${category}: não encontrei em Meus Arquivos`});
  else if(!validCalendarDate(doc.importantDate))out.push({status:'unknown',category,text:`${category}: encontrado, sem data de validade informada`});
  else if(doc.importantDate<today)out.push({status:'alert',category,date:doc.importantDate,text:`${category}: a data informada venceu em ${shortDate(doc.importantDate)}`});
  else out.push({status:doc.importantDate<=addDays(today,180)?'alert':'ok',category,date:doc.importantDate,text:`${category}: data informada, ${shortDate(doc.importantDate)}`});
 }
 return out;
}

/* ---------- Decisões ---------- */
const F=(key,label,type,extra={})=>({key,label,type,min:0,...extra});
const FLOOR=F('piso','Reserva mínima que você quer manter em conta','money',{required:true,hint:'Se o saldo ficar abaixo disso, o caminho não é recomendado.'});
const SAVED=F('guarda','Quanto você já separa por mês','money',{hint:'Para uma reserva, por exemplo.'});
const monthly=(start,times,cents)=>Array.from({length:times},(_,i)=>[moveMonth(start,i),cents]);
const FOREVER=72;
export function installment(cents,rate,times){return cents<=0?0:rate?Math.round(cents*(rate/100)/(1-Math.pow(1+rate/100,-times))):Math.round(cents/times);}
const period=(from,to)=>from===to?longDate(from):from.slice(0,7)===to.slice(0,7)?`${Number(from.slice(8))} a ${longDate(to)}`:`${longDate(from)} a ${longDate(to)}`;

export const DECISIONS={
 viagem:{
  label:'Viagem',chip:'Viajar',question:'Quero viajar no próximo mês. Qual é a melhor data para mim?',match:/\bviaj|\bviagem|\bferias\b|\bpasseio\b|\bpassagem\b|\bpassagens\b/,icon:'path',
  areas:['finance','agenda','routine','documents','health'],horizon:18,chart:13,
  fields:[F('custo','Custo total da viagem','money',{required:true,min:1}),F('data','Data de saída','date',{required:true}),F('dias','Quantos dias','integer',{required:true,min:1,max:120}),FLOOR,SAVED],
  missing:['Regras de troca ou cancelamento da passagem','Gastos extras durante a viagem'],premise:'A viagem é paga à vista na data da saída.',
  build(v,x){
   const cost=reais(v.custo),last=(d,n)=>addDays(d,n-1),flow=(c,d)=>[[d,-c]],clash=(d,n)=>x.conflicts(d,last(d,n));
   let later=null;for(let w=1;w<=52&&!later;w++){const d=addDays(v.data,w*7);if(!clash(d,v.dias).length&&x.safe(flow(cost,d)))later=d;}
   const found=Boolean(later);later??=addDays(v.data,84);const weeks=daysBetween(v.data,later)/7,cheap=Math.round(cost*.65),days=Math.max(1,Math.ceil(v.dias*.55));
   const item=(key,name,sub,c,d,n,penalty,pros,cons)=>({key,name,sub,costCents:c,when:period(d,last(d,n)),start:d,end:last(d,n),flow:flow(c,d),conflicts:clash(d,n),penalty,pros,cons});
   return [
    item('desejada','Viajar na data desejada',`${plural(v.dias,'dia','dias')}, com o orçamento completo`,cost,v.data,v.dias,0,['Mantém a data e a duração que você quer'],['Todo o gasto cai de uma vez, perto da saída']),
    item('adiar',`Adiar para ${longDate(later)}`,'A mesma viagem, em outra data',cost,later,v.dias,Math.min(1.8,weeks*.12),[found?(x.finance?(x.calendar?'Primeira data sem conflito visto e com saldo suficiente':'Primeira data com saldo suficiente'):x.calendar?'Primeira data sem conflito visto':'Mais tempo para se preparar'):'Mais tempo para juntar dinheiro'],[`Você espera mais ${plural(weeks,'semana','semanas')}`,...(found?[]:['Não encontrei data livre e com saldo suficiente em um ano'])]),
    item('reduzir','Reduzir o orçamento',`${plural(days,'dia','dias')}, gastando 35% menos`,cheap,v.data,days,1,['Mantém a data que você quer',`Economiza ${brl(cost-cheap)}`],[v.dias>days?`Viagem ${plural(v.dias-days,'dia','dias')} mais curta`:'Menos folga para passeios'])
   ];},
  steps:(s,today)=>[['orcamento','Fechar o orçamento da viagem',addDays(today,4)],['pesquisa','Pesquisar transporte e hospedagem',addDays(today,7)],['documentos','Conferir documentos da viagem',addDays(s.start,-7)],['dinheiro','Separar o dinheiro da viagem',addDays(s.start,-5),'Dinheiro'],['dia',`Viagem: ${s.when}`,s.start,'event']]
 },
 compra:{
  label:'Minha compra',chip:'Fazer uma compra',question:'Quero fazer uma compra importante. Qual é o melhor momento?',match:/\bcompr(a|as|ar|o)\b|\btrocar (de|o|a|meu|minha)\b|\bcelular\b|\bgeladeira\b/,fallback:true,icon:'wallet',
  areas:['finance','agenda'],horizon:18,chart:13,
  fields:[F('custo','Valor da compra','money',{required:true,min:1}),F('data','Quando você quer comprar','date',{required:true}),F('barato','Valor de uma opção mais barata','money',{min:1,hint:'Se deixar em branco, comparo com 35% a menos.',blank:'comparei com 35% a menos'}),FLOOR,SAVED],
  missing:['Frete, instalação e garantia','Condições de parcelamento'],premise:'A compra é paga à vista na data escolhida.',
  build(v,x){
   const cost=reais(v.custo),cheap=v.barato===undefined?Math.round(cost*.65):Math.min(cost,reais(v.barato)),flow=(c,d)=>[[d,-c]],clash=d=>x.conflicts(d,d);
   let later=null;for(let i=7;i<=365&&!later;i++){const d=addDays(v.data,i);if(!clash(d).length&&x.safe(flow(cost,d)))later=d;}
   const found=Boolean(later);later??=addDays(v.data,84);const wait=daysBetween(v.data,later);
   const item=(key,name,sub,c,d,penalty,pros,cons)=>({key,name,sub,costCents:c,when:longDate(d),start:d,end:d,flow:flow(c,d),conflicts:clash(d),penalty,pros,cons});
   return [
    item('agora','Comprar na data desejada','À vista, com o valor completo',cost,v.data,0,['Você resolve logo o que precisa'],['Todo o gasto cai de uma vez']),
    item('esperar',`Esperar até ${longDate(later)}`,'A mesma compra, em outra data',cost,later,Math.min(1.8,wait/7*.12),[found?(x.finance?'Data com saldo suficiente para manter a reserva':'Data sem conflito visto'):'Mais tempo para juntar dinheiro'],[`Você espera mais ${plural(wait,'dia','dias')}`,...(found?[]:['Não encontrei data com saldo suficiente em um ano'])]),
    item('barata','Escolher uma opção mais barata',`Até ${brl(cheap)}`,cheap,v.data,1,['Compra na data que você quer',...(cheap<cost?[`Economiza ${brl(cost-cheap)}`]:[])],['Pode não ter tudo o que você queria'])
   ];},
  steps:(s,today)=>[['pesquisa','Pesquisar e comparar alternativas',addDays(today,5)],['orcamento','Revisar orçamento e condições',addDays(s.start,-2),'Dinheiro'],['decidir','Reavaliar a decisão de compra na data escolhida',s.start,'event']]
 },
 carro:{
  label:'Compra do carro',chip:'Comprar um carro',question:'Consigo comprar um carro sem comprometer minhas contas?',match:/\bcarro\b|\bmoto\b|\bveiculo\b|\bfinanci/,icon:'wallet',
  areas:['finance','documents'],horizon:60,chart:25,
  fields:[F('preco','Preço do carro','money',{required:true,min:1}),F('entrada','Entrada','money'),F('parcelas','Número de parcelas','integer',{required:true,min:1,max:72}),F('juros','Juros ao mês (%)','percent',{required:true,max:20,hint:'Use a taxa da proposta. Sem juros, digite 0.'}),F('manter','Custo mensal do carro','money',{hint:'Combustível, seguro, manutenção e estacionamento.'}),F('economia','Transporte que você deixa de pagar por mês','money'),FLOOR,SAVED],
  missing:['Cotação do seguro','Taxa de juros aprovada pelo banco'],premise:'Parcelas fixas, com a primeira um mês depois da compra.',
  build(v,x){
   const price=reais(v.preco),down=Math.min(reais(v.entrada),price),extra=reais(v.economia)-reais(v.manter),hundred=c=>Math.floor(c/10000)*10000;
   const deal=(p,e,m)=>{const date=m?monthStart(moveMonth(x.today,m)):x.today,q=installment(p-e,v.juros,v.parcelas),next=moveMonth(date,1);return {date,q,flow:[...(e?[[date,-e]]:[]),...(q?monthly(next,v.parcelas,-q):[]),...(extra?monthly(next,FOREVER,extra):[])]};};
   let m2=0,e2=down;for(let m=1;m<=48;m++){const room=x.finance?hundred(x.lowestFrom(monthStart(moveMonth(x.today,m)))-x.floor):0;for(const share of [1,.75,.5]){const e=Math.min(price,hundred(room*share));if(e>down&&x.safe(deal(price,e,m).flow)){m2=m;e2=e;break;}}if(m2)break;}
   const saved2=Boolean(m2);if(!m2){m2=12;e2=Math.min(price,x.finance?Math.max(down,hundred(x.lowestFrom(monthStart(moveMonth(x.today,12)))-x.floor)):down);}
   const p3=hundred(price*.6)||price,e3=Math.min(down,p3);let m3=0;for(let m=0;m<=48;m++)if(x.safe(deal(p3,e3,m).flow)){m3=m;break;}
   const item=(key,name,sub,p,e,m,penalty,pros,cons)=>{const d=deal(p,e,m);return {key,name,sub,costCents:p,monthlyCents:d.q-extra,when:m?monthName(d.date):'agora',start:d.date,flow:d.flow,conflicts:[],penalty,pros,cons:[...(d.q?[`Parcela estimada de ${brl(d.q)} em ${v.parcelas} vezes`,`Juros de ${brl(Math.max(0,d.q*v.parcelas-(p-e)))} no total`]:['Usa boa parte do que você juntou']),...cons]};};
   return [
    item('agora','Comprar agora',`Preço de ${brl(price)}, entrada de ${brl(down)}`,price,down,0,0,['Você usa o carro desde já'],[]),
    item('entrada','Juntar uma entrada maior',`Mesmo carro, entrada de ${brl(e2)}`,price,e2,m2,Math.min(2,m2*.1),e2>down?[`Financia ${brl(price-e2)} em vez de ${brl(price-down)}`]:['Mais tempo para pesquisar'],[`Compra só em ${monthName(monthStart(moveMonth(x.today,m2)))}`,...(saved2||!x.finance?[]:['Não encontrei um mês com folga para uma entrada maior em quatro anos'])]),
    item('barato','Escolher um carro mais barato',`Preço de ${brl(p3)}, entrada de ${brl(e3)}`,p3,e3,m3,.7+Math.min(1.6,m3*.1),['Parcela e dívida menores'],m3?[`Ainda precisa esperar até ${monthName(monthStart(moveMonth(x.today,m3)))}`]:['Carro de categoria mais simples'])
   ];},
  steps:(s,today,x)=>[['preco','Definir o preço máximo do carro',addDays(today,7),'Dinheiro'],['propostas','Pedir simulação de financiamento em três bancos',addDays(today,14),'Dinheiro'],...(x.documents.some(d=>d.category==='CNH'&&d.status==='alert')?[['cnh','Renovar a CNH',addDays(today,10)]]:[]),['seguro','Cotar o seguro do carro',addDays(today,16),'Dinheiro'],['visita','Visitar carros e comparar',s.start>addDays(today,21)?s.start:addDays(today,21),'event']]
 },
 negocio:{
  label:'Meu negócio',chip:'Abrir um negócio',question:'Quero começar um negócio. Por onde começo?',match:/\bnegocio|\bempreend|\bempresa\b|\bloja\b|\bvender\b|\babrir (um|uma|meu|minha)\b/,icon:'idea',
  areas:['finance','agenda','routine','documents','impulso'],horizon:36,chart:13,
  fields:[F('investimento','Investimento para começar','money',{required:true}),F('custo','Custo mensal do negócio','money'),F('renda','Renda mensal que você espera','money',{hint:'Se não souber, deixe em branco. Não vou supor um valor.'}),F('espera','Meses até começar a vender','integer',{max:36}),F('horas','Horas por semana para o negócio','integer',{max:80}),F('livres','Horas livres que você tem por semana','integer',{max:120}),FLOOR,SAVED],
  missing:['Pesquisa com clientes','Preço de venda e margem de cada produto'],premise:'A renda esperada foi informada por você e ainda não foi comprovada.',
  build(v,x){
   const invest=reais(v.investimento),cost=reais(v.custo),gain=reais(v.renda),wait=v.espera||0;
   const flow=(share,date)=>[...(invest?[[date,-Math.round(invest*share)]]:[]),...(cost?monthly(moveMonth(date,1),FOREVER,-Math.round(cost*share)):[]),...(gain?monthly(moveMonth(date,Math.max(1,wait)),FOREVER,Math.round(gain*share)):[])];
   const soon=addDays(x.today,7);let m3=0;for(let m=1;m<=24&&!m3;m++)if(x.safe(flow(1,monthStart(moveMonth(x.today,m)))))m3=m;
   const found=Boolean(m3);m3||=6;const later=monthStart(moveMonth(x.today,m3)),clash=h=>h&&v.livres!==undefined&&h>v.livres?[{area:'Seu tempo',date:soon,text:`Pede ${h}h por semana e você informou ${v.livres}h livres`}]:[],half=v.horas?Math.max(1,Math.ceil(v.horas/2)):0;
   const item=(key,name,sub,share,date,hours,penalty,pros,cons)=>({key,name,sub,costCents:Math.round(invest*share),when:date===soon?'nos próximos dias':monthName(date),start:date,hours,flow:flow(share,date),conflicts:clash(hours),penalty,pros,cons:[...cons,...(gain?[]:['Sem renda esperada informada, considerei só os gastos'])]});
   return [
    item('completo','Começar completo agora','Todo o investimento de uma vez',1,soon,v.horas||0,1,['Chega antes ao formato que você imaginou'],['Investe antes de saber se há clientes']),
    item('testar','Testar pequeno primeiro','Um quarto do investimento e metade do tempo',.25,soon,half,.8,['Mostra se a ideia vende antes do gasto maior',`Preserva ${brl(invest-Math.round(invest*.25))}`],['Renda e tamanho menores no começo']),
    item('preparar','Preparar e começar depois','Juntar o valor e abrir completo',1,later,v.horas||0,1+Math.min(1.5,m3*.1),['Dá tempo de regularizar e pesquisar'],['As vendas demoram mais a começar',...(found||!x.finance?[]:['Não encontrei um mês com folga em dois anos'])])
   ];},
  steps:(s,today)=>[['clientes','Conversar com cinco possíveis clientes',addDays(today,5),'Projetos'],['produto','Definir o primeiro produto e o preço',addDays(today,12),'Projetos'],['registro','Pesquisar como registrar a empresa',addDays(today,20),'Projetos'],['inicio',`Começar o negócio: ${s.name.toLowerCase()}`.slice(0,100),s.start,'event'],['revisao','Rever custos e vendas do primeiro mês',addDays(s.start,30),'Projetos']]
 },
 curso:{
  label:'Curso novo',chip:'Fazer um curso',question:'Quero fazer um curso. Qual turma cabe na minha rotina e nas minhas contas?',match:/\bcurso|\bestud|\bfaculdade\b|\baulas?\b|\bpos-?graduacao\b|\bingles\b/,icon:'spark',
  areas:['finance','agenda','routine','documents'],horizon:30,chart:13,
  fields:[F('matricula','Matrícula','money'),F('mensalidade','Mensalidade','money',{required:true}),F('meses','Duração em meses','integer',{required:true,min:1,max:72}),F('data','Início das aulas','date',{required:true}),F('turma','Dias das aulas','choice',{required:true,options:Object.entries(TURMAS).map(([k,t])=>[k,t.label[0].toUpperCase()+t.label.slice(1)])}),F('horas','Horas por semana, com estudo','integer',{max:80}),F('livres','Horas livres que você tem por semana','integer',{max:120}),FLOOR,SAVED],
  missing:['Custo de material e transporte','Regras de trancamento'],premise:'A troca de horário supõe que a escola tenha a mesma turma em outros dias.',
  build(v,x){
   const start=reais(v.matricula),fee=reais(v.mensalidade),flow=d=>[...(start?[[d,-start]]:[]),...monthly(d,v.meses,-fee)],hours=v.horas||0;
   const clash=(k,d)=>[...x.course(d,v.meses,k),...(hours&&v.livres!==undefined&&hours>v.livres?[{area:'Seu tempo',date:d,text:`Pede ${hours}h por semana e você informou ${v.livres}h livres`}]:[])];
   const other=['sq','sab','tq','on'].filter(k=>k!==v.turma).sort((a,b)=>clash(a,v.data).length-clash(b,v.data).length)[0],later=moveMonth(v.data,6);
   const item=(key,name,sub,d,k,penalty,pros,cons)=>({key,name,sub,costCents:start+fee*v.meses,when:`${longDate(d)} de ${d.slice(0,4)}`,start:d,hours,flow:flow(d),conflicts:clash(k,d),penalty,pros,cons});
   return [
    item('planejado','Fazer como planejado',`Aulas: ${TURMAS[v.turma].label}`,v.data,v.turma,0,['Começa na data e nos dias que você quer'],[`Mensalidade de ${brl(fee)} por ${plural(v.meses,'mês','meses')}`]),
    item('horario','Trocar o horário',`Aulas: ${TURMAS[other].label}`,v.data,other,.3,['Começa na mesma data'],[`Depende de haver turma: ${TURMAS[other].label}`]),
    item('depois','Começar seis meses depois',`Mesmo curso, em ${monthName(later)}`,later,v.turma,1,['Mais tempo para guardar dinheiro antes'],['O aprendizado fica para depois'])
   ];},
  steps:(s,today)=>[['turmas','Confirmar turmas e valores com a escola',addDays(today,5)],['papeis','Separar os documentos da matrícula',addDays(today,8)],['matricula','Fazer a matrícula do curso',addDays(s.start,-7),'Dinheiro'],['aula','Primeira aula do curso',s.start,'event'],['ritmo','Avaliar o ritmo do curso depois do primeiro mês',addDays(s.start,30)]]
 },
 meta:{
  label:'Minha meta',chip:'Alcançar uma meta',question:'Como posso organizar minha vida para alcançar essa meta?',match:/\bmeta\b|\breserva\b|\bguardar\b|\bjuntar\b|\bpoupar\b|\borganizar\b|\beconomizar\b/,icon:'leaf',
  areas:['finance','impulso'],horizon:60,chart:13,
  fields:[F('alvo','Quanto você quer juntar','money',{required:true,min:1}),F('tem','Quanto já guardou para isso','money'),F('prazo','Em quantos meses','integer',{required:true,min:1,max:60}),{...SAVED,label:'Quanto já guarda por mês para isso'},F('corte','Quanto pode cortar dos gastos por mês','money'),FLOOR],
  missing:['Mudanças previstas na sua renda','Gastos grandes que ainda não estão no app'],premise:'O valor guardado não considera rendimento.',
  build(v,x){
   const left=Math.max(0,reais(v.alvo)-reais(v.tem)),now=reais(v.guarda),cut=reais(v.corte),first=monthEnd(moveMonth(monthStart(x.today),1));
   const flow=(q,n,c)=>Array.from({length:FOREVER},(_,i)=>[monthEnd(moveMonth(monthStart(first),i)),now-(i<n?Math.min(q,Math.max(0,left-q*i)):0)+(i<n?c:0)]).filter(f=>f[1]);
   const q1=Math.ceil(left/v.prazo),steady=now>0&&Math.ceil(left/now)<=60&&Math.ceil(left/now)!==v.prazo,n2=steady?Math.ceil(left/now):Math.min(FOREVER,v.prazo*2),q2=steady?now:Math.ceil(left/n2),q3=q1+cut,wide=Math.max(1,Math.ceil(v.prazo*1.5)),n3=cut?Math.max(1,Math.ceil(left/q3)):wide!==n2?wide:n2-v.prazo>1?Math.ceil((v.prazo+n2)/2):n2+6,q4=cut?q3:Math.ceil(left/n3);
   const item=(key,name,q,n,c,penalty,pros,cons)=>({key,name,sub:`${brl(q)} por mês durante ${plural(n,'mês','meses')}`,costCents:left,monthlyCents:q,saving:true,when:`pronta em ${monthName(moveMonth(monthStart(first),n-1))}`,start:monthStart(first),end:monthEnd(moveMonth(monthStart(first),n-1)),flow:flow(q,n,c),conflicts:[],penalty,pros,cons});
   return [
    item('prazo','Cumprir o prazo',q1,v.prazo,0,0,['Termina no prazo que você escolheu'],[q1>now?`Guarda ${brl(q1-now)} a mais por mês do que hoje`:'Nenhum esforço além do atual']),
    steady?item('ritmo','Manter o ritmo de hoje',q2,n2,0,n2>v.prazo?Math.min(2,(n2-v.prazo)*.1+.3):.2,['Não muda nada na sua rotina'],[n2>v.prazo?`Termina ${plural(n2-v.prazo,'mês','meses')} depois do prazo`:'Você poderia guardar menos por mês']):item('ritmo','Dobrar o prazo',q2,n2,0,1.2,['Parcela mensal menor'],[`Termina ${plural(Math.max(0,n2-v.prazo),'mês','meses')} depois do prazo`]),
    cut?item('acelerar','Acelerar cortando gastos',q4,n3,cut,1,[n3<v.prazo?`Termina ${plural(v.prazo-n3,'mês','meses')} antes do prazo`:'Cria folga no plano'],[`Reduz seus gastos em ${brl(cut)} por mês`]):item('folga','Dar um pouco mais de prazo',q4,n3,0,.7,['Um meio-termo entre prazo e folga'],[`Termina ${plural(n3-v.prazo,'mês','meses')} depois do prazo`])
   ];},
  steps:(s,today)=>[['dia','Definir o dia de guardar o dinheiro da meta',addDays(today,3),'Dinheiro'],['guardar',`Guardar ${brl(s.monthlyCents)} para a meta`,addDays(s.start,4),'Dinheiro'],['rever','Rever os gastos do mês',monthEnd(s.start),'event'],['metade','Conferir metade do caminho da meta',addDays(s.start,Math.max(20,Math.floor(daysBetween(s.start,s.end)/2))),'Dinheiro'],['fim','Concluir a meta',s.end,'Dinheiro']]
 }
};
export const decisionFromText=text=>{const plain=normal(text);let best=null,at=Infinity;for(const [key,d] of Object.entries(DECISIONS)){const m=!d.fallback&&plain.match(d.match);if(m&&m.index<at){best=key;at=m.index;}}return best||Object.keys(DECISIONS).find(key=>DECISIONS[key].fallback&&DECISIONS[key].match.test(plain))||null;};

export const COMMON_FIELDS=[F('saldo','Saldo de hoje, somando as contas','money',{negative:true}),F('receitas','Receitas por mês','money'),F('despesas','Despesas por mês','money')];
/** Lê os campos do formulário. Em branco significa não informado. */
export function readValues(decision,raw,today){
 const values={},errors={},fields=[...DECISIONS[decision].fields,...COMMON_FIELDS];
 for(const f of fields){
  const text=String(raw[f.key]??'').trim();
  if(!text){if(f.required)errors[f.key]=`Informe: ${f.label.toLowerCase()}.`;continue;}
  if(f.type==='date'){if(!validCalendarDate(text)||text<today||text>moveMonth(today,36))errors[f.key]='Escolha uma data de hoje até três anos.';else values[f.key]=text;continue;}
  if(f.type==='choice'){if(f.options.some(o=>o[0]===text))values[f.key]=text;else errors[f.key]='Escolha uma opção.';continue;}
  const plain=text.replace(/^R\$\s*/i,'').replace(/\s/g,''),valid=/^-?(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/.test(plain),n=valid?Number(plain.replaceAll('.','').replace(',','.')):NaN,max=f.max??(f.type==='money'?9999999:1000);
  if(!Number.isFinite(n)||(f.type==='integer'&&!Number.isInteger(n))||n>max||(f.negative?n< -max:n<f.min))errors[f.key]=f.type==='money'?'Use um valor como 1.500 ou 1.500,00.':`Use um número entre ${f.min} e ${max}.`;else values[f.key]=n;
 }
 return {values,errors,ok:!Object.keys(errors).length};
}

/* ---------- Simulação ---------- */
export function simulate(state,{decision,values,areas},today){
 const d=DECISIONS[decision];if(!d)throw Error('Escolha uma decisão para simular.');
 const allowed=Object.fromEntries(d.areas.map(a=>[a,areas?.[a]===true])),same=p=>p.decision===decision;
 const base=allowed.finance?financialBase(state,today,values,{horizonMonths:d.horizon,exceptPlans:same}):null,finance=Boolean(base?.ready),floor=reais(values.piso);
 const documents=allowed.documents?documentNotes(state,today,decision):[];
 const x={today,finance,floor,calendar:allowed.agenda||allowed.routine||allowed.health,documents,
  conflicts:(from,to)=>conflicts(state,from,to,allowed,{ignorePlans:same}),course:(d0,m,k)=>courseConflicts(state,d0,m,k,allowed,same),
  safe:flow=>!finance||applyFlow(base,flow).minCents>=floor,lowestFrom:date=>{let min=Infinity;for(let i=Math.max(0,daysBetween(today,date)-1);i<base.size;i++)min=Math.min(min,base.balance[i]);return Math.round(min);}};
 const months=d.chart,baseLine=finance?applyFlow(base,[]):null;
 const scenarios=d.build(values,x).map((s,i)=>{
  const run=finance?applyFlow(base,s.flow):null,level=!finance?'unknown':run.minCents<0?'negative':run.minCents<floor?'low':'ok';
  const series=finance?monthSeries(base,run.balance,months):[],year=finance?Math.min(base.size-1,365):0;
  return {...s,letter:'ABC'[i],level,minCents:finance?run.minCents:null,minDate:finance?run.minDate:null,series,endCents:series.at(-1)?.cents??null,endDate:series.at(-1)?.date??null,yearCents:finance?Math.round(run.balance[year]-baseLine.balance[year]):null,score:({negative:6,low:3,ok:0,unknown:0})[level]+s.conflicts.length+s.penalty};
 });
 const best=[...scenarios].sort((a,b)=>a.score-b.score)[0],recommended=finance&&best.level==='ok'?best.key:null;
 return {decision,today,scenarios,recommended,finance,base,floorCents:floor,baseMinCents:baseLine?.minCents??null,documents,allowed,notConsulted:d.areas.filter(a=>!allowed[a]),
  provenance:provenance(state,d,values,base,finance,allowed,documents)};
}
function provenance(state,d,values,base,finance,allowed,documents){
 const records=[],estimates=[],missing=[];
 if(allowed.finance&&base){
  if(base.balanceCents!==null&&!base.informedBalance)records.push(`Saldo de hoje nas contas com saldo informado: ${brl(base.balanceCents)}`);
  if(!base.manualIncome&&base.income)records.push(`Receitas de ${brl(base.income)} por mês${source(base,'income')}`);
  if(!base.manualExpense&&base.expense)records.push(`Despesas de ${brl(base.expense)} por mês${source(base,'expense')}`);
  for(const f of base.future.slice(0,6))records.push(`${f.kind==='income'?'A receber':'A pagar'}: ${f.title}, ${brl(f.cents)} em ${shortDate(f.date)}`);
  if(base.future.length>6)records.push(`Mais ${base.future.length-6} contas futuras`);
  for(const f of base.overdue.slice(0,4))records.push(f.kind==='expense'?`Conta vencida, considerada hoje: ${f.title}, ${brl(f.cents)}`:`Valor a receber vencido, não considerado: ${f.title}, ${brl(f.cents)}`);
  for(const t of base.otherPlans)records.push(`Gastos do seu plano ativo: ${t}`);
  if(base.informedBalance)estimates.push(`Saldo de hoje informado por você: ${brl(base.balanceCents)}`);
  if(base.manualIncome)estimates.push(`Receitas informadas por você: ${brl(base.income)} por mês`);
  if(base.manualExpense)estimates.push(`Despesas informadas por você: ${brl(base.expense)} por mês`);
  if(!base.averageMonths&&!(base.manualIncome&&base.manualExpense))missing.push('Gastos do dia a dia: ainda não há um mês completo de lançamentos');
  if(!base.manualIncome&&!base.income)missing.push('Receitas: nenhuma encontrada, considerei zero');
  if(!base.manualExpense&&!base.expense)missing.push('Despesas: nenhuma encontrada, considerei zero');
  if(base.balanceCents===null)missing.push('Saldo de hoje: nenhuma conta tem saldo inicial');
  for(const name of base.missingAccounts)missing.push(`Saldo da conta ${name}: não informado, ficou de fora`);
 }
 for(const n of documents)(['ok','alert'].includes(n.status)?records:missing).push(n.text);
 if(allowed.impulso)for(const j of list(state.journeys).filter(j=>j?.status==='active').slice(0,3))records.push(`Plano ativo no Impulso: ${j.title}`);
 for(const f of d.fields){const v=values[f.key];if(v===undefined)missing.push(`${f.label}${f.blank?': '+f.blank:f.type==='money'?': considerei zero':''}`);else if(f.key!=='piso')estimates.push(`${f.label}: ${f.type==='money'?brl(reais(v)):f.type==='date'?shortDate(v):f.type==='choice'?f.options.find(o=>o[0]===v)[1].toLowerCase():String(v).replace('.',',')}`);}
 estimates.push(d.premise);if(finance)estimates.push('Receitas e despesas continuam iguais nos próximos meses');
 missing.push(...d.missing,...d.areas.filter(a=>!allowed[a]).map(a=>`${AREAS[a].label}: você não autorizou a consulta`));
 return {records,estimates,missing};
}
const source=(base,k)=>{const parts=[];if(base.hasRecurring)parts.push('contas recorrentes');if(base.average[k]&&base.averageMonths)parts.push(`média de ${plural(base.averageMonths,'mês','meses')} de lançamentos`);return parts.length?` (${parts.join(' e ')})`:'';};

/* ---------- Histórico ---------- */
export function saveSimulation(state,simulation,now=new Date().toISOString()){
 const future=futureState(state),existing=future.simulations.find(s=>s.id===simulation.id),item={...(existing||{createdAt:now,planId:null}),id:simulation.id,decision:simulation.decision,question:String(simulation.question||'').slice(0,300),values:clone(simulation.values),areas:{...simulation.areas},updatedAt:now};
 return withFuture(state,{...future,simulations:[item,...future.simulations.filter(s=>s.id!==item.id)].slice(0,100)});
}
export const removeSimulation=(state,simulationId)=>{const future=futureState(state);return withFuture(state,{...future,simulations:future.simulations.filter(s=>s.id!==simulationId)});};
export const clearHealthArea=state=>{const future=futureState(state),off=x=>({...x,areas:{...x.areas,health:false}});return withFuture(state,{...future,simulations:future.simulations.map(off),plans:future.plans.map(off)});};

/* ---------- Planos ---------- */
export const planForSimulation=(state,simulation)=>{const plans=futureState(state).plans;return plans.find(p=>p.simulationId===simulation.id)||plans.find(p=>p.decision===simulation.decision)||null;};
/** Prévia do que será criado. Não altera nada. */
export function planDraft(state,simulation,scenarioKey,today,{planId=null}={}){
 const result=simulate(state,simulation,today),scenario=result.scenarios.find(s=>s.key===scenarioKey);if(!scenario)throw Error('Escolha um cenário para virar plano.');
 const plan=planId?futureState(state).plans.find(p=>p.id===planId):null,taskById=new Map(list(state.tasks).map(t=>[t.id,t])),eventById=new Map(list(state.events).map(e=>[e.id,e])),tomorrow=addDays(today,1);
 const items=DECISIONS[simulation.decision].steps(scenario,today,{documents:result.documents}).map(([key,title,date,extra])=>{
  const kind=extra==='event'?'event':'task',day=date<tomorrow?tomorrow:date,step=plan?.steps.find(s=>s.key===key),linked=step&&(kind==='event'?eventById.get(step.refId):taskById.get(step.refId));
  const alive=linked&&!linked.cancelled,done=alive&&(kind==='event'?step.done===true:linked.done===true);
  if(alive)return {key,kind,title:kind==='event'?title:linked.title,date:done?(kind==='event'?linked.date:linked.dueDate):day,category:linked.category,time:linked.time||'09:00',refId:linked.id,action:done?'keep':'update'};
  const twin=kind==='task'?list(state.tasks).find(t=>t&&!t.done&&normal(t.title)===normal(title)&&!plan?.steps.some(s=>s.refId===t.id)):null;
  return {key,kind,title,date:twin?.dueDate||day,category:kind==='task'?extra||'Pessoal':undefined,time:'09:00',refId:twin?.id||null,action:twin?'link':'create'};
 }).sort((a,b)=>a.date.localeCompare(b.date));
 return {result,scenario,plan,items};
}
/**
 * Só roda depois da confirmação. Cria ou atualiza tarefas e compromissos de verdade, sem duplicar:
 * o que o plano já criou é atualizado no lugar, o que já foi concluído fica como está.
 */
export function confirmPlan(state,simulation,scenarioKey,{title,selected,time='09:00',planId=null,timeZone='America/Sao_Paulo',today,now=new Date().toISOString()}){
 const {result,scenario,plan,items}=planDraft(state,simulation,scenarioKey,today,{planId}),name=String(title||'').trim().slice(0,80);
 if(!name)throw Error('Dê um nome para a meta.');
 const chosen=items.filter(i=>selected.includes(i.key));if(!chosen.length&&!plan?.steps.some(s=>!s.key))throw Error('Escolha pelo menos uma etapa.');
 let tasks=[...list(state.tasks)],events=[...list(state.events)];const key=plan?.id||newId(),steps=[];
 for(const item of chosen){
  const previous=plan?.steps.find(s=>s.key===item.key),step={id:previous?.id||newId(),key:item.key,kind:item.kind,refId:item.refId,done:item.kind==='event'&&previous?.done===true,linked:previous?.linked===true||item.action==='link'};
  if(item.action==='create'){
   const refId=newId();step.refId=refId;
   if(item.kind==='task')tasks=[{...taskDraft({title:item.title,category:item.category,dueDate:item.date}),id:refId,planId:key},...tasks];
   else events=[...events,{...eventDraft({title:item.title,date:item.date,time,duration:60},{},timeZone),id:refId,planId:key}];
  }else if(item.action==='update'){
   if(item.kind==='task'){if(!step.linked)tasks=tasks.map(t=>t.id===item.refId?taskDraft({title:t.title,category:t.category,dueDate:item.date},t):t);}
   else events=events.map(e=>e.id===item.refId?eventDraft({title:item.title,date:item.date,time,duration:e.duration||60},e,e.timeZone||timeZone):e);
  }
  steps.push(step);
 }
 const own=plan?plan.steps.filter(s=>!s.key):[];
 const next={...(plan||{id:key,createdAt:now}),decision:simulation.decision,title:name,simulationId:simulation.id,scenario:{key:scenario.key,name:scenario.name,sub:scenario.sub,when:scenario.when,start:scenario.start,end:scenario.end||null,costCents:scenario.costCents,monthlyCents:scenario.monthlyCents??null},values:clone(simulation.values),areas:{...result.allowed},flow:scenario.flow.map(([d,c])=>[d,c]),minCents:scenario.minCents,level:scenario.level,conflictCount:scenario.conflicts.length,steps:[...steps,...own],updatedAt:now};
 const saved=saveSimulation(state,simulation,now),future=futureState(saved);
 return {plan:next,created:{tasks:chosen.filter(i=>i.kind==='task'&&i.action==='create').length,events:chosen.filter(i=>i.kind==='event'&&i.action==='create').length,updated:chosen.filter(i=>i.action==='update').length,linked:chosen.filter(i=>i.action==='link').length},
  state:{...saved,tasks,events,future:{...future,simulations:future.simulations.map(s=>s.id===simulation.id?{...s,planId:key}:s.planId===key?{...s,planId:null}:s),plans:plan?future.plans.map(p=>p.id===key?next:p):[next,...future.plans]}}};
}
/** Etapas com os dados atuais da Rotina e da Agenda. O plano não guarda cópia. */
export function planSteps(state,plan){
 const tasks=new Map(list(state.tasks).map(t=>[t.id,t])),events=new Map(list(state.events).map(e=>[e.id,e]));
 return plan.steps.map(s=>{const ref=s.kind==='event'?events.get(s.refId):tasks.get(s.refId);if(!ref||ref.cancelled)return null;return {...s,title:ref.title,date:s.kind==='event'?ref.date:ref.dueDate||'',time:ref.time||'',done:s.kind==='event'?s.done===true:ref.done===true};}).filter(Boolean).sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'));
}
export function planProgress(state,plan){const steps=planSteps(state,plan),done=steps.filter(s=>s.done).length;return {steps,done,total:steps.length,percent:steps.length?Math.round(done/steps.length*100):0,next:steps.find(s=>!s.done)||null};}
const changePlan=(state,planId,change)=>{const future=futureState(state);if(!future.plans.some(p=>p.id===planId))throw Error('Este plano não está mais disponível.');return withFuture(state,{...future,plans:future.plans.map(p=>p.id===planId?change(p):p)});};
export const renamePlan=(state,planId,title)=>{const name=String(title||'').trim().slice(0,80);if(!name)throw Error('Dê um nome para a meta.');return changePlan(state,planId,p=>({...p,title:name}));};
const stepOf=(state,planId,stepId)=>{const plan=futureState(state).plans.find(p=>p.id===planId),step=plan?.steps.find(s=>s.id===stepId);if(!step)throw Error('Esta etapa não está mais disponível.');return step;};
export function setStepDone(state,planId,stepId,done){
 const step=stepOf(state,planId,stepId);
 if(step.kind==='task')return {...state,tasks:list(state.tasks).map(t=>t.id===step.refId?{...t,done,priority:t.priority===true&&!done}:t)};
 return changePlan(state,planId,p=>({...p,steps:p.steps.map(s=>s.id===stepId?{...s,done}:s)}));
}
export function setStepDate(state,planId,stepId,date){
 const step=stepOf(state,planId,stepId);if(!validCalendarDate(date))throw Error('Informe uma data válida.');
 return step.kind==='task'?{...state,tasks:list(state.tasks).map(t=>t.id===step.refId?{...t,dueDate:date}:t)}:{...state,events:list(state.events).map(e=>e.id===step.refId?{...e,date}:e)};
}
export function setStepTitle(state,planId,stepId,title){
 const step=stepOf(state,planId,stepId),name=String(title||'').trim().slice(0,100);if(!name)throw Error('Escreva a etapa.');
 return step.kind==='task'?{...state,tasks:list(state.tasks).map(t=>t.id===step.refId?{...t,title:name}:t)}:{...state,events:list(state.events).map(e=>e.id===step.refId?{...e,title:name}:e)};
}
export function addPlanStep(state,planId,{title,date=''}){
 const refId=newId(),task={...taskDraft({title,category:'Pessoal',dueDate:date}),id:refId,planId};
 return changePlan({...state,tasks:[task,...list(state.tasks)]},planId,p=>({...p,steps:[...p.steps,{id:newId(),key:'',kind:'task',refId,done:false,linked:false}]}));
}
const dropRefs=(state,steps)=>{const mine=steps.filter(s=>!s.linked),tasks=new Set(mine.filter(s=>s.kind==='task').map(s=>s.refId)),events=new Set(mine.filter(s=>s.kind==='event'&&!s.done).map(s=>s.refId));return {...state,tasks:list(state.tasks).filter(t=>t.done||!tasks.has(t.id)),events:list(state.events).map(e=>events.has(e.id)?{...e,cancelled:true}:e)};};
export function removePlanStep(state,planId,stepId){const step=stepOf(state,planId,stepId);return changePlan(dropRefs(state,[step]),planId,p=>({...p,steps:p.steps.filter(s=>s.id!==stepId)}));}
export function removePlan(state,planId,{keepItems=false}={}){
 const future=futureState(state),plan=future.plans.find(p=>p.id===planId);if(!plan)throw Error('Este plano não está mais disponível.');
 return withFuture(keepItems?state:dropRefs(state,plan.steps),{...future,plans:future.plans.filter(p=>p.id!==planId),simulations:future.simulations.map(s=>s.planId===planId?{...s,planId:null}:s)});
}
/** Compara o plano salvo com os dados de hoje. Só avisa: nada muda sem confirmação. */
export function planReview(state,plan,today){
 const reasons=[];let minCents=null;
 if(plan.areas.finance&&plan.minCents!==null){
  const base=financialBase(state,today,plan.values,{horizonMonths:DECISIONS[plan.decision].horizon,exceptPlans:p=>p.decision===plan.decision});
  if(base.ready){const run=applyFlow(base,plan.flow),floor=reais(plan.values.piso),level=run.minCents<0?'negative':run.minCents<floor?'low':'ok';minCents=run.minCents;if(level!==plan.level||Math.abs(run.minCents-plan.minCents)>=10000)reasons.push({kind:'finance',before:plan.minCents,after:run.minCents,level});}
 }
 if(['viagem','compra'].includes(plan.decision)&&plan.scenario.start>=today){const now=conflicts(state,plan.scenario.start,plan.scenario.end||plan.scenario.start,plan.areas,{ignorePlans:p=>p.decision===plan.decision}).length;if(now>(plan.conflictCount||0))reasons.push({kind:'agenda',before:plan.conflictCount||0,after:now});}
 return {changed:reasons.length>0,reasons,minCents};
}
