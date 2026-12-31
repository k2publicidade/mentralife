import {sendDigests} from './whatsapp-digest.mjs';
import {futureRoutes,futureInfo} from './future.mjs';
import {nativePushRoutes,processNativePush} from './native-push.mjs';
import {activeAccount,limitedBytes} from './integration-utils.mjs';
import {chat} from './chat.mjs';
import {hostedRequest,publicOrigins} from './hosting.mjs';
import {calendarRoutes} from './calendar.mjs';
import {documentShareRoutes,shareRevocationStatement} from './document-shares.mjs';
import {whatsappWebhook,whatsappRoutes,processWhatsAppInbox,whatsappConfigured} from './whatsapp.mjs';
import {cloudCleanup,cloudHealth,monitorCloudChannel,processCloudJobs} from './whatsapp-cloud.mjs';
import {audioRoute} from './audio.mjs';
import {brainRoutes} from './brain.mjs';
import {whatsappGateway,gatewayAdminRoutes,gatewayConfigured} from './whatsapp-gateway.mjs';
import {pushRoutes,reconcileReminders,processPush} from './push.mjs';
import {readState} from './state.mjs';
import {loadPlans,sellable,signupOffer,validateCatalog} from './catalog.mjs';
import {accountEntitlement,usageInfo} from './usage.mjs';
import {six7payAdminList,six7payCheckout,six7payConfigured,six7payOrder,six7payReady,six7payReconcile,six7payRefund,six7payWithdraw,six7payWithdrawalInfo} from './six7pay.mjs';
import {LEGAL} from '../dist/legal.mjs';
import {accessLocked,cardConfigured,billingInfo,cardPlan,cardRemove,cardRenewal,cardRenewals,cardTrial,cardUpdate} from './card.mjs';
import {emailConfigured,processEmails} from './email.mjs';
import {backupInfo,dailyBackup,saveBackupKey} from './backup.mjs';
import {requestReset,claimReset} from './password-reset.mjs';
import {acceptedAITerms,deleteAccount,eraseAccountData,recordConsent} from './account.mjs';
const enc=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));

