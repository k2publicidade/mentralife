// Maior arquivo guardado dentro dos dados da conta. Acima disso, dist/stored-files.mjs.
export const INLINE_BYTES=500*1024;
export async function inspectUpload(file,max=INLINE_BYTES,label='500 KB'){
 if(file.size>max)throw Error(`Escolha um arquivo de até ${label}.`);
 const bytes=new Uint8Array(await file.arrayBuffer());
 const pdf=String.fromCharCode(...bytes.slice(0,5))==='%PDF-',png=bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10,jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 const ext=pdf?'PDF':png?'PNG':jpeg?'JPG':null;if(!ext||!(pdf?/\.pdf$/i:png?/\.png$/i:/\.jpe?g$/i).test(file.name))throw Error('Envie um PDF, PNG ou JPEG com extensão correspondente ao conteúdo.');
 return {bytes,fileSize:file.size,mime:pdf?'application/pdf':png?'image/png':'image/jpeg',ext,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('')};
}
export async function readUpload(file){
 if(!file||!file.size)return null;
 const {bytes,...details}=await inspectUpload(file);
 let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return {fileData:btoa(binary),...details};
}
export function uploadFilename(doc){const ext=String(doc.ext||'bin').toLowerCase(),name=String(doc.originalName||doc.title||'documento').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,230);return (ext==='jpg'?/\.jpe?g$/i.test(name):name.toLowerCase().endsWith('.'+ext))?name:name+'.'+ext;}
