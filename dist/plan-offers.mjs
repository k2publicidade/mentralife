// Textos dos planos usados na página inicial, em Planos, no formulário do cartão e nos avisos.
import {escapeHtml as esc} from './core.mjs';

export const brl=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export const brlShort=c=>c%100===0?(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL',minimumFractionDigits:0,maximumFractionDigits:0}):brl(c);
export const dateBR=ms=>new Date(ms).toLocaleDateString('pt-BR');
export const periodLabel=days=>days>=365?'ano':'mês';
const number=n=>Number(n||0).toLocaleString('pt-BR');

/** Junta as ofertas à venda por plano: [{tier,name,tagline,description,mensal,anual}]. */
export function tiersOf(plans=[]){
 const tiers=[];
 for(const p of plans){
  if(!p.onSale||!p.priceCents)continue;
  let t=tiers.find(x=>x.tier===p.tier);
  if(!t)tiers.push(t={tier:p.tier,name:p.tierName,tagline:p.tagline,description:p.description,any:p});
  t[p.cycle]=p;
 }
 return tiers;
}

/** Preço do plano, com o anual em seguida ("pague 10 meses e use 12" só quando a conta fecha). */
export function tierPriceMarkup({mensal,anual}){
 const main=mensal||anual,tenMonths=mensal&&anual&&anual.priceCents===mensal.priceCents*10;
 return `<p class="plan-price"><strong>${brlShort(main.priceCents)}</strong> <small>por ${periodLabel(main.days)}</small></p>`+
  (mensal&&anual?`<p class="plan-annual">ou ${brlShort(anual.priceCents)} por ano${tenMonths?': pague 10 meses e use 12':''}</p>`:'');
}

/** O que cada plano inclui. O número de WhatsApp só vem do servidor para quem já entrou na conta. */
export function tierFeatures({tier,any}){
 const app=`Até ${number(any.appMonthly)} respostas da IA no app por mês`;
 const whatsapp=any.whatsappMonthly?`Até ${number(any.whatsappMonthly)} respostas pelo WhatsApp por mês`:'WhatsApp com limite mensal, mostrado antes de contratar';
 if(tier==='essencial')return ['Agenda, tarefas e documentos','Finanças e recibos em PDF','Impulso e bem-estar',app,'Sem conversa pelo WhatsApp'];
 const list=['Tudo do Essencial','Mentra no seu WhatsApp: texto, áudio, foto e PDF',app,whatsapp];
 if(tier==='premium'&&any.futureMonthly)list.push(`Mentra Futuro: ${number(any.futureMonthly)} simulações por mês`);
 return list;
}

/** "Neste mês: 12 de 1.700 respostas no app e 3 de 300 no WhatsApp." */
export function usageText(usage={}){
 const {limits,kind}=usage;if(!limits)return '';
 if(usage.pooled)return `${number(usage.requests)} de ${number(limits.app)} mensagens de IA usadas neste mês. A contagem recomeça no dia 1º.`;
 const parts=[`${number(usage.app)} de ${number(limits.app)} respostas da IA no app`];
 if(limits.whatsapp)parts.push(`${number(usage.whatsapp)} de ${number(limits.whatsapp)} no WhatsApp`);
 return kind==='trial'?`No seu teste grátis: ${parts.join(' e ')}.`:`Neste mês: ${parts.join(' e ')}. A contagem recomeça no dia 1º.`;
}

/** Aviso antes de uma cobrança (5º dia do teste, 30 dias antes do anual) ou da mudança dos planos antigos. */
export function billingNoticeMarkup(billing,{name=''}={}){
 const n=billing?.notice;if(!n)return '';
 const first=String(name).trim().split(/\s+/)[0],next=billing.nextCharge,link=globalThis.mentraNative?'#/perfil':'#/planos';
 let title,text,action='Ver meu plano';
 if(n.kind==='trial'){
  title=`${first?first+', seu':'Seu'} teste grátis termina em ${dateBR(n.at)}`;
  text=next?`Nesse dia, o plano ${next.name} continua por ${brl(next.cents)}${billing.card?`, no cartão final ${billing.card.last4}`:''}, e renova a cada ${periodLabel(next.days)}. Se não quiser seguir, cancele em ${globalThis.mentraNative?'Meu espaço':'Planos'} antes disso, sem custo.`:'Você cancelou a renovação: nada será cobrado. Seus dados continuam guardados.';
  if(next)action='Ver ou cancelar';
 }else if(n.kind==='annual'){
  title=`Seu plano anual renova em ${dateBR(n.at)}`;
  text=`Vamos cobrar ${brl(next.cents)} no cartão${billing.card?` final ${billing.card.last4}`:''} por mais um ano. Se não quiser renovar, cancele antes dessa data, sem multa.`;action='Ver ou cancelar';
 }else{
  title='Os planos da Mentra mudaram';
  text=`Para você, nada muda até ${dateBR(n.at)}: valem o preço e os limites que você contratou. Depois dessa data, só cobramos se você escolher um dos planos novos.`;
  if(globalThis.mentraNative)text=`Para você, nada muda até ${dateBR(n.at)}: valem as condições que você contratou.`;else action='Conhecer os planos';
 }
 return `<section class="card billing-notice" role="status"><div><h2>${esc(title)}</h2><p>${esc(text)}</p></div><a class="outline" href="${link}">${action}</a></section>`;
}
