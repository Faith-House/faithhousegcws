import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRealEstate} from '../real-estate/index.mjs';
import {calculateDeal} from '../real-estate/finance.mjs';

test('Phase 6: outcome comparison uses Decimal math and never invents missing actual proceeds',async()=>{
  const r=await calculateDeal({operation:'compare',predictedNet:'12345.67',actualAssignmentReceived:'15000.11',actualWholesalerExpenses:'2500.22'});assert.equal(r.actualNet,'12499.89');assert.equal(r.difference,'154.22');
  const missing=await calculateDeal({operation:'compare',predictedNet:10000,actualAssignmentReceived:null,actualWholesalerExpenses:10});assert.equal(missing.actualNet,null);assert.equal(missing.difference,null);
});
test('Phase 6: lessons need review, retain versions, support rollback and do not alter underwriting or permissions',async()=>{
  const directory=await mkdtemp(path.join(tmpdir(),'atlas-lessons-'));
  const app=createRealEstate({directory,profiles:{get:async id=>id==='cooper'?{id}:null},modelCall:async()=>{throw Error('Use evidence template');}});
  const run=async(action,args)=>(await app.dispatch({profileId:'cooper',action,args})).result;
  try{
    const p=(await run('record.save',{kind:'property',record:{address:'Fictional learning test'}})).record;
    await run('practice.grade',{propertyId:p.id,transcript:'You: Is this a good time?\nSeller: I need flexibility.\nYou: What would help with your schedule?'});
    const outcome=(await run('record.save',{kind:'outcome',record:{propertyId:p.id,result:'Seller chose another option',actualAssignmentReceived:0,actualWholesalerExpenses:'75.25',transcript:'You: Is this a good time?\nSeller: I need flexibility.'}})).record;
    let lesson=await run('lesson.propose',{outcomeId:outcome.id});assert.equal(lesson.status,'proposed');assert.equal(lesson.comparison.actualNet,'-75.25');
    assert.equal((await app.status('cooper')).sources.filter(s=>s.kind==='lesson').length,0);
    lesson=await run('lesson.review',{lessonId:lesson.id,decision:'approve'});let state=await app.status('cooper');assert.ok(state.sources.find(s=>s.id===lesson.sourceId).active);
    const replay=await run('lesson.replay',{lessonId:lesson.id});assert.equal(replay.cases.length,1);assert.equal(replay.formulaChanges,false);assert.equal(replay.permissionChanges,false);assert.match(replay.cases[0].note,/not evidence/);
    lesson=await run('lesson.review',{lessonId:lesson.id,decision:'rollback'});state=await app.status('cooper');assert.ok(state.sources.filter(s=>s.kind==='lesson').every(s=>!s.active));assert.equal(lesson.status,'rolled-back');assert.ok(lesson.versions.length>=3);
    lesson=await run('lesson.review',{lessonId:lesson.id,decision:'revise',content:'Verify the seller’s timing before preparing terms. One outcome does not establish causation.'});assert.equal(lesson.version,2);assert.equal(lesson.status,'revised');
    assert.equal(state.capabilities.automaticEmail,false);assert.equal(state.capabilities.automaticContracts,false);
  }finally{await app.close();await rm(directory,{recursive:true,force:true});}
});
