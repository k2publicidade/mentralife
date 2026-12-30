// Entrada da conta sem plano ativo: a página do cartão aparece no lugar do app (decisão de 30/12/2026).
// A trava de verdade está no servidor (accessLocked em server/card.mjs). Aqui, a pessoa começa os dias grátis
// ou volta a assinar e continua podendo exportar os dados, cancelar e excluir a conta.
// No app das lojas não há preço, formulário de cartão nem caminho de compra (Apple 3.1.1 / Google Play).
import {escapeHtml as esc} from './core.mjs';
import {LEGAL,companyMarkup,legalLinksMarkup} from './legal.mjs';
import {billingMarkup,cardFormMarkup} from './card-ui.mjs';
import {accountClosingMarkup} from './platform.mjs';
import {planPromptState} from './plan-prompt.mjs';

const formFor=(platform,mode)=>{const {billing,plans=[],subscription={},user={}}=platform;return cardFormMarkup({mode,plans,selected:billing.scheduledPlan||subscription.plan,needsTerms:!user.termsAccepted,user,billing});};
const switchMarkup=(mode,days)=>mode==='trial'?'<p class="gate-switch">Já usou o teste grátis? <button type="button" class="text-link" data-gate-mode="subscribe">Assinar agora</button></p>':`<p class="gate-switch"><button type="button" class="text-link" data-gate-mode="trial">Voltar para os ${days} dias grátis</button></p>`;

export function gateMarkup(platform,{native=false,mode='trial',notice=''}={}){
 const {billing={},subscription={},user={},plans=[]}=platform,days=Number(billing.trialDays)||LEGAL.trialDays,first=esc(String(user.name||'').trim().split(/\s+/)[0]);
 const fresh=planPromptState(subscription)==='pending',trial=Boolean(billing.trialEligible);
 let title,text,main;
 if(native){
  title=fresh?'Sua conta está criada.':'Seu acesso está pausado.';
  text='Quando a assinatura estiver ativa na sua conta Mentra, o aplicativo abre aqui automaticamente.'+(fresh?'':' Seus dados continuam guardados.');
  main='<section class="card gate-card"><p>Já está com a assinatura ativa?</p><button type="button" class="primary full" data-gate="refresh">Verificar de novo</button></section>';
 }else if(trial){
  title=`Falta só um passo${first?', '+first:''}.`;
  text=`Cadastre seu cartão e a Mentra abre na hora, com tudo liberado por ${days} dias grátis.`;
  main=`<section class="card gate-card">${formFor(platform,mode)}${switchMarkup(mode,days)}</section>`;
 }else{
  title=fresh?`Falta só um passo${first?', '+first:''}.`:`Que bom ver você${first?', '+first:''}.`;
  text=fresh?'Escolha um período e cadastre seu cartão. A Mentra abre assim que o pagamento for aprovado.':'Seu acesso está pausado. Escolha como continuar e tudo volta como você deixou.';
  main=billing.card?billingMarkup({billing,plans,subscription,user})+'<button type="button" class="outline full" data-gate="refresh">Já paguei. Verificar de novo</button>':`<section class="card gate-card">${formFor(platform,'subscribe')}</section>`;
 }
 const points=native?'':`<ul class="gate-points">${(trial?['Tudo liberado, no app e no seu WhatsApp','Mensagens sem limite','Cancele quando quiser, em Planos']:['Tudo liberado, no app e no seu WhatsApp','Mensagens sem limite','Seus dados continuam guardados']).map(x=>`<li>${x}</li>`).join('')}</ul>`;
 return `<div class="portal gate"><header class="portal-nav gate-top"><span class="portal-brand"><img src="assets/mentra-logo-256.webp" width="256" height="256" alt="">mentra <small>LIFE</small></span><button type="button" class="outline" data-gate="logout">Sair</button></header>
<main id="main-content" tabindex="-1"><div class="gate-grid"><div class="gate-intro"><h1>${title}</h1><p>${text}</p>${points}</div><div class="gate-main"><p id="gate-notice" class="notice" role="status"${notice?'':' hidden'}>${esc(notice)}</p>${main}</div></div>
<details class="gate-account"><summary>Minha conta e meus dados</summary><p class="form-help">${esc(user.name)} · ${esc(user.email)}</p><div class="button-row"><button type="button" class="outline" data-account="export">Exportar meus dados</button><button type="button" class="outline" data-account="backup">Baixar cópia para restauração</button></div>${accountClosingMarkup(platform)}</details></main>
<footer>${companyMarkup({heading:'',compact:true,links:!native})}${native?'':legalLinksMarkup()}</footer></div>`;
}

export function installGate(platform,{root,send,store,native=Boolean(globalThis.mentraNative),notice='',reload=()=>location.reload()}){
 root.innerHTML=gateMarkup(platform,{native,notice});
 root.addEventListener('click',async event=>{
  const swap=event.target.closest('[data-gate-mode]');
  if(swap){
   const old=root.querySelector('#card-form'),values=[...old.elements].filter(x=>x.name&&!['checkbox','radio'].includes(x.type)).map(x=>[x.name,x.value]),plan=old.querySelector('input[name="plan"]:checked')?.value,mode=swap.dataset.gateMode;
   const card=old.parentElement;card.innerHTML=formFor(platform,mode)+switchMarkup(mode,Number(platform.billing.trialDays)||LEGAL.trialDays);
   const form=card.querySelector('#card-form');for(const [name,value] of values)form.elements[name].value=value;
   const option=[...form.querySelectorAll('input[name="plan"]')].find(x=>x.value===plan);if(option){option.checked=true;option.dispatchEvent(new Event('change',{bubbles:true}));option.focus();}
   return;
  }
  const button=event.target.closest('[data-gate]');if(!button)return;
  if(button.dataset.gate==='refresh'){reload();return;}
  button.disabled=true;
  try{await send('logout',{});reload();}
  catch(error){const box=root.querySelector('#gate-notice');box.hidden=false;box.textContent=error.message;button.disabled=false;}
 });
}
