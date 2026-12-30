// "Esqueci minha senha": link de uso único por e-mail. O código de recuperação do cadastro continua valendo.
// Desligado enquanto emailConfigured(env) for falso. O link nunca vai para log nem para o banco, só o hash.
import {resetEmail,sendEmail} from './email.mjs';
export const RESET_MINUTES=60;
const minute=60000,day=86400000,PER_DAY=5;

/** Envia o link se a conta existir. Quem chama responde sempre igual, para não revelar quais e-mails têm conta. */
export async function requestReset(env,email,{hash,random,now=Date.now(),wait=2000}){
 const db=env.DB,user=await db.prepare('SELECT id,name,email FROM users WHERE email=?').bind(email).first();if(!user)return;
 const token=random(),tokenHash=await hash(token);
 // No máximo um e-mail por minuto e cinco por dia para cada conta, numa instrução só (sem corrida).
 const created=await db.prepare(`INSERT INTO password_resets(token_hash,user_id,created_at,expires_at) SELECT ?1,?2,?3,?4
  WHERE NOT EXISTS(SELECT 1 FROM password_resets WHERE user_id=?2 AND created_at>?5) AND (SELECT COUNT(*) FROM password_resets WHERE user_id=?2 AND created_at>?6)<?7 RETURNING user_id`).bind(tokenHash,user.id,now,now+RESET_MINUTES*minute,now-minute,now-day,PER_DAY).first();
 if(!created)return;
 const message=resetEmail({name:user.name,token,minutes:RESET_MINUTES}),deliver=()=>sendEmail(env,user.email,message,'reset:'+tokenHash);
 let result=await deliver();
 if(!result.ok&&result.retry){await new Promise(done=>setTimeout(done,wait));result=await deliver();}
 if(result.ok)return;
 console.error('password_reset_email_failed',result.error);
 // Sem envio confirmado, a pessoa pode pedir de novo na hora.
 await db.prepare('DELETE FROM password_resets WHERE token_hash=?').bind(tokenHash).run();
}

/** Usa o link uma única vez. Devolve o id da conta ou null (vencido, usado ou inexistente). */
export async function claimReset(db,tokenHash,now=Date.now()){
 return (await db.prepare('DELETE FROM password_resets WHERE token_hash=? AND expires_at>? RETURNING user_id').bind(tokenHash,now).first())?.user_id||null;
}
