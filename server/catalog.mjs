// Um plano só, com tudo incluído, em três períodos. Cada período é uma oferta.
// Quem assinou antes (subscriptions.offer vazio) segue em LEGACY_PLANS até o fim do período pago.
// subscriptions.plan e six7pay_orders.plan têm um CHECK com os ids antigos; `plan` guarda o equivalente.
export const PLAN_IDS=['essencial','plus','premium'];
export const PLAN={tier:'mentra',tierName:'Mentra Life',description:'Acesso completo: rotina, finanças, documentos, WhatsApp, Mentra Futuro e a IA da Mentra.'};
// appMonthly e whatsappMonthly: null = sem limite de mensagens (decisão de 30/12/2026).
// No cartão, o trimestral e o anual são parcelados sem juros para o cliente (installments).
const offer=(cycle,plan,name,days,priceCents,installments)=>({id:'mentra_'+cycle,cycle,plan,name,days,priceCents,installments,...PLAN,onSale:true,appMonthly:null,whatsappMonthly:null,currency:'BRL'});
export const DEFAULT_OFFERS=[
 offer('anual','premium','Anual',365,58800,12),
 offer('trimestral','plus','Trimestral',90,19500,3),
 offer('mensal','essencial','Mensal',30,9900,1)
];
export const OFFER_IDS=DEFAULT_OFFERS.map(o=>o.id);

const LEGACY_PLANS=[
 {id:'essencial',name:'Mensal (plano anterior)',days:30,priceCents:9990,monthlyRequests:2000},
 {id:'plus',name:'Trimestral (plano anterior)',days:90,priceCents:19990,monthlyRequests:2000},
 {id:'premium',name:'Anual (plano anterior)',days:365,priceCents:49990,monthlyRequests:2000}
].map(p=>({...p,plan:p.id,legacy:true,onSale:false,description:'Plano contratado antes dos planos atuais.',currency:'BRL'}));

const cents=value=>Number.isInteger(value)&&value>=100&&value<=10000000;
const limit=value=>value===null||Number.isInteger(value)&&value>=0&&value<=1000000;
/** Confere o que o painel envia. Id, plano, ciclo, nome e dias são fixos no código. */
export function validateCatalog(input){
 if(!Array.isArray(input)||input.length!==OFFER_IDS.length)throw Error('Informe os três períodos do plano.');
 if(!input.some(p=>p?.onSale===true))throw Error('Deixe pelo menos uma opção à venda.');
 return DEFAULT_OFFERS.map(base=>{
  const rows=input.filter(p=>p?.id===base.id);if(rows.length!==1)throw Error('Cada opção de plano precisa aparecer uma única vez.');
  const p=rows[0],description=typeof p.description==='string'?p.description.trim():'';
  if(!description||description.length>240)throw Error('Cada plano precisa de uma descrição de até 240 caracteres.');
  if(!cents(p.priceCents))throw Error('Defina um preço entre R$ 1,00 e R$ 100.000,00.');
  if(p.priceCents%base.installments)throw Error(`O preço do ${base.name} precisa dividir certo em ${base.installments} parcelas.`);
  if(typeof p.onSale!=='boolean')throw Error('Informe se cada opção está à venda.');
  if(!limit(p.appMonthly)||p.appMonthly===0)throw Error('O limite de respostas no app deve ficar vazio (sem limite) ou ser um inteiro entre 1 e 1.000.000.');
  if(!limit(p.whatsappMonthly))throw Error('O limite do WhatsApp deve ficar vazio (sem limite) ou ser um inteiro entre 0 e 1.000.000.');
  return {...base,description,priceCents:p.priceCents,onSale:p.onSale,appMonthly:p.appMonthly,whatsappMonthly:p.whatsappMonthly};
 });
}

/** offers: os três períodos atuais. plans: ofertas e planos anteriores juntos (os ids não se repetem). */
export async function loadPlans(db){
 const rows=(await db.prepare("SELECT key,value,updated_at FROM product_settings WHERE key IN ('plans','offers')").all()).results;
 const row=rows.find(r=>r.key==='offers'),old=rows.find(r=>r.key==='plans'),offers=row?validateCatalog(JSON.parse(row.value)):structuredClone(DEFAULT_OFFERS);
 // O limite contratado por quem já assinava é o que estava salvo no painel antigo.
 const saved=old?JSON.parse(old.value):[];
 const legacy=LEGACY_PLANS.map(p=>{const s=Array.isArray(saved)?saved.find(x=>x?.id===p.id&&Number.isInteger(x.days)):null;return s&&Number.isInteger(s.monthlyRequests)?{...p,monthlyRequests:s.monthlyRequests}:{...p};});
 return {offers,plans:[...offers,...legacy],revision:row?.updated_at||0};
}

/** A oferta (ou o plano anterior) desta assinatura. */
export const planOf=(plans,sub)=>plans.find(p=>p.id===(sub?.offer||sub?.plan))||null;
export const sellable=(plans,id)=>plans.find(p=>p.id===id&&p.onSale&&p.priceCents)||null;
/** Cadastro: uma aba aberta antes da troca de planos ainda envia o id antigo. */
export const signupOffer=(plans,id)=>sellable(plans,id)||(PLAN_IDS.includes(id)?plans.find(p=>p.onSale&&p.plan===id)||plans.find(p=>p.onSale):null)||null;

// O teste grátis é só para quem nunca pagou.
export async function neverPaid(db,userId){
 const paid=await db.prepare(`SELECT 1 AS paid FROM six7pay_orders WHERE user_id=? AND (status='paid' OR paid_at IS NOT NULL)
  UNION ALL SELECT 1 FROM payment_events WHERE user_id=? LIMIT 1`).bind(userId,userId).first();
 return !paid;
}
