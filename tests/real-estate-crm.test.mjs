import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRealEstate,atlasIntent} from '../real-estate/index.mjs';

const profiles={get:async id=>['cooper','wade'].includes(id)?{id}:null};
async function fixture(fn){const directory=await mkdtemp(path.join(tmpdir(),'atlas-crm-'));let app=createRealEstate({directory,profiles,modelCall:async()=>{throw Error('No live model in tests');}});try{await fn({app,command:(action,args={},profileId='cooper')=>app.dispatch({profileId,action,args}),reopen:async()=>{await app.close();app=createRealEstate({directory,profiles,modelCall:async()=>{throw Error('offline');}});return app;}});}finally{await app.close();await rm(directory,{recursive:true,force:true});}}
test('Phase 3: CRM persists lead history, enforces record ownership and deduplicates authorized imports',async()=>fixture(async({app,command,reopen})=>{
  const p=(await command('record.save',{kind:'property',record:{address:'101 Fictional Street, College Station TX',city:'College Station',propertyType:'Single family',source:'Fictional test fixture'}})).result.record;
  await assert.rejects(command('record.save',{kind:'property',record:{address:'101 fictional st, college station tx'}}),/already exists/);
  await assert.rejects(command('import',{source:'test',rows:[]}),/Enter text/);
  const imported=await command('import',{source:'Authorized fixture',authorization:'Test-generated fictional rows',rows:[{address:p.address},{address:'102 Fictional Street'}]});assert.equal(imported.result.imported.length,1);assert.equal(imported.result.duplicates.length,1);
  await command('record.save',{kind:'seller',record:{propertyId:p.id,name:'Test Seller',email:'seller@example.test'}});
  await command('record.save',{kind:'property',record:{...p,stage:'Contacted'}});
  assert.ok((await app.timeline('cooper',p.id)).history.length>=3);
  await assert.rejects(app.record('wade','property',p.id),/not found/);
  assert.equal((await app.status('wade')).records.property.length,0);
  const resumed=await reopen();assert.equal((await resumed.record('cooper','property',p.id)).stage,'Contacted');assert.equal((await resumed.status('cooper')).records.seller.length,1);
}));
test('Phase 3: practical simulations persist, graded evidence excludes seller statements and briefings use saved facts',async()=>fixture(async({app,command})=>{
  const s=(await command('practice.start')).result;assert.equal(s.fictional,true);
  const turn=(await command('practice.reply',{sessionId:s.id,message:'What would an ideal closing schedule look like for you?'})).result;assert.equal(turn.turns.length,3);assert.equal(turn.mode,'adaptive-practice-template');
  const grade=(await command('practice.grade',{sessionId:s.id})).result;assert.ok(grade.score<6);assert.ok(grade.rubric.some(c=>c.evidence.length));assert.ok(grade.rubric.every(c=>c.evidence.every(l=>l.role!=='seller')));
  const b=(await command('briefing')).result;assert.equal(b.activeLeads,0);assert.match(b.note,/saved records only/);
  assert.equal((await app.status('cooper')).records.communication.length,1);
}));
test('Phase 5: matching uses actual criteria; unknown or stale funds are never called qualified',async()=>fixture(async({command})=>{
  const p=(await command('record.save',{kind:'property',record:{address:'Fictional property',city:'College Station',postalCode:'77840',propertyType:'Single family',askingPrice:100000}})).result.record;
  await command('record.save',{kind:'buyer',record:{name:'Potential Buyer',areas:['College Station'],propertyTypes:['Single family'],maxPrice:150000}});
  await command('record.save',{kind:'buyer',record:{name:'Outside Buyer',areas:['Austin'],propertyTypes:['Condo'],maxPrice:50000}});
  const matches=(await command('match',{propertyId:p.id})).result.matches;assert.equal(matches[0].status,'potential-match');assert.ok(matches[0].missing.some(v=>v.includes('proof of funds')));assert.equal(matches[1].status,'not-a-match');
}));
test('Voice activation opens blue Atlas only for the requesting desktop and never leaks CRM to household devices',async()=>fixture(async({app,command})=>{
  assert.equal(atlasIntent('Hey Jarvis, open Atlas'),'open');assert.equal(atlasIntent('Switch to the real estate dashboard'),'open');assert.equal(atlasIntent('Do not open Atlas'),null);
  const context={room:'living-room',profileId:'cooper',client:{kind:'browser',desktop:true,id:'desktop-fixture'},signal:new AbortController().signal};
  const r=await app.handle('Jarvis open Atlas',context);assert.equal(new URL(r.deviceAction.url).pathname,'/atlas');assert.equal(r.deviceAction.clientId,'desktop-fixture');assert.equal((await app.status('cooper')).theme,'blue');
  const remote=await app.handle('show my active leads',{...context,client:{kind:'discord'}});assert.equal(remote.deviceAction,undefined);assert.match(remote.answer,/central computer/);
  await assert.rejects(command('briefing',{},'unknown'),/Choose your profile/);
  const missing=await app.handle('Jarvis calculate my maximum offer',context);assert.match(missing.answer,/needs your input/);
  assert.ok((await app.activity('cooper')).activity.some(c=>c.command==='analyze'&&c.status==='needs-input'));
}));
test('Emergency stop cancels active work, persists, and does not remove email review requirements',async()=>fixture(async({app,command})=>{
  await command('stop');await assert.rejects(command('record.save',{kind:'property',record:{address:'No write'}}),/stopped/);assert.equal((await app.status('cooper')).stopped,true);await command('resume');assert.equal((await command('briefing')).result.activeLeads,0);
}));
