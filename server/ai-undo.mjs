// "Desfazer" da conversa: cada pedido que grava deixa na conta o que mudou, por até 30 dias e 10 pedidos.
// Guarda só os campos alterados ou o registro apagado; arquivo original nunca é copiado.
const LISTS=[['tasks'],['events'],['records'],['obligations'],['documents'],['health','appointments'],['health','medications'],['health','logs'],['health','activities']];
const KEEP=10,DAYS=30,SHOWN=5;
const at=(state,path)=>path.reduce((v,k)=>v?.[k],state);
const list=v=>(Array.isArray(v)?v:[]).filter(x=>x&&typeof x==='object'&&typeof x.id==='string');
const put=(state,path,value)=>path.length===1?{...state,[path[0]]:value}:{...state,[path[0]]:{...state[path[0]],[path[1]]:value}};
// Comparação que não depende da ordem dos campos (o aplicativo pode regravar o registro em outra ordem).
const flat=v=>Array.isArray(v)?'['+v.map(flat)+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>k+':'+flat(v[k]))+'}':JSON.stringify(v)??'';
const same=(a,b)=>flat(a)===flat(b);

function changesBetween(before,after){
 const changes=[];
 for(const path of LISTS){
  const old=list(at(before,path)),now=list(at(after,path)),olds=new Map(old.map(v=>[v.id,v])),nows=new Map(now.map(v=>[v.id,v]));
  for(const item of now){
   const prior=olds.get(item.id);
   if(!prior){changes.push({path,id:item.id,created:true});continue;}
   const keys=[...new Set([...Object.keys(prior),...Object.keys(item)])].filter(k=>!same(prior[k],item[k]));
   if(keys.length)changes.push({path,id:item.id,fields:keys.map(k=>({k,...(prior[k]===undefined?{}:{from:prior[k]}),...(item[k]===undefined?{}:{to:item[k]})}))});
  }
  old.forEach((item,index)=>{if(!nows.has(item.id))changes.push({path,id:item.id,removed:item,index});});
 }
 return changes;
}
/** Acrescenta ao estado novo a volta deste pedido. */
export function rememberUndo(before,after,{id,summary,now=Date.now()}){
 const changes=changesBetween(before,after),kept=list(after.undo).filter(u=>u.at>now-DAYS*86400000);
 if(!changes.length)return kept.length===list(after.undo).length?after:{...after,undo:kept};
 return {...after,undo:[...kept,{id,at:now,summary:String(summary).slice(0,400),changes}].slice(-KEEP)};
}
const touchesHealth=u=>u.changes.some(c=>c.path?.[0]==='health');
/** O que ainda dá para desfazer, do mais recente ao mais antigo. Pedido sobre saúde só aparece para a IA com a autorização própria. */
export function undoable(state,{health=false,now=Date.now()}={}){
 const refs=new Map(),view=list(state?.undo).filter(u=>u.at>now-DAYS*86400000&&Array.isArray(u.changes)&&(health||!touchesHealth(u))).slice(-SHOWN).reverse().map((u,i)=>{refs.set('u'+(i+1),u.id);return {ref:'u'+(i+1),feito:u.summary};});
 return {refs,view};
}
const CHANGED='Esse registro mudou depois disso, então não desfiz para não perder a mudança mais nova. Me diga como ele deve ficar.';
/** Volta um pedido inteiro. Lança Error, sem mudar nada, se algum registro já foi alterado depois. */
export function applyUndo(state,id){
 const entry=list(state.undo).find(u=>u.id===id);if(!entry)throw Error('Não encontrei mais essa alteração para desfazer.');
 let next=state;
 for(const change of entry.changes){
  const items=list(at(next,change.path)),index=items.findIndex(v=>v.id===change.id),item=items[index],collection=change.path.at(-1);
  if(change.created){
   if(!item)continue;
   if(collection==='obligations'&&item.settledCents>0)throw Error(CHANGED);
   // Documento vai para a lixeira: fora da lista, o arquivo guardado à parte seria apagado de vez.
   next=put(next,change.path,collection==='documents'?items.map(v=>v.id===change.id?{...v,trashed:true}:v):items.filter(v=>v.id!==change.id));
   if(collection==='records')next={...next,documents:next.documents.map(d=>d?.recordId===change.id?{...d,recordId:null}:d)};
  }else if(change.removed){
   if(item)continue;
   next=put(next,change.path,[...items.slice(0,change.index),change.removed,...items.slice(change.index)]);
  }else{
   if(!item||change.fields.some(f=>!same(item[f.k],f.to)))throw Error(CHANGED);
   const restored={...item};for(const f of change.fields)if(f.from===undefined)delete restored[f.k];else restored[f.k]=f.from;
   next=put(next,change.path,items.map(v=>v.id===change.id?restored:v));
  }
 }
 return {state:{...next,undo:next.undo.filter(u=>u.id!==id)},entry};
}
