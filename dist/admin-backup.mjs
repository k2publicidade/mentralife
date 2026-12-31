// Cartão "Cópia de segurança" do painel: cria a chave neste navegador, mostra a última cópia e confere o código guardado.
import {api,send} from './platform.mjs';
import {escapeHtml as esc} from './core.mjs';
import {createBackupKey,newBackupCode,normalizeCode,unlockBackupKey} from './backup-key.mjs';
const REASONS={banco_grande:'O banco passou do tamanho que cabe por e-mail.',interrompida:'A última tentativa foi interrompida.'};
const when=at=>new Date(at).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
const size=bytes=>bytes<1048576?Math.max(1,Math.round(bytes/1024)).toLocaleString('pt-BR')+' KB':(bytes/1048576).toLocaleString('pt-BR',{maximumFractionDigits:1})+' MB';
const line=(tone,label,text)=>`<p class="am-backup-line"><span class="am-pill ${tone}">${label}</span><span>${text}</span></p>`;
export async function renderBackup(el,{notice,accessError}){
 let info;try{info=await api('admin/backup');}catch(error){if(error.status===401)return accessError(error);el.innerHTML='<p class="am-small am-muted">Não foi possível consultar as cópias agora.</p>';return;}
 if(el.isConnected)show(el,info,{notice,accessError});
}
function show(el,info,tools){
 const {notice,accessError}=tools;
 if(!info.key){
  el.innerHTML=`${line('warn','Desligada','Crie a chave que tranca as cópias.')}<p class="am-small am-muted">Todo dia, de madrugada, a Mentra guarda uma cópia trancada de todos os dados. Só quem tem a sua chave consegue abrir.</p><button type="button" class="am-btn" data-create>Criar minha chave</button>`;
  el.querySelector('[data-create]').onclick=()=>create(el,info,tools);return;
 }
 const last=info.last,fresh=last&&Date.now()-last.at<36*3600000;
 el.innerHTML=(!info.configured?line('warn','Falta ligar','A chave está pronta. Falta o endereço que recebe as cópias, no servidor.')
   :fresh?line('ok','Em dia',`Última cópia: <b>${when(last.at)}</b>, ${size(last.bytes)}.`)
   :last?line('danger','Atrasada',`Última cópia: <b>${when(last.at)}</b>.`):line('warn','Aguardando','A primeira cópia sai na próxima madrugada.'))
  +(info.error?`<p class="am-small" role="alert">${esc(REASONS[info.error]||'A última tentativa não deu certo.')} (${esc(info.error)})</p>`:'')
  +(info.configured?`<p class="am-small am-muted">As cópias chegam em ${esc(info.to)}.</p>`:'')
  +`<div class="am-backup-actions">${info.configured?'<button type="button" class="am-btn ghost sm" data-run>Fazer uma cópia agora</button>':''}<button type="button" class="am-btn ghost sm" data-test>Conferir minha chave</button><button type="button" class="am-btn quiet sm" data-create>Trocar a chave</button></div><form data-test-form hidden><label class="am-field"><span class="am-field-label">Digite a chave guardada</span><input class="am-backup-input" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label><button class="am-btn sm">Conferir</button><p class="am-small" role="status"></p></form>`;
 const run=el.querySelector('[data-run]'),form=el.querySelector('[data-test-form]');
 if(run)run.onclick=async()=>{run.disabled=true;run.textContent='Fazendo a cópia…';try{const next=await send('admin/backup/run',{});notice(next.result==='sent'?'Cópia feita e enviada.':'A cópia não foi concluída.',next.result==='sent'?'ok':'error');if(el.isConnected)show(el,next,tools);}catch(error){if(run.isConnected){run.disabled=false;run.textContent='Fazer uma cópia agora';}accessError(error);}};
 el.querySelector('[data-test]').onclick=()=>{form.hidden=!form.hidden;if(!form.hidden)form.elements.code.focus();};
 form.onsubmit=async event=>{event.preventDefault();const out=form.querySelector('[role=status]'),button=form.querySelector('button');button.disabled=true;out.textContent='Conferindo…';try{await unlockBackupKey(info.key,form.elements.code.value);out.textContent='Certo. Esta chave abre as suas cópias.';form.elements.code.value='';}catch(error){out.textContent=error.message;}finally{button.disabled=false;}};
 el.querySelector('[data-create]').onclick=()=>{if(confirm('Criar outra chave? As cópias já enviadas continuam abrindo só com a chave antiga, então guarde as duas.'))create(el,info,tools);};
}
function create(el,info,tools){
 const code=newBackupCode(),making=createBackupKey(code);making.catch(()=>{});
 el.innerHTML=`<p><b>Guarde esta chave agora.</b> Ela aparece só desta vez. Sem ela, ninguém abre as cópias, nem a Mentra.</p><p class="am-backup-code">${code}</p><button type="button" class="am-btn ghost sm" data-save>Baixar a chave</button><p class="am-small am-muted">Guarde em dois lugares, fora do e-mail que recebe as cópias. Não mande para ninguém.</p><form><label class="am-field"><span class="am-field-label">Para confirmar, digite os 4 últimos caracteres da chave</span><input class="am-backup-input" name="end" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label><label class="am-field"><span class="am-field-label">Sua senha da Mentra</span><input class="am-backup-input" name="password" type="password" autocomplete="current-password" required></label><p class="am-small" role="alert"></p><div class="am-backup-actions"><button class="am-btn">Usar esta chave</button><button type="button" class="am-btn quiet" data-cancel>Cancelar</button></div></form>`;
 el.querySelector('[data-save]').onclick=()=>{const link=document.createElement('a'),url=URL.createObjectURL(new Blob([`Chave das cópias de segurança da Mentra Life\nCriada em ${new Date().toLocaleDateString('pt-BR')}\n\n${code}\n\nGuarde em dois lugares. Sem esta chave, as cópias não abrem.\n`],{type:'text/plain'}));link.href=url;link.download='chave-das-copias-mentra.txt';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 el.querySelector('[data-cancel]').onclick=()=>show(el,info,tools);
 const form=el.querySelector('form'),out=form.querySelector('[role=alert]'),button=form.querySelector('button');
 form.onsubmit=async event=>{event.preventDefault();if(normalizeCode(form.elements.end.value)!==normalizeCode(code).slice(-4)){out.textContent='Os 4 caracteres não conferem com a chave acima.';return;}
  button.disabled=true;out.textContent='';try{const next=await send('admin/backup',{password:form.elements.password.value,key:await making},'PUT');tools.notice('Chave criada.');if(el.isConnected)show(el,next,tools);}catch(error){if(error.status===401)return tools.accessError(error);out.textContent=error.message;button.disabled=false;}};
}
