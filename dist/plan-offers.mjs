// Textos dos planos usados na página inicial, em Planos, no formulário do cartão e nos avisos.
import {escapeHtml as esc} from './core.mjs';

export const brl=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export const brlShort=c=>c%100===0?(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL',minimumFractionDigits:0,maximumFractionDigits:0}):brl(c);
export const dateBR=ms=>new Date(ms).toLocaleDateString('pt-BR');
export const periodLabel=days=>days>=365?'ano':days>=90?'trimestre':'mês';
const number=n=>Number(n||0).toLocaleString('pt-BR');
/** O valor em destaque: a parcela no cartão ou o preço do mês. */
export const mainPrice=p=>p.installments>1?`${p.installments}x de ${brlShort(p.priceCents/p.installments)}`:brlShort(p.priceCents);
/** "R$ 99 por mês" ou "12x de R$ 49 (R$ 588 por ano)". O total aparece sempre que há parcelas. */
export const priceText=p=>p.installments>1?`${mainPrice(p)} (${brlShort(p.priceCents)} por ${periodLabel(p.days)})`:`${mainPrice(p)} por ${periodLabel(p.days)}`;
/** Quanto a pessoa economiza em relação a pagar mês a mês. */
export function savings(p,plans=[]){
 const month=plans.find(x=>x.cycle==='mensal'&&x.onSale&&x.priceCents);
 return month&&p.days>=90?Math.max(0,month.priceCents*Math.round(p.days/30)-p.priceCents):0;
}
/** À venda, do período mais curto ao mais longo. */
export const saleOffers=(plans=[])=>plans.filter(p=>p.onSale&&p.priceCents).sort((a,b)=>a.days-b.days);
export function priceMarkup(p,plans=[]){
 const off=savings(p,plans),per=periodLabel(p.days);
 if(!(p.installments>1))return `<p class="plan-price"><strong>${mainPrice(p)}</strong> <small>por ${per}</small></p>`;
 return `<p class="plan-price promo">${off?`<span class="plan-price-from">De <s>${brlShort(p.priceCents+off)}</s></span> `:''}<span class="plan-price-now">${off?'por ':''}<strong>${mainPrice(p)}</strong></span> <small>${brlShort(p.priceCents)} por ${per}${off?`, com ${brlShort(off)} de desconto`:''}</small></p>`;
}
export const planFinePrint=(plans=[])=>plans.some(p=>savings(p,plans))?'<p class="plan-fineprint">Desconto em relação ao mesmo tempo no plano mensal. Parcelas sem juros. Pagamento no cartão de crédito: a assinatura renova no mesmo valor até você cancelar.</p>':'';
/** O que está incluído, igual nos três períodos. Sem limite de mensagens, salvo se o painel definir um. */
export function planFeatures(p){
 return [p.appMonthly?`${number(p.appMonthly)} respostas da IA no app por mês`:'Mensagens com a IA sem limite',p.whatsappMonthly?`${number(p.whatsappMonthly)} respostas pelo WhatsApp por mês`:p.whatsappMonthly===0||p.whatsapp===false?'':'Mentra no app e no WhatsApp','Agenda, tarefas e documentos','Finanças e recibos em PDF','Mentra Futuro, Impulso e bem-estar'].filter(Boolean);
}
export const monthlyText=p=>p.appMonthly?`${number(p.appMonthly)} respostas da IA no app${p.whatsappMonthly?` e ${number(p.whatsappMonthly)} no WhatsApp`:''} por mês`:'Mensagens sem limite, no app e no WhatsApp';

/** "Neste mês: 12 de 1.700 respostas no app e 3 de 300 no WhatsApp." */
export function usageText(usage={}){
 const {limits,kind}=usage;if(!limits||!usage.pooled&&!limits.app&&!limits.whatsapp)return '';
 if(usage.pooled)return `${number(usage.requests)} de ${number(limits.app)} mensagens de IA usadas neste mês. A contagem recomeça no dia 1º.`;
 const parts=[];if(limits.app)parts.push(`${number(usage.app)} de ${number(limits.app)} respostas da IA no app`);
 if(limits.whatsapp)parts.push(`${number(usage.whatsapp)} de ${number(limits.whatsapp)} no WhatsApp`);
 return kind==='trial'?`No seu teste grátis: ${parts.join(' e ')}.`:`Neste mês: ${parts.join(' e ')}. A contagem recomeça no dia 1º.`;
}

/** Aviso 30 dias antes de renovar o anual ou da mudança dos planos antigos. */
export function billingNoticeMarkup(billing){
 const n=billing?.notice;if(!n)return '';
 const next=billing.nextCharge,link=globalThis.mentraNative?'#/perfil':'#/planos';
 let title,text,action='Ver meu plano';
 if(n.kind==='annual'){
  title=`Seu plano anual renova em ${dateBR(n.at)}`;
  text=`Vamos cobrar ${priceText({...next,priceCents:next.cents})} no cartão${billing.card?` final ${billing.card.last4}`:''} por mais um ano. Se não quiser renovar, cancele antes dessa data, sem multa.`;action='Ver ou cancelar';
 }else{
  title='Os planos da Mentra mudaram';
  text=`Para você, nada muda até ${dateBR(n.at)}: valem o preço e os limites que você contratou. Depois dessa data, só cobramos se você escolher um período do plano novo.`;
  if(globalThis.mentraNative)text=`Para você, nada muda até ${dateBR(n.at)}: valem as condições que você contratou.`;else action='Conhecer os planos';
 }
 return `<section class="card billing-notice" role="status"><div><h2>${esc(title)}</h2><p>${esc(text)}</p></div><div class="billing-notice-actions"><a class="outline" href="${link}">${action}</a></div></section>`;
}
