// Os 7 dias do teste grátis: uma mensagem da Mentra por dia, sem falar de pagamento (decisão da Larissa, 30/12/2026).
// Ela chega na notificação das 8h (server/reminder-plan.mjs), junto de uma resposta no WhatsApp (server/trial.mjs)
// e na conversa com a Mentra. Nada fica fixo na página.
import {addDays} from './organizer.mjs';
import {dateInZone} from './time.mjs';

export const TRIAL_URL='/#/mentra';
/** Dia do teste no calendário da pessoa: 1 no dia em que começou, 0 fora do teste. */
export function trialDay(trial,date,zone){
 if(!trial?.inTrial||!trial.trialEndsAt)return 0;
 const total=trial.trialDays||7,start=dateInZone(new Date(trial.trialEndsAt-total*86400000),zone);
 for(let day=1;day<=total;day++)if(addDays(start,day-1)===date)return day;
 return 0;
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
 if(day===5)return `${first?first+', estou':'Estou'} adorando organizar a vida com você! 💚 Ainda tem muita coisa boa para a gente organizar. O que você quer resolver hoje?`;
 if(day===6)return future?'Tem um sonho na cabeça? Me conte, e a gente vê como ele cabe na sua vida antes de decidir.':'';
 if(day===7&&done)return `Que semana! Já organizamos ${done}.${renews?' Amanhã a gente continua de onde parou. 💚':' 💚'}`;
 return '';
}
/** Mensagem de hoje para a conversa, uma vez por dia. O id é o mesmo no app e no WhatsApp, para não repetir. */
export function trialChatMessage(trial,{date,zone,name,state}){
 const day=trialDay(trial,date,zone),text=day?trialMessage(day,{name,state,renews:trial.renews,future:trial.future}):'';
 const id=`teste-${trial?.trialEndsAt}-${day}`;
 return text&&!(state?.messages||[]).some(m=>m?.id===id)?{id,role:'assistant',text,day}:null;
}
