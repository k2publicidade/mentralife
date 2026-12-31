// E-mails da conta: nova senha, confirmação da adesão ao teste grátis e aviso 30 dias antes de renovar o anual.
// Desligado até existirem RESEND_API_KEY (segredo) e EMAIL_FROM. O cron procura o que falta enviar, então nada muda no cadastro.
// Texto sem HTML da conta: o nome é escapado. Nunca leva dados do cartão além dos 4 últimos números.
import {loadPlans} from './catalog.mjs';
import {COMPANY,LEGAL} from '../dist/legal.mjs';
import {priceText} from '../dist/plan-offers.mjs';
import {escapeHtml as esc} from '../dist/core.mjs';

const minute=60000,day=86400000,SITE='https://mentralife.com.br',MAX_ATTEMPTS=5;
export const emailConfigured=env=>Boolean(env.RESEND_API_KEY&&/^[^<>\r\n]{0,60}<?[^\s<>@]+@[^\s<>@]+>?$/.test(env.EMAIL_FROM||''));
const date=time=>new Date(time).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'});
const every={30:'a cada mês',90:'a cada 3 meses',365:'a cada ano'};

/** Monta a mensagem. kind: 'trial' (adesão) ou 'annual' (renovação do anual). */
export function subscriptionEmail(kind,{name,plan,at,startedAt,last4}){
 const first=String(name).trim().split(/\s+/)[0],price=priceText(plan),card=last4?` final ${last4}`:'',trial=kind==='trial';
 const rows=[...(trial?[['Início do teste grátis',date(startedAt)]]:[]),['Período escolhido',plan.name],[trial?'Primeira cobrança':'Renovação',date(at)],['Valor',price],['Renovação automática',`${every[plan.days]||`a cada ${plan.days} dias`}, no cartão${card}`]];
 const subject=trial?'Sua assinatura da Mentra: confirmação':`Seu plano anual da Mentra renova em ${date(at)}`;
 const intro=trial?`Oi, ${first}! Que bom ter você aqui. Guarde este e-mail: ele confirma a sua adesão.`:`Oi, ${first}! Seu plano anual está perto de renovar.`;
 const cancel=trial?`Se cancelar até ${date(at)}, nada é cobrado.`:'Se não quiser renovar, cancele antes dessa data, sem multa.';
 const link=SITE+'/#/planos',foot=`${COMPANY.legalName}, CNPJ ${COMPANY.cnpj}. Termos: ${SITE}/termos.html`;
 return {subject,
  text:[intro,rows.map(([k,v])=>`${k}: ${v}`).join('\n'),`Para mudar ou cancelar, abra Planos: ${link}\n${cancel}`,foot].join('\n\n'),
  html:`<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;background:#f8f6f1;color:#1b3a30;font:16px/1.55 Arial,sans-serif"><div style="max-width:520px;margin:0 auto;padding:32px 20px"><p style="font-size:22px;margin:0 0 20px">Mentra Life</p><p>${esc(intro)}</p><table style="width:100%;border-collapse:collapse;margin:20px 0">${rows.map(([k,v])=>`<tr><td style="padding:10px 12px 10px 0;border-top:1px solid #d9ddd2">${esc(k)}</td><td style="padding:10px 0;border-top:1px solid #d9ddd2"><b>${esc(v)}</b></td></tr>`).join('')}</table><p>Para mudar ou cancelar, abra <a href="${link}" style="color:#163d31">Planos</a>. ${esc(cancel)}</p><p style="font-size:13px;color:#54685f;margin-top:28px">${esc(foot)}</p></div></body></html>`};
}

