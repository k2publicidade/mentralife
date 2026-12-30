// Dia cheio: em vez de vários lembretes, uma única mensagem no WhatsApp pedindo para olhar o aplicativo.
// Só para quem falou com a Mentra nas últimas 23 horas: fora dessa janela a Meta exige um modelo aprovado e pago.
import {readState} from './state.mjs';
import {accountEntitlement} from './usage.mjs';
import {digest,activeAccount} from './integration-utils.mjs';
import {isQuietTime} from './reminder-plan.mjs';
import {cloudChatEnabled,sendText} from './whatsapp-cloud.mjs';
import {dateInZone,validTimeZone} from '../dist/time.mjs';

export const MANY=5;
const WINDOW=23*3600000,FROM=9,UNTIL=12,ZONE='America/Sao_Paulo';
const list=v=>(Array.isArray(v)?v:[]).filter(x=>x&&typeof x==='object');
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;
const hourIn=(now,zone)=>Number(new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',hourCycle:'h23'}).format(now));

/** Texto do aviso, ou null se o dia tem poucos lembretes. Traz só quantidades, sem nomes nem valores. */
export function digestText(state,settings,today,name,site){
 const tasks=settings.tasks===false?0:list(state?.tasks).filter(t=>!t.done&&!t.trashed&&t.dueDate===today).length;
 const events=settings.events===false?0:list(state?.events).filter(e=>!e.cancelled&&e.date===today).length;
 const bills=settings.tasks===false?0:list(state?.obligations).filter(o=>o.status!=='cancelled'&&o.dueDate===today&&(o.settledCents||0)<o.cents).length;
 if(tasks+events+bills<MANY)return null;
 const parts=[tasks&&plural(tasks,'tarefa','tarefas'),events&&plural(events,'compromisso','compromissos'),bills&&plural(bills,'conta','contas')].filter(Boolean),last=parts.pop();
 return `Oi, ${name}! Hoje o dia está cheio: ${parts.length?parts.join(', ')+' e '+last:last}. Respira, está tudo organizado para você. 💚 Dá uma olhadinha no aplicativo: ${site}/#/hoje`;
}
/** Cron: das 9h às 12h, cada conta é avaliada uma vez por dia. WHATSAPP_DIGEST=off desliga. */
export async function sendDigests(env,{now=Date.now(),limit=10}={}){
 const hour=hourIn(now,ZONE);if(env.WHATSAPP_DIGEST==='off'||!cloudChatEnabled(env)||hour<FROM||hour>=UNTIL)return 0;
 const db=env.DB,day=dateInZone(new Date(now),ZONE),site=env.SITE_URL||'https://mentralife.com.br';let sent=0;
 const rows=(await db.prepare(`SELECT l.user_id,l.phone,u.name,r.settings,MAX(j.sent_at) AS spoke FROM whatsapp_links l JOIN users u ON u.id=l.user_id JOIN whatsapp_jobs j ON j.user_id=l.user_id LEFT JOIN reminder_settings r ON r.user_id=l.user_id
  WHERE j.sent_at>?1 AND j.sent_at>=l.linked_at AND NOT EXISTS(SELECT 1 FROM rate_limits x WHERE x.key='wa_digest:'||l.user_id||':'||?2) GROUP BY l.user_id ORDER BY spoke LIMIT ?3`).bind(now-WINDOW,day,limit).all()).results;
 for(const row of rows){
  // Marca antes de enviar: duas execuções do cron não mandam o mesmo aviso.
  const key=`wa_digest:${row.user_id}:${day}`;
  if(!(await db.prepare('INSERT OR IGNORE INTO rate_limits VALUES(?,1,?)').bind(key,now+2*86400000).run()).meta.changes)continue;
  try{
   const settings=row.settings?JSON.parse(row.settings):{};if(isQuietTime(settings,now)||!await activeAccount(db,row.user_id)||(await accountEntitlement(db,row.user_id))?.limits.whatsapp===0)continue;
   const {data}=await readState(db,row.user_id),zone=[settings.timeZone,data?.profile?.timeZone].find(validTimeZone)||ZONE;
   const text=digestText(data,settings,dateInZone(new Date(now),zone),String(row.name).trim().split(/\s+/)[0],site);if(!text)continue;
   const result=await sendText(env,row.phone,text,await digest(key));
   if(result.ok)sent++;else console.error('whatsapp_digest_failed',result.error);
  }catch{console.error('whatsapp_digest_failed');}
 }
 return sent;
}
