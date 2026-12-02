import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createJarvisServer} from '../server.mjs';
import {createDiscordBridge} from '../discord-bridge.mjs';

test('Atlas opens through the existing Jarvis voice-command path, with a private central API and no Samsung launch',async()=>{
  const directory=await mkdtemp(path.join(tmpdir(),'atlas-server-'));let modelCalls=0,tvCalls=0;
  const model=http.createServer((req,res)=>{if(req.url==='/api/chat')modelCalls++;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({models:[{name:'atlas-fixture'}],message:{content:'unused'}}));});await new Promise(r=>model.listen(0,'127.0.0.1',r));
  const app=createJarvisServer({ollamaUrl:'http://127.0.0.1:'+model.address().port,model:'atlas-fixture',actionsOptions:{dataDirectory:directory},pairingOptions:{directory},displayBind:'127.0.0.1',phoneBind:'',speech:{listVoices:async()=>({available:false}),close(){}},tvLaunchOptions:{remote:{launch:async()=>{tvCalls++;throw Error('No physical TV action allowed');},close:async()=>{}}},realEstateOptions:{modelCall:async()=>{throw Error('No model needed');}}});
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));await new Promise(r=>app.displayServer.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+app.server.address().port,tv='http://127.0.0.1:'+app.displayServer.address().port,bridge=createDiscordBridge({baseUrl:()=>base});
  const post=(url,body,headers={})=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  try{
    const page=await fetch(base+'/atlas');assert.equal(page.status,200);assert.match(await page.text(),/Atlas · Real estate intelligence/);
    assert.match(await (await fetch(base+'/atlas.css')).text(),/--blue:/);
    assert.equal((await fetch(base+'/api/real-estate/status')).status,403);
    assert.equal((await post(base+'/api/real-estate/command',{profileId:'cooper',action:'briefing'},{Origin:'https://untrusted.example'})).status,403);
    const saved=await post(base+'/api/real-estate/command',{profileId:'cooper',action:'record.save',args:{kind:'property',record:{address:'Private fixture property'}}});assert.equal(saved.status,200);
    const result=await bridge.ask('atlas-desktop',{room:'living-room',profileId:'cooper',client:{kind:'browser',desktop:true,id:'atlas-desktop-browser'}},'Hey Jarvis, open Atlas');
    assert.equal(result.resultKind,'atlas');assert.match(result.deviceActions[0].url,/\/atlas\?/);assert.equal(result.deviceActions[0].clientId,'atlas-desktop-browser');assert.doesNotMatch(JSON.stringify(result),/Private fixture property/);
    const remote=await bridge.ask('atlas-remote',{room:'living-room',profileId:'cooper',client:{kind:'discord'}},'Show my active leads');assert.match(remote.answer,/central computer/);assert.doesNotMatch(JSON.stringify(remote),/Private fixture property/);
    for(const endpoint of ['/atlas','/atlas.js','/api/real-estate/status?profileId=cooper'])assert.notEqual((await fetch(tv+endpoint)).status,200,endpoint);
    assert.equal(modelCalls,0);assert.equal(tvCalls,0);
  }finally{bridge.close();await app.shutdown();await new Promise(r=>model.close(r));await rm(directory,{recursive:true,force:true});}
});
test('Business API is absent from phone and television proxy allowlists',async()=>{
  for(const file of ['phone-access.mjs','display-server.mjs'])assert.doesNotMatch(await readFile(new URL('../'+file,import.meta.url),'utf8'),/['"]\/api\/real-estate/);
});
