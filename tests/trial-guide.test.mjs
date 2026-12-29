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
 assert.equal(trialMessage(5),'');assert.equal(trialMessage(6),'','dia 6 espera o Mentra Futuro');
 assert.doesNotMatch(trialMessage(7,{state,renews:false}),/Amanhã/);
 const html=trialGuideMarkup({user:{id:'u',name:'<b>Ana'},billing:billing(1)},{},now);assert.match(html,/DIA 1 DE 7/);assert.doesNotMatch(html,/<b>/);
 assert.equal(trialGuideMarkup({user:{},billing:{}},{},now),'');
});
test('aviso antes da cobrança traz data, valor, frequência e como cancelar',()=>{
 const base={notice:{kind:'trial',at:now},card:{last4:'1111'},nextCharge:{name:'Completo mensal',cents:9990,days:30,at:now}};
 const html=billingNoticeMarkup(base,{name:'Ana'});assert.match(html,/Ana, seu teste grátis termina em 10\/01\/2027/);assert.match(html,/Completo mensal continua por R\$\s99,90, no cartão final 1111, e renova a cada mês\. Se não quiser seguir, cancele em Planos/);
 assert.match(billingNoticeMarkup({...base,nextCharge:null}),/nada será cobrado/);assert.match(billingNoticeMarkup({notice:{kind:'legacy',at:now}}),/só cobramos se você escolher/);assert.equal(billingNoticeMarkup({}),'');
});
