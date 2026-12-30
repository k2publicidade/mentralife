import test from 'node:test';
import assert from 'node:assert/strict';
import {trialDay,trialMessage,trialGuideMarkup,organized} from '../dist/trial-guide.mjs';
import {billingNoticeMarkup} from '../dist/plan-offers.mjs';

const DAY=86400000,now=Date.UTC(2027,0,10,12),billing=day=>({inTrial:true,trialDays:7,trialEndsAt:now+(8-day)*DAY-1000,nextCharge:{}});
const state={records:[{type:'expense'},{type:'expense'},{type:'income'}],events:[{},{cancelled:true}],documents:[{trashed:true}]};
test('roteiro dos 7 dias: dia certo, textos aprovados e contagem real',()=>{
 for(let day=1;day<=7;day++)assert.equal(trialDay(billing(day),now),day);
 assert.equal(trialDay({inTrial:false},now),0);assert.equal(organized(state),'2 gastos e 1 compromisso');
 assert.match(trialMessage(1,{name:'Ana Souza'}),/^Oi, Ana! Eu sou a Mentra.*“gastei 30 no almoço”/);
 assert.match(trialMessage(4,{state}),/já organizamos: 2 gastos e 1 compromisso\./);
 assert.match(trialMessage(4,{name:'Ana'}),/^Oi, Ana/,'sem nada registrado, não inventa resumo');
 assert.equal(trialMessage(5),'');assert.equal(trialMessage(6),'');assert.match(trialMessage(6,{future:true}),/sonho/);
 assert.match(trialGuideMarkup({user:{id:'u'},billing:billing(6),future:{enabled:true}},{},now),/#\/futuro/);assert.equal(trialGuideMarkup({user:{id:'u'},billing:{...billing(6),notice:{kind:'trial'}},future:{enabled:true}},{},now),'','uma coisa de cada vez');
 assert.doesNotMatch(trialMessage(7,{state,renews:false}),/Amanhã/);
 const html=trialGuideMarkup({user:{id:'u',name:'<b>Ana'},billing:billing(1)},{},now);assert.match(html,/DIA 1 DE 7/);assert.doesNotMatch(html,/<b>/);
 assert.equal(trialGuideMarkup({user:{},billing:{}},{},now),'');
});
test('aviso único antes da cobrança: acolhedor, com data, valor, total e como cancelar',()=>{
 const base={notice:{kind:'trial',at:now},card:{last4:'1111'},nextCharge:{name:'Anual',cents:58800,days:365,installments:12,at:now}};
 const html=billingNoticeMarkup(base,{name:'Ana'});assert.match(html,/Ana, estou adorando organizar a vida com você!/);assert.match(html,/A partir de domingo, 10 de janeiro, a gente continua junto no plano Anual, 12x de R\$\s49 \(R\$\s588 por ano\)\. Você muda ou cancela quando quiser, em Planos\./);assert.match(html,/data-notice-seen/);
 assert.match(billingNoticeMarkup({...base,nextCharge:null}),/Nada será cobrado/);assert.match(billingNoticeMarkup({notice:{kind:'legacy',at:now}}),/só cobramos se você escolher/);assert.equal(billingNoticeMarkup({}),'');
});
