import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_OFFERS,validateCatalog,loadPlans,planOf,sellable,signupOffer} from '../server/catalog.mjs';
import {entitlement} from '../server/usage.mjs';
import {plansMarkup} from '../dist/platform.mjs';
import {priceText,savings,saleOffers} from '../dist/plan-offers.mjs';

const db=rows=>({prepare:()=>({all:async()=>({results:rows})})}),DAY=86400000;
test('catálogo: um plano em três períodos, com os preços aprovados e o anual primeiro',()=>{
 assert.deepEqual(DEFAULT_OFFERS.map(o=>[o.id,o.days,o.priceCents,o.installments,o.onSale,o.appMonthly,o.whatsappMonthly]),[
  ['mentra_anual',365,58800,12,true,null,null],['mentra_trimestral',90,19500,3,true,null,null],['mentra_mensal',30,9900,1,true,null,null]]);
 assert.deepEqual(DEFAULT_OFFERS.map(priceText).map(t=>t.replaceAll('\u00a0',' ')),['12x de R$ 49 (R$ 588 por ano)','3x de R$ 65 (R$ 195 por trimestre)','R$ 99 por mês']);
 assert.deepEqual(DEFAULT_OFFERS.map(o=>savings(o,DEFAULT_OFFERS)),[60000,10200,0]);
 assert.deepEqual(validateCatalog(DEFAULT_OFFERS),DEFAULT_OFFERS);
 const change=(key,value)=>DEFAULT_OFFERS.map((o,i)=>i?o:{...o,[key]:value});
 for(const value of [0,-1,1.5,1000001,NaN,'500',undefined])assert.throws(()=>validateCatalog(change('appMonthly',value)));
 for(const value of [-1,1.5,1000001,undefined])assert.throws(()=>validateCatalog(change('whatsappMonthly',value)));
 for(const value of [0,99,-1,2990.5,10000001,undefined,null,'2990'])assert.throws(()=>validateCatalog(change('priceCents',value)));
 assert.throws(()=>validateCatalog(change('priceCents',58805)),/dividir certo em 12/);
 assert.throws(()=>validateCatalog(change('onSale','sim')));assert.throws(()=>validateCatalog(DEFAULT_OFFERS.map(o=>({...o,onSale:false}))));
 assert.throws(()=>validateCatalog(DEFAULT_OFFERS.slice(1)));assert.throws(()=>validateCatalog([...DEFAULT_OFFERS.slice(1),DEFAULT_OFFERS[1]]));
 // Id, nome, dias e parcelas vêm do código, não do painel.
 assert.equal(validateCatalog(change('days',7))[0].days,365);assert.equal(validateCatalog(change('installments',2))[0].installments,12);
});
test('planos anteriores ficam à parte, fora da venda e com o limite que estava no painel',async()=>{
 const old=[{id:'essencial',days:30,monthlyRequests:2500},{id:'plus',days:90,monthlyRequests:2000},{id:'premium',days:365,monthlyRequests:2000}];
 const {offers,plans,revision}=await loadPlans(db([{key:'plans',value:JSON.stringify(old),updated_at:5}]));
 assert.equal(revision,0);assert.deepEqual(offers,DEFAULT_OFFERS);
 assert.equal(planOf(plans,{plan:'essencial',offer:null}).monthlyRequests,2500);
 assert.equal(planOf(plans,{plan:'essencial',offer:'mentra_mensal'}).priceCents,9900);
 for(const id of ['essencial','plus','premium'])assert.equal(sellable(plans,id),null,id);
 assert.equal(signupOffer(plans,'plus').id,'mentra_trimestral','aba aberta antes da troca de planos');assert.equal(signupOffer(plans,'nada'),null);
});
test('limites em vigor: teste grátis, plano contratado e plano anterior',async()=>{
 const {plans}=await loadPlans(db([])),now=Date.UTC(2027,0,10),end=now+7*DAY;
 const trial=entitlement({plan:'premium',offer:'mentra_anual',trial_ends_at:end,current_period_end:end},plans,now);
 assert.deepEqual([trial.kind,trial.limits.app,trial.limits.whatsapp,trial.period],['trial',null,null,'trial:'+end]);
 assert.deepEqual(entitlement({offer:'mentra_mensal',trial_ends_at:end,current_period_end:end+30*DAY},plans,now).limits,{app:null,whatsapp:null},'pagou durante o teste');
 // plan='premium' sem oferta é o Anual anterior.
 const old=entitlement({plan:'premium',offer:null,trial_ends_at:end,current_period_end:end},plans,now);
 assert.deepEqual([old.kind,old.pooled],['legacy',2000]);
 assert.equal(entitlement({plan:'x'},plans,now),null);
});
test('tela Planos: parcela com o total, desconto, uso por canal e pagamento só no cartão',t=>{
 globalThis.mentraPlatform={user:{name:'Ana'},billing:{cardEnabled:true,trialEligible:true,trialDays:7}};t.after(()=>{delete globalThis.mentraPlatform;});
 const plans=DEFAULT_OFFERS,usage={kind:'plan',app:12,whatsapp:3,limits:{app:1700,whatsapp:300}};
 const html=plansMarkup({plan:'mentra_mensal',status:'active',current_period_end:Date.now()+DAY},plans.map(p=>({...p,name:p.name+'<img src=x onerror=bad>'})),usage,true);
 assert.match(html,/12 de 1\.700 respostas da IA no app e 3 de 300 no WhatsApp/);assert.match(html,/De <s>R\$\s1\.188<\/s><\/span> <span class="plan-price-now">por <strong>12x de R\$\s49<\/strong><\/span> <small>R\$\s588 por ano, com R\$\s600 de desconto/);
 assert.match(html,/R\$\s99<\/strong> <small>por mês/);assert.doesNotMatch(html,/<img src=x|undefined|NaN/);
 assert.ok(html.indexOf('3x de')<html.indexOf('12x de'),'do mais curto ao mais longo, como no site');assert.match(html,/Mensagens sem limite, no app e no WhatsApp/);
 assert.doesNotMatch(plansMarkup({plan:'mentra_mensal',status:'active'},plans,{kind:'plan',app:12,whatsapp:3,limits:{app:null,whatsapp:null}},true),/null|undefined|Neste mês/);
 assert.match(html,/data-choose-plan="mentra_trimestral">Escolher o plano Trimestral/);assert.doesNotMatch(html,/\bPIX\b|data-platform-plan/);
 assert.match(html,/id="card-form"/);assert.ok(html.indexOf('data-choose-plan')<html.indexOf('id="card-form"'),'primeiro o período, depois o cartão');
 assert.equal(saleOffers([{...plans[0],onSale:false},plans[1]]).length,1,'o que está fora da venda não aparece');
});
