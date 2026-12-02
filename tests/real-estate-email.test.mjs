import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createEstateStore} from '../real-estate/store.mjs';
import {createCommunications} from '../real-estate/communications.mjs';
import {createGmail} from '../real-estate/gmail.mjs';

async function fixture(fn){const directory=await mkdtemp(path.join(tmpdir(),'atlas-mail-')),store=createEstateStore({directory});let clock=10000,stopped=false;const sent=[],gmail={status:()=>({connected:true,email:'business@example.test'}),send:async(owner,raw)=>{sent.push({owner,raw});return {id:'mock-gmail-id'};}};const mail=createCommunications({store,gmail,now:()=>clock,isStopped:()=>stopped});try{mail.identity('cooper',{businessName:'Fictional Business',postalAddress:'123 Test Lane, Testville TX 00000',addressConfirmed:true});await fn({store,mail,gmail,sent,tick:()=>clock+=11*60000,stop:()=>stopped=true});}finally{store.close();await rm(directory,{recursive:true,force:true});}}
test('Phase 4: an immutable, single-use, per-profile approval is required before any email submission',async()=>fixture(async({mail,sent})=>{
  const d=mail.draft('cooper',{to:'seller@example.test'});assert.equal(sent.length,0);
  await assert.rejects(mail.send('cooper',{draftId:d.id}),/approval/);assert.equal(sent.length,0);
  assert.throws(()=>mail.approve('cooper',{draftId:d.id,hash:d.hash,reviewed:false}),/Review/);
  const approval=mail.approve('cooper',{draftId:d.id,hash:d.hash,reviewed:true});
  await assert.rejects(mail.send('wade',{draftId:d.id,approvalId:approval.approvalId}),/not found/);
  const result=await mail.send('cooper',{draftId:d.id,approvalId:approval.approvalId});assert.equal(result.status,'accepted-by-gmail');assert.equal(sent.length,1);
  await assert.rejects(mail.send('cooper',{draftId:d.id,approvalId:approval.approvalId}),/already has a delivery/);assert.equal(sent.length,1);
  const mime=Buffer.from(sent[0].raw,'base64url').toString();assert.match(mime,/To: seller@example.test/);assert.match(mime,/Reply-To: business@example.test/);
  const duplicate=mail.draft('cooper',{to:d.to,subject:d.subject,body:d.body,intent:'follow-up'});assert.ok(duplicate.sendBlocks.some(b=>b.includes('already has a delivery')),'Changing internal purpose cannot bypass identical-message deduplication');
}));
test('Phase 4: edits, expiry, opt-outs, commitments and emergency stop block sends',async()=>fixture(async({mail,tick,stop,sent})=>{
  const d=mail.draft('cooper',{to:'seller@example.test'}),a=mail.approve('cooper',{draftId:d.id,hash:d.hash,reviewed:true});
  mail.draft('cooper',{...d,subject:'Edited subject'});await assert.rejects(mail.send('cooper',{draftId:d.id,approvalId:a.approvalId}),/approval/);
  const fresh=mail.preview('cooper',d.id),a2=mail.approve('cooper',{draftId:d.id,hash:fresh.hash,reviewed:true});tick();await assert.rejects(mail.send('cooper',{draftId:d.id,approvalId:a2.approvalId}),/approval/);
  mail.suppress('cooper',{email:'seller@example.test'});assert.ok(mail.preview('cooper',d.id).sendBlocks.some(b=>b.includes('suppression')));
  const offer=mail.draft('cooper',{to:'other@example.test',body:'We offer you $200,000 for the house.',commitment:true});assert.ok(offer.sendBlocks.some(b=>b.includes('Formal offers')));
  stop();assert.ok(mail.draft('cooper',{to:'new@example.test'}).sendBlocks.some(b=>b.includes('stop')));assert.equal(sent.length,0);
}));
test('Phase 4: ambiguous delivery is audited and never automatically retried',async()=>fixture(async({mail,gmail,sent})=>{
  gmail.send=async()=>{sent.push('attempt');throw Error('network lost after POST');};const d=mail.draft('cooper',{to:'seller@example.test'}),a=mail.approve('cooper',{draftId:d.id,hash:d.hash,reviewed:true});
  await assert.rejects(mail.send('cooper',{draftId:d.id,approvalId:a.approvalId}),/uncertain outcome/);assert.equal(mail.deliveries('cooper')[0].status,'uncertain');await assert.rejects(mail.send('cooper',{draftId:d.id,approvalId:a.approvalId}),/already has a delivery/);assert.equal(sent.length,1);
}));
test('Phase 4: Gmail setup seals secrets, validates OAuth state/account/scopes and exposes no credentials',async()=>fixture(async({store})=>{
  const sealed=[],requests=[];const seal=async(op,value)=>{if(op==='protect'){sealed.push(value);return 'encrypted:'+Buffer.from(value).toString('base64');}return Buffer.from(value.slice(10),'base64').toString();};
  const fake=async(url,options={})=>{requests.push({url,options});if(url.includes('oauth2.googleapis'))return new Response(JSON.stringify({access_token:'fake-access',refresh_token:'fake-refresh',expires_in:3600,scope:'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send'}));if(url.endsWith('/profile'))return new Response(JSON.stringify({emailAddress:'dedicated@example.test'}));throw Error('unexpected request');};
  const g=createGmail({store,seal,fetchImpl:fake});await g.configure('cooper',{clientId:'fake.apps.googleusercontent.com',clientSecret:'fake-secret',expectedEmail:'dedicated@example.test'});
  assert.match(store.settings('cooper').gmailSealed,/encrypted:/);assert.doesNotMatch(JSON.stringify(g.status('cooper')),/fake-secret|fake-access/);
  await assert.rejects(g.callback({state:'wrong',code:'fake'}),/invalid state/);
  const begin=await g.begin('cooper','http://127.0.0.1:3210/api/real-estate/gmail/callback'),url=new URL(begin.url);assert.equal(url.searchParams.get('code_challenge_method'),'S256');
  await g.callback({state:url.searchParams.get('state'),code:'fake-code'});assert.equal(g.status('cooper').connected,true);assert.ok(sealed.some(v=>v.includes('fake-refresh')));assert.equal(requests.length,2);g.close();
}));
