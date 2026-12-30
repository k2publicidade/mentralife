// Os 7 dias do teste grátis em Hoje: uma sugestão por dia, com opção de parar.
// O 5º dia é o único aviso de cobrança (billingNoticeMarkup). O 6º convida para o Mentra Futuro.
import {escapeHtml as esc} from './core.mjs';

const DAY=86400000;
export function trialDay(billing,now=Date.now()){
 if(!billing?.inTrial||!billing.trialEndsAt)return 0;
 const total=billing.trialDays||7;
 return Math.min(total,Math.max(1,total-Math.ceil((billing.trialEndsAt-now)/DAY)+1));
}
const plural=(n,one,many)=>`${n.toLocaleString('pt-BR')} ${n===1?one:many}`;
export function organized(state={}){
 const parts=[[(state.records||[]).filter(r=>r.type==='expense').length,'gasto','gastos'],[(state.events||[]).filter(e=>!e.cancelled).length,'compromisso','compromissos'],[(state.documents||[]).filter(d=>!d.trashed).length,'documento','documentos']]
  .filter(([n])=>n>0).map(([n,one,many])=>plural(n,one,many));
 return parts.length>1?parts.slice(0,-1).join(', ')+' e '+parts.at(-1):parts[0]||'';
}
export function trialMessage(day,{name='',state={},renews=true,future=false}={}){
 const first=String(name).trim().split(/\s+/)[0],done=organized(state);
 const start=`Oi${first?', '+first:''}! Eu sou a Mentra e vou cuidar da sua organização com você. Vamos testar? Me conte um gasto de hoje, tipo “gastei 30 no almoço”.`;
 if(day===1)return start;
 if(day===2)return 'Sabe aquele documento que some quando você mais precisa? Mande uma foto dele que eu guardo no lugar certo.';
 if(day===3)return 'O que não dá para esquecer esta semana? Pode mandar até por áudio, que eu coloco na sua agenda.';
 if(day===4)return done?`Olha o que já organizamos: ${done}. O que mais posso tirar da sua cabeça?`:start;
 if(day===6)return future?'Tem um sonho na cabeça? Me conte, e a gente vê como ele cabe na sua vida antes de decidir.':'';
 if(day===7&&done)return `Que semana! Já organizamos ${done}.${renews?' Amanhã a gente continua de onde parou. 💚':' 💚'}`;
 return '';
}
const key=(userId,billing)=>`mentra-trial-guide:${userId}:${billing.trialEndsAt}`;
export function hideTrialGuide(platform){try{globalThis.localStorage?.setItem(key(platform.user.id,platform.billing),'off');}catch{}}
export function trialGuideMarkup(platform,state,now=Date.now()){
 const billing=platform?.billing,day=trialDay(billing,now);if(!day||billing.notice)return '';
 try{if(globalThis.localStorage?.getItem(key(platform.user?.id,billing))==='off')return '';}catch{}
 const text=trialMessage(day,{name:platform.user?.name,state,renews:Boolean(billing.nextCharge),future:Boolean(platform.future?.enabled)});if(!text)return '';
 return `<section class="card trial-guide" aria-labelledby="trial-guide-title"><div><p class="eyebrow">TESTE GRÁTIS · DIA ${day} DE ${billing.trialDays||7}</p><h2 id="trial-guide-title">${esc(text)}</h2></div><div class="trial-guide-actions"><a class="primary" href="#/${day===6?'futuro':'mentra'}">${day===6?'Abrir o Mentra Futuro':'Falar com a Mentra'}</a><button type="button" class="text-link" data-trial-guide="hide">Não mostrar mais</button></div></section>`;
}
