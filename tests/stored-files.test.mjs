import test from 'node:test';
import assert from 'node:assert/strict';
import {storeOriginal,originalBytes,uploadLimitLabel,storedBytesUsed,INLINE_STATE_LIMIT} from '../dist/stored-files.mjs';
const MB=1024*1024,pdf=size=>{const b=new Uint8Array(size);b.set(new TextEncoder().encode('%PDF-1.7\n'));return new File([b],'contrato.pdf');};
const enable=t=>{globalThis.mentraPlatform={files:{maxBytes:10*MB,quotaBytes:100*MB,partBytes:MB*1.5}};t.after(()=>{delete globalThis.mentraPlatform;delete globalThis.mentraNativeApi;});};
test('sem espaço à parte vale o limite antigo de 500 KB',async()=>{
 assert.equal(uploadLimitLabel(),'500 KB');assert.ok((await storeOriginal(pdf(1000))).fileData);await assert.rejects(storeOriginal(pdf(600*1024)),/até 500 KB/);
});
test('arquivo pequeno fica na conta; grande, ou conta já cheia, vai para o espaço à parte',async t=>{
 enable(t);const calls=[],api=async(path,options)=>{calls.push([path,options]);return {};};
 assert.equal(uploadLimitLabel(),'10 MB');assert.ok((await storeOriginal(pdf(1000),{api})).fileData);assert.equal(calls.length,0);
 for(const [size,stateBytes] of [[600*1024,0],[1000,INLINE_STATE_LIMIT]]){const o=await storeOriginal(pdf(size),{api,stateBytes});assert.equal(o.fileData,undefined);assert.equal(o.fileSize,size);assert.equal(calls.at(-1)[0],`files/${o.fileId}?size=${size}&sha256=${o.sha256}`);assert.equal(calls.at(-1)[1].headers['Content-Type'],'application/octet-stream');}
 await assert.rejects(storeOriginal(pdf(10*MB+1),{api}),/até 10 MB/);
 assert.equal(storedBytesUsed([{fileId:'a',fileSize:5},{fileData:'x',fileSize:9}]),5);
});
test('falha de rede explica o que fazer e desfaz o envio; recusa do servidor mantém a mensagem',async t=>{
 enable(t);const methods=[];const failing=error=>async(path,{method})=>{methods.push(method);if(method==='PUT')throw error;return {};};
 await assert.rejects(storeOriginal(pdf(MB),{api:failing(TypeError('Failed to fetch'))}),/Confira sua internet/);assert.deepEqual(methods,['PUT','DELETE']);
 await assert.rejects(storeOriginal(pdf(MB),{api:failing(Object.assign(Error('Seu espaço acabou'),{status:413}))}),/Seu espaço acabou/);
});
test('aplicativo de celular remonta o arquivo pelas partes e recusa arquivo incompleto',async t=>{
 enable(t);globalThis.mentraNativeApi=()=>{};const bytes=new Uint8Array(await pdf(4*MB).arrayBuffer()).map((x,i)=>x||i%251),size=MB*1.5;
 const api=async path=>{const i=Number(path.split('part=')[1]);return {data:Buffer.from(bytes.subarray(i*size,(i+1)*size)).toString('base64')};};
 assert.deepEqual(await originalBytes({fileId:'a',fileSize:bytes.length},{api}),bytes);
 await assert.rejects(originalBytes({fileId:'a',fileSize:bytes.length},{api:async()=>({data:'AAAA'})}),/não chegou inteiro/);
});
