// Conta fictícia do teste obrigatório do Mentra Futuro. Nenhum dado real.
import {accountState} from '../../dist/account-state.mjs';
import {saveAccount,createObligation} from '../../dist/finance.mjs';
export const TODAY='2026-12-29';
export const TRIP={custo:4200,data:'2027-01-15',dias:7,piso:2000,guarda:500};
export function fictionalAccount(){
 let state=accountState(null,{name:'Pessoa Fictícia'});const use=r=>{if(!r.ok)throw Error(r.errors.join(' '));state=r.state;};
 use(saveAccount(state,{id:'conta',name:'Conta fictícia',kind:'bank',openingBalanceCents:485000,openingBalanceDate:'2026-12-01'}));
 const month=(title,kind,cents,dueDate)=>use(createObligation(state,{title,kind,cents,dueDate,category:'Outros',accountId:'conta',recurrence:{frequency:'monthly'}}));
 month('Salário','receivable',520000,'2027-01-05');month('Renda extra','receivable',60000,'2027-01-05');
 for(const [title,cents,day] of [['Aluguel',155000,10],['Mercado',90000,12],['Contas da casa',38000,15],['Transporte',42000,18],['Plano de saúde',34000,20],['Lazer e assinaturas',56000,25]])month(title,'payable',cents,`2027-01-${day}`);
 use(createObligation(state,{title:'IPTU',kind:'payable',cents:62000,dueDate:'2027-01-20',category:'Casa',accountId:'conta'}));
 state.events=[['ev1','Apresentação do projeto','2027-01-19'],['ev2','Reunião de condomínio','2027-02-24'],['ev3','Aniversário na família','2027-03-14']].map(([id,title,date])=>({id,title,date,time:'10:00',duration:60,timeZone:'America/Sao_Paulo'}));
 state.tasks=[['ta1','Entregar relatório mensal','2027-01-29'],['ta2','Organizar as fotos','2027-02-10']].map(([id,title,dueDate])=>({id,title,category:'Pessoal',dueDate,done:false,priority:false}));
 state.health.appointments=[{id:'he1',type:'consulta',title:'Motivo que não pode aparecer',date:'2027-01-21',time:'10:00',documentId:'',note:'',done:false}];
 return state;
}
export const simulation=(decision,values,areas={})=>({id:'sim-'+decision,decision,question:'Pergunta fictícia',values,areas:{finance:true,agenda:true,routine:true,documents:true,impulso:true,health:false,...areas}});
