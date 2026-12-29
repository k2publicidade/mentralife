import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_OFFERS,validateCatalog,loadPlans,planOf,sellable,signupOffer} from '../server/catalog.mjs';
import {entitlement} from '../server/usage.mjs';
import {plansMarkup} from '../dist/platform.mjs';
import {tiersOf} from '../dist/plan-offers.mjs';

const db=rows=>({prepare:()=>({all:async()=>({results:rows})})}),DAY=86400000;
test('catálogo: três planos, mensal e anual, com os preços e limites aprovados',()=>{
 assert.deepEqual(DEFAULT_OFFERS.map(o=>[o.id,o.days,o.priceCents,o.onSale,o.appMonthly,o.whatsappMonthly,o.futureMonthly]),[
  ['essencial_mensal',30,4990,true,500,0,0],['essencial_anual',365,49900,true,500,0,0],
  ['completo_mensal',30,9990,true,1700,300,0],['completo_anual',365,99900,false,1700,300,0],
  ['premium_mensal',30,14990,false,3000,800,30],['premium_anual',365,149900,false,3000,800,30]]);
 assert.deepEqual(validateCatalog(DEFAULT_OFFERS),DEFAULT_OFFERS);
 const change=(key,value)=>DEFAULT_OFFERS.map((o,i)=>i?o:{...o,[key]:value});
 for(const value of [0,-1,1.5,1000001,NaN,'500'])assert.throws(()=>validateCatalog(change('appMonthly',value)));
 for(const value of [-1,1.5,1000001,null])assert.throws(()=>validateCatalog(change('whatsappMonthly',value)));
 for(const value of [0,99,-1,2990.5,10000001,undefined,null,'2990'])assert.throws(()=>validateCatalog(change('priceCents',value)));
 assert.throws(()=>validateCatalog(change('onSale','sim')));assert.throws(()=>validateCatalog(DEFAULT_OFFERS.map(o=>({...o,onSale:false}))));
 assert.throws(()=>validateCatalog(DEFAULT_OFFERS.slice(1)));assert.throws(()=>validateCatalog([...DEFAULT_OFFERS.slice(1),DEFAULT_OFFERS[1]]));
 // Id, nome e dias vêm do código, não do painel.
 assert.equal(validateCatalog(change('days',7))[0].days,30);
});
test('planos anteriores ficam à parte, fora da venda e com o limite que estava no painel',async()=>{
 const old=[{id:'essencial',days:30,monthlyRequests:2500},{id:'plus',days:90,monthlyRequests:2000},{id:'premium',days:365,monthlyRequests:2000}];
 const {offers,plans,revision}=await loadPlans(db([{key:'plans',value:JSON.stringify(old),updated_at:5}]));
 assert.equal(revision,0);assert.deepEqual(offers,DEFAULT_OFFERS);
 assert.equal(planOf(plans,{plan:'essencial',offer:null}).monthlyRequests,2500);
 assert.equal(planOf(plans,{plan:'essencial',offer:'essencial_mensal'}).priceCents,4990);
 for(const id of ['essencial','plus','premium','premium_mensal','completo_anual'])assert.equal(sellable(plans,id),null,id);
 assert.equal(signupOffer(plans,'plus').id,'completo_mensal','aba aberta antes da troca de planos');assert.equal(signupOffer(plans,'nada'),null);
 assert.equal(signupOffer(plans,'premium_mensal'),null);
});
test('limites em vigor: teste do Completo, plano contratado e plano anterior',async()=>{
 const {plans}=await loadPlans(db([])),now=Date.UTC(2027,0,10),end=now+7*DAY;
 const trial=entitlement({plan:'essencial',offer:'essencial_mensal',trial_ends_at:end,current_period_end:end},plans,now);
 assert.deepEqual([trial.kind,trial.tier,trial.limits.app,trial.limits.whatsapp,trial.period],['trial','completo',400,100,'trial:'+end]);
 // Pagou durante o teste: o Completo já vale; o Essencial mantém o WhatsApp até o fim dos dias grátis.
 assert.equal(entitlement({offer:'completo_mensal',trial_ends_at:end,current_period_end:end+30*DAY},plans,now).limits.whatsapp,300);
 assert.equal(entitlement({offer:'essencial_mensal',trial_ends_at:end,current_period_end:end+30*DAY},plans,now).limits.whatsapp,100);
 assert.equal(entitlement({offer:'essencial_mensal',trial_ends_at:end,current_period_end:end+30*DAY},plans,end+1).limits.whatsapp,0);
 assert.equal(entitlement({offer:'premium_anual',current_period_end:end},plans,now).limits.futureMonthly,30);
 // plan='premium' sem oferta é o Anual anterior, não o Premium.
 const old=entitlement({plan:'premium',offer:null,trial_ends_at:end,current_period_end:end},plans,now);
 assert.deepEqual([old.kind,old.pooled,old.limits.futureMonthly],['legacy',2000,0]);
 assert.equal(entitlement({plan:'x'},plans,now),null);
});
test('tela Planos: preço mensal e anual, uso por canal e PIX só no mesmo plano',()=>{
 const plans=DEFAULT_OFFERS.filter(o=>o.onSale),usage={kind:'plan',app:12,whatsapp:0,limits:{app:500,whatsapp:0}};
 const html=plansMarkup({plan:'essencial_mensal',status:'active',current_period_end:Date.now()+DAY},plans.map(p=>({...p,description:'<img src=x onerror=bad>'})),usage,true);
 assert.match(html,/12 de 500 respostas da IA no app\./);assert.match(html,/R\$\s49,90<\/strong> <small>por mês/);assert.match(html,/ou R\$\s499 por ano: pague 10 meses e use 12/);
 assert.match(html,/Até 300 respostas pelo WhatsApp por mês/);assert.doesNotMatch(html,/Premium|<img src=x|undefined|NaN/);
 assert.match(html,/data-platform-plan="essencial_anual" >Renovar 1 ano com PIX · R\$\s499,00/);assert.match(html,/data-platform-plan="completo_mensal" disabled/);
 assert.match(plansMarkup({plan:'plus',status:'expired'},plans,{},true),/data-platform-plan="completo_mensal" >Pagar 1 mês com PIX · R\$\s99,90/);
 assert.equal(tiersOf(DEFAULT_OFFERS).length,2,'o que está fora da venda não aparece');
});
