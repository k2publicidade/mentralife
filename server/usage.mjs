// O que cada conta pode usar agora e a contagem de respostas da IA por canal (app e WhatsApp).
import {loadPlans,planOf} from './catalog.mjs';
import {LEGAL} from '../dist/legal.mjs';

export const TRIAL={app:LEGAL.trialAppReplies,whatsapp:LEGAL.trialWhatsappReplies};
export const monthOf=now=>new Date(now).toISOString().slice(0,7);
const SUB='SELECT plan,offer,renewal_offer,status,current_period_end,trial_ends_at FROM subscriptions WHERE user_id=?';

/**
 * Limites em vigor. No teste grátis valem os do Completo com a cota do teste, seja qual for o plano escolhido
 * para depois. Quem assinou antes dos planos novos tem uma cota única para os dois canais (pooled).
 * Outras áreas (ex.: Mentra Futuro) leem os limites daqui, nunca de subscriptions.plan.
 */
export function entitlement(sub,plans,now=Date.now()){
 const plan=planOf(plans,sub);if(!plan)return null;
 if(!plan.appMonthly)return plan.monthlyRequests?{kind:'legacy',tier:null,name:plan.name,period:monthOf(now),pooled:plan.monthlyRequests,limits:{app:plan.monthlyRequests,whatsapp:plan.monthlyRequests,futureMonthly:0}}:null;
 const trial=sub.offer&&sub.trial_ends_at>now&&(sub.current_period_end<=sub.trial_ends_at||!plan.whatsappMonthly);
 if(trial)return {kind:'trial',tier:'completo',name:'Teste grátis',period:'trial:'+sub.trial_ends_at,pooled:null,limits:{...TRIAL,futureMonthly:0}};
 return {kind:'plan',tier:plan.tier,name:plan.tierName,period:monthOf(now),pooled:null,limits:{app:plan.appMonthly,whatsapp:plan.whatsappMonthly,futureMonthly:plan.futureMonthly}};
}
export async function accountEntitlement(db,userId,plans,now=Date.now()){
 const sub=await db.prepare(SUB).bind(userId).first();
 return sub?entitlement(sub,plans||(await loadPlans(db)).plans,now):null;
}

const total=async(db,userId,month)=>(await db.prepare('SELECT requests FROM ai_usage WHERE user_id=? AND month=?').bind(userId,month).first())?.requests||0;
/** Uso e limites para as telas e para a resposta do chat. requests é o total do mês, nos dois canais. */
export async function usageInfo(db,userId,ent,now=Date.now()){
 const month=monthOf(now),requests=await total(db,userId,month);
 if(!ent||ent.pooled)return {month,requests,...(ent?{kind:ent.kind,limits:ent.limits,pooled:true}:{})};
 const row=await db.prepare('SELECT app,whatsapp FROM plan_usage WHERE user_id=? AND period=?').bind(userId,ent.period).first();
 return {month,requests,kind:ent.kind,app:row?.app||0,whatsapp:row?.whatsapp||0,limits:ent.limits};
}
export async function exhausted(db,userId,ent,channel,now=Date.now()){
 const used=await usageInfo(db,userId,ent,now);
 return (ent.pooled?used.requests:used[channel])>=ent.limits[channel];
}

const channelOf=channel=>channel==='whatsapp'?'whatsapp':'app';
/** Reserva uma resposta, sem passar do limite nem com pedidos simultâneos. Devolve o recibo para release, ou null. */
export async function consume(db,userId,ent,channel,now=Date.now()){
 const month=monthOf(now),column=channelOf(channel);
 if(ent.pooled){
  const row=await db.prepare('INSERT INTO ai_usage VALUES(?,?,1) ON CONFLICT(user_id,month) DO UPDATE SET requests=requests+1 WHERE requests<? RETURNING requests').bind(userId,month,ent.pooled).first();
  return row?{month,requests:row.requests}:null;
 }
 const max=ent.limits[column];if(max<1)return null;
 const row=await db.prepare(`INSERT INTO plan_usage(user_id,period,${column}) VALUES(?,?,1) ON CONFLICT(user_id,period) DO UPDATE SET ${column}=${column}+1 WHERE ${column}<? RETURNING ${column}`).bind(userId,ent.period,max).first();
 if(!row)return null;
 // O total do mês, nos dois canais, continua em ai_usage (painel de administração).
 await db.prepare('INSERT INTO ai_usage VALUES(?,?,1) ON CONFLICT(user_id,month) DO UPDATE SET requests=requests+1').bind(userId,month).run();
 return {month,period:ent.period,column};
}
export async function release(db,userId,receipt){
 await db.batch([
  db.prepare('UPDATE ai_usage SET requests=MAX(0,requests-1) WHERE user_id=? AND month=?').bind(userId,receipt.month),
  ...(receipt.period?[db.prepare(`UPDATE plan_usage SET ${receipt.column}=MAX(0,${receipt.column}-1) WHERE user_id=? AND period=?`).bind(userId,receipt.period)]:[])
 ]);
}

/** Texto do limite atingido, para o app e para o aviso único no WhatsApp. */
export function limitMessage(ent,channel){
 if(channelOf(channel)==='app')return ent.kind==='trial'?'Você usou todas as respostas da IA do teste grátis. O resto do app continua funcionando normalmente.':ent.pooled?'Limite mensal de mensagens atingido.':`Você usou as ${ent.limits.app.toLocaleString('pt-BR')} respostas da IA deste mês. A contagem recomeça no dia 1º; o resto do app continua funcionando.`;
 if(ent.kind==='trial')return `Você usou as ${ent.limits.whatsapp} respostas de WhatsApp do teste grátis. Continue comigo pelo chat do aplicativo: está tudo lá.`;
 return `Você chegou ao limite de respostas pelo WhatsApp deste mês. Continue comigo pelo chat do aplicativo: está tudo lá. Por aqui, a contagem recomeça no dia 1º.`;
}
export const NO_WHATSAPP='O seu plano não inclui conversar com a Mentra pelo WhatsApp. Pelo aplicativo, está tudo disponível. Para usar também por aqui, mude para o plano Completo em Planos.';
