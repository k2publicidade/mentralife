// Página de entrada do site (antes do login): abertura interativa, frases que abrem telas do app, Futuro, Impulso e dúvidas.
// Tudo o que a pessoa digita ou toca aqui fica no aparelho dela: nada é enviado e nenhuma IA é chamada.

/* ---------- demonstração do Mentra Futuro ---------- */
// Conta de exemplo, simples de propósito; a simulação de verdade fica em future-core.mjs.
const brl=n=>'R$ '+Math.round(n).toLocaleString('pt-BR'),RESERVA=500;
const conta={custo:2800,sobra:600,tem:1500};
const COMPRAS=[['Geladeira',2800],['Celular',1600],['Material escolar',900],['Conserto do carro',1300],['Viagem',4000]];
const CAMPOS=[['custo','Quanto custa',200,10000],['sobra','Quanto sobra por mês',100,3000],['tem','Quanto você já tem',0,10000]];
function caminhos(){
 const menos=conta.custo*.65,n=Math.max(1,Math.ceil((conta.custo+RESERVA-conta.tem)/conta.sobra));
 return [['Comprar agora',conta.tem-conta.custo,'À vista, com o valor completo'],[`Esperar ${n===1?'1 mês':n+' meses'}`,conta.tem+n*conta.sobra-conta.custo,'A mesma compra, com mais folga'],['Escolher um mais barato',conta.tem-menos,`Uma opção de até ${brl(menos)}`]];}
function resultado(){const c=caminhos(),max=Math.max(...c.map(x=>Math.abs(x[1])),1);
 return c.map(([t,s,d])=>{const cabe=s>=RESERVA;return `<li class="${cabe?'cabe':''}"><b>${t}</b><strong>${s<0?'Faltam '+brl(-s):'Sobram '+brl(s)}</strong><small>${d}</small><em>${cabe?'Cabe no bolso':s<0?'Não cabe':'Fica apertado'}</em><i style="--w:${s<0?0:Math.max(4,Math.round(s/max*100))}%"></i></li>`;}).join('');}
