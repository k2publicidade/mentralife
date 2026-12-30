import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {trialDay,trialMessage,trialChatMessage,organized,TRIAL_URL} from '../dist/trial-guide.mjs';
import {billingNoticeMarkup} from '../dist/plan-offers.mjs';
import {DAILY_URL,dailyMessage} from '../dist/daily-message.mjs';
import {reminderPlan} from '../server/reminder-plan.mjs';

const zone='America/Sao_Paulo',trial={inTrial:true,trialDays:7,trialEndsAt:Date.parse('2027-01-17T17:00:00Z'),name:'Ana Souza',renews:true,future:true};
const state={records:[{type:'expense'},{type:'expense'},{type:'income'}],events:[{},{cancelled:true}],documents:[{trashed:true}],messages:[]};
test('mensagens dos 7 dias: dia do calendário, textos e contagem real, sem falar de pagamento',()=>{
 for(let n=1;n<=7;n++)assert.equal(trialDay(trial,`2027-01-${9+n}`,zone),n);
 assert.equal(trialDay(trial,'2027-01-09',zone),0);assert.equal(trialDay(trial,'2027-01-17',zone),0);assert.equal(trialDay({inTrial:false},'2027-01-12',zone),0);
 assert.equal(organized(state),'2 gastos e 1 compromisso');
 assert.match(trialMessage(1,{name:'Ana Souza'}),/^Oi, Ana! Eu sou a Mentra.*“gastei 30 no almoço”/);
 assert.match(trialMessage(4,{state}),/já organizamos: 2 gastos e 1 compromisso\./);assert.match(trialMessage(4,{name:'Ana'}),/^Oi, Ana/,'sem nada registrado, não inventa resumo');
 assert.match(trialMessage(5,{name:'Ana Souza'}),/^Ana, estou adorando organizar a vida com você!/);
 assert.equal(trialMessage(6),'');assert.match(trialMessage(6,{future:true}),/sonho/);assert.doesNotMatch(trialMessage(7,{state,renews:false}),/Amanhã/);
 for(let n=1;n<=7;n++){const text=trialMessage(n,{name:'Ana',state,future:true});assert.ok(text.length<=200,'cabe inteira no aviso');assert.doesNotMatch(text,/R\$|cobran|plano|pag|cancel|teste grátis/i);}
});
test('no teste, a mensagem da Mentra ocupa o lugar da frase das 8h: uma por dia, e depois volta a frase',()=>{
 const now=Date.parse('2027-01-10T18:00:00Z'),plan=reminderPlan(state,{timeZone:zone},now,trial),plain=reminderPlan(state,{timeZone:zone},now);
 assert.deepEqual(plan.map(p=>p.key),plain.map(p=>p.key),'mesma chave: nunca saem duas');
 assert.equal(plan[0].body,trialMessage(2));assert.ok(plan.slice(0,6).every(p=>p.url===TRIAL_URL));assert.match(plan[3].body,/^Ana, estou adorando/);
 assert.equal(plan[6].url,DAILY_URL);assert.equal(plan[6].body,dailyMessage('2027-01-17'));
 assert.equal(reminderPlan(state,{timeZone:zone,daily:false},now,trial).length,0);
});
test('na conversa, a mensagem do dia entra uma vez só',()=>{
 const at={date:'2027-01-14',zone,name:'Ana',state},m=trialChatMessage(trial,at);assert.equal(m.day,5);
 assert.equal(trialChatMessage(trial,{...at,state:{...state,messages:[m]}}),null);assert.equal(trialChatMessage({...trial,inTrial:false},at),null);
 assert.doesNotMatch(readFileSync(new URL('../dist/app.js',import.meta.url),'utf8'),/trialGuideMarkup/,'nada fixo em Hoje');
});
test('avisos na página: só renovação anual e mudança dos planos antigos',()=>{
 const base={card:{last4:'1111'},nextCharge:{name:'Anual',cents:58800,days:365,installments:12,at:0}};
 assert.match(billingNoticeMarkup({...base,notice:{kind:'annual',at:Date.now()}}),/cancele antes dessa data/);assert.match(billingNoticeMarkup({notice:{kind:'legacy',at:0}}),/só cobramos se você escolher/);assert.equal(billingNoticeMarkup({}),'');
});
