/** Tela do Mentra Futuro. As contas ficam em future-core.mjs; aqui só há leitura, escolha e confirmação. */
import {escapeHtml as esc,id as newId,money} from './core.mjs';
import {operationDate,currentTimeZone} from './time.mjs';
import {LEGAL_LINKS} from './legal.mjs';
import {consentMissing} from './consent-ui.mjs';
import {audioMessage,audioAccept,recordVoice} from './chat-audio.mjs';
import {DECISIONS,AREAS,COMMON_FIELDS,futureState,consented,setConsent,decisionFromText,readValues,simulate,financialBase,saveSimulation,removeSimulation,planForSimulation,planDraft,confirmPlan,planProgress,planReview,renamePlan,setStepDone,setStepDate,addPlanStep,removePlanStep,removePlan,plural,shortDate,longDate,monthName} from './future-core.mjs';

const LEVELS={ok:['Acima do seu mínimo','good'],low:['Abaixo do seu mínimo','warn'],negative:['Faltaria dinheiro','bad'],unknown:['Não calculado','warn']};
const COLORS=['#a8792c','#173e32','#3b7f97'];
const brl=cents=>money(Math.round(cents/100)*100).replace(/,00$/,'');
const tag=(tone,text)=>`<span class="future-tag ${tone}">${text}</span>`;
const items=(values,cls='')=>values.length?`<ul class="future-list ${cls}">${values.map(v=>`<li>${esc(v)}</li>`).join('')}</ul>`:'<p class="muted">Nada por aqui.</p>';

export function futureEnabled(){const platform=globalThis.mentraPlatform;return platform?platform.future?.enabled===true:true;}