const demoFuturo=()=>`<div class="dx dx-f"><div class="dx-in"><div class="dx-op" role="group" aria-label="O que você quer comprar?">${COMPRAS.map(([t,c])=>`<button type="button" data-compra="${c}" aria-pressed="${conta.custo===c}">${t}</button>`).join('')}</div>${CAMPOS.map(([k,l,a,b])=>`<label>${l}<output>${brl(conta[k])}</output><input type="range" data-dx="${k}" min="${a}" max="${b}" step="100" value="${conta[k]}"></label>`).join('')}</div><ol class="dx-out" aria-live="polite">${resultado()}</ol></div>`;
// Um ouvinte só, preso à página de entrada.
function ligarFuturo(site){const refaz=box=>{for(const r of box.querySelectorAll('[data-dx]'))r.previousElementSibling.textContent=brl(conta[r.dataset.dx]);box.querySelectorAll('[data-compra]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.compra===conta.custo)));box.querySelector('.dx-out').innerHTML=resultado();};
 site.addEventListener('input',e=>{const k=e.target.dataset.dx;if(!k)return;conta[k]=+e.target.value;refaz(e.target.closest('.dx'));});
 site.addEventListener('click',e=>{const b=e.target.closest('[data-compra]');if(!b)return;const box=b.closest('.dx');conta.custo=+b.dataset.compra;box.querySelector('[data-dx=custo]').value=conta.custo;refaz(box);});}

/* ---------- demonstração do Impulso ---------- */
const escolha={momento:'idea',tempo:15};
const MOMENTOS=[['idea','Tenho uma ideia parada'],['discover','Quero descobrir um caminho'],['ongoing','Já comecei e travei']];
const ETAPAS={idea:['Definir quem se beneficia e como','Checar a necessidade antes de avançar','Fazer uma versão pequena para testar','Revisar o teste e escolher o próximo passo'],
 discover:['Reconhecer habilidades e interesses','Escolher uma hipótese de caminho','Testar um pequeno começo','Registrar o que aprendeu e decidir'],
 ongoing:['Organizar o ponto de partida','Escolher um gargalo e uma prioridade','Definir a próxima entrega possível','Revisar o avanço e reorganizar']};
const plano=()=>`<ol class="dx-esc">${ETAPAS[escolha.momento].map((t,i)=>`<li style="--i:${i}"><b>${t}</b>${i===0?`<small>Comece por aqui, em ${escolha.tempo===60?'1 hora':escolha.tempo+' minutos'}</small>`:''}</li>`).join('')}</ol>`;
const opcoes=(k,itens)=>itens.map(([val,t])=>`<button type="button" data-dx-op="${k}" data-val="${val}" aria-pressed="${String(escolha[k])===String(val)}">${t}</button>`).join('');
const demoImpulso=()=>`<div class="dx dx-i"><div class="dx-in"><p id="dx-m">Qual é o seu momento?</p><div role="group" aria-labelledby="dx-m">${opcoes('momento',MOMENTOS)}</div><p id="dx-t">Quanto tempo você tem por vez?</p><div role="group" aria-labelledby="dx-t">${opcoes('tempo',[[5,'5 min'],[15,'15 min'],[30,'30 min'],[60,'1 hora']])}</div></div><div class="dx-plano" aria-live="polite">${plano()}</div></div>`;
// Um ouvinte só, preso à página de entrada.
function ligarImpulso(site){site.addEventListener('click',e=>{const b=e.target.closest('[data-dx-op]');if(!b)return;const k=b.dataset.dxOp;escolha[k]=k==='tempo'?+b.dataset.val:b.dataset.val;
 for(const x of b.parentElement.children)x.setAttribute('aria-pressed',String(x===b));b.closest('.dx').querySelector('.dx-plano').innerHTML=plano();});}

/* ---------- página ---------- */
// Preocupações em volta da Mentra: texto, x e y no computador, x e y no celular, giro e o resultado (ícone, área, título, detalhe).
const NOTAS=[
 ['Conta de luz vence sexta',2,7,-2,3,-5,['wallet','Finanças','Conta de luz','Está na lista do que vence nesta semana']],
 ['Cadê o contrato?',69,3,62,1,5,['lock','Meus Arquivos','Contrato de aluguel','Guardado, você acha pelo nome']],
 ['Dentista às 15h',-1,41,0,36,4,['calendar','Agenda','Dentista, 15:00','Já está no seu dia']],
 ['Será que dá para viajar?',68,37,52,35,-4,['path','Mentra Futuro','Viagem','Três caminhos para comparar com os seus números']],
 ['Quanto sobrou?',5,74,-2,69,-4,['wallet','Finanças','Sobraram R$ 1.240,00','O que entrou menos o que saiu no mês']],
 ['Presente da mãe',72,71,65,67,5,['check','Tarefas','Comprar o presente da mãe','Anotado em Minha Rotina']]
];
// Entende o que a pessoa escreveu com regras simples, no próprio aparelho: nada é enviado e não há custo de IA.
const REGRAS=[
 [/\b(suicid\w*|me matar|quero morrer|vontade de morrer|acabar com (a )?minha vida|tirar (a )?minha vida|me machucar|nao aguento mais viver)\b/,'life','Você não está só','Ligue 188, CVV','De graça, 24 horas. Se houver risco agora, ligue 192.'],
 [/\b(viaj\w*|viagem|trocar de carro|comprar (um |o )?carro|comprar (uma |a )?casa|mudar de|casar|casamento|sair do emprego)\b/,'path','Mentra Futuro','','Três caminhos para comparar antes de decidir'],
 [/\b(gast\w+|paguei|comprei|recebi|ganhei|dinheiro|sobr\w+|econom\w+|divida\w*|cartao)\b|r\$/,'wallet','Finanças','','Anotado no seu mês'],
 [/\b(conta|contas|boleto|aluguel|fatura|vence\w*|imposto|ipva|iptu|mensalidade|pagar)\b/,'wallet','Finanças','','Na lista do que você tem para pagar'],
 [/\b(contrato|documento\w*|rg|cnh|cpf|passaporte|garantia|nota fiscal|recibo\w*|comprovante\w*|papel|papeis|exame)\b/,'lock','Meus Arquivos','','Um lugar só para guardar e achar pelo nome'],
 [/\b(consulta|dentista|medic[oa]|reuniao|aniversario|compromisso|segunda|terca|quarta|quinta|sexta|sabado|domingo|amanha)\b|\b\d{1,2}(h|:\d\d)/,'calendar','Agenda','','No dia certo, para você não esquecer'],
 [/\b(negocio|empresa|ideia|projeto|renda|vender|comecar|curso|estudar|empreender)\b/,'idea','Impulso','','Vira um plano, com um passo de cada vez'],
 [/\b(emagrecer|dieta|treino|academia|caminhada|remedio\w*|agua|dormir|saude|alimentacao)\b/,'life','Saúde e bem-estar','','Seu cuidado no seu ritmo, sem cobrança'],
 [/\b(cansad\w+|triste|ansios\w+|estress\w+|sobrecarregad\w+|desanimad\w+|exaust\w+|sozinh\w+)\b/,'leaf','Momentos Mentra','Uma palavra para agora','E um passo de cada vez, no seu ritmo']
];
export function entender(text){const p=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(),r=REGRAS.find(([re])=>re.test(p)),own=text.charAt(0).toUpperCase()+text.slice(1);return r?[r[1],r[2],r[3]||own,r[4],r===REGRAS[0]]:['check','Tarefas',own,'Anotado em Minha Rotina'];}
export const heroSite=icon=>`<section class="portal-hero hs"><div class="hs-luz" aria-hidden="true">${[[8,30],[22,72],[41,18],[48,82],[56,40],[63,14],[70,88],[88,24],[93,62],[79,54],[33,50],[15,88]].map(([x,y])=>`<i style="left:${x}%;top:${y}%"></i>`).join('')}</div><div class="hs-in">
 <div class="hs-copy"><h1>Sua vida inteira<br>organizada em uma&nbsp;conversa.</h1><p>Finanças, rotina, documentos, saúde e planos. Tudo em um só lugar.</p></div>
 <div class="hs-stage"><div class="hs-face"><span class="hs-halo" aria-hidden="true"></span><div class="hs-head"><img src="assets/mentra-face-hero.webp" width="768" height="768" fetchpriority="high" alt="Mentra, sua assistente pessoal" draggable="false"></div></div>
  ${NOTAS.map(([t,x,y,mx,my,g],i)=>`<button type="button" class="hs-note" data-nota="${i}" style="--x:${x}%;--y:${y}%;--mx:${mx}%;--my:${my}%;--g:${g}deg;--d:${i}"><span>${t}</span></button>`).join('')}</div>
 <div class="hs-try"><form id="hs-form"><label class="sr-only" for="hs-text">Escreva algo que você precisa resolver</label><input id="hs-text" name="t" maxlength="80" autocomplete="off" placeholder="O que você precisa resolver?" required><button type="submit">Organizar</button></form>
  <div class="hs-out" aria-live="polite"><p class="hs-hint">Toque em uma preocupação e veja a Mentra resolver.</p><div class="hs-card" hidden><i></i><div><small></small><b></b><em></em></div></div></div>
  <div class="hs-cta"><button type="button" class="hs-go" data-criar>Começar agora</button><p class="hs-count"><span class="hs-dots" aria-hidden="true">${NOTAS.map(()=>'<i></i>').join('')}</span><span class="hs-left">${NOTAS.length} coisas na cabeça</span></p></div></div>
</div></section>`;
// Cada frase abre a tela do app que resolve aquilo. As telas são fotos do próprio aplicativo, com dados de exemplo.
const FRASES=[
 ['wallet','“Para onde foi o meu dinheiro?”','Finanças','Veja o que entrou, o que saiu e o que vence nos próximos dias. Sem planilha e sem susto.','dinheiro'],
 ['check','“Esqueci de novo.”','Minha Rotina','Tarefas e compromissos no mesmo lugar. Você abre e já sabe o que o dia pede.','rotina'],
 ['lock','“Onde foi que eu guardei?”','Meus Arquivos','Contratos, garantias, exames e recibos na sua conta. Se o papel sumir da gaveta, a cópia está aqui.','documentos'],
 ['link','“Não tenho tempo de abrir mais um aplicativo.”','Mentra no WhatsApp','Mande uma mensagem do jeito que você fala. Ela anota no app para você.',''],
 ['life','“Cuido de todo mundo, menos de mim.”','Saúde e bem-estar','Consultas, remédios, alimentação e movimento no seu ritmo, sem cobrança.','saude'],
 ['lock','“Esqueci a senha. De novo.”','Cofre de senhas','Um cofre que só abre com a sua senha mestra. Nem a equipe nem a inteligência da Mentra conseguem ler.','cofre'],
 ['leaf','“Hoje está pesado.”','Momentos Mentra','Uma palavra de força de manhã, à tarde e à noite, para ler ou mandar para alguém.','palavra']
];
const palco=(k,icon)=>{const [i,,nome,texto,tela]=FRASES[k];return `<div class="pk-txt"><p class="rs-name">${icon(i)}${nome}</p><p class="pk-t">${texto}</p><button type="button" class="hs-go" data-criar>Começar agora</button></div><div class="pk-fone">${tela?`<img src="assets/telas/${tela}.webp" width="640" height="985" alt="Tela de ${nome} no aplicativo, com dados de exemplo">`:'<div class="pk-zap"><p>gastei 45 no mercado</p><p>Anotado: Mercado, R$ 45,00, hoje.</p><p>me lembra de pagar a luz na sexta</p><p>Anotado em Minha Rotina: pagar a luz, sexta.</p></div>'}</div>`;};
const GRANDES=[
 ['future','path','Mentra Futuro','“Se eu comprar agora, vai faltar depois?”','Descubra antes de gastar. Escolha a compra, ajuste os valores e compare três caminhos.',demoFuturo],
 ['plan','idea','Mentra Impulso','“Tenho uma ideia, mas não saio do lugar.”','Escolha o seu momento e veja a ideia virar quatro etapas possíveis.',demoImpulso]
];
// O visitante marca o que hoje resolve em lugares separados. A comparação é com a vida dele, não com concorrentes.
const SEPARADOS=[['calendar','Agenda',1],['check','Lista de tarefas',1],['wallet','Planilha de gastos',1],['lock','Pasta de documentos',1],['bell','Alarme de contas'],['life','App de saúde'],['idea','Caderno de ideias',1],['leaf','Mensagem do dia']];
export const umSoSite=icon=>`<section class="um"><div><h2>Quantos aplicativos você usa para organizar a vida?</h2><p>Marque os seus.</p><div class="um-lista">${SEPARADOS.map(([i,t,on])=>`<button type="button" aria-pressed="${!!on}">${icon(i)}${t}</button>`).join('')}</div></div><div class="um-conta" aria-live="polite"><p><b class="um-n">5</b><span>lugares para lembrar</span></p><p class="um-1"><b>1</b><span>Aqui, basta a Mentra.</span></p></div></section>`;
export const recursosSite=icon=>`<section class="rs" id="recursos"><header><h2>Qual destas frases é a sua?</h2><p>Toque nela e veja a tela que resolve.</p></header><div class="pk">${FRASES.map(([i,f],k)=>`<button type="button" class="pk-f" data-pk="${k}" aria-expanded="${k===0}" aria-controls="pk-palco" style="--r:${k+1}"><i>${icon(i)}</i>${f}</button>${k===0?`<div class="pk-palco" id="pk-palco" aria-live="polite">${palco(0,icon)}</div>`:''}`).join('')}</div><p class="rs-note">Telas do aplicativo, com dados de exemplo.</p>
 <div class="rs-grid">${GRANDES.map(([k,i,name,pain,relief,art])=>`<article class="rs-${k}" data-reveal><div><p class="rs-name">${icon(i)}${name}</p><h3>${pain}</h3><p>${relief}</p></div><div class="rs-dx">${art()}</div></article>`).join('')}</div></section>`;
// Só respostas que os Termos, o Aviso de Privacidade e o app de hoje confirmam.
const DUVIDAS=[
 ['Preciso entender de tecnologia?','Não. Você escreve do jeito que fala, como em uma conversa: “gastei 45 no mercado”. A Mentra coloca no lugar certo.'],
 ['A Mentra mexe na minha conta do banco?','Não. Ela não acessa o seu banco, não pede a senha dele e não faz pagamentos. Você conta o que entrou e saiu, e ela organiza.'],
 ['Quem vê as minhas coisas?','O conteúdo fica na sua conta. Não vendemos seus dados nem usamos para publicidade. Quando você conversa com a Mentra, o pedido vai para a inteligência artificial responder. O cofre de senhas nunca vai.'],
 ['E se eu quiser parar?','Você cancela a renovação dentro do app, quando quiser e sem multa. Também pode baixar os seus dados ou apagar tudo.'],
 ['Funciona no meu celular?','Sim, no navegador do celular e do computador, com a mesma conta.']
];
export const duvidasSite=()=>`<section class="dv" id="duvidas"><h2>Antes de começar, tire a dúvida.</h2><div>${DUVIDAS.map(([q,r],k)=>`<details name="dv"${k===0?' open':''}><summary>${q}</summary><p>${r}</p></details>`).join('')}</div></section>`;
export const fixoSite=()=>'<div class="hs-fixo" inert><span>Sua vida inteira em uma conversa.</span><button type="button" class="hs-go" data-criar>Começar agora</button></div>';
export const alivioSite=()=>`<section class="rs-end"><h2>Respire.<br>Está tudo no lugar.</h2><p>Comece por uma coisa só. A Mentra cuida de guardar o resto.</p><button type="button" class="hs-go" data-criar>Começar agora</button></section>`;
export function montarHero(root,icon,criar){
 const hs=root.querySelector('.hs');if(!hs)return;
 const $=s=>hs.querySelector(s),still=matchMedia('(prefers-reduced-motion: reduce)').matches,face=$('.hs-face'),head=$('.hs-head'),card=$('.hs-card'),hint=$('.hs-hint'),notes=[...hs.querySelectorAll('.hs-note')],dots=[...hs.querySelectorAll('.hs-dots i')];
 let auto=0,left=notes.length;ligarFuturo(root.querySelector('.portal'));ligarImpulso(root.querySelector('.portal'));
 const um=root.querySelector('.um');um.querySelectorAll('button').forEach(b=>b.onclick=()=>{b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true');const n=um.querySelectorAll('[aria-pressed=true]').length;um.querySelector('.um-n').textContent=n;um.querySelector('.um-n+span').textContent=n===1?'lugar para lembrar':'lugares para lembrar';});
 root.querySelector('.portal').addEventListener('click',e=>{if(e.target.closest('[data-criar]')){criar();return;}
  const b=e.target.closest('[data-pk]');if(!b)return;const box=b.closest('.pk'),st=box.querySelector('.pk-palco');if(b.getAttribute('aria-expanded')==='true')return;
  const y=b.getBoundingClientRect().top;box.querySelectorAll('[data-pk]').forEach(x=>x.setAttribute('aria-expanded',String(x===b)));b.after(st);st.innerHTML=palco(+b.dataset.pk,icon);st.classList.remove('is-in');void st.offsetWidth;st.classList.add('is-in');
  scrollBy({top:b.getBoundingClientRect().top-y,behavior:'instant'});}); // a frase tocada não sai do lugar
 // O mesmo botão acompanha a leitura e some na abertura, no fecho e no cadastro, onde ele já aparece.
 const fixo=root.querySelector('.hs-fixo'),perto=new Set(),olho=new IntersectionObserver(es=>{for(const e of es)perto[e.isIntersecting?'add':'delete'](e.target);const on=!perto.size;fixo.classList.toggle('on',on);fixo.inert=!on;});
 for(const x of [hs,root.querySelector('.pk-palco'),root.querySelector('.rs-end'),root.querySelector('#acesso'),root.querySelector('footer')])if(x)olho.observe(x);
 function result([i,area,title,detail,care]){hint.hidden=true;card.hidden=false;card.classList.remove('is-in');card.classList.toggle('is-care',!!care);void card.offsetWidth;
  card.querySelector('i').innerHTML=icon(i);card.querySelector('small').textContent=area;card.querySelector('b').textContent=title;card.querySelector('em').textContent=detail;card.classList.add('is-in');}
 function flash(){hs.classList.remove('is-lit');void hs.offsetWidth;hs.classList.add('is-lit');}
 /** Leva um elemento até a cabeça da Mentra e chama done quando ele entra. */
 function fly(el,done){if(still||!el.animate){el.style.visibility='hidden';done();return;}
  const f=face.getBoundingClientRect(),b=el.getBoundingClientRect(),dx=f.left+f.width/2-b.left-b.width/2,dy=f.top+f.height*.3-b.top-b.height/2;
  el.style.zIndex=9;const a=el.animate([{transform:'none',opacity:1},{transform:`translate(${dx*.2}px,${dy*.2-34}px) scale(1.12)`,opacity:1,offset:.35},{transform:`translate(${dx}px,${dy}px) scale(.06)`,opacity:.1}],{duration:720,easing:'cubic-bezier(.5,0,.6,1)',fill:'forwards'});
  a.onfinish=()=>{el.style.visibility='hidden';a.cancel();flash();done();};}
 const quiet=r=>r[4]; // resposta de cuidado não vira comemoração
 function take(n){if(n.dataset.done)return;n.dataset.done=1;n.tabIndex=-1;const r=NOTAS[+n.dataset.nota][6];
  fly(n,()=>{left--;dots[notes.length-left-1].classList.add('on');result(r);$('.hs-left').textContent=left?`${left} ${left===1?'coisa':'coisas'} na cabeça`:'Cabeça leve, tudo no lugar';
   if(!left)hs.classList.add('is-done');});}
 const stop=()=>{clearTimeout(auto);auto=-1;};
 // Sem ninguém tocar, a Mentra mostra sozinha como funciona. Qualquer toque passa o controle para a pessoa.
 const next=ms=>{if(still||auto===-1)return;auto=setTimeout(()=>{if(!hs.isConnected)return;const n=notes.find(x=>!x.dataset.done);if(n){take(n);next(4200);}},ms);};
 notes.forEach(n=>n.onclick=()=>{stop();take(n);});
 const input=$('#hs-text');input.addEventListener('focus',stop);
 $('#hs-form').addEventListener('submit',e=>{e.preventDefault();e.stopPropagation();stop();const text=input.value.trim();if(!text)return;const r=entender(text);input.value='';
  if(quiet(r)){result(r);return;}
  const chip=document.createElement('b');chip.className='hs-chip';chip.textContent=text;const h=hs.getBoundingClientRect(),b=input.getBoundingClientRect();chip.style.left=b.left-h.left+'px';chip.style.top=b.top-h.top+'px';hs.append(chip);
  fly(chip,()=>{chip.remove();result(r);});});
 if(!still&&matchMedia('(hover:hover) and (pointer:fine)').matches)hs.addEventListener('pointermove',e=>{const f=face.getBoundingClientRect(),x=Math.max(-1,Math.min(1,(e.clientX-f.left-f.width/2)/innerWidth*1.6)),y=Math.max(-1,Math.min(1,(e.clientY-f.top-f.height/2)/innerHeight*1.6));head.style.transform=`rotateY(${x*16}deg) rotateX(${-y*11}deg) translate(${x*10}px,${y*7}px)`;});
 next(2600);
}
