// Primeira página do app depois do login: a Mentra, a palavra do dia, os atalhos e o dia da pessoa.
// Só desenha a tela. Tarefas, agenda e dinheiro usam as mesmas ações do resto do app.
import {attentionItems} from './insights.mjs';
const plural=(n,um,varios)=>`${n} ${n===1?um:varios}`;
const HORAS=[['morning','Manhã'],['afternoon','Tarde'],['night','Noite']];
let trocar=null;
const CONVITE='Estou usando a Mentra para tirar as coisas da cabeça: contas, agenda, documentos e planos em um lugar só. Achei a sua cara. Dá uma olhada: https://mentralife.com.br';
const compartilhar=icon=>`<section class="cp" aria-labelledby="cp-t"><div><h2 id="cp-t">Quem você quer ver com a cabeça mais leve?</h2><p>Mande a Mentra para essa pessoa. Vai só o convite, nada da sua conta.</p></div><blockquote tabindex="-1">${CONVITE}</blockquote><div class="cp-b"><button type="button" class="ds-go" data-cp="mandar">Mandar para alguém ${icon('arrow')}</button><button type="button" data-cp="copiar">Copiar mensagem</button><span role="status"></span></div></section>`;
const convite=icon=>`<dialog class="gp-d" id="gp-d" aria-labelledby="gp-d-t"><header><h2 id="gp-d-t">Compartilhe a Mentra</h2><button type="button" data-gp-fechar aria-label="Fechar">${icon('close')}</button></header><p>Vai só o convite, nada da sua conta.</p><blockquote tabindex="-1">${CONVITE}</blockquote><div class="cp-b"><button type="button" class="gp-bc" data-cp="copiar">Copiar mensagem</button><button type="button" class="gp-vd" data-cp="mandar">Compartilhar</button><span role="status"></span></div></dialog>`;
if(typeof document!=='undefined')document.addEventListener?.('click',async e=>{const b=e.target.closest?.('[data-cp]');if(!b)return;const aviso=b.parentElement.querySelector('[role=status]');
 if(b.dataset.cp==='mandar'&&navigator.share){try{await navigator.share({text:CONVITE});return;}catch(x){if(x.name==='AbortError')return;}}
 try{await navigator.clipboard.writeText(CONVITE);aviso.textContent='Mensagem copiada. Agora é só colar na conversa.';}
 catch{getSelection().selectAllChildren(b.closest('.cp,.gp-d').querySelector('blockquote'));aviso.textContent='A mensagem está marcada. Copie e cole na conversa.';}});
