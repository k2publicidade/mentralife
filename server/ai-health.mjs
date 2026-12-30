// Saúde pela conversa (AI_HEALTH=on). Só com duas autorizações da pessoa: guardar dados de saúde e, à parte, usá-los com a IA.
import {saveHealthItem,healthState} from '../dist/health-core.mjs';
const str=(description,maxLength=120)=>({type:'string',description,maxLength}),date=str('Data YYYY-MM-DD',10),time=str('Horário HH:mm',5);
const note={type:['string','null'],description:'Observação dita pela pessoa; null se não houver.',maxLength:1000};
const tool=(name,description,properties)=>({type:'function',function:{name,description,parameters:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}}});
export const healthTools=[
 tool('save_health_appointment','Registrar em Saúde uma consulta, exame ou retorno. Não crie também um compromisso na agenda, a menos que a pessoa peça.',{type:{type:'string',enum:['consulta','exame','retorno']},title:str('Nome, por exemplo Cardiologista'),date,time,note}),
 tool('save_health_medication','Registrar em Saúde o horário de um medicamento que a pessoa já usa. Só o que ela informou, sem sugerir nem conferir dose.',{title:str('Nome do medicamento, como a pessoa disse'),time,note}),
 tool('save_health_log','Registrar em Saúde como a pessoa está: sono, disposição e sentimento. Use só quando ela pedir para anotar ou informar os três.',{date,sleep:{type:'string',enum:['bem','regular','pouco']},energy:{type:'string',enum:['boa','media','baixa']},feeling:str('Como está, nas palavras dela',200),note}),
 tool('save_health_activity','Registrar em Saúde uma atividade física.',{title:str('Nome da atividade'),date,time,note})
];
const LIST={save_health_appointment:'appointments',save_health_medication:'medications',save_health_log:'logs',save_health_activity:'activities'};
export const isHealth=name=>Object.hasOwn(LIST,name);
export async function healthAccess(env,userId){
 if(env.AI_HEALTH!=='on')return 'off';
 const u=await env.DB.prepare('SELECT health_consent_at,ai_health_consent_at FROM users WHERE id=?').bind(userId).first();
 return u?.health_consent_at&&u.ai_health_consent_at?'on':'ask';
}
export const healthInstructions={
 off:'',
 ask:' Registrar ou consultar saúde pela conversa depende de uma autorização própria, que esta pessoa ainda não deu: explique com carinho que é só ligar em Meu espaço → Privacidade, no aplicativo.',
 on:' Esta pessoa autorizou registrar e consultar os dados de saúde dela pela conversa. Registre só o que ela informar, com as ferramentas save_health_. Nunca diagnostique, interprete exames, sugira, altere ou confirme doses e tratamentos; nesses casos, indique o profissional que a acompanha.'
};
const br=d=>d.split('-').reverse().join('/');
export function applyHealth(state,name,args){
 const {note,...raw}=args,collection=LIST[name],result=saveHealthItem(state,collection,{...raw,note:note??''},crypto.randomUUID());
 if(!result.ok)throw Error(result.errors.join(' '));
 const item=result.item,summary={appointments:()=>`Anotei em Saúde: ${item.title}, ${item.type} em ${br(item.date)} às ${item.time}.`,medications:()=>`Anotei em Saúde: ${item.title}, às ${item.time}.`,logs:()=>`Anotei em Saúde como você está em ${br(item.date)}.`,activities:()=>`Anotei em Saúde: ${item.title}, ${br(item.date)} às ${item.time}.`}[collection]();
 return {state:result.state,item:{...item,title:item.title||'Como você está'},collection:'health',route:'saude',summary};
}
export function healthContext(state,today){
 if(!state?.health)return null;const h=healthState(state);if(h.readOnly)return null;
 const cut=v=>({...v,id:undefined,documentId:undefined,note:v.note?.slice(0,200)}),byDate=(a,b)=>String(a.date+(a.time||'')).localeCompare(String(b.date+(b.time||'')));
 const next=items=>items.filter(v=>v.date>=today).sort(byDate).slice(0,10).map(cut);
 return {consultasProximas:next(h.appointments),consultasAnteriores:h.appointments.filter(v=>v.date<today).sort(byDate).slice(-5).map(cut),medicamentos:h.medications.slice(0,30).map(cut),comoTemEstado:[...h.logs].sort(byDate).slice(-7).map(cut),atividadesProximas:next(h.activities)};
}