/** E-mail com o link para criar outra senha. O link fica depois do #, que o navegador não envia a servidor nenhum. */
export function resetEmail({name,token,minutes}){
 const first=String(name).trim().split(/\s+/)[0],link=`${SITE}/#/nova-senha/${token}`,foot=`${COMPANY.legalName}, CNPJ ${COMPANY.cnpj}.`;
 const intro=`Oi, ${first}! Recebemos um pedido para criar outra senha na sua conta da Mentra.`,limit=`O link vale por ${minutes} minutos e só funciona uma vez.`,ignore='Se não foi você, ignore este e-mail: sua senha continua a mesma.';
 return {subject:'Crie sua nova senha da Mentra',
  text:[intro,`Para criar a nova senha, abra: ${link}`,limit,ignore,foot].join('\n\n'),
  html:`<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;background:#f8f6f1;color:#1b3a30;font:16px/1.55 Arial,sans-serif"><div style="max-width:520px;margin:0 auto;padding:32px 20px"><p style="font-size:22px;margin:0 0 20px">Mentra Life</p><p>${esc(intro)}</p><p style="margin:28px 0"><a href="${link}" style="display:inline-block;background:#163d31;color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:999px">Criar nova senha</a></p><p>${limit}</p><p>${ignore}</p><p style="font-size:13px;color:#54685f;margin-top:28px;overflow-wrap:anywhere">Se o botão não abrir, copie este endereço no navegador: ${link}</p><p style="font-size:13px;color:#54685f">${esc(foot)}</p></div></body></html>`};
}

export async function sendEmail(env,to,message,key,timeout=15000){
 let result;try{result=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'manual',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify({from:env.EMAIL_FROM,to:[to],...message,...(env.EMAIL_REPLY_TO?{reply_to:env.EMAIL_REPLY_TO}:{})}),signal:AbortSignal.timeout(timeout)});}
 catch{return {ok:false,retry:true,error:'sem_conexao'};}
 return {ok:result.ok,retry:result.status===429||result.status>=500||result.status===401||result.status===403,error:'http_'+result.status};
}

/** Cron: um e-mail por adesão e um por renovação anual, com novas tentativas. */
export async function processEmails(env,{now=Date.now(),limit=10}={}){
 if(!emailConfigured(env))return {sent:0};
 const db=env.DB,plans=(await loadPlans(db)).plans,annual=JSON.stringify(plans.filter(p=>p.days>=365).map(p=>p.id)),due=(await db.prepare(`SELECT d.* FROM (
   SELECT CASE WHEN s.current_period_end<=s.trial_ends_at THEN 'trial' ELSE 'annual' END AS kind,s.user_id,s.current_period_end AS at,s.trial_ends_at,COALESCE(s.renewal_offer,s.offer) AS offer,u.name,u.email,p.last4
   FROM subscriptions s JOIN users u ON u.id=s.user_id JOIN payment_methods p ON p.user_id=s.user_id
   WHERE s.status='active' AND s.auto_renew=1 AND s.offer IS NOT NULL AND s.current_period_end>?1) d
  LEFT JOIN subscription_emails e ON e.key=d.kind||':'||d.user_id||':'||d.at
  WHERE (d.kind='trial' OR d.at<=?2 AND d.offer IN(SELECT value FROM json_each(?4))) AND (e.key IS NULL OR e.sent_at IS NULL AND e.attempts<?3 AND e.next_attempt<=?1) ORDER BY d.at LIMIT ?5`).bind(now,now+LEGAL.annualNoticeDays*day,MAX_ATTEMPTS,annual,limit).all()).results;
 let sent=0;
 for(const row of due){
  const plan=plans.find(p=>p.id===row.offer);if(!plan?.priceCents)continue;
  const key=`${row.kind}:${row.user_id}:${row.at}`;
  // Reserva antes de enviar: duas execuções do cron não mandam o mesmo e-mail.
  const mine=await db.prepare('INSERT INTO subscription_emails(key,user_id,attempts,next_attempt) VALUES(?1,?2,1,?3) ON CONFLICT(key) DO UPDATE SET attempts=attempts+1,next_attempt=excluded.next_attempt WHERE sent_at IS NULL AND next_attempt<=?4 RETURNING attempts').bind(key,row.user_id,now+10*minute,now).first();
  if(!mine)continue;
  const result=await sendEmail(env,row.email,subscriptionEmail(row.kind,{name:row.name,plan,at:row.at,startedAt:row.trial_ends_at-LEGAL.trialDays*day,last4:row.last4}),key);
  if(result.ok){sent++;await db.prepare('UPDATE subscription_emails SET sent_at=? WHERE key=?').bind(now,key).run();continue;}
  console.error('subscription_email_failed',result.error);
  await db.prepare('UPDATE subscription_emails SET next_attempt=?,attempts=? WHERE key=?').bind(now+Math.min(360,10*4**mine.attempts)*minute,result.retry?mine.attempts:MAX_ATTEMPTS,key).run();
 }
 return {sent};
}