/** Palavra do dia em cartão claro: a frase grande à esquerda e o cartão pronto para mandar à direita. */
function palavraCartao(m,{esc,icon}){
 const fe=!!m.reference;
 return `<section class="gp-pw" aria-labelledby="gp-pw-t"><div class="gp-pw-a"><header><i>${icon('leaf')}</i><div><p class="gp-k">Momentos Mentra</p><h2 id="gp-pw-t">Uma palavra para você.</h2></div></header>
  <div class="gp-h" role="group" aria-label="Mensagens do dia">${HORAS.map(([k,l])=>`<button type="button" data-pw="${k}" aria-pressed="${k===m.period}">${l}</button>`).join('')}</div>
  <p class="gp-k">${esc(m.title)}</p><blockquote>“${esc(m.text)}”</blockquote><p class="gp-ref">${fe?`Paráfrase · ${esc(m.reference)}`:'Texto original · Mentra Life'}</p>
  <div class="gp-b"><button type="button" class="gp-vd" data-gp-frase>${icon('link')}Compartilhar frase</button><button type="button" class="gp-bc" data-action="moment-listen" aria-pressed="false">Ouvir mensagem</button><a href="#/momentos/${m.period}">${icon('down')}Baixar card</a><span role="status"></span></div></div>
  <a class="gp-card" href="#/momentos/${m.period}" aria-label="Abrir o cartão da mensagem"><span><b>${esc(m.title)}</b><em>${esc(m.text)}</em><img src="assets/mentra-face-hero.webp" width="768" height="768" alt="" loading="lazy" draggable="false"></span><small>Para guardar ou compartilhar</small></a></section>`;
}
const RAMOS='<svg class="gp-art" viewBox="0 0 150 100" fill="none" aria-hidden="true"><path d="M8 88C52 88 44 14 84 14H132M8 88C48 88 52 64 84 64H132" stroke="currentColor" stroke-width="2"/><circle cx="8" cy="88" r="6" fill="currentColor"/><circle cx="134" cy="14" r="8" fill="currentColor"/><circle cx="134" cy="64" r="6" fill="currentColor"/></svg>';
const BARRAS='<svg class="gp-art" viewBox="0 0 150 110" aria-hidden="true"><g fill="currentColor"><rect x="14" y="74" width="32" height="32" rx="8" opacity=".45"/><rect x="62" y="44" width="32" height="62" rx="8" opacity=".7"/><rect x="110" y="4" width="32" height="102" rx="8"/></g><path d="M22 62L104 4" stroke="currentColor" stroke-width="2"/></svg>';
export function renderHoje({state,esc,icon,money,month,today,moment,momentOf,journey,future,aviso=''}){
 trocar=p=>palavraCartao(momentOf(p),{esc,icon});
 const first=esc(String(state.profile.name||'').trim().split(/\s+/)[0]);
 const semana=new Date(Date.parse(today+'T12:00:00Z')-7*864e5).toISOString().slice(0,10);
 const pend=state.tasks.filter(t=>!t.done).sort((a,b)=>(b.priority?1:0)-(a.priority?1:0)||String(a.dueDate||'9').localeCompare(String(b.dueDate||'9')));
 const feitas=state.tasks.filter(t=>t.done&&(!t.dueDate||t.dueDate>=semana)),total=pend.length+feitas.length,pct=total?Math.round(feitas.length/total*100):0;
 const tarefas=[...pend.slice(0,feitas.length&&pend.length>2?2:3)];if(tarefas.length<3)tarefas.push(...feitas.slice(-(3-tarefas.length)));
 const events=state.events.filter(e=>!e.cancelled&&e.date===today).sort((a,b)=>String(a.time||'').localeCompare(String(b.time||'')));
 const avisos=attentionItems(state,today,{limit:12}),conta=avisos.find(i=>i.id==='bills-overdue')||avisos.find(i=>i.id==='bills-soon');
 const dia=new Intl.DateTimeFormat('pt-BR',{day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(today+'T12:00:00Z'));
 const prazo=t=>t.done||!t.dueDate?esc(t.category||'Pessoal'):(t.dueDate<today?'Atrasada':t.dueDate===today?'Hoje':new Date(t.dueDate+'T12:00:00Z').toLocaleDateString('pt-BR',{day:'numeric',month:'short',timeZone:'UTC'}).replace('.',''))+(t.category?' · '+esc(t.category):'');
 const docs=state.documents.filter(d=>!d.trashed),rec=docs.filter(d=>d.category==='Recibos e comprovantes').length,guard=docs.length-rec;
 const atalhos=[['edit','Criar recibo','Gere e guarde o PDF','arquivos/documentos/criar'],['lock','Meus documentos','Encontre sem procurar','arquivos/documentos'],['wallet','Meu dinheiro','Veja entradas e saídas','dinheiro'],['calendar','Minha agenda','Organize seus horários','vida/agenda']];
 const areas=[['lock',plural(guard,'documento guardado','documentos guardados'),'Meus documentos','Encontre arquivos no momento em que precisar.','arquivos/documentos'],['edit',rec?plural(rec,'recibo guardado','recibos guardados'):'Seu arquivo organizado','Recibos e comprovantes','Crie e encontre recibos e comprovantes sem papelada.','arquivos/documentos/criar'],['life','Saúde e bem-estar','Meu cuidado','Organize consultas, medicamentos e seus cuidados.','saude'],['leaf','Um respiro no dia','Momentos Mentra','Mensagens de motivação e reflexão no seu ritmo.','momentos'],['link','WhatsApp','MentraBox','Veja como mensagens viram registros organizados.','whatsapp'],['spark','Um apoio para o dia','Mentra IA','Converse para encontrar o próximo passo, ou faça do seu jeito.','mentra']];
 const topo=(k,t,id,fim='')=>`<header class="gp-s"><div><p class="gp-k">${k}</p><h2 id="${id}">${t}</h2></div>${fim}</header>`;
 return `<div class="gp">
 <header class="gp-oi"><div><p class="gp-k">Seu espaço, do seu jeito</p><h1>Olá${first?', '+first:''}.</h1><p>Que tal deixar a vida um pouco mais leve hoje?</p></div><button type="button" class="gp-bc" data-gp-abrir>${icon('link')}Compartilhar Mentra</button></header>
 <section class="gp-hero" aria-labelledby="gp-t"><div class="gp-tx"><p class="gp-psiu">Psiu! A Mentra está aqui.</p><h2 id="gp-t">Sua vida inteira organizada em uma&nbsp;conversa.</h2><p>Fale com a Mentra ou escolha o que precisa. Organize, lembre, planeje e encontre tudo em um só lugar.</p>
  <form class="gp-ask" id="hn-ask"><label class="sr-only" for="hn-ask-text">Diga para a Mentra</label><input id="hn-ask-text" name="t" maxlength="600" autocomplete="off" placeholder="O que está na sua cabeça?" required><button type="submit" aria-label="Enviar para a Mentra">${icon('up')}</button></form>
  <div class="gp-ch"><button type="button" data-gp-dizer="Quero organizar o meu dia: ">Organizar meu dia</button><a href="#/arquivos/documentos">Encontrar um documento</a></div></div>
  <div class="gp-face" aria-hidden="true"><i></i><i></i><i></i><div><img src="assets/mentra-face-hero.webp" width="768" height="768" alt="" fetchpriority="high" draggable="false"></div><span>Sua mente merece espaço.</span></div>
  <button type="button" class="gp-pausa" data-gp-pausa aria-pressed="false" aria-label="Pausar movimento da Mentra">Ⅱ</button></section>
 ${aviso}
 ${palavraCartao(moment,{esc,icon})}
 <div id="push-home-slot"></div>
 <section aria-labelledby="gp-1">${topo('Resolva em segundos','O que você precisa agora?','gp-1','<p>Atalhos para facilitar sua rotina.</p>')}<nav class="gp-at" aria-labelledby="gp-1">${atalhos.map(([i,t,d,r])=>`<a href="#/${r}"><i>${icon(i)}</i><span><b>${t}</b><small>${d}</small></span></a>`).join('')}</nav></section>
 <section aria-labelledby="gp-2">${topo('Seu próximo capítulo','Mais do que organizar: avançar.','gp-2')}<div class="gp-du${future?'':' so'}">
  ${future?`<a class="gp-f" href="#/futuro">${RAMOS}<p class="gp-tag"><i>${icon('path')}</i>Decisões</p><p class="gp-k">Mentra Futuro</p><h3>Veja os caminhos antes de escolher.</h3><p>Simule uma decisão, compare o impacto no dinheiro e na agenda e escolha com mais clareza.</p><span>Explorar Mentra Futuro</span></a>`:''}
  <a class="gp-i" href="#/caminhos${journey?'/plano/'+esc(journey.id):''}">${BARRAS}<p class="gp-tag"><i>${icon('idea')}</i>Realização</p><p class="gp-k">Mentra Impulso</p><h3>Tire suas ideias do papel.</h3><p>${journey?`Seu próximo passo: ${esc(journey.title)}`:'Encontre uma direção, comece um projeto ou organize o que já iniciou. Um passo por vez.'}</p><span>${journey?'Continuar meu plano':'Explorar Mentra Impulso'}</span></a></div></section>
 <section aria-labelledby="gp-3">${topo('Hoje · '+dia,'Sua vida em movimento.','gp-3','<a href="#/vida">Abrir minha vida</a>')}<div class="gp-tri">
  <article class="gp-pr"><header><div><h3>Minhas prioridades</h3><p>Uma coisa de cada vez.</p></div><button type="button" class="gp-mais" data-action="add-task" aria-label="Adicionar tarefa">${icon('plus')}</button></header>
   ${total?`<p class="gp-pg"><span><b>${feitas.length}/${total}</b> concluídas</span><small>${pct}%</small></p><div class="gp-bar" style="--p:${pct}%" aria-hidden="true"><i></i></div><ul>${tarefas.map(t=>`<li class="${t.done?'ok':''}"><button type="button" class="gp-ck" role="checkbox" aria-checked="${!!t.done}" aria-label="${t.done?'Reabrir':'Concluir'} ${esc(t.title)}" data-action="toggle-task" data-id="${esc(t.id)}">${t.done?icon('check'):''}</button><div><b>${esc(t.title)}</b><small>${prazo(t)}</small></div><button type="button" class="gp-ed" data-action="edit-task" data-id="${esc(t.id)}" aria-label="Editar ${esc(t.title)}">${icon('edit')}</button></li>`).join('')}</ul>`:'<p class="gp-nada">Nada por aqui ainda. Toque no + e tire uma coisa da cabeça.</p>'}<a class="gp-fim" href="#/vida/tarefas">Todas as tarefas</a></article>
  <article class="gp-ag"><header><div><h3>Minha agenda</h3><p>${events.length?plural(events.length,'compromisso hoje','compromissos hoje'):'Dia livre'}</p></div><button type="button" class="gp-mais" data-action="add-event" aria-label="Adicionar compromisso">${icon('plus')}</button></header>
   <ul>${events.slice(0,3).map(e=>`<li><a href="#/vida/agenda"><time>${esc(e.time||'Hoje')}</time><span><b>${esc(e.title)}</b>${e.duration?`<small>${esc(e.duration)} min</small>`:''}</span></a></li>`).join('')}</ul>${events.length?'':'<p class="gp-nada">Nenhum compromisso hoje. Aproveite o espaço.</p>'}<a class="gp-fim" href="#/vida/agenda">Ver agenda completa</a></article>
  <article class="gp-di"><header><div><h3>Meu dinheiro</h3><p>Resultado do mês</p></div><i>${icon('wallet')}</i></header><strong>${money(month.net)}</strong><dl><div><dt>Entradas</dt><dd>${money(month.income)}</dd></div><div><dt>Saídas</dt><dd>${money(month.expense)}</dd></div></dl>${conta?`<a class="gp-ct" href="#/${esc(conta.route)}"><b>${esc(conta.title)}</b>${conta.detail?`<small>${esc(conta.detail)}</small>`:''}</a>`:''}<a class="gp-fim" href="#/dinheiro">Entender minhas finanças</a></article></div></section>
 <section aria-labelledby="gp-4">${topo('Cuide de todas as áreas da sua vida','Tudo tem seu lugar.','gp-4')}<nav class="gp-ar" aria-labelledby="gp-4">${areas.map(([i,k,t,d,r])=>`<a href="#/${r}"><i>${icon(i)}</i><span><small>${k}</small><b>${t}</b><em>${d}</em></span></a>`).join('')}</nav></section>
 ${compartilhar(icon)}
 ${convite(icon)}
 </div>`;
}
if(typeof document!=='undefined')document.addEventListener?.('click',async e=>{
 const b=e.target.closest?.('[data-gp-abrir],[data-gp-fechar],[data-gp-dizer],[data-gp-frase],[data-gp-pausa]');if(!b){if(e.target.id==='gp-d')e.target.close();return;}
 if('gpAbrir' in b.dataset)document.querySelector('#gp-d').showModal();
 else if('gpFechar' in b.dataset)b.closest('dialog').close();
 else if('gpPausa' in b.dataset){const on=b.closest('.gp-hero').classList.toggle('motion-paused');b.closest('.gp-hero').querySelectorAll('svg.mentra-alive').forEach(v=>on?v.pauseAnimations():v.unpauseAnimations());b.setAttribute('aria-pressed',String(on));b.textContent=on?'▷':'Ⅱ';b.setAttribute('aria-label',on?'Retomar movimento da Mentra':'Pausar movimento da Mentra');}
 else if(b.dataset.gpDizer){const i=document.querySelector('#hn-ask-text');i.value=b.dataset.gpDizer;i.focus();i.setSelectionRange(i.value.length,i.value.length);}
 else{const box=b.closest('.gp-pw'),ref=box.querySelector('.gp-ref').textContent,text=`${box.querySelector('blockquote').textContent}\n${ref.startsWith('Par')?ref+'\n':''}Mentra Life`,av=box.querySelector('[role=status]');
  if(navigator.share){try{await navigator.share({text});return;}catch(x){if(x.name==='AbortError')return;}}
  try{await navigator.clipboard.writeText(text);av.textContent='Frase copiada. Agora é só colar na conversa.';}catch{getSelection().selectAllChildren(box.querySelector('blockquote'));av.textContent='A frase está marcada. Copie e cole na conversa.';}}
});
if(typeof document!=='undefined')document.addEventListener?.('submit',e=>{if(e.target.id!=='hn-ask')return;e.preventDefault();e.stopImmediatePropagation();
 const text=e.target.elements.t.value.trim();if(!text)return;location.hash='#/mentra';
 const t0=Date.now(),wait=setInterval(()=>{const f=document.querySelector('#chat-form');if(!f){if(Date.now()-t0>4000)clearInterval(wait);return;}clearInterval(wait);f.elements.message.value=text;if(!f.closest('[hidden]'))f.requestSubmit();},40);
},true);
if(typeof document!=='undefined')document.addEventListener?.('click',e=>{
 const t=e.target.closest?.('.gp-pw [data-pw]');if(!t||!trocar)return;const k=t.dataset.pw;
 t.closest('.gp-pw').outerHTML=trocar(k);document.querySelector(`.gp-pw [data-pw="${k}"]`)?.focus({preventScroll:true});
});
