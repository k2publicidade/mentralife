import {saveFile} from './file-save.mjs';
import {accountRecoveryJson} from './backup.mjs';
import {setTimeZone} from './time.mjs';
import {startPlatform,api,send} from './platform.mjs';
import {accountState} from './account-state.mjs';
import {openDraftStore,memoryDraftStore} from './draft-store.mjs';
import {createSyncController} from './sync-controller.mjs';
import {installSyncUI} from './sync-ui.mjs';
import {installPlanPrompt} from './plan-prompt.mjs';
import {installGate} from './access-gate.mjs';
import {cardPayload,maskCardInput,planPayload,consentPrice} from './card-ui.mjs';
try{
 const platform=await startPlatform();
 if(platform){
  // A linha da empresa é das telas sem login; dentro da conta, os dados ficam em Meu espaço → Sobre e contato.
  document.querySelector('.company-line')?.remove();
  platform.data=accountState(platform.data,platform.user);window.mentraPlatform=platform;void globalThis.mentraNativeCalendar?.resume().catch(()=>{});void globalThis.mentraNativePush?.resume().catch(()=>{});setTimeZone(platform.data.profile.timeZone||'');
  let store;try{store=await openDraftStore();}catch{store=memoryDraftStore();}
  let syncUI;
  if(platform.accessLocked){
   // Sem plano ativo o app não abre: fica a página do cartão. Cópias locais não enviadas continuam no aparelho.
   let notice='';try{const raw=sessionStorage.getItem('mentra-account-notice');if(raw){sessionStorage.removeItem('mentra-account-notice');const note=JSON.parse(raw);if(Date.now()-note.at<120000)notice=note.message;}}catch{}
   installGate(platform,{root:document.querySelector('#app'),send,store,notice});
   syncUI={update(){},runAfterSync:async action=>{await action();return true;},clearCopies:()=>store.clearUser(platform.user.id)};
  }else{
  const sync=createSyncController({userId:platform.user.id,revision:platform.revision,store,write:payload=>api('state',{method:'PUT',body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)}),onStatus:value=>syncUI?.update(value)});
  window.mentraSave=sync;
  await import('./app.js');
  syncUI=await installSyncUI({sync,store,platform,api,send});syncUI.update(sync.status());
  // Confirmação de ações que recarregam a página sem sair da conta (arrependimento, apagar dados).
  try{const raw=sessionStorage.getItem('mentra-account-notice');if(raw){sessionStorage.removeItem('mentra-account-notice');const note=JSON.parse(raw);if(Date.now()-note.at<120000)setTimeout(()=>{const box=document.querySelector('#account-error')||document.querySelector('#billing-error')||document.querySelector('#payment-error');if(box){box.textContent=note.message;box.classList.add('form-success');}},300);}}catch{}
  // Sem plano ativo, toda entrada na conta (login ou abertura do app) mostra o convite para ativar o plano.
  installPlanPrompt(platform);
  }
  // Cartão: máscaras ao digitar, teste grátis, troca de cartão e assinatura com renovação automática.
  document.addEventListener('input',event=>{if(event.target.closest?.('#card-form'))maskCardInput(event.target);});
  document.addEventListener('change',event=>{const form=event.target.name==='plan'&&event.target.closest?.('#card-form,#plan-form');if(form)consentPrice(form,platform.plans||[]);});
  const reloadWith=message=>{try{sessionStorage.setItem('mentra-account-notice',JSON.stringify({message,at:Date.now()}));}catch{}location.reload();};
  document.addEventListener('submit',async event=>{
   const form=event.target;
   if(form.id==='card-form'){
    event.preventDefault();event.stopImmediatePropagation();
    const target=form.querySelector('#card-error'),button=form.querySelector('button[type="submit"]'),mode=form.dataset.mode;
    if(!form.reportValidity())return;
    target.textContent='';button.disabled=true;const label=button.textContent;button.textContent='Verificando o cartão…';
    try{
     const result=await send(mode==='trial'?'card/trial':'card',cardPayload(form));
     if(platform.accessLocked&&(mode==='trial'||result.charged))history.replaceState(null,'','#/hoje');
     reloadWith(mode==='trial'?`Pronto! Seus ${Math.round((result.trialEndsAt-Date.now())/86400000)} dias grátis começaram.`:result.charged?'Pagamento aprovado no cartão. Seu acesso foi liberado.':result.pending?'Cartão salvo. A cobrança está em análise pela operadora; avisaremos aqui quando for confirmada.':'Cartão salvo. A renovação automática está ativa.');
    }catch(error){target.textContent=error.message;button.disabled=false;button.textContent=label;}
    return;
   }
   if(form.id==='plan-form'){
    event.preventDefault();event.stopImmediatePropagation();
    const target=form.querySelector('#plan-form-error'),button=form.querySelector('button[type="submit"]');
    if(!form.reportValidity())return;
    target.textContent='';button.disabled=true;
    try{
     const result=await send('card/plan',planPayload(form));
     if(platform.accessLocked&&result.charged)history.replaceState(null,'','#/hoje');
     reloadWith(result.startsAt?`Tudo certo. A troca vale a partir de ${new Date(result.startsAt).toLocaleDateString('pt-BR')}, na próxima cobrança.`:result.charged?'Pagamento aprovado no cartão. Seu acesso foi liberado.':'A cobrança está em análise pela operadora. Assim que for confirmada, seu acesso é liberado.');
    }catch(error){target.textContent=error.message;button.disabled=false;}
    return;
   }
   if(form.id==='platform-withdraw'){event.preventDefault();const target=document.querySelector('#account-error');try{const result=await send('six7pay/withdraw',{confirm:true});try{sessionStorage.setItem('mentra-account-notice',JSON.stringify({message:`Pedido de arrependimento registrado. Protocolo ${result.protocol}. ${result.status==='refunded'?'O estorno foi feito.':'O estorno será concluído pela nossa equipe.'}`,at:Date.now()}));}catch{}location.reload();}catch(error){if(target)target.textContent=error.message;}return;}
   if(form.id==='platform-erase'){event.preventDefault();const payload={password:new FormData(form).get('password'),confirmed:true};try{await syncUI.runAfterSync(async()=>{await send('account/erase',payload,'POST');await syncUI.clearCopies();await globalThis.mentraNativeClearCache?.();try{sessionStorage.setItem('mentra-account-notice',JSON.stringify({message:'Seus dados foram apagados. A conta continua ativa.',at:Date.now()}));}catch{}location.reload();});}catch(error){const target=document.querySelector('#account-error');if(target)target.textContent=error.message;}return;}
   if(!['platform-password','platform-delete'].includes(form.id))return;event.preventDefault();const payload=Object.fromEntries(new FormData(form));if(form.id==='platform-delete')payload.confirmed=true;
   try{await syncUI.runAfterSync(async()=>{await send(form.id==='platform-password'?'account/password':'account',payload,form.id==='platform-password'?'POST':'DELETE');await syncUI.clearCopies();if(form.id==='platform-delete')await globalThis.mentraNativeClearCache?.();try{sessionStorage.setItem('mentra-auth-notice',JSON.stringify({message:form.id==='platform-password'?'Senha alterada. Entre com a nova senha.':'Conta excluída. Obrigado por ter usado a Mentra.',at:Date.now()}));}catch{}location.reload();});}
   catch(error){const target=document.querySelector('#account-error');if(target)target.textContent=error.message;}
  },true);
  document.addEventListener('click',async event=>{
   const cardAction=event.target.closest?.('[data-card-action]');
   if(cardAction){
    const action=cardAction.dataset.cardAction,target=document.querySelector('#billing-error');
    const ask={'renew-off':'Cancelar a renovação automática? Seu acesso continua até o fim do período atual e nada mais será cobrado no cartão.','remove':'Remover o cartão? A renovação automática será cancelada.'}[action];
    if(ask&&!confirm(ask))return;
    cardAction.disabled=true;
    try{
     if(action==='remove')await send('card',{},'DELETE');else await send('card/renewal',{autoRenew:action==='renew-on'});
     reloadWith({'renew-off':'Renovação automática cancelada. Nada mais será cobrado no cartão.','renew-on':'Renovação automática reativada.','remove':'Cartão removido e renovação automática cancelada.'}[action]);
    }catch(error){if(target)target.textContent=error.message;cardAction.disabled=false;}
    return;
   }
   if(event.target.closest('[data-account="backup"]')){try{await syncUI.runAfterSync(async()=>{const snapshot=await api('state');await saveFile('mentra-copia-restauracao.json',accountRecoveryJson(snapshot,platform.user),'application/json');});}catch(error){const target=document.querySelector('#account-error');if(target)target.textContent=error.message;}return;}
   if(event.target.closest('[data-account="export"]')){try{await syncUI.runAfterSync(async()=>{const data=await api('account/export');await saveFile('mentra-meus-dados.json',JSON.stringify(data,null,2),'application/json');});}catch(error){const target=document.querySelector('#account-error');if(target)target.textContent=error.message;}return;}
   const consent=event.target.closest('[data-consent]');
   if(consent){const target=document.querySelector('#account-error');consent.disabled=true;try{const result=await send('account/consents',{[consent.dataset.consent]:consent.dataset.value==='true'},'POST');Object.assign(platform.user,result.user);if(result.aiFeatures)platform.aiFeatures=result.aiFeatures;window.dispatchEvent(new HashChangeEvent('hashchange'));}catch(error){if(target)target.textContent=error.message;else alert(error.message);}finally{if(consent.isConnected)consent.disabled=false;}return;}
   if(event.target.closest('[data-account="erase-health"]')){const target=document.querySelector('#account-error');if(!confirm('Apagar todos os registros de saúde e bem-estar? Esta ação não pode ser desfeita.'))return;try{if(!globalThis.mentraEraseHealth?.())throw Error('Não foi possível apagar agora. Tente novamente.');if(target)target.textContent='Registros de saúde apagados.';}catch(error){if(target)target.textContent=error.message;}return;}
   const choose=event.target.closest('[data-choose-plan]');
   if(choose){
    if(globalThis.mentraNative)return;
    // Marca o período no primeiro formulário que tem essa escolha e leva a pessoa até ele.
    const option=[...document.querySelectorAll('#plan-form input[name="plan"],#card-form input[name="plan"]')].find(x=>x.value===choose.dataset.choosePlan),form=option?.form;
    if(!form)return;option.checked=true;consentPrice(form,platform.plans||[]);for(let box=form.closest('details');box;box=box.parentElement?.closest('details'))box.open=true;
    form.scrollIntoView({behavior:'smooth',block:'start'});option.focus({preventScroll:true});return;
   }
   const button=event.target.closest('[data-platform-plan]');if(!button)return;button.disabled=true;
   const feedback=document.querySelector('#payment-error');if(feedback)feedback.textContent='';
   try{await syncUI.runAfterSync(async()=>{
    await send('subscription',{plan:button.dataset.platformPlan});location.reload();
   });}catch(error){if(feedback)feedback.textContent=error.message;}finally{if(button.isConnected)button.disabled=false;}
  });
 }
}catch(error){document.querySelector('#app').textContent='Não foi possível abrir sua conta: '+error.message;}
