import test from 'node:test';
import assert from 'node:assert/strict';
import {TRIP,fictionalAccount,simulation} from './fixtures/future-account.mjs';
import {createFutureUI,futureEnabled} from '../dist/future-ui.mjs';
import {setConsent,saveSimulation,futureState} from '../dist/future-core.mjs';
function setup(state,route='futuro'){
 const box={state,route,modal:'',toast:''};const button=(text,action,style='primary',extra='')=>`<button class="${style}" data-action="${action}" ${extra}>${text}</button>`;
 globalThis.document={querySelector:()=>null};
 const ui=createFutureUI({getState:()=>box.state,setState:v=>{box.state=v;},save:()=>box.saveOk!==false,toast:t=>{box.toast=t;},render(){},modal:(t,b)=>{box.modal=t+b;},closeModal(){box.modal='';},button,link:(t,p)=>`<a href="#/${p}">${t}</a>`,icon:()=>'',heading:(a,b,c)=>a+b+c,getRoute:()=>box.route,goTo:r=>{box.route=r;}});
 return {box,ui};
}
test('a área só aparece quando o servidor libera',()=>{try{globalThis.mentraPlatform={};assert.equal(futureEnabled(),false);globalThis.mentraPlatform={future:{enabled:true}};assert.equal(futureEnabled(),true);}finally{delete globalThis.mentraPlatform;}});
test('sem autorização, nenhuma tela de simulação abre; meus planos continuam acessíveis',()=>{
 const state=saveSimulation(fictionalAccount(),simulation('viagem',TRIP));
 for(const route of ['futuro','futuro/nova','futuro/simulacao/sim-viagem'])assert.ok(setup(state,route).ui.renderPage().includes('future-consent-form'),route);
 assert.ok(setup(state,'futuro/planos').ui.renderPage().includes('Histórico'));
});
test('texto da pessoa é escapado em todas as telas',()=>{
 const bad='<img src=x onerror=1>',account=fictionalAccount();account.events[0].title=bad;account.obligations.at(0).title=bad;
 const state=setConsent(saveSimulation(account,{...simulation('viagem',{...TRIP,data:'2026-12-31',dias:30}),question:bad}),true);
 for(const route of ['futuro/planos','futuro/simulacao/sim-viagem']){const html=setup(state,route).ui.renderPage();assert.ok(html.includes('&lt;img'),route);assert.ok(!html.includes('<img src=x'),route);}
});
test('se guardar falhar, o estado anterior volta',()=>{const {box,ui}=setup(setConsent(saveSimulation(fictionalAccount(),simulation('viagem',TRIP)),true));const before=box.state;box.saveOk=false;ui.handleClick('future-confirm-simulation',{id:'sim-viagem'});assert.equal(box.state,before);assert.match(box.toast,/Nada foi alterado/);box.saveOk=true;ui.handleClick('future-confirm-simulation',{id:'sim-viagem'});assert.equal(futureState(box.state).simulations.length,0);});
test('Minha realidade mostra o que está na conta e guarda a reserva sem mudar registros',()=>{
 const before=setConsent(fictionalAccount(),true),{box,ui}=setup(before,'futuro/realidade');assert.ok(ui.renderPage().includes('Reserva desejada'));
 globalThis.FormData=class{constructor(f){this.f=f;}*[Symbol.iterator](){yield* Object.entries(this.f.values);}};
 const send=reserve=>ui.handleSubmit({id:'future-reserve-form',values:{reserve},checkValidity:()=>true});
 send('1.500,50');assert.equal(futureState(box.state).reserve,1500.5);assert.deepEqual([box.state.tasks,box.state.events,box.state.obligations,box.state.accounts],[before.tasks,before.events,before.obligations,before.accounts]);
 send('abc');assert.equal(futureState(box.state).reserve,1500.5);send('');assert.equal(futureState(box.state).reserve,null);
});
