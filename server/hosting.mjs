const encode=new TextEncoder();
export function httpsOrigin(value){
 let url;try{url=new URL(value);}catch{throw Error('Informe uma origem HTTPS válida.');}
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw Error('Use uma origem HTTPS sem caminho, credenciais ou parâmetros.');
 return url.origin;
}
async function sameSecret(a,b){
 const hashes=await Promise.all([a,b].map(s=>crypto.subtle.digest('SHA-256',encode.encode(s))));
 const x=new Uint8Array(hashes[0]),y=new Uint8Array(hashes[1]);let different=0;
 for(let i=0;i<x.length;i++)different|=x[i]^y[i];return different===0;
}
const unavailable=()=>Object.assign(Error('Configuração de hospedagem incompleta.'),{status:503});
// The same Vercel project answers on more than one domain (the vercel.app address and the custom domain).
// PUBLIC_ORIGIN_ALIASES lists the extra ones, comma-separated; writes from them pass the same-origin check.
export function publicOrigins(env,url){
 const origins=new Set([url.origin]);
 for(const value of String(env.PUBLIC_ORIGIN_ALIASES||'').split(',').map(v=>v.trim()).filter(Boolean)){try{origins.add(httpsOrigin(value));}catch{throw unavailable();}}
 return origins;
}
export async function hostedRequest(request,env){
 if(!env.PUBLIC_ORIGIN&&!env.VERCEL_ORIGIN_SECRET)return request;
 let origin;try{origin=httpsOrigin(env.PUBLIC_ORIGIN);}catch{throw unavailable();}
 if(!/^[a-f0-9]{64}$/.test(env.VERCEL_ORIGIN_SECRET||''))throw unavailable();
 const url=new URL(request.url);
 // Meta and the WhatsApp gateway call these signed endpoints directly; the health endpoints contain no private data.
 if(url.pathname==='/api/health'||url.pathname==='/api/whatsapp/health'||url.pathname==='/api/whatsapp/webhook'||url.pathname==='/api/whatsapp/gateway')return request;
 if(!url.pathname.startsWith('/api/'))return request;
 const supplied=request.headers.get('x-mentra-origin-secret')||'';
 if(supplied.length!==64||!await sameSecret(supplied,env.VERCEL_ORIGIN_SECRET))throw Object.assign(Error('Acesso ao backend não autorizado.'),{status:403});
 const headers=new Headers(request.headers);headers.delete('x-mentra-origin-secret');
 // Only trust visitor metadata after authenticating the Vercel routing layer.
 const forwarded=(headers.get('x-vercel-forwarded-for')||'').split(',')[0].trim();
 const ip=forwarded||(headers.get('x-real-ip')||'').trim();
 headers.delete('CF-Connecting-IP');
 if(ip&&ip.length<=64&&/^[a-fA-F0-9:.]+$/.test(ip))headers.set('CF-Connecting-IP',ip);
 url.protocol='https:';const publicUrl=new URL(origin);url.host=publicUrl.host;
 return new Request(url, new Request(request,{headers}));
}
