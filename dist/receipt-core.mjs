// Regras do recibo usadas pelo aplicativo e pelo servidor: CPF/CNPJ e valor por extenso.
const digit=(value,weights)=>{const sum=weights.reduce((n,w,i)=>n+(value.charCodeAt(i)-48)*w,0)%11;return sum<2?0:11-sum;};
const CNPJ=[6,5,4,3,2,9,8,7,6,5,4,3,2];
/** CPF ou CNPJ (inclusive o CNPJ com letras, em uso desde julho de 2026) já formatado; '' se vazio; null se não confere. */
export function formatTaxId(value){
 const raw=String(value??'').toUpperCase().replace(/[^0-9A-Z]/g,'');if(!raw)return '';
 if(/^\d{11}$/.test(raw)){
  if(/^(\d)\1+$/.test(raw))return null;
  const a=digit(raw,[10,9,8,7,6,5,4,3,2]),b=digit(raw,[11,10,9,8,7,6,5,4,3,2]);
  return raw.slice(9)===`${a}${b}`?raw.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/,'$1.$2.$3-$4'):null;
 }
 if(!/^[0-9A-Z]{12}\d{2}$/.test(raw)||/^(\d)\1+$/.test(raw))return null;
 const a=digit(raw,CNPJ.slice(1)),b=digit(raw,CNPJ);
 return raw.slice(12)===`${a}${b}`?raw.replace(/(.{2})(.{3})(.{3})(.{4})(.{2})/,'$1.$2.$3/$4-$5'):null;
}
const UNITS=['','um','dois','três','quatro','cinco','seis','sete','oito','nove','dez','onze','doze','treze','quatorze','quinze','dezesseis','dezessete','dezoito','dezenove'];
const TENS=['','','vinte','trinta','quarenta','cinquenta','sessenta','setenta','oitenta','noventa'];
const HUNDREDS=['','cento','duzentos','trezentos','quatrocentos','quinhentos','seiscentos','setecentos','oitocentos','novecentos'];
function below1000(n){
 if(n===100)return 'cem';
 const rest=n%100;return [HUNDREDS[Math.floor(n/100)],rest<20?UNITS[rest]:[TENS[Math.floor(rest/10)],UNITS[rest%10]].filter(Boolean).join(' e ')].filter(Boolean).join(' e ');
}
function words(n){
 const millions=Math.floor(n/1000000),thousands=Math.floor(n/1000)%1000,rest=n%1000,groups=[];
 if(millions)groups.push([millions,below1000(millions)+(millions===1?' milhão':' milhões')]);
 if(thousands)groups.push([thousands,thousands===1?'mil':below1000(thousands)+' mil']);
 if(rest)groups.push([rest,below1000(rest)]);
 // "e" antes do último grupo quando ele é menor que cem ou centena exata: mil e cem, mil duzentos e dez.
 return groups.map(([value,text],i)=>(i===0?'':i===groups.length-1&&(value<100||value%100===0)?' e ':' ')+text).join('');
}
/** 13050 → "cento e trinta reais e cinquenta centavos". Até R$ 999.999.999,99. */
export function centsInWords(cents){
 if(!Number.isSafeInteger(cents)||cents<1||cents>=100000000000)return '';
 const reais=Math.floor(cents/100),rest=cents%100;
 return [reais?words(reais)+(reais%1000000===0?' de':'')+(reais===1?' real':' reais'):'',rest?words(rest)+(rest===1?' centavo':' centavos'):''].filter(Boolean).join(' e ');
}