async function password(value,salt){const key=await crypto.subtle.importKey('raw',enc.encode(value),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(salt),iterations:100000,hash:'SHA-256'},key,256));}
const json=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...headers}});
const publicPlans=plans=>plans.map(({whatsappMonthly,...p})=>({...p,whatsapp:whatsappMonthly!==0}));
const FEEDBACK_KINDS=['sugestao','problema','elogio'],FEEDBACK_STATUS=['novo','lido','resolvido'];
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
async function body(req){let raw;try{raw=new TextDecoder('utf-8',{fatal:true}).decode(await limitedBytes(req,6000000));}catch(error){if(error.status===413)fail('Conteúdo muito grande.',413);fail('JSON inválido.');}try{const value=JSON.parse(raw);if(!value||typeof value!=='object'||Array.isArray(value))fail('JSON inválido.');return value;}catch{fail('JSON inválido.');}}
const cookie=(token,req,age=604800)=>`mentra_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${new URL(req.url).protocol==='https:'?'; Secure':''}`;
async function audit(db,user,action){await db.prepare('INSERT INTO audit_log VALUES (?,?,?,?)').bind(crypto.randomUUID(),user,action,Date.now()).run();}
// Marco Civil da Internet, art. 15: IP, data e hora de acesso guardados por 6 meses.
async function access(db,req,userId,event){await db.prepare('INSERT INTO access_log(id,user_id,event,ip,created_at) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),userId,event,req.headers.get('CF-Connecting-IP')||null,Date.now()).run();}
const aiFeatures=(env,u)=>({memory:env.AI_MEMORY==='on'&&acceptedAITerms(u.terms_version),health:env.AI_HEALTH==='on'&&acceptedAITerms(u.terms_version)});
const publicUser=u=>({id:u.id,email:u.email,name:u.name,role:u.role,termsVersion:u.terms_version||null,termsAccepted:u.terms_version===LEGAL.termsVersion,aiConsent:Boolean(u.ai_consent_at),healthConsent:Boolean(u.health_consent_at),aiHealthConsent:Boolean(u.ai_health_consent_at)});
// Rotas que funcionam sem plano ativo: entrar no plano, cuidar da conta e abrir um documento que alguém compartilhou.
const UNLOCKED=/^\/api\/(logout|feedback|subscription|card(\/.*)?|six7pay\/.*|account(\/.*)?|document-shares\/(access|download))$/;
const accepted=value=>value===true||value==='1'||value==='on'||value==='true';
async function session(req,db){const token=req.headers.get('cookie')?.match(/(?:^|;\s*)mentra_session=([a-f0-9]{64})(?:;|$)/)?.[1];if(!token)return null;return db.prepare('SELECT u.id,u.email,u.name,u.role,u.terms_version,u.ai_consent_at,u.health_consent_at,u.ai_health_consent_at,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?').bind(await hash(token),Date.now()).first();}
async function rate(db,key,limit){const bucket=`${key}:${Math.floor(Date.now()/900000)}`;const row=await db.prepare('INSERT INTO rate_limits VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count').bind(bucket,Date.now()+900000).first();if(row.count>limit)fail('Muitas tentativas. Tente novamente em 15 minutos.',429);}
// Senha trocada: todos os aparelhos, vínculos, links compartilhados e pedidos de nova senha deixam de valer.
const revokeAccess=(db,userId,at)=>[db.prepare('DELETE FROM sessions WHERE user_id=?').bind(userId),db.prepare('DELETE FROM push_subscriptions WHERE user_id=?').bind(userId),db.prepare('DELETE FROM native_push_devices WHERE user_id=?').bind(userId),db.prepare('DELETE FROM calendar_connections WHERE user_id=?').bind(userId),db.prepare('DELETE FROM calendar_oauth WHERE user_id=?').bind(userId),db.prepare('DELETE FROM whatsapp_links WHERE user_id=?').bind(userId),db.prepare('DELETE FROM whatsapp_link_codes WHERE user_id=?').bind(userId),db.prepare("UPDATE integration_inbox SET payload='{}',status='discarded',updated_at=? WHERE user_id=? AND status IN('pending','processing','ready','failed')").bind(at,userId),db.prepare('UPDATE document_shares SET revoked_at=COALESCE(revoked_at,?) WHERE owner_id=?').bind(at,userId),db.prepare('DELETE FROM password_resets WHERE user_id=?').bind(userId)];
export async function handle(req,env,ctx){
 req=await hostedRequest(req,env);
 const url=new URL(req.url),path=url.pathname,db=env.DB;
 if(!path.startsWith('/api/'))return env.ASSETS.fetch(req);
 if(!db)return json({error:'Banco de dados não configurado.'},503);
 if(path==='/api/health'){
  if(req.method!=='GET')return json({error:'Método inválido.'},405);
  try{
   const tables=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(r=>r.name));
   const required=['users','sessions','subscriptions','user_states','user_state_chunks','ai_usage','plan_usage','product_settings','audit_log','rate_limits','whatsapp_links','whatsapp_link_codes','whatsapp_control_receipts','whatsapp_jobs','whatsapp_identities','integration_inbox','audio_requests','audio_daily_claims','transcription_usage','reminder_settings','push_subscriptions','reminder_jobs','push_deliveries','document_shares','calendar_oauth','calendar_connections','native_push_devices','native_push_deliveries','ai_requests','feedback',...(env.MENTRA_FUTURO==='on'?['future_simulations']:[]),...(six7payReady(env)?['six7pay_orders']:[])];
   const columns=(await db.prepare('PRAGMA table_info(audio_requests)').all()).results;
   if(required.some(name=>!tables.has(name))||!columns.some(c=>c.name==='claim_token'))return json({status:'not_ready',checks:{schema:'pending_migrations'}},503);
   if(await db.prepare("SELECT key FROM product_settings WHERE key='restore_quarantine'").first())return json({status:'not_ready',checks:{database:'ok',recovery:'quarantine'}},503);
   return json({status:'ok',checks:{database:'ok',schema:'integrations-v2'}});
  }catch{return json({status:'not_ready',checks:{database:'unavailable'}},503);}
 }
 if(await db.prepare("SELECT key FROM product_settings WHERE key='restore_quarantine'").first())return json({error:'Sistema em recuperação. Tente novamente mais tarde.'},503,{'Retry-After':'300'});
 if(path==='/api/whatsapp/health')return cloudHealth(req,env);
 if(path==='/api/whatsapp/webhook')return whatsappWebhook(req,env,ctx);
 if(path==='/api/whatsapp/gateway')return whatsappGateway(req,env,(await loadPlans(db)).plans);
 if(!['GET','HEAD'].includes(req.method)&&!publicOrigins(env,url).has(req.headers.get('origin'))) return json({error:'Origem inválida.'},403);
 const catalog=await loadPlans(db),PLANS=catalog.plans;
 if(path==='/api/plans'&&req.method==='GET')return json({plans:publicPlans(catalog.offers.filter(p=>p.onSale)),trialDays:cardConfigured(env)?LEGAL.trialDays:0,paymentsConfigured:six7payConfigured(env),passwordEmail:emailConfigured(env)});
 if(path==='/api/password/forgot'&&req.method==='POST'){
  if(!emailConfigured(env))fail('A recuperação por e-mail ainda não está disponível. Use seu código de recuperação.',503);
  await rate(db,`forgot:${req.headers.get('CF-Connecting-IP')||'local'}`,10);const b=await body(req),email=String(b.email||'').trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)fail('Informe um e-mail válido.');
  // Depois da resposta: nem o texto nem a demora dizem se o e-mail tem conta.
  const job=requestReset(env,email,{hash,random}).catch(()=>console.error('password_reset_failed'));if(ctx?.waitUntil)ctx.waitUntil(job);else await job;
  return json({ok:true});
 }
 if(path==='/api/password/reset'&&req.method==='POST'){
  await rate(db,`reset:${req.headers.get('CF-Connecting-IP')||'local'}`,10);const b=await body(req);
  if(typeof b.password!=='string'||b.password.length<12||b.password.length>128)fail('A nova senha deve ter entre 12 e 128 caracteres.');
  const userId=typeof b.token==='string'&&/^[a-f0-9]{64}$/.test(b.token)?await claimReset(db,await hash(b.token)):null;if(!userId)fail('Este link venceu ou já foi usado. Peça outro.',410);
  const salt=random(),digest=await password(b.password,salt);
  await db.batch([db.prepare('UPDATE users SET salt=?,password_hash=? WHERE id=?').bind(salt,digest,userId),...revokeAccess(db,userId,Date.now())]);
  await audit(db,userId,'password_reset_email');await access(db,req,userId,'recover');return json({ok:true});
 }
 if(path==='/api/recover'&&req.method==='POST'){
  await rate(db,`recovery:${req.headers.get('CF-Connecting-IP')||'local'}`,10);const b=await body(req),email=String(b.email||'').trim().toLowerCase();
  if(typeof b.password!=='string'||b.password.length<12||b.password.length>128||typeof b.recoveryCode!=='string'||!/^[a-f0-9]{64}$/.test(b.recoveryCode))fail('Dados de recuperação inválidos.');
  const record=await db.prepare('SELECT id,recovery_hash FROM users WHERE email=?').bind(email).first();if(!record?.recovery_hash||record.recovery_hash!==await hash(b.recoveryCode))fail('E-mail ou código de recuperação incorreto.',403);
  const salt=random(),digest=await password(b.password,salt),recoveryCode=random();
  const changed=await db.prepare('UPDATE users SET salt=?,password_hash=?,recovery_hash=? WHERE id=? AND recovery_hash=? RETURNING id').bind(salt,digest,await hash(recoveryCode),record.id,record.recovery_hash).first();if(!changed)fail('Código já utilizado.',409);
  const revokedAt=Date.now();await db.batch(revokeAccess(db,record.id,revokedAt));await audit(db,record.id,'account_recovered');await access(db,req,record.id,'recover');return json({ok:true,recoveryCode});
 }
 if(['/api/register','/api/login'].includes(path)&&req.method==='POST'){
  await rate(db,`auth:${req.headers.get('CF-Connecting-IP')||'local'}`,30);
  const b=await body(req),email=String(b.email||'').trim().toLowerCase(),pw=String(b.password||'');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||pw.length<12||pw.length>128)fail('Informe e-mail válido e senha entre 12 e 128 caracteres.');
  let user=await db.prepare('SELECT * FROM users WHERE email=?').bind(email).first(),recoveryCode;
  if(path==='/api/register'){
   const name=String(b.name||'').trim().slice(0,80);const chosen=signupOffer(PLANS,b.plan);if(!name||!chosen)fail('Informe seu nome e escolha um plano.');
   if(!accepted(b.acceptTerms))fail('Para criar a conta, aceite os Termos de Uso e confirme que leu o Aviso de Privacidade.');
   if(user)fail('Não foi possível cadastrar este e-mail.',409);
   const id=crypto.randomUUID(),salt=random(),digest=await password(pw,salt);recoveryCode=random();
   const createdAt=Date.now();await db.batch([db.prepare('INSERT INTO users(id,email,name,password_hash,salt,created_at,recovery_hash,terms_version,terms_accepted_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(id,email,name,digest,salt,createdAt,await hash(recoveryCode),LEGAL.termsVersion,createdAt),db.prepare('INSERT INTO subscriptions(user_id,plan,offer) VALUES(?,?,?)').bind(id,chosen.plan,chosen.id),db.prepare("INSERT INTO consent_log(id,user_id,kind,granted,version,created_at) VALUES(?,?,'terms',1,?,?)").bind(crypto.randomUUID(),id,LEGAL.termsVersion,createdAt)]);
   user={id,email,name,role:'user',terms_version:LEGAL.termsVersion};await audit(db,id,'register');
  }else{const digest=await password(pw,user?.salt||'unknown-account-salt');if(!user||digest!==user.password_hash){await rate(db,'login_fail:'+await hash(email),12);fail('E-mail ou senha incorretos.',401);}}
  const token=random();await db.prepare('INSERT INTO sessions VALUES(?,?,?)').bind(await hash(token),user.id,Date.now()+604800000).run();await access(db,req,user.id,path==='/api/register'?'register':'login');
  return json({user:publicUser(user),...(recoveryCode?{recoveryCode}:{})},200,{'Set-Cookie':cookie(token,req)});
 }
 const user=await session(req,db);if(!user)fail('Entre na sua conta para continuar.',401);
 // Sem plano ativo: ler, exportar e apagar continuam; criar ou usar qualquer área pede o cartão antes.
 if(!['GET','HEAD','DELETE'].includes(req.method)&&!UNLOCKED.test(path)&&await accessLocked(env,user))fail('Para usar a Mentra, ative seu acesso com um cartão. Saia e abra a Mentra de novo para continuar; seus dados continuam guardados.',402);
 if(path==='/api/feedback'&&req.method==='POST'){
  const b=await body(req),kind=b.kind,page=typeof b.page==='string'?b.page.trim().slice(0,80):'',message=typeof b.message==='string'?b.message.trim():'';
  if(!FEEDBACK_KINDS.includes(kind)||!page||message.length<3||message.length>2000)fail('Escreva entre 3 e 2.000 caracteres e escolha o tipo do relato.');
  await rate(db,'feedback:'+user.id,10);
  const id=crypto.randomUUID();await db.prepare('INSERT INTO feedback(id,user_id,kind,page,message,created_at) VALUES(?,?,?,?,?,?)').bind(id,user.id,kind,page,message,Date.now()).run();
  return json({ok:true,id},201);
 }
 if(path==='/api/feedback'&&req.method==='GET')return json({items:(await db.prepare('SELECT id,kind,page,message,status,created_at FROM feedback WHERE user_id=? ORDER BY created_at DESC LIMIT 50').bind(user.id).all()).results});
 if(path==='/api/admin/feedback'&&req.method==='GET'){
  if(user.role!=='admin')fail('Acesso restrito.',403);const status=url.searchParams.get('status')||'';if(status&&!FEEDBACK_STATUS.includes(status))fail('Filtro inválido.');
  const rows=(await db.prepare(`SELECT f.id,f.kind,f.page,f.message,f.status,f.created_at,u.name,u.email FROM feedback f JOIN users u ON u.id=f.user_id ${status?'WHERE f.status=?':''} ORDER BY f.created_at DESC LIMIT 200`).bind(...(status?[status]:[])).all()).results;
  return json({items:rows});
 }
 if(path==='/api/admin/feedback'&&req.method==='POST'){
  if(user.role!=='admin')fail('Acesso restrito.',403);const b=await body(req);if(typeof b.id!=='string'||!FEEDBACK_STATUS.includes(b.status))fail('Relato inválido.');
  const updated=await db.prepare('UPDATE feedback SET status=? WHERE id=? RETURNING id').bind(b.status,b.id).first();if(!updated)fail('Relato não encontrado.',404);
  await audit(db,user.id,'feedback_status');return json({ok:true});
 }
 const requireTerms=async b=>{
  if(accepted(b.acceptTerms)&&user.terms_version!==LEGAL.termsVersion){await recordConsent(db,user.id,'terms',true);user.terms_version=LEGAL.termsVersion;}
  if(user.terms_version!==LEGAL.termsVersion)fail('Aceite os Termos de Uso para continuar.',428);
 };
 // Cartão: teste grátis, plano, troca de cartão e renovação automática (server/card.mjs).
 if(path==='/api/card/trial'&&req.method==='POST'){
  await rate(db,`card:${user.id}`,10);const b=await body(req);
  await requireTerms(b);
  const result=await cardTrial(env,user,b,PLANS);await audit(db,user.id,'card_trial');return json(result);
 }
 if(path==='/api/card'&&req.method==='POST'){await rate(db,`card:${user.id}`,10);const b=await body(req);if(b.plan!==undefined)await requireTerms(b);return json(await cardUpdate(env,user,b,PLANS));}
 if(path==='/api/card/plan'&&req.method==='POST'){
  await rate(db,`card:${user.id}`,10);const b=await body(req);
  await requireTerms(b);
  return json(await cardPlan(env,user,b,PLANS));
 }
 if(path==='/api/card'&&req.method==='DELETE')return json(await cardRemove(env,user));
 if(path==='/api/card/renewal'&&req.method==='POST'){const b=await body(req);return json(await cardRenewal(env,user,b.autoRenew));}
 if(path==='/api/six7pay/checkout'&&req.method==='POST'){
  // Decisão de 30/12/2026: pagamento só no cartão. SIX7PAY_PIX=on volta a aceitar PIX.
  if(env.SIX7PAY_PIX!=='on')fail('O pagamento agora é só no cartão de crédito. Atualize a página de Planos.',410);
  await rate(db,`six7pay:${user.id}`,10);
  const b=await body(req);
  // Decreto 7.962/2013, art. 4º: o aceite dos Termos vigentes é registrado antes de gerar a cobrança.
  await requireTerms(b);
  return json(await six7payCheckout(env,user,sellable(PLANS,b.plan),{termsVersion:LEGAL.termsVersion,plans:PLANS}));
 }
 if(path==='/api/six7pay/withdraw'&&req.method==='POST'){
  await rate(db,`withdraw:${user.id}`,10);
  const b=await body(req);if(b.confirm!==true)fail('Confirme que deseja desistir da compra.');
  const result=await six7payWithdraw(env,user);await audit(db,user.id,'withdrawal_request');
  return json(result,result.status==='refunded'?200:202);
 }
 if(path==='/api/six7pay/order'&&req.method==='GET'){
  await rate(db,`six7pay-order:${user.id}`,300);
  return json(await six7payOrder(env,user));
 }
 const integration=await calendarRoutes(req,env,user)||await documentShareRoutes(req,env,user)||await audioRoute(req,env,user)||await whatsappRoutes(req,env,user)||await gatewayAdminRoutes(req,env,user)||await brainRoutes(req,env,user)||await pushRoutes(req,env,user)||await nativePushRoutes(req,env,user)||await futureRoutes(req,env,user,PLANS);if(integration)return integration;
 if(path==='/api/me'&&req.method==='GET'){const subscription=await db.prepare('SELECT COALESCE(offer,plan) AS plan,status,current_period_end FROM subscriptions WHERE user_id=?').bind(user.id).first();if(subscription?.status==='active'&&subscription.current_period_end&&subscription.current_period_end<Date.now())subscription.status='expired';return json({user:publicUser(user),subscription,plans:PLANS.filter(p=>p.onSale||p.id===subscription?.plan),paymentsConfigured:six7payConfigured(env),usage:await usageInfo(db,user.id,await accountEntitlement(db,user.id,PLANS)),accessLocked:await accessLocked(env,user),withdrawal:await six7payWithdrawalInfo(env,user),billing:await billingInfo(env,user,PLANS),future:await futureInfo(env,user,PLANS),aiFeatures:aiFeatures(env,user),legal:{termsVersion:LEGAL.termsVersion,privacyVersion:LEGAL.privacyVersion}});}
 if(path==='/api/account/consents'&&req.method==='POST'){
  await rate(db,`consents:${user.id}`,30);const b=await body(req),changes=[];
  if(b.terms!==undefined){if(b.terms!==true)fail('Os Termos só podem ser aceitos aqui. Para deixar de usar o serviço, exclua a conta.');changes.push(['terms',true]);}
  for(const kind of ['ai','health','ai_health'])if(b[kind]!==undefined){if(typeof b[kind]!=='boolean')fail('Consentimento inválido.');changes.push([kind,b[kind]]);}
  if(!changes.length)fail('Nada para alterar.');
  for(const [kind,granted] of changes)await recordConsent(db,user.id,kind,granted);
  const fresh=await db.prepare('SELECT id,email,name,role,terms_version,ai_consent_at,health_consent_at,ai_health_consent_at FROM users WHERE id=?').bind(user.id).first();
  return json({user:publicUser(fresh),aiFeatures:aiFeatures(env,fresh)});
 }
 if(path==='/api/account/erase'&&req.method==='POST'){
  await rate(db,`erase:${user.id}`,5);
  const b=await body(req),record=await db.prepare('SELECT salt,password_hash FROM users WHERE id=?').bind(user.id).first();
  if(typeof b.password!=='string'||await password(b.password,record.salt)!==record.password_hash)fail('Senha incorreta.',403);
  if(b.confirmed!==true&&!accepted(b.confirmed))fail('Confirme que entende que o conteúdo será apagado.');
  const sessionToken=req.headers.get('cookie')?.match(/(?:^|;\s*)mentra_session=([a-f0-9]{64})(?:;|$)/)?.[1];await eraseAccountData(db,user.id,sessionToken?await hash(sessionToken):null);await audit(db,user.id,'account_data_erased');
  return json({ok:true});
 }
 if(path==='/api/account/password'&&req.method==='POST'){
  await rate(db,`password:${user.id}`,10);const b=await body(req),record=await db.prepare('SELECT * FROM users WHERE id=?').bind(user.id).first();
  if(typeof b.password!=='string'||b.password.length<12||b.password.length>128||typeof b.currentPassword!=='string')fail('A nova senha deve ter entre 12 e 128 caracteres.');
  if(await password(b.currentPassword,record.salt)!==record.password_hash)fail('Senha atual incorreta.',403);
  const salt=random(),digest=await password(b.password,salt),revokedAt=Date.now();await db.batch([db.prepare('UPDATE users SET salt=?,password_hash=? WHERE id=?').bind(salt,digest,user.id),...revokeAccess(db,user.id,revokedAt)]);await audit(db,user.id,'password_changed');return json({ok:true},200,{'Set-Cookie':cookie('',req,0)});
 }
 if(path==='/api/account'&&req.method==='DELETE'){
  const b=await body(req),record=await db.prepare('SELECT * FROM users WHERE id=?').bind(user.id).first();if(typeof b.password!=='string'||await password(b.password,record.salt)!==record.password_hash)fail('Senha incorreta.',403);
  // Plano ativo e pagamentos não impedem a exclusão (App Store 5.1.1(v)); os registros de pagamento
  // vão para retained_payments por obrigação fiscal. Só um PIX ainda em aberto espera.
  if(!await deleteAccount(db,user,{waitOpenPix:six7payReady(env)}))fail('Há um PIX em aberto nesta conta. Aguarde a confirmação ou a expiração antes de excluir.',409);
  return json({ok:true},200,{'Set-Cookie':cookie('',req,0)});
 }
 if(path==='/api/account/export'&&req.method==='GET'){const state=await readState(db,user.id);const subscription=await db.prepare('SELECT COALESCE(offer,plan) AS plan,status,current_period_end,trial_ends_at,auto_renew,renewal_offer FROM subscriptions WHERE user_id=?').bind(user.id).first();return json({format:'mentra-life-account-v1',ownerId:user.id,exportedAt:new Date().toISOString(),baseRevision:state.revision,user:{name:user.name,email:user.email},subscription,usage:(await db.prepare('SELECT month,requests FROM ai_usage WHERE user_id=? ORDER BY month').bind(user.id).all()).results,usageByChannel:(await db.prepare('SELECT period,app,whatsapp FROM plan_usage WHERE user_id=? ORDER BY period').bind(user.id).all()).results,futureSimulations:(await db.prepare('SELECT month,created_at FROM future_simulations WHERE user_id=? ORDER BY created_at').bind(user.id).all()).results,activity:(await db.prepare('SELECT action,created_at FROM audit_log WHERE user_id=? ORDER BY created_at').bind(user.id).all()).results,integrations:{calendar:await db.prepare('SELECT id,connected_at FROM calendar_connections WHERE user_id=?').bind(user.id).first(),whatsapp:await db.prepare('SELECT phone,linked_at FROM whatsapp_links WHERE user_id=?').bind(user.id).first(),inbox:(await db.prepare('SELECT id,source,kind,payload,status,error,created_at FROM integration_inbox WHERE user_id=? ORDER BY created_at').bind(user.id).all()).results,audio:(await db.prepare('SELECT audio_hash,status,text,created_at FROM audio_requests WHERE user_id=? ORDER BY created_at').bind(user.id).all()).results,nativePushDevices:(await db.prepare('SELECT id,platform,created_at FROM native_push_devices WHERE user_id=?').bind(user.id).all()).results,pushSettings:await db.prepare('SELECT enabled,settings FROM reminder_settings WHERE user_id=?').bind(user.id).first(),pushDevices:(await db.prepare('SELECT id,endpoint,created_at FROM push_subscriptions WHERE user_id=?').bind(user.id).all()).results.map(d=>{let endpointOrigin=null;try{endpointOrigin=new URL(d.endpoint).origin;}catch{}return {id:d.id,endpointOrigin,created_at:d.created_at};})},payments:(await db.prepare('SELECT event_id,created_at FROM payment_events WHERE user_id=? ORDER BY created_at').bind(user.id).all()).results,orders:(await db.prepare('SELECT id,COALESCE(offer,plan) AS plan,amount,days,promotional,status,created_at,paid_at,refunded_at,refund_amount,terms_version FROM six7pay_orders WHERE user_id=? ORDER BY created_at').bind(user.id).all()).results,withdrawals:(await db.prepare('SELECT id,order_id,amount,requested_at,status,resolved_at FROM withdrawal_requests WHERE user_id=? ORDER BY requested_at').bind(user.id).all()).results,consents:(await db.prepare('SELECT kind,granted,version,created_at FROM consent_log WHERE user_id=? ORDER BY created_at').bind(user.id).all()).results,accessLog:(await db.prepare('SELECT event,ip,created_at FROM access_log WHERE user_id=? ORDER BY created_at').bind(user.id).all()).results,paymentMethod:await db.prepare('SELECT brand,last4,exp_month,exp_year,holder_name,client,authorized_at,created_at,updated_at FROM payment_methods WHERE user_id=?').bind(user.id).first(),feedback:(await db.prepare('SELECT id,kind,page,message,status,created_at FROM feedback WHERE user_id=? ORDER BY created_at').bind(user.id).all()).results,documentShares:{outgoing:(await db.prepare('SELECT id,document_id,recipient_id,title,filename,created_at,expires_at,revoked_at FROM document_shares WHERE owner_id=?').bind(user.id).all()).results,incoming:(await db.prepare('SELECT id,owner_id,title,filename,created_at,expires_at,revoked_at FROM document_shares WHERE recipient_id=?').bind(user.id).all()).results},data:state.data});}
 if(path==='/api/logout'&&req.method==='POST'){const token=req.headers.get('cookie')?.match(/mentra_session=([a-f0-9]{64})/)?.[1];if(token)await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await hash(token)).run();return json({ok:true},200,{'Set-Cookie':cookie('',req,0)});}
 if(path==='/api/state'&&req.method==='GET')return json(await readState(db,user.id));
 if(path==='/api/state'&&req.method==='PUT'){
  const b=await body(req);if(!b.data||typeof b.data!=='object'||!Number.isInteger(b.revision)||!['tasks','events','records','documents','inbox','messages'].every(k=>Array.isArray(b.data[k]))||!b.data.profile)fail('Estado inválido.');
  const data=JSON.stringify(b.data);if(enc.encode(data).length>5000000)fail('Limite de armazenamento atingido.',413);
  if(b.operationId!==undefined&&(typeof b.operationId!=='string'||! /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(b.operationId)))fail('Identificador de gravação inválido.');
  const checksum=await hash(data),current=await db.prepare('SELECT data,revision FROM user_states WHERE user_id=?').bind(user.id).first();
  if(current&&b.operationId){const previous=JSON.parse(current.data);if(previous.writeId===b.operationId){if(previous.checksum!==checksum)fail('Este identificador já foi usado para outro conteúdo.',409);try{await reconcileReminders(env,user.id,{data:b.data,revision:current.revision});}catch{console.error('reminder_reconcile_deferred');}return json({revision:current.revision});}}
  if(b.revision<0||(!current&&b.revision!==0))fail('Dados atualizados em outra aba. Resolva o conflito antes de continuar.',409);
  const writeId=b.operationId||crypto.randomUUID(),manifest=JSON.stringify({__mentraChunks:true,writeId,checksum}),chunks=[];for(let i=0;i<data.length;){let end=Math.min(i+250000,data.length);if(end<data.length&&data.charCodeAt(end-1)>=0xD800&&data.charCodeAt(end-1)<=0xDBFF)end--;chunks.push(data.slice(i,end));i=end;}
  const guard='EXISTS(SELECT 1 FROM user_states WHERE user_id=? AND data=?)';
  const statements=[db.prepare('INSERT INTO user_states VALUES(?,?,1,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data,revision=user_states.revision+1,updated_at=excluded.updated_at WHERE user_states.revision=? RETURNING revision').bind(user.id,manifest,Date.now(),b.revision),db.prepare(`DELETE FROM user_state_chunks WHERE user_id=? AND ${guard}`).bind(user.id,user.id,manifest),...chunks.map((chunk,slot)=>db.prepare(`INSERT INTO user_state_chunks(user_id,slot,data) SELECT ?,?,? WHERE ${guard}`).bind(user.id,slot,chunk,user.id,manifest))];
  statements.push(await shareRevocationStatement(db,user.id,b.data,manifest));
  const result=await db.batch(statements),row=result[0].results?.[0];if(!row){if(b.operationId){const latest=await db.prepare('SELECT data,revision FROM user_states WHERE user_id=?').bind(user.id).first(),meta=latest?JSON.parse(latest.data):null;if(meta?.writeId===b.operationId&&meta.checksum===checksum)return json({revision:latest.revision});}fail('Dados atualizados em outra aba. Resolva o conflito antes de continuar.',409);}try{await reconcileReminders(env,user.id,{data:b.data,revision:row.revision});}catch{console.error('reminder_reconcile_deferred');}return json({revision:row.revision});
 }
 if(path==='/api/subscription'&&req.method==='POST'){const b=await body(req),chosen=signupOffer(PLANS,b.plan);if(!chosen)fail('Plano inválido.');const changed=await db.prepare("UPDATE subscriptions SET plan=?,offer=?,renewal_offer=NULL,status='pending',current_period_end=NULL WHERE user_id=? AND (status!='active' OR (current_period_end IS NOT NULL AND current_period_end<=?)) RETURNING plan").bind(chosen.plan,chosen.id,user.id,Date.now()).first();if(!changed)fail('Alteração de plano ativo depende do gateway de pagamento.',409);return json({ok:true,status:'pending'});}
 if(path==='/api/chat'&&req.method==='POST')return json(await chat(env,user,await body(req),PLANS));
 if(path==='/api/admin/users'&&req.method==='GET'){
  if(user.role!=='admin')fail('Acesso restrito.',403);const page=Number(url.searchParams.get('page')||1),q=(url.searchParams.get('q')||'').trim(),status=url.searchParams.get('status')||'';if(!Number.isInteger(page)||page<1||page>1000000||q.length>200||(status&&!['active','pending','canceled','expired'].includes(status)))fail('Filtro inválido.');
  const now=Date.now(),month=new Date().toISOString().slice(0,7),byStatus={active:["s.status='active' AND (s.current_period_end IS NULL OR s.current_period_end>?)",[now]],expired:["s.status='active' AND s.current_period_end IS NOT NULL AND s.current_period_end<=?",[now]],pending:['s.status=?',['pending']],canceled:['s.status=?',['canceled']]}[status]||['1=1',[]];
  const filter=`(instr(lower(u.name),lower(?))>0 OR instr(lower(u.email),lower(?))>0) AND ${byStatus[0]}`,args=[q,q,...byStatus[1]],total=(await db.prepare(`SELECT COUNT(*) AS total FROM users u JOIN subscriptions s ON s.user_id=u.id WHERE ${filter}`).bind(...args).first()).total;
  const users=(await db.prepare(`SELECT u.id,u.name,u.email,u.role,u.created_at,COALESCE(s.offer,s.plan) AS plan,s.trial_ends_at,s.status,s.current_period_end,COALESCE(a.requests,0) AS requests FROM users u JOIN subscriptions s ON s.user_id=u.id LEFT JOIN ai_usage a ON a.user_id=u.id AND a.month=? WHERE ${filter} ORDER BY u.created_at DESC,u.id LIMIT 50 OFFSET ?`).bind(month,...args,(page-1)*50).all()).results;
  return json({users,total,page,pageSize:50});
 }
 if(path==='/api/admin/plans'&&req.method==='GET'){if(user.role!=='admin')fail('Acesso restrito.',403);return json({plans:catalog.offers,revision:catalog.revision});}
 if(path==='/api/admin/plans'&&req.method==='PUT'){
  if(user.role!=='admin')fail('Acesso restrito.',403);const b=await body(req);let plans;try{plans=validateCatalog(b.plans);}catch(error){fail(error.message);}
  if(!Number.isInteger(b.revision)||b.revision<0)fail('Revisão inválida.');if(b.revision!==catalog.revision)fail('Os planos foram alterados em outra sessão. Atualize o painel antes de editar.',409);
  const nextRevision=Math.max(Date.now(),b.revision+1),result=await db.prepare("INSERT INTO product_settings(key,value,updated_at) VALUES('offers',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE product_settings.updated_at=? RETURNING updated_at").bind(JSON.stringify(plans),nextRevision,b.revision).first();
  if(!result)fail('Os planos foram alterados em outra sessão. Atualize o painel antes de editar.',409);await audit(db,user.id,'plan_catalog_updated');return json({plans,revision:nextRevision});
 }
 if(path==='/api/admin/overview'&&req.method==='GET'){
  if(user.role!=='admin')fail('Acesso restrito.',403);const counts=await db.prepare("SELECT COUNT(*) AS users,SUM(CASE WHEN s.status='active' AND (s.current_period_end IS NULL OR s.current_period_end>?) THEN 1 ELSE 0 END) AS active FROM users u JOIN subscriptions s ON s.user_id=u.id").bind(Date.now()).first();const month=new Date().toISOString().slice(0,7),usage=await db.prepare('SELECT COALESCE(SUM(requests),0) AS requests FROM ai_usage WHERE month=?').bind(month).first();
  const now=Date.now(),pipeline=await db.prepare("SELECT SUM(CASE WHEN s.status='pending' THEN 1 ELSE 0 END) AS pending,SUM(CASE WHEN s.status='canceled' THEN 1 ELSE 0 END) AS canceled,SUM(CASE WHEN s.status='active' AND s.current_period_end IS NOT NULL AND s.current_period_end<=? THEN 1 ELSE 0 END) AS expired,SUM(CASE WHEN s.status='active' AND s.current_period_end>? AND s.current_period_end<=? THEN 1 ELSE 0 END) AS expiringSoon,SUM(CASE WHEN u.created_at>=? THEN 1 ELSE 0 END) AS newThisWeek FROM users u JOIN subscriptions s ON s.user_id=u.id").bind(now,now,now+7*86400000,now-7*86400000).first(),feedback=await db.prepare("SELECT COUNT(*) AS total FROM feedback WHERE status='novo'").first(),plans=(await db.prepare("SELECT COALESCE(s.offer,s.plan) AS plan,COUNT(*) AS total FROM subscriptions s WHERE s.status='active' AND (s.current_period_end IS NULL OR s.current_period_end>?) GROUP BY COALESCE(s.offer,s.plan)").bind(now).all()).results;
  return json({counts:{users:counts.users,active:counts.active||0,monthlyRequests:usage.requests},insights:{pending:pipeline.pending||0,canceled:pipeline.canceled||0,expired:pipeline.expired||0,expiringSoon:pipeline.expiringSoon||0,newThisWeek:pipeline.newThisWeek||0,feedbackNew:feedback.total||0,activeByPlan:Object.fromEntries(plans.map(p=>[p.plan,p.total]))},integrations:{database:true,deepseek:Boolean(env.DEEPSEEK_API_KEY),payments:six7payConfigured(env),whatsapp:whatsappConfigured(env)||gatewayConfigured(env),audio:Boolean(env.AI),push:Boolean(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY&&env.VAPID_SUBJECT)},month});
 }
 if(path==='/api/admin/payments'&&req.method==='GET'){
  if(user.role!=='admin')fail('Acesso restrito.',403);
  return json(await six7payAdminList(env));
 }
 if(path==='/api/admin/payments/refund'&&req.method==='POST'){
  if(user.role!=='admin')fail('Acesso restrito.',403);
  await rate(db,`refund:${user.id}`,20);
  const b=await body(req);if(b.confirm!==true)fail('Confirme o estorno.');
  const result=await six7payRefund(env,b.orderId);
  await audit(db,user.id,'payment_refund');
  return json(result);
 }
 if(path==='/api/admin/backup'&&req.method==='GET'){if(user.role!=='admin')fail('Acesso restrito.',403);return json(await backupInfo(env));}
 if(path==='/api/admin/backup'&&req.method==='PUT'){
  if(user.role!=='admin')fail('Acesso restrito.',403);await rate(db,`backup-key:${user.id}`,10);
  const b=await body(req),record=await db.prepare('SELECT salt,password_hash FROM users WHERE id=?').bind(user.id).first();
  if(typeof b.password!=='string'||await password(b.password,record.salt)!==record.password_hash)fail('Senha incorreta.',403);
  await saveBackupKey(db,b.key);await audit(db,user.id,'backup_key_updated');return json(await backupInfo(env));
 }
 if(path==='/api/admin/backup/run'&&req.method==='POST'){
  if(user.role!=='admin')fail('Acesso restrito.',403);await rate(db,`backup-run:${user.id}`,3);
  const result=await dailyBackup(env,{force:true});if(result.status==='off')fail('A cópia diária ainda não está ligada.',409);if(result.status==='busy')fail('Já existe uma cópia em andamento.',409);
  await audit(db,user.id,'backup_requested');return json({...await backupInfo(env),result:result.status});
 }
 if(path==='/api/admin/activity'&&req.method==='GET'){
  if(user.role!=='admin')fail('Acesso restrito.',403);
  const rows=(await db.prepare("SELECT a.id,a.action,a.created_at,u.name,u.email FROM audit_log a LEFT JOIN users u ON u.id=a.user_id WHERE a.action IN ('plan_catalog_updated','feedback_status','brain_guidance_updated','whatsapp_gateway_logout','payment_refund','backup_key_updated') OR a.action LIKE 'subscription:%' ORDER BY a.created_at DESC LIMIT 30").all()).results;
  const ids=[...new Set(rows.map(r=>r.action.startsWith('subscription:')?r.action.split(':')[1]:null).filter(Boolean))],targets=ids.length?Object.fromEntries((await db.prepare(`SELECT id,name,email FROM users WHERE id IN (${ids.map(()=>'?').join(',')})`).bind(...ids).all()).results.map(t=>[t.id,t])):{};
  return json({items:rows.map(r=>{const [kind,target,plan,status]=r.action.split(':');return {id:r.id,kind:kind==='subscription'?'subscription':r.action,createdAt:r.created_at,actor:r.email?{name:r.name,email:r.email}:null,...(kind==='subscription'?{plan,status,target:targets[target]?{name:targets[target].name,email:targets[target].email}:null}:{})};})});
 }
 if(path==='/api/admin/subscription'&&req.method==='POST'){
  if(user.role!=='admin')fail('Acesso restrito.',403);const b=await body(req),granted=PLANS.find(p=>p.id===b.plan);if(typeof b.userId!=='string'||!granted||!['active','pending','canceled'].includes(b.status)||!Number.isInteger(b.days)||b.days<1||b.days>366)fail('Assinatura inválida.');
  const result=await db.prepare('UPDATE subscriptions SET plan=?,offer=?,renewal_offer=NULL,status=?,current_period_end=? WHERE user_id=?').bind(granted.plan,granted.legacy?null:granted.id,b.status,b.status==='active'?Date.now()+b.days*86400000:null,b.userId).run();if(!result.meta.changes)fail('Usuário não encontrado.',404);await audit(db,user.id,`subscription:${b.userId}:${b.plan}:${b.status}`);return json({ok:true});
 }
 fail('Rota não encontrada.',404);
}
export default {async fetch(req,env,ctx){let response;try{response=await handle(req,env,ctx);}catch(error){response=json({error:error.status?error.message:'Erro interno. Tente novamente.'},error.status||500);}const result=new Response(response.body,response);result.headers.set('X-Content-Type-Options','nosniff');result.headers.set('Referrer-Policy',new URL(req.url).pathname.startsWith('/api/calendar')||(new URL(req.url).pathname.startsWith('/api/document-shares')||new URL(req.url).pathname.startsWith('/calendar-callback'))?'no-referrer':'same-origin');if(new URL(req.url).pathname.startsWith('/api/calendar')||new URL(req.url).pathname.startsWith('/api/document-shares')){result.headers.set('Cache-Control','no-store, private');result.headers.set('X-Robots-Tag','noindex, nofollow, noarchive');}result.headers.set('X-Frame-Options','DENY');result.headers.set('Permissions-Policy','camera=(), geolocation=(), payment=(), usb=(), microphone=(self)');if(new URL(req.url).protocol==='https:')result.headers.set('Strict-Transport-Security','max-age=31536000; includeSubDomains');result.headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");return result;},async scheduled(event,env){if(await env.DB.prepare("SELECT key FROM product_settings WHERE key='restore_quarantine'").first())return;const results=await Promise.allSettled([processWhatsAppInbox(env),processPush(env),processNativePush(env),six7payReconcile(env),cardRenewals(env),processCloudJobs(env).finally(()=>monitorCloudChannel(env)),processEmails(env),sendDigests(env)]);for(let i=0;i<results.length;i++)if(results[i].status==='rejected')console.error(['whatsapp_job_failed','push_job_failed','native_push_job_failed','six7pay_job_failed','card_job_failed','whatsapp_cloud_job_failed','email_job_failed','whatsapp_digest_failed'][i]);const now=Date.now(),cutoff=now-30*86400000;await env.DB.batch([cloudCleanup(env.DB,now),env.DB.prepare('DELETE FROM calendar_oauth WHERE expires_at<?').bind(now),env.DB.prepare('DELETE FROM sessions WHERE expires_at<?').bind(now),env.DB.prepare('DELETE FROM password_resets WHERE created_at<?').bind(now-86400000),env.DB.prepare('DELETE FROM rate_limits WHERE expires_at<?').bind(now),env.DB.prepare('DELETE FROM whatsapp_link_codes WHERE expires_at<?').bind(now),env.DB.prepare('DELETE FROM whatsapp_control_receipts WHERE created_at<?').bind(cutoff),env.DB.prepare('DELETE FROM audio_requests WHERE created_at<?').bind(cutoff),env.DB.prepare('DELETE FROM audio_daily_claims WHERE day<?').bind(new Date(cutoff).toISOString().slice(0,10)),env.DB.prepare('DELETE FROM transcription_usage WHERE day<?').bind(new Date(cutoff).toISOString().slice(0,10)),env.DB.prepare('DELETE FROM integration_inbox WHERE updated_at<?').bind(cutoff),env.DB.prepare('DELETE FROM reminder_jobs WHERE due_at<?').bind(cutoff),env.DB.prepare('DELETE FROM document_shares WHERE expires_at<? OR revoked_at<?').bind(cutoff,cutoff),env.DB.prepare('DELETE FROM ai_requests WHERE created_at<? AND lease_until<?').bind(cutoff,now),env.DB.prepare('DELETE FROM retained_payments WHERE delete_after<?').bind(now),env.DB.prepare('DELETE FROM access_log WHERE created_at<?').bind(now-183*86400000)]);
// Por último e sozinha: se a cópia falhar ou passar do limite de memória, o resto do minuto já foi feito.
await dailyBackup(env);}};
