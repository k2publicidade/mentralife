// Mensagens da Mentra nos 7 dias do teste grátis (textos em dist/trial-guide.mjs).
// Não inicia conversa no WhatsApp: mensagem enviada primeiro pela Mentra exige modelo aprovado pela Meta e é paga.
import {trialChatMessage,TRIAL_URL} from '../dist/trial-guide.mjs';
import {dateInZone,validTimeZone} from '../dist/time.mjs';
import {LEGAL} from '../dist/legal.mjs';
import {futureVisible} from './future.mjs';

/** Dados do teste em andamento, ou null. */
export async function loadTrial(env,userId,now=Date.now()){
 const row=await env.DB.prepare("SELECT s.offer,s.trial_ends_at,s.current_period_end,s.auto_renew,u.name,u.role FROM subscriptions s JOIN users u ON u.id=s.user_id WHERE s.user_id=? AND s.status='active' AND s.trial_ends_at>?").bind(userId,now).first();
 if(!row?.offer||row.current_period_end>row.trial_ends_at)return null;
 return {inTrial:true,trialEndsAt:row.trial_ends_at,trialDays:LEGAL.trialDays,name:row.name,renews:Boolean(row.auto_renew),future:futureVisible(env,row)};
}
/** Mensagem de hoje para acompanhar uma resposta do WhatsApp, ou null se já chegou por outro caminho. */
export async function trialWhatsappMessage(env,user,state,now=Date.now()){
 const trial=await loadTrial(env,user.id,now);if(!trial)return null;
 const setting=await env.DB.prepare('SELECT settings FROM reminder_settings WHERE user_id=?').bind(user.id).first(),choices=setting?JSON.parse(setting.settings):{};
 if(choices.daily===false)return null;
 const zone=[choices.timeZone,state?.profile?.timeZone].find(validTimeZone)||'America/Sao_Paulo',date=dateInZone(new Date(now),zone);
 const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',hourCycle:'h23'}).format(now));if(hour<8)return null;
 const message=trialChatMessage(trial,{date,zone,name:user.name,state});
 // A apresentação ("Eu sou a Mentra") não cabe no meio de uma conversa que já começou.
 if(!message||/Eu sou a Mentra/.test(message.text))return null;
 for(const table of ['push_deliveries','native_push_deliveries']){
  const sent=await env.DB.prepare(`SELECT j.due_at FROM reminder_jobs j JOIN ${table} d ON d.job_id=j.id WHERE j.user_id=? AND j.url=? AND d.status='accepted' ORDER BY j.due_at DESC LIMIT 1`).bind(user.id,TRIAL_URL).first();
  if(sent&&dateInZone(new Date(sent.due_at),zone)===date)return null;
 }
 return {id:message.id,role:'assistant',text:message.text,channel:'whatsapp'};
}
