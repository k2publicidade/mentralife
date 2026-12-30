// Arquivos grandes de Documentos, guardados fora dos dados da conta (server/files.mjs).
import {api as platformApi} from './platform.mjs';
import {saveFile} from './file-save.mjs';
import {inspectUpload,readUpload,uploadFilename,INLINE_BYTES} from './uploads.mjs';

const MB=1024*1024;
// Até aqui, arquivos pequenos ficam dentro da conta e abrem sem internet. Depois, vão para o espaço à parte,
// para tarefas, agenda e finanças continuarem com lugar nos 5 MB da conta.
export const INLINE_STATE_LIMIT=2500000;
export const filesInfo=()=>globalThis.mentraPlatform?.files||null;
export const hasOriginal=doc=>Boolean(doc?.fileData||doc?.pdfData||doc?.fileId);
export const sizeLabel=bytes=>bytes<MB?`${Math.ceil(bytes/1024)} KB`:`${(bytes/MB).toLocaleString('pt-BR',{maximumFractionDigits:1})} MB`;
export const uploadLimitLabel=()=>filesInfo()?sizeLabel(filesInfo().maxBytes):'500 KB';
/** A Lixeira também ocupa espaço, como nos dados da conta. */
export const storedBytesUsed=documents=>documents.reduce((sum,d)=>sum+(d.fileId?d.fileSize||0:0),0);

/** Devolve os campos do original para o documento: dentro da conta (fileData) ou guardado à parte (fileId). */
export async function storeOriginal(file,{stateBytes=0,signal,api=platformApi}={}){
 if(!file?.size)return null;
 const info=filesInfo();
 if(!info||file.size<=INLINE_BYTES&&stateBytes+file.size*4/3<=INLINE_STATE_LIMIT)return readUpload(file);
 const {fileSize,mime,ext,sha256}=await inspectUpload(file,info.maxBytes,sizeLabel(info.maxBytes)),id=crypto.randomUUID();
 signal?.throwIfAborted();
 try{await api(`files/${id}?size=${fileSize}&sha256=${sha256}`,{method:'PUT',body:file,signal,headers:{'Content-Type':'application/octet-stream'}});}
 catch(error){
  void discardOriginal({fileId:id},{api});
  if(error.status||error.name==='AbortError')throw error;
  throw Error('Não foi possível enviar o arquivo. Confira sua internet e tente novamente.');
 }
 return {fileId:id,fileSize,mime,ext,sha256};
}
/** Desfaz um envio que não virou documento. Se falhar, o servidor limpa sozinho depois. */
export const discardOriginal=(original,{api=platformApi}={})=>original?.fileId?api('files/'+original.fileId,{method:'DELETE'}).catch(()=>{}):Promise.resolve();

const fromBase64=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
export async function originalBytes(doc,{signal,api=platformApi}={}){
 const encoded=doc?.fileData||doc?.pdfData;if(encoded)return fromBase64(encoded);
 if(!doc?.fileId)throw Error('Este documento não tem arquivo original.');
 const path='files/'+encodeURIComponent(doc.fileId);let bytes;
 if(globalThis.mentraNativeApi){
  const partBytes=filesInfo()?.partBytes||1572864;bytes=new Uint8Array(doc.fileSize);
  for(let part=0,offset=0;offset<doc.fileSize;part++){const chunk=fromBase64((await api(`${path}?part=${part}`,{signal})).data);if(!chunk.length||offset+chunk.length>doc.fileSize||chunk.length!==Math.min(partBytes,doc.fileSize-offset))throw Error('O arquivo não chegou inteiro. Tente novamente.');bytes.set(chunk,offset);offset+=chunk.length;}
 }else{
  let response;try{response=await fetch('/api/'+path,{signal,credentials:'same-origin',cache:'no-store'});}catch(error){if(error.name==='AbortError')throw error;throw Error('Este arquivo precisa de internet para abrir. Confira sua conexão.');}
  if(!response.ok)throw Error((await response.json().catch(()=>({}))).error||'Não foi possível abrir o arquivo agora.');
  bytes=new Uint8Array(await response.arrayBuffer());
 }
 if(bytes.length!==doc.fileSize)throw Error('O arquivo não chegou inteiro. Tente novamente.');
 return bytes;
}
export async function downloadOriginal(doc){return saveFile(uploadFilename(doc),await originalBytes(doc),doc.mime||'application/octet-stream');}