export function createFutureUI(ctx){
 const {getState,setState,save,toast,render,modal,closeModal,button,link,icon,heading,getRoute,goTo}=ctx;
 let draft=null,pending=null,question='',busy=false,status='',recorder=null,audioAbort=null,epoch=0,selected={};
 const today=()=>operationDate(),future=()=>futureState(getState()),platform=()=>globalThis.mentraPlatform;
 const healthAllowed=()=>!consentMissing('health');
 const legal=text=>`<a href="${LEGAL_LINKS.privacy}">${text}</a>`;
 const effective=sim=>({...sim,areas:{...sim.areas,health:sim.areas.health===true&&healthAllowed()}});
 const back=(text,path)=>link(icon('back')+' '+text,path,'back-link');
 function commit(next,{message='',route='',close=false}={}){
  const before=getState();setState(next);
  if(save()===false){setState(before);toast('Não foi possível guardar. Nada foi alterado.');render();return false;}
  if(close)closeModal();if(route)goTo(route);else render();if(message)toast(message);return true;
 }
 const attempt=fn=>{try{return fn();}catch(error){toast(error.message);return null;}};
 const fail=(text,selector='#future-error')=>{const node=document.querySelector(selector);if(node){node.textContent=text;node.scrollIntoView?.({block:'center'});}else toast(text);};

 /* ----- aceite ----- */
 function consentPage(){return heading('MENTRA FUTURO · AUTORIZAÇÃO','Antes de simular','Para comparar caminhos, a Mentra precisa cruzar dados de áreas diferentes da sua conta. Você decide.')+
  `<div class="future-columns"><section class="card"><h2>O que a simulação usa</h2><ul class="future-areas">${Object.values(AREAS).map(a=>`<li>${icon(a.icon)}<span><b>${a.label}</b><small>${a.hint}</small></span></li>`).join('')}</ul><p class="form-help">Em cada simulação você escolhe quais áreas consultar. O cofre de senhas nunca é usado.</p></section>`+
  `<section class="card"><h2>Como funciona</h2><dl class="future-how"><dt>Quem faz as contas</dt><dd>O próprio sistema, com os seus registros. A IA não calcula nem estima valores.</dd><dt>O que vai para a IA</dt><dd>Só o texto ou o áudio da sua pergunta, e apenas se você já autorizou a Mentra IA. Saldos, agenda, documentos, saúde e senhas não são enviados.</dd><dt>O que muda nos seus registros</dt><dd>Nada, durante a simulação. Tarefas e compromissos só são criados quando você confirma um plano.</dd><dt>Se você mudar de ideia</dt><dd>Retire a autorização quando quiser, aqui mesmo. Seus planos continuam na conta.</dd></dl></section></div>`+
  `<form id="future-consent-form" class="card future-consent"><label class="check-field"><input type="checkbox" name="accept" required><span><b>Autorizo a Mentra a cruzar os dados das áreas que eu escolher para simular minhas decisões e montar meus planos.</b></span></label><p class="form-help">Leia também o ${legal('Aviso de Privacidade')}. É uma simulação, não uma garantia de resultado nem orientação financeira ou médica.</p><p id="future-error" class="form-error" role="alert"></p><div class="modal-actions"><button class="primary" type="submit">Autorizar e continuar</button>${link('Agora não','hoje','outline')}</div></form>`;}
 function privacyPage(){const c=future().consent;return back('Mentra Futuro','futuro')+heading('MENTRA FUTURO','Sua autorização','Veja o que você autorizou e retire quando quiser.')+
  `<section class="card"><h2>${c.acceptedAt?'Autorizado':'Sem autorização'}</h2><p>${c.acceptedAt?`Desde ${esc(new Date(c.acceptedAt).toLocaleDateString('pt-BR'))}. Sem ela, o Mentra Futuro não simula. Seus planos, tarefas e compromissos continuam na conta.`:'O Mentra Futuro fica desligado até você autorizar.'}</p>${c.acceptedAt?button('Retirar autorização','future-revoke','outline danger'):link('Ver e autorizar','futuro','primary')}</section>`+
  `<section class="card"><h2>Histórico</h2>${c.log.length?`<ul class="future-list">${[...c.log].reverse().map(x=>`<li>${x.granted?'Autorizado':'Retirado'} em ${esc(new Date(x.at).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}))}, texto versão ${esc(x.version)}</li>`).join('')}</ul>`:'<p class="muted">Nenhum registro.</p>'}<p class="form-help">As autorizações da Mentra IA e de Saúde e bem-estar ficam em ${link('Meu espaço','perfil')}.</p></section>`;}

 /* ----- início ----- */
 function quota(){const f=platform()?.future;if(!f?.limit)return '';const left=f.remaining;return `<p class="future-quota">${f.period==='month'?`${plural(left,'simulação disponível','simulações disponíveis')} neste mês.`:left?'Você tem 1 simulação grátis.':'Você já usou sua simulação grátis.'} Mudar os valores de uma simulação não gasta outra.${f.preview?' <b>Prévia da administração: os clientes ainda não veem esta área.</b>':''}</p>`;}
 function planCard(plan){const state=getState(),p=planProgress(state,plan),review=planReview(state,plan,today());return `<a class="card future-plan-card" href="#/futuro/plano/${esc(plan.id)}"><span class="round-icon">${icon(DECISIONS[plan.decision].icon)}</span><span class="future-plan-text"><b>${esc(plan.title)}</b><small>${p.next?`Próxima etapa: ${esc(p.next.title)}${p.next.date?', '+longDate(p.next.date):''}`:'Todas as etapas concluídas'}</small><span class="progress"><i style="width:${p.percent}%"></i></span></span><span>${p.done} de ${p.total}</span>${review.changed?tag('warn','Vale reavaliar'):''}</a>`;}
 function homePage(){const plans=future().plans,ai=!consentMissing('ai');return `<section class="future-hero"><div><p class="eyebrow">MENTRA FUTURO</p><h1>O que você está planejando para o seu futuro?</h1><form id="future-question-form"><label class="future-sr" for="future-question">Escreva sua decisão ou objetivo</label><textarea id="future-question" name="question" rows="2" maxlength="300" required placeholder="Ex.: Quero viajar em março e gastar 4.000">${esc(question)}</textarea><div class="future-ask">${ai?`<button type="button" class="outline" data-action="future-audio" aria-pressed="${Boolean(recorder)}" ${busy?'disabled':''}>${recorder?'Parar e usar áudio':'Falar'}</button><label class="outline future-file">Enviar áudio<input id="future-audio-file" type="file" accept="${audioAccept}" ${busy?'disabled':''}></label>`:''}<button class="primary" type="submit" ${busy?'disabled':''}>Continuar ${icon('arrow')}</button></div></form><p id="future-error" role="status">${esc(status||(ai?'Nada muda nos seus registros durante uma simulação.':'Nada muda nos seus registros. Para usar áudio, autorize a Mentra IA em Meu espaço.'))}</p></div></section>${quota()}`+
  `<section class="future-block"><h2>Comece por uma decisão</h2><div class="future-suggestions">${Object.entries(DECISIONS).map(([k,d])=>`<button data-action="future-suggest" data-key="${k}">${icon(d.icon)}<span>${d.question}</span>${icon('arrow')}</button>`).join('')}</div></section>`+
  `<section class="future-block"><div class="section-head"><h2>Meus Planos</h2>${link('Ver todos e o histórico','futuro/planos')}</div>${plans.length?plans.slice(0,2).map(planCard).join(''):'<p class="muted">Você ainda não tem planos. Simule uma decisão e transforme um cenário em plano.</p>'}</section><p class="form-help">${link('Autorização e privacidade','futuro/privacidade')}</p>`;}

 /* ----- formulário ----- */
 const display=(f,v)=>v===undefined||v===null?'':f.type==='date'||f.type==='choice'?v:typeof v==='number'?v.toLocaleString('pt-BR',{maximumFractionDigits:2}):v;
 function field(f,raw,errors){const key='future-'+f.key,value=display(f,raw[f.key]),label=`${f.label}${f.required?'':' <small>(opcional)</small>'}`,note=errors?.[f.key],attrs=`id="${key}" name="${f.key}" ${note?`aria-invalid="true" aria-describedby="${key}-error"`:''}`;
  const input=f.type==='choice'?`<select ${attrs}><option value="">Escolha</option>${f.options.map(([v,t])=>`<option value="${v}" ${v===value?'selected':''}>${esc(t)}</option>`).join('')}</select>`:f.type==='date'?`<input ${attrs} type="date" min="${today()}" value="${esc(value)}">`:`<input ${attrs} type="text" inputmode="${f.type==='integer'?'numeric':'decimal'}" autocomplete="off" value="${esc(value)}" ${f.type==='money'?'placeholder="R$"':''}>`;
  return `<div class="future-field"><label for="${key}">${label}</label>${input}${f.hint?`<small>${f.hint}</small>`:''}${note?`<small class="form-error" id="${key}-error">${esc(note)}</small>`:''}</div>`;}
 function preparePage(){
  if(!draft)return back('Mentra Futuro','futuro')+heading('MENTRA FUTURO','Comece uma simulação','Escreva sua decisão ou escolha uma sugestão.')+link('Começar','futuro','primary');
  if(!draft.decision)return back('Voltar','futuro')+heading('MENTRA FUTURO','Sobre o que é a sua decisão?',`“${esc(draft.question)}”`)+`<div class="future-suggestions">${Object.entries(DECISIONS).map(([k,d])=>`<button data-action="future-kind" data-key="${k}">${icon(d.icon)}<span>${d.label}</span>${icon('arrow')}</button>`).join('')}</div>`;
  const d=DECISIONS[draft.decision],errors=draft.errors||{},base=draft.areas.finance?financialBase(getState(),today(),{}):null,needs=base?.needs||[];
  const found=base?[base.balanceCents!==null?`Saldo de hoje: ${brl(base.balanceCents)}`:'',base.income?`Receitas: ${brl(base.income)} por mês`:'',base.expense?`Despesas: ${brl(base.expense)} por mês`:'',base.future.length?plural(base.future.length,'conta futura','contas futuras'):''].filter(Boolean):[];
  const urgent=COMMON_FIELDS.filter(f=>needs.includes(f.key)),rest=COMMON_FIELDS.filter(f=>!needs.includes(f.key));
  return back(draft.saved?'Voltar aos cenários':'Voltar',draft.saved?'futuro/simulacao/'+draft.id:'futuro')+heading('MENTRA FUTURO',draft.saved?'Simular novamente':'Antes de simular',`“${esc(draft.question)}”`)+
   `<form id="future-prepare-form" novalidate><div class="future-columns"><section class="card"><h2>O que posso consultar?</h2><p class="muted">Só as áreas que importam para esta decisão.</p>${d.areas.map(a=>{const off=a==='health'&&!healthAllowed();return `<label class="check-field future-area"><input type="checkbox" name="area-${a}" ${draft.areas[a]&&!off?'checked':''} ${off?'disabled':''}><span><b>${AREAS[a].label}</b><small>${AREAS[a].hint}${off?'. Autorize primeiro em Saúde e bem-estar':a==='health'?'. Opcional':''}</small></span></label>`;}).join('')}`+
   `${base?`<h3>O que encontrei no dinheiro</h3>${found.length?items(found):'<p class="muted">Ainda não há saldo nem movimentos registrados.</p>'}`:''}${urgent.length?`<p class="future-notice">Para calcular o dinheiro, falta: ${urgent.map(f=>f.label.toLowerCase()).join('; ')}. Sem isso, a análise fica incompleta.</p>${urgent.map(f=>field({...f,required:true},draft.raw,errors)).join('')}`:''}${rest.length?`<details ${rest.some(f=>draft.raw[f.key]!==undefined&&draft.raw[f.key]!=='')?'open':''}><summary>Usar outros valores só nesta simulação</summary>${rest.map(f=>field(f,draft.raw,errors)).join('')}<p class="form-help">Seus registros continuam iguais.</p></details>`:''}</section>`+
   `<section class="card"><h2>O que só você sabe</h2><p class="muted">${draft.read?'Já preenchi o que você escreveu. Confira. ':''}Se não souber um campo opcional, deixe em branco: vou avisar em vez de supor.</p><div class="future-fields">${d.fields.map(f=>field(f,draft.raw,errors)).join('')}</div></section></div>`+
   `<p id="future-error" class="form-error" role="alert">${Object.keys(errors).length?'Confira os campos marcados.':''}</p><div class="future-actions"><button class="primary" type="submit" ${busy?'disabled':''}>${draft.saved?'Atualizar cenários':'Ver cenários'} ${icon('arrow')}</button><button type="button" class="text-link" data-action="future-change-kind">Mudar o tipo de decisão</button></div></form>`;
 }
 const readForm=form=>{const raw=Object.fromEntries(new FormData(form)),areas={};for(const a of DECISIONS[draft.decision].areas)areas[a]=raw['area-'+a]==='on';return {raw:Object.fromEntries(Object.entries(raw).filter(([k])=>!k.startsWith('area-'))),areas};};
 function begin(text,decision,values={}){draft={id:newId(),question:text,decision,raw:{...values},areas:{},read:Object.keys(values).length>0,saved:false,errors:{}};if(decision)startAreas();goTo('futuro/nova');}
 function startAreas(){draft.areas=Object.fromEntries(DECISIONS[draft.decision].areas.map(a=>[a,a!=='health']));}
 async function ask(text){
  if(busy)return;question=text;let decision=decisionFromText(text),values={};
  if(platform()&&!consentMissing('ai')){
   busy=true;status='Lendo sua pergunta…';render();const at=epoch;
   try{const {send}=await import('./platform.mjs'),reply=await send('future/interpret',{question:text,today:today()},'POST',{signal:AbortSignal.timeout(25000)});if(reply.decision){decision=reply.decision;values=reply.values||{};}}catch{/* sem a IA, a pessoa escolhe o tipo e preenche */}
   finally{busy=false;status='';}
   if(at!==epoch){render();return;}
  }
  question='';begin(text,decision,values);
 }
 async function runSimulation(form){
  if(busy||!draft)return;Object.assign(draft,readForm(form));
  const result=readValues(draft.decision,draft.raw,today());draft.errors=result.errors;
  if(!result.ok){render();document.querySelector('#future-prepare-form [aria-invalid]')?.focus?.();return;}
  if(platform()&&!draft.reserved){
   busy=true;render();let message='';
   try{const {send}=await import('./platform.mjs'),usage=await send('future/simulations',{requestId:draft.id});Object.assign(platform().future,usage);draft.reserved=true;}catch(error){message=error instanceof TypeError||error.name==='TimeoutError'?'Sem conexão. Sua simulação continua aqui; tente de novo quando a internet voltar.':error.message;}
   finally{busy=false;}
   if(message){render();fail(message);return;}
  }
  const simulation=effective({id:draft.id,decision:draft.decision,question:draft.question,values:result.values,areas:draft.areas}),key=draft.id;delete selected[key];
  if(commit(saveSimulation(getState(),simulation),{route:'futuro/simulacao/'+key}))draft=null;
 }

 /* ----- cenários ----- */
 function chart(r,active){
  const small=globalThis.innerWidth<760,W=small?340:880,H=small?230:270,L=small?52:66,R=12,T=12,B=28,n=r.scenarios[0].series.length;if(n<2)return '';
  const all=r.scenarios.flatMap(s=>s.series.map(p=>p.cents)).concat(0,r.floorCents),span=Math.max(...all)-Math.min(...all)||1,step=[1,2,2.5,5,10,20,25,50,100,200,250,500,1000,2000,5000,10000].map(x=>x*10000).find(x=>span/x<=5)||span/4,lo=Math.floor(Math.min(...all)/step)*step,hi=Math.ceil(Math.max(...all)/step)*step,x=i=>(L+(W-L-R)*i/(n-1)).toFixed(1),y=v=>(T+(H-T-B)*(hi-v)/(hi-lo||1)).toFixed(1);
  let g='';for(let v=lo;v<=hi;v+=step)g+=`<line class="${v===0?'zero':'grid'}" x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L-7}" y="${Number(y(v))+4}" text-anchor="end">${(v/100).toLocaleString('pt-BR',{notation:'compact',maximumFractionDigits:1})}</text>`;
  const every=Math.ceil(n/(small?5:13));r.scenarios[0].series.forEach((p,i)=>{if(i%every===0)g+=`<text x="${x(i)}" y="${H-8}" text-anchor="${i===0?'start':i===n-1?'end':'middle'}">${p.date.slice(5,7)}/${p.date.slice(2,4)}</text>`;});
  g+=`<line class="floor" x1="${L}" x2="${W-R}" y1="${y(r.floorCents)}" y2="${y(r.floorCents)}"/>`;
  for(const i of [0,1,2].filter(i=>i!==active).concat(active)){const s=r.scenarios[i];g+=`<polyline points="${s.series.map((p,j)=>x(j)+','+y(p.cents)).join(' ')}" stroke="${COLORS[i]}" stroke-width="${i===active?3.5:2}"/>`;}
  return `<section class="card"><h2>Seu saldo mês a mês</h2><p class="muted">Valor previsto no fim de cada mês.</p><div class="future-legend">${r.scenarios.map((s,i)=>`<span><i style="background:${COLORS[i]}">${s.letter}</i>${esc(s.name)}</span>`).join('')}<span><u></u>Mínimo de ${brl(r.floorCents)}</span></div><svg class="future-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Saldo previsto dos três cenários. Os valores estão na tabela abaixo.">${g}</svg><details><summary>Ver os valores em tabela</summary><div class="future-table"><table><thead><tr><th scope="col">Fim de</th>${r.scenarios.map(s=>`<th scope="col">${s.letter}</th>`).join('')}</tr></thead><tbody>${r.scenarios[0].series.map((p,j)=>`<tr><th scope="row">${monthName(p.date)}</th>${r.scenarios.map(s=>`<td>${brl(s.series[j].cents)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details></section>`;
 }
 function reason(r,best){
  const looked=r.allowed.agenda||r.allowed.routine||r.allowed.health,parts=[`O menor saldo previsto é de ${brl(best.minCents)}, acima do mínimo de ${brl(r.floorCents)}`,best.conflicts.length?`com ${plural(best.conflicts.length,'conflito','conflitos')} para resolver`:looked?'sem conflito nas áreas consultadas':r.notConsulted.includes('agenda')?'mas não consultei agenda nem tarefas':''].filter(Boolean);
  const others=r.scenarios.filter(s=>s!==best).map(s=>s.level==='negative'||s.level==='low'?`“${s.name}” deixaria o saldo em ${brl(s.minCents)}`:s.conflicts.length>best.conflicts.length?`“${s.name}” tem ${plural(s.conflicts.length,'conflito','conflitos')}`:'').filter(Boolean);
  return parts.join(', ')+'.'+(others.length?' '+others.join('; ')+'.':'');
 }
 function notFound(){return back('Mentra Futuro','futuro')+heading('MENTRA FUTURO','Esta simulação não está aqui.','Ela pode ter sido excluída ou estar em outro aparelho.')+link('Voltar','futuro','primary');}
 function resultPage(key){
  const stored=future().simulations.find(s=>s.id===key);if(!stored)return notFound();
  const sim=effective(stored),d=DECISIONS[sim.decision],late=sim.values.data&&sim.values.data<today();
  if(late)return back('Meus Planos','futuro/planos')+heading('MENTRA FUTURO','A data desta simulação já passou',`“${esc(sim.question)}”`)+button(icon('reset')+' Simular novamente','future-again','primary',`data-id="${esc(key)}"`);
  const r=simulate(getState(),sim,today()),bestIndex=r.scenarios.findIndex(s=>s.key===r.recommended),best=r.scenarios[bestIndex],active=Math.max(0,r.scenarios.findIndex(s=>s.key===(selected[key]||r.recommended))),s=r.scenarios[active],looked=r.allowed.agenda||r.allowed.routine||r.allowed.health||s.conflicts.length;
  const title=best?`Caminho recomendado: ${best.name.charAt(0).toLowerCase()+best.name.slice(1)}`:!r.finance?'Três caminhos, sem a parte do dinheiro':'Nenhum dos três caminhos mantém o seu mínimo',base=r.baseMinCents;
  const lead=best?reason(r,best):!r.finance?(r.allowed.finance?'Faltam dados para calcular o dinheiro, por isso não recomendo um caminho.':'Você não autorizou consultar o dinheiro, por isso não calculei valores nem recomendo um caminho.'):base<r.floorCents?`Mesmo sem esta decisão, seu saldo ficaria em ${brl(base)}, abaixo do mínimo de ${brl(r.floorCents)}. Veja primeiro suas contas ou mude os valores.`:'Todos deixam o saldo abaixo do mínimo que você escolheu. Mude os valores antes de decidir.';
  const gaps=[...r.notConsulted.map(a=>AREAS[a].label),...(r.allowed.finance&&!r.finance?r.base.needs.map(n=>COMMON_FIELDS.find(f=>f.key===n).label.toLowerCase()):[])];
  return back('Nova decisão','futuro')+heading('MENTRA FUTURO',esc(title),esc(lead))+(gaps.length?`<p class="future-notice"><b>Análise incompleta.</b> Não usei: ${esc(gaps.join(', '))}.</p>`:'')+
   `<div class="future-scenarios" role="group" aria-label="Cenários">${r.scenarios.map((c,i)=>`<button class="future-scenario" aria-pressed="${i===active}" data-action="future-select" data-id="${esc(key)}" data-key="${c.key}" style="--c:${COLORS[i]}"><span class="future-scenario-top"><i>${c.letter}</i>${i===bestIndex?tag('best','Recomendado'):''}</span><b>${esc(c.name)}</b><small>${esc(c.sub)}</small><span class="future-figures"><span><small>Quando</small><strong>${esc(c.when)}</strong></span><span><small>${c.saving?'Guardar por mês':c.monthlyCents?'Custo por mês':'Custo total'}</small><strong>${brl(c.monthlyCents||c.costCents)}</strong></span><span><small>Menor saldo</small><strong>${r.finance?brl(c.minCents):'Não calculado'}</strong></span></span><span class="future-tags">${tag(LEVELS[c.level][1],LEVELS[c.level][0])}${c.conflicts.length?tag('warn',plural(c.conflicts.length,'conflito','conflitos')):looked?tag('good','Sem conflito visto'):r.notConsulted.includes('agenda')?tag('warn','Agenda não vista'):''}</span></button>`).join('')}</div>`+
   (r.finance?chart(r,active):'')+
   `<section class="card future-detail" style="--c:${COLORS[active]}"><h2><i>${s.letter}</i>${esc(s.name)}</h2><div class="future-three"><div><h3>No dinheiro</h3>${r.finance?items([s.minCents<0?`Faltariam ${brl(-s.minCents)} em ${longDate(s.minDate)} de ${s.minDate.slice(0,4)}`:`Menor saldo de ${brl(s.minCents)} em ${longDate(s.minDate)} de ${s.minDate.slice(0,4)}`,Math.abs(s.yearCents)<100?'Nenhuma mudança no saldo em 12 meses':`${brl(Math.abs(s.yearCents))} ${s.yearCents<0?'a menos':'a mais'} em conta depois de 12 meses${s.saving&&s.yearCents<0?', porque vai para a meta':''}`]):'<p class="muted">Não calculado.</p>'}</div><div><h3>Na agenda e na rotina</h3>${items([...s.conflicts.map(c=>`${c.area}: ${c.text}`),...(!s.conflicts.length?[looked?'Nenhum conflito nas áreas consultadas':r.notConsulted.includes('agenda')?'Não verificado':'Não faz parte desta decisão']:[]),...(s.hours?[`Pede ${s.hours}h por semana${sim.values.livres===undefined?'. Você não informou suas horas livres':''}`]:[]),...r.documents.filter(n=>n.status==='alert').map(n=>`Documentos: ${n.text}`)])}</div><div><h3>Prós e contras</h3>${items(s.pros,'plus')}${items(s.cons,'minus')}</div></div></section>`+
   `<div class="future-actions">${button('Transformar em plano '+icon('arrow'),'future-plan','primary',`data-id="${esc(key)}" data-key="${s.key}"`)}${button(icon('reset')+' Simular novamente','future-again','outline',`data-id="${esc(key)}"`)}</div>`+
   `<section class="card"><h2>De onde vieram os números</h2><div class="future-three"><div>${tag('good','Dos seus registros')}${items(r.provenance.records)}</div><div>${tag('info','Informado por você e premissas')}${items(r.provenance.estimates)}</div><div>${tag('warn','Não informado')}${items(r.provenance.missing)}</div></div><p class="form-help">A recomendação segue uma regra fixa: manter o saldo mínimo, ter menos conflitos e ficar perto do que você pediu. É uma simulação com os dados de hoje, não uma garantia de resultado, nem orientação médica ou financeira.</p></section>`;
 }

 /* ----- plano ----- */
 function planModal(key,scenarioKey,mode){
  const sim=effective(future().simulations.find(s=>s.id===key)),existing=planForSimulation(getState(),sim),target=existing&&mode!=='new'?existing:null,{scenario,items:list}=planDraft(getState(),sim,scenarioKey,today(),{planId:target?.id||null});
  pending={key,scenarioKey,planId:target?.id||null};
  const verb={create:'Vou criar',update:'Já existe no plano: vou atualizar',keep:'Já concluída: fica como está',link:'Já existe nas suas tarefas: vou só vincular'},event=list.find(i=>i.kind==='event');
  modal(target?'Atualizar o plano?':'Transformar em plano?',`<form id="future-plan-form"><p>${esc(scenario.name)}, ${esc(scenario.when)}. Nada é criado antes de você confirmar.</p>${scenario.level==='negative'||scenario.level==='low'?`<p class="future-notice">Este caminho ${scenario.level==='negative'?'deixaria seu saldo negativo':'fica abaixo do seu saldo mínimo'}.</p>`:''}${existing?`<p class="future-notice calm">${target?`Vou atualizar “${esc(existing.title)}”, sem repetir registros. ${button('Prefiro criar outro plano','future-plan-mode','text-link','data-mode="new" type="button"')}`:`Vou criar um plano separado de “${esc(existing.title)}”. ${button('Prefiro atualizar o que existe','future-plan-mode','text-link','data-mode="update" type="button"')}`}</p>`:''}<label for="future-title">Nome da meta</label><input id="future-title" name="title" maxlength="80" required value="${esc(target?target.title:DECISIONS[sim.decision].label)}"><fieldset class="future-items"><legend>Etapas e prazos</legend>${list.map(i=>`<label class="check-field"><input type="checkbox" name="item-${i.key}" checked><span>${esc(i.title)}<small>${i.kind==='event'?'Compromisso na Agenda':'Tarefa em Minha Rotina'}, ${shortDate(i.date)}. ${verb[i.action]}</small></span></label>`).join('')}</fieldset>${event?`<label for="future-time">Horário do compromisso</label><input id="future-time" name="time" type="time" required value="${esc(event.time)}">`:''}<p class="form-help">Os lembretes seguem os prazos e as suas preferências em ${link('Conexões e lembretes','whatsapp')}. A Mentra não paga, não contrata e não envia mensagens por você.${target?' Ao desmarcar uma etapa, ela sai do plano e a tarefa continua na Rotina.':''}</p><p id="future-modal-error" class="form-error" role="alert"></p><div class="modal-actions">${button('Agora não','close-modal','outline','type="button"')}<button class="primary" type="submit">${target?'Confirmar e atualizar':'Confirmar e criar plano'}</button></div></form>`);
 }
 function submitPlan(form){
  if(!pending)return;const raw=Object.fromEntries(new FormData(form)),sim=effective(future().simulations.find(s=>s.id===pending.key));let made;
  try{made=confirmPlan(getState(),sim,pending.scenarioKey,{title:raw.title,time:raw.time||'09:00',planId:pending.planId,selected:Object.keys(raw).filter(k=>k.startsWith('item-')).map(k=>k.slice(5)),timeZone:currentTimeZone(),today:today()});}catch(error){fail(error.message,'#future-modal-error');return;}
  const c=made.created,text=[c.tasks?plural(c.tasks,'tarefa criada','tarefas criadas'):'',c.events?plural(c.events,'compromisso criado','compromissos criados'):'',c.updated?plural(c.updated,'etapa atualizada','etapas atualizadas'):'',c.linked?plural(c.linked,'tarefa vinculada','tarefas vinculadas'):''].filter(Boolean).join(', ');
  if(commit(made.state,{close:true,route:'futuro/plano/'+made.plan.id,message:`Plano pronto. ${text||'Nada repetido'}.`}))pending=null;
 }
 function planPage(key){
  const plan=future().plans.find(p=>p.id===key);if(!plan)return back('Meus Planos','futuro/planos')+heading('MEUS PLANOS','Este plano não está aqui.','Ele pode ter sido excluído ou estar em outro aparelho.');
  const p=planProgress(getState(),plan),review=planReview(getState(),plan,today()),attr=s=>`data-id="${esc(plan.id)}" data-step="${esc(s.id)}"`;
  const why=review.reasons.map(x=>x.kind==='finance'?`O menor saldo previsto era ${brl(x.before)} e agora é ${brl(x.after)}.`:'Há compromisso novo no período do plano.').join(' ');
  return back('Meus Planos','futuro/planos')+heading('MEUS PLANOS',esc(plan.title),`${esc(plan.scenario.name)}, ${esc(plan.scenario.when)}`)+(review.changed?`<div class="future-notice"><p><b>Seus dados mudaram.</b> ${esc(why)} O plano continua igual até você confirmar.</p>${button('Reavaliar o plano','future-review','outline',`data-id="${esc(plan.id)}"`)}</div>`:'')+
   `<section class="card"><div class="section-head"><h2>${p.done} de ${p.total} etapas concluídas</h2><strong>${p.percent}%</strong></div><div class="progress large"><i style="width:${p.percent}%"></i></div><ul class="future-steps">${p.steps.map(s=>`<li class="${s.done?'done':''}"><button class="check-button" role="checkbox" aria-checked="${s.done}" aria-label="${s.done?'Reabrir':'Concluir'} ${esc(s.title)}" data-action="future-toggle" ${attr(s)}>${s.done?icon('check'):''}</button><div><b>${esc(s.title)}</b><small>${s.kind==='event'?`Agenda${s.time?', '+esc(s.time):''}`:'Minha Rotina'}${s.linked?', já existia':''}</small></div><input type="date" class="future-date" aria-label="Prazo de ${esc(s.title)}" value="${esc(s.date)}" ${attr(s)}><button class="icon-button" data-action="future-remove-step" aria-label="Tirar do plano: ${esc(s.title)}" ${attr(s)}>${icon('close')}</button></li>`).join('')}</ul><form id="future-step-form" class="future-inline" data-id="${esc(plan.id)}"><label class="future-sr" for="future-step">Nova etapa</label><input id="future-step" name="title" maxlength="100" required placeholder="Adicionar uma etapa"><button class="outline" type="submit">Adicionar</button></form><p class="form-help">As etapas são tarefas em ${link('Minha Rotina','vida/tarefas')} e compromissos na ${link('Agenda','vida/agenda')}. O que você mudar em um lugar aparece no outro.</p></section>`+
   `<section class="card"><h2>Ajustar o plano</h2><form id="future-rename-form" class="future-inline" data-id="${esc(plan.id)}"><label class="future-sr" for="future-name">Nome da meta</label><input id="future-name" name="title" maxlength="80" required value="${esc(plan.title)}"><button class="outline" type="submit">Salvar nome</button></form><div class="future-actions">${button(icon('reset')+' Reavaliar o plano','future-review','outline',`data-id="${esc(plan.id)}"`)}${button(icon('trash')+' Excluir plano','future-delete-plan','text-link danger-link',`data-id="${esc(plan.id)}"`)}</div></section>`;
 }
 function plansPage(){const f=future();return back('Mentra Futuro','futuro')+heading('MENTRA FUTURO','Meus Planos','Metas ativas, progresso e histórico de simulações.')+`<section class="future-block"><h2>Metas ativas</h2>${f.plans.length?f.plans.map(planCard).join(''):'<p class="muted">Nenhum plano ainda.</p>'}</section><section class="future-block"><h2>Histórico de simulações</h2>${f.simulations.length?`<ul class="future-history">${f.simulations.map(s=>`<li class="card"><div><b>${esc(s.question||DECISIONS[s.decision].label)}</b><small>${esc(new Date(s.updatedAt).toLocaleDateString('pt-BR'))}, ${s.planId&&f.plans.some(p=>p.id===s.planId)?'virou plano':'só simulação'}</small></div>${link('Abrir','futuro/simulacao/'+esc(s.id),'outline')}${button(icon('trash'),'future-delete-simulation','icon-button',`data-id="${esc(s.id)}" aria-label="Excluir simulação: ${esc(s.question||DECISIONS[s.decision].label)}"`)}</li>`).join('')}</ul>`:'<p class="muted">Nenhuma simulação guardada.</p>'}</section>`;}

 /* ----- eventos ----- */
 function reopen(sim){const values=sim.values.data&&sim.values.data<today()?{...sim.values,data:undefined}:sim.values;draft={id:sim.id,question:sim.question,decision:sim.decision,raw:{...values},areas:{...sim.areas},saved:future().simulations.some(s=>s.id===sim.id),reserved:true,errors:{}};goTo('futuro/nova');}
 async function useAudio(file){
  if(busy)return;busy=true;status='Transcrevendo seu áudio…';render();const at=epoch;audioAbort=new AbortController();
  try{const message=await audioMessage(file,{signal:audioAbort.signal});if(at===epoch){question=message.text.slice(0,300);status='Confira o texto e toque em Continuar.';}}catch(error){status=at===epoch&&error.name!=='AbortError'?error.message:'';}
  finally{busy=false;audioAbort=null;if(getRoute()==='futuro')render();}
 }
 async function record(){
  if(recorder){recorder.stop();return;}const at=epoch;
  try{const active=await recordVoice({onStop:file=>{recorder=null;if(at===epoch)void useAudio(file);},onError:error=>{recorder=null;status=error.message;render();}});if(at!==epoch)active.cancel();else{recorder=active;status='Gravando. Toque de novo para parar.';render();}}
  catch(error){status=error.message;render();}
 }
 function renderPage(){const [,area,key]=getRoute().split('/');if(area==='privacidade')return privacyPage();if(area==='planos')return plansPage();if(area==='plano')return planPage(key);if(!consented(getState()))return consentPage();return area==='nova'?preparePage():area==='simulacao'?resultPage(key):homePage();}
 function handleSubmit(form){
  if(!form.id?.startsWith('future-'))return false;
  if(form.id==='future-prepare-form'){void runSimulation(form);return true;}
  if(!form.checkValidity()){form.reportValidity();return true;}const raw=Object.fromEntries(new FormData(form));
  if(form.id==='future-consent-form'){if(raw.accept)commit(setConsent(getState(),true));}
  else if(form.id==='future-question-form'){const text=String(raw.question||'').trim().slice(0,300);if(text)void ask(text);}
  else if(form.id==='future-plan-form')submitPlan(form);
  else if(form.id==='future-step-form'){const next=attempt(()=>addPlanStep(getState(),form.dataset.id,{title:raw.title}));if(next)commit(next,{message:'Etapa criada em Minha Rotina.'});}
  else if(form.id==='future-rename-form'){const next=attempt(()=>renamePlan(getState(),form.dataset.id,raw.title));if(next)commit(next,{message:'Nome salvo.'});}
  return true;
 }
 function handleClick(action,data){
  if(!action.startsWith('future-'))return false;const f=future(),sim=f.simulations.find(s=>s.id===data.id),plan=f.plans.find(p=>p.id===data.id);
  if(action==='future-suggest'&&DECISIONS[data.key]&&!busy)begin(DECISIONS[data.key].question,data.key);
  else if(action==='future-kind'&&draft&&DECISIONS[data.key]){draft.decision=data.key;startAreas();render();}
  else if(action==='future-change-kind'&&draft){draft={...draft,id:draft.saved?newId():draft.id,saved:false,reserved:draft.saved?false:draft.reserved,decision:null,raw:{},errors:{},read:false};render();}
  else if(action==='future-audio')void record();
  else if(action==='future-select'){selected[data.id]=data.key;render();}
  else if(action==='future-again'&&sim)reopen(sim);
  else if(action==='future-plan'&&sim)attempt(()=>planModal(data.id,data.key));
  else if(action==='future-plan-mode'&&pending)attempt(()=>planModal(pending.key,pending.scenarioKey,data.mode));
  else if(action==='future-review'&&plan)reopen(f.simulations.find(s=>s.id===plan.simulationId)||{id:plan.simulationId,question:plan.title,decision:plan.decision,values:plan.values,areas:plan.areas});
  else if(action==='future-toggle'&&plan){const step=planProgress(getState(),plan).steps.find(s=>s.id===data.step);if(step)commit(setStepDone(getState(),plan.id,step.id,!step.done));}
  else if(action==='future-remove-step'&&plan){const step=planProgress(getState(),plan).steps.find(s=>s.id===data.step);if(step)modal('Tirar esta etapa?',`<p>“${esc(step.title)}” ${step.linked?'sai do plano e continua nas suas tarefas.':step.kind==='event'?'sai do plano e da Agenda.':'sai do plano e de Minha Rotina.'}</p><div class="modal-actions">${button('Cancelar','close-modal','outline')}${button('Tirar etapa','future-confirm-step','primary',`data-id="${esc(plan.id)}" data-step="${esc(step.id)}"`)}</div>`);}
  else if(action==='future-confirm-step'&&plan){const next=attempt(()=>removePlanStep(getState(),plan.id,data.step));if(next)commit(next,{close:true,message:'Etapa retirada.'});}
  else if(action==='future-delete-plan'&&plan)modal('Excluir este plano?',`<p>O que fazer com as etapas de “${esc(plan.title)}” que ainda não foram concluídas?</p><div class="modal-actions future-stack">${button('Excluir o plano e as etapas pendentes','future-confirm-delete','primary',`data-id="${esc(plan.id)}" data-keep="0"`)}${button('Excluir o plano e manter tarefas e agenda','future-confirm-delete','outline',`data-id="${esc(plan.id)}" data-keep="1"`)}${button('Cancelar','close-modal','text-link')}</div>`);
  else if(action==='future-confirm-delete'&&plan)commit(removePlan(getState(),plan.id,{keepItems:data.keep==='1'}),{close:true,route:'futuro/planos',message:'Plano excluído.'});
  else if(action==='future-delete-simulation'&&sim)modal('Excluir esta simulação?',`<p>Ela sai do histórico. ${f.plans.some(p=>p.simulationId===sim.id)?'O plano criado com ela continua.':'Seus registros não mudam.'}</p><div class="modal-actions">${button('Cancelar','close-modal','outline')}${button('Excluir','future-confirm-simulation','primary',`data-id="${esc(sim.id)}"`)}</div>`);
  else if(action==='future-confirm-simulation'&&sim)commit(removeSimulation(getState(),sim.id),{close:true,message:'Simulação excluída.'});
  else if(action==='future-revoke')commit(setConsent(getState(),false),{message:'Autorização retirada.'});
  return true;
 }
 function handleInput(event){const target=event.target,form=target.closest?.('#future-prepare-form');if(target.id==='future-question')question=target.value;else if(form&&draft&&target.name){if(target.name.startsWith('area-'))draft.areas[target.name.slice(5)]=target.checked;else draft.raw[target.name]=target.value;}}
 function handleChange(event){const target=event.target;
  if(target.id==='future-audio-file'){const file=target.files?.[0];if(file)void useAudio(file);return true;}
  if(target.name==='area-finance'&&target.closest?.('#future-prepare-form')&&draft){draft.areas.finance=target.checked;render();return true;}
  if(target.classList?.contains?.('future-date')){const next=attempt(()=>setStepDate(getState(),target.dataset.id,target.dataset.step,target.value));if(next)commit(next,{message:'Prazo atualizado.'});else render();return true;}
  return false;}
 function renderHomeCard(){return `<section class="card future-home"><div><span class="eyebrow">MENTRA FUTURO</span><h2>Está pensando em uma decisão?</h2><p>Compare três caminhos com os seus próprios números antes de escolher.</p></div>${link('Simular uma decisão '+icon('arrow'),'futuro','primary')}</section>`;}
 return {renderPage,renderHomeCard,handleClick,handleSubmit,handleInput,handleChange,cancelPending:()=>{pending=null;},interrupt:()=>{epoch++;recorder?.cancel();recorder=null;audioAbort?.abort();status='';}};
}
