// Chave da cópia de segurança diária. O código é criado e mostrado só no navegador de quem administra.
// O servidor recebe a parte pública (que só fecha a cópia) e a parte privada já trancada com o código.
const enc=new TextEncoder(),ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',ITERATIONS=310000;
export const BACKUP_MAGIC='MENTRA-D1-BACKUP-2\n';
export const toBase64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(s);};
export const fromBase64=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
/** 32 letras e números (160 bits), em grupos de 4, sem I, O, 0 e 1. */
export const newBackupCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>ALPHABET[b%32]).join('').replace(/(.{4})(?=.)/g,'$1-');
export const normalizeCode=code=>String(code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
async function lockKey(code,salt,iterations,use){const base=await crypto.subtle.importKey('raw',enc.encode(normalizeCode(code)),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,[use]);}
export async function createBackupKey(code){
 const pair=await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:3072,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['encrypt','decrypt']);
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),secret=await crypto.subtle.exportKey('pkcs8',pair.privateKey);
 return {publicKey:toBase64(new Uint8Array(await crypto.subtle.exportKey('spki',pair.publicKey))),locked:toBase64(new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},await lockKey(code,salt,ITERATIONS,'encrypt'),secret))),salt:toBase64(salt),iv:toBase64(iv),iterations:ITERATIONS};
}
/** Abre a parte privada. Lança erro quando o código não é o desta chave. */
export async function unlockBackupKey(key,code){
 if(!Number.isInteger(key?.iterations)||key.iterations<100000||key.iterations>2000000)throw Error('Chave de cópia inválida.');
 try{return await crypto.subtle.importKey('pkcs8',await crypto.subtle.decrypt({name:'AES-GCM',iv:fromBase64(key.iv)},await lockKey(code,fromBase64(key.salt),key.iterations,'decrypt'),fromBase64(key.locked)),{name:'RSA-OAEP',hash:'SHA-256'},false,['decrypt']);}
 catch{throw Error('Este código não abre as cópias.');}
}
/** Arquivo: MAGIC + cabeçalho JSON em uma linha + conteúdo cifrado. O cabeçalho é autenticado junto. */
export async function sealBackup(data,key,info){
 const publicKey=await crypto.subtle.importKey('spki',fromBase64(key.publicKey),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']),raw=crypto.getRandomValues(new Uint8Array(32)),iv=crypto.getRandomValues(new Uint8Array(12));
 const header=enc.encode(BACKUP_MAGIC+JSON.stringify({...info,key,dataKey:toBase64(new Uint8Array(await crypto.subtle.encrypt({name:'RSA-OAEP'},publicKey,raw))),dataIv:toBase64(iv)})+'\n');
 const sealed=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:header},await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt']),data)),file=new Uint8Array(header.length+sealed.length);
 file.set(header);file.set(sealed,header.length);return file;
}
export async function openBackup(file,code){
 const start=BACKUP_MAGIC.length,end=file.indexOf(10,start);
 if(end<0||end>20000||new TextDecoder().decode(file.subarray(0,start))!==BACKUP_MAGIC)throw Error('Formato de backup inválido.');
 const info=JSON.parse(new TextDecoder().decode(file.subarray(start,end))),secret=await unlockBackupKey(info.key,code);
 const raw=await crypto.subtle.decrypt({name:'RSA-OAEP'},secret,fromBase64(info.dataKey));
 return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:fromBase64(info.dataIv),additionalData:file.subarray(0,end+1)},await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']),file.subarray(end+1)));
}
