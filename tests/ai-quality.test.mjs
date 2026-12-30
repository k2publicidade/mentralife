import test from 'node:test';
import assert from 'node:assert/strict';
import {integrationDB} from './fixtures/integration-db.mjs';
import {chat} from '../server/chat.mjs';
import {prepareActions} from '../server/ai-actions.mjs';
import {transcribeAudio} from '../server/audio.mjs';
import {accountState} from '../dist/account-state.mjs';
import {dateInZone} from '../dist/time.mjs';

const plans=[{id:'plus',monthlyRequests:100}],user={id:'a',name:'Ana <b>Souza'};
const call=(name,args)=>({type:'function',id:'t1',function:{name,arguments:JSON.stringify(args)}});
const spend=(date,accountName=null)=>call('record_transaction',{title:'Almoço',type:'expense',cents:3500,date,category:'Alimentação',accountName,paymentMethod:'other'});
const reply=(message,finish_reason='stop')=>Response.json({choices:[{finish_reason,message}]});
const day=offset=>dateInZone(new Date(Date.now()+offset*86400000),'America/Sao_Paulo');
const database=()=>{const DB=integrationDB();DB.sql.prepare('INSERT INTO users(id,email,name,password_hash,salt,created_at) VALUES(?,?,?,?,?,?)').run('a','a@test.test','Ana','fixture','fixture',Date.now());DB.sql.prepare("INSERT INTO subscriptions(user_id,plan,status) VALUES('a','plus','active')").run();return DB;};
const setup=async(extra={})=>{const env={DB:database(),DEEPSEEK_API_KEY:'fake-test-key',...extra},bodies=[];return {env,bodies,ask:(messages,answer,id='pedido-0001')=>chat(env,user,{messages,requestId:id,revision:0},plans,{channel:'whatsapp',fetcher:async(_url,options)=>{const body=JSON.parse(options.body);bodies.push(body);return answer(body);}})};};

test('confirmação: data como se fala e sem citar conta não informada',()=>{
 const state=accountState(null,user),text=(calls,saved=state)=>prepareActions(saved,user,calls,'pedido-0001','whatsapp').text.replace(/\u00a0/g,' ');
 assert.equal(text([spend(day(0))]),'Registrei Almoço: R$ 35,00, hoje.');
 assert.equal(text([spend(day(-1))]),'Registrei Almoço: R$ 35,00, ontem.');
 assert.equal(text([spend('2020-03-07')]),'Registrei Almoço: R$ 35,00, em 07/03/2020.');
 const bank=text([call('create_account',{name:'Itaú',kind:'bank'}),spend(day(0),'Itaú')]);assert.match(bank,/R\$ 35,00, hoje, na conta “Itaú”\./);
 const receipt=text([call('create_receipt',{title:'Aluguel',type:'expense',cents:100000,date:day(0),payer:'Ana',payee:'João',category:'Moradia',accountName:null,paymentMethod:'pix'})]);
 assert.match(receipt,/Já registrei o valor\. O PDF também fica/);assert.doesNotMatch(receipt,/não informada/);
});

test('cumprimento: a IA sabe que é cliente e o primeiro nome, sem levar símbolos do cadastro',async()=>{
 const c=await setup();await c.ask([{role:'user',content:'oi'}],()=>reply({content:'Oi, Ana!'}));
 const system=c.bodies[0].messages[0].content;assert.match(system,/já é cliente, com conta ativa, e se chama Ana\./);assert.match(system,/Nunca pergunte se quer conhecer/);assert.doesNotMatch(system,/<b>/);
 c.env.DB.sql.close();
});

test('áudio: se o modelo novo falhar, o anterior atende sem gastar outra tentativa',async()=>{
 const DB=database(),bytes=new Uint8Array(64),models=[];bytes.set(new TextEncoder().encode('OggS'));
 const AI={run:async(model,input)=>{models.push(model);if(/turbo/.test(model))throw Error('formato');assert.deepEqual(input.audio,Array.from(bytes));return {text:'gastei 80 na farmácia'};}};
 assert.equal((await transcribeAudio({DB,AI},'a',bytes,'audio/ogg; codecs=opus')).text,'gastei 80 na farmácia');assert.deepEqual(models,['@cf/openai/whisper-large-v3-turbo','@cf/openai/whisper']);
 assert.equal(DB.sql.prepare('SELECT attempts FROM audio_requests').get().attempts,1);DB.sql.close();
});
