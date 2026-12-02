import {createHash,randomUUID} from 'node:crypto';
import {fail,text} from './store.mjs';

const address=value=>{value=text(value,254,true).toLowerCase();if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value)||/[\r\n]/.test(value))throw fail('Enter one valid recipient email address.');return value;};
const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function createCommunications({store,gmail,now=Date.now,isStopped=()=>false}) {
  const readDraft=(owner,id)=>{const d=store.get(owner,'communication',id);if(d.direction!=='outbound-draft')throw fail('Select an email draft.');return d;};
  const hash=(owner,draft)=>sha({to:draft.to,subject:draft.subject,body:draft.body,from:gmail.status(owner).email,propertyId:draft.propertyId,intent:draft.intent,commitment:draft.commitment});
  const fingerprint=(owner,draft)=>sha({to:draft.to,subject:draft.subject.trim(),body:draft.body.replace(/\r\n/g,'\n').trim(),from:gmail.status(owner).email});
  function identity(owner,input) {
    const businessName=text(input.businessName,200,true),postalAddress=text(input.postalAddress,700,true);
    if(input.addressConfirmed!==true)throw fail('Confirm this is your valid business postal address.');
    store.settings(owner,{businessName,postalAddress,addressConfirmed:true});return {businessName,postalAddress};
  }
  function draft(owner,input) {
    const settings=store.settings(owner),property=input.propertyId?store.get(owner,'property',input.propertyId):null;
    const contact=input.sellerId?store.get(owner,'seller',input.sellerId):input.buyerId?store.get(owner,'buyer',input.buyerId):null;
    if(contact?.propertyId&&contact.propertyId!==property?.id)throw fail('This seller belongs to another property.');
    const to=address(input.to||contact?.email),intent=['outreach','follow-up','buyer'].includes(input.intent)?input.intent:'outreach';
    let subject=text(input.subject||((intent==='follow-up'?'Following up about ':'A question about ')+(property?.address||'your property')),300,true);
    if(/[\r\n]/.test(subject))throw fail('The subject must fit on one line.');
    let body=text(input.body,30000);
    if(!body)body=`Hello${contact?.name?' '+contact.name:''},\n\n${intent==='follow-up'?'I am following up on my earlier message. ':''}I’m ${settings.businessName||'[your business name]'} and I would like to ask whether you would be open to discussing ${property?.address||'your property'}. If so, what would be a convenient next step? I can explain the proposed transaction structure and provide any required disclosures before discussing a commitment.\n\nThere is no obligation to respond.\n\n${settings.businessName||'[business name needed]'}`;
    const footer=`\n\nAdvertisement / business inquiry\n${settings.postalAddress||'[valid business postal address needed]'}\nTo stop future marketing emails, reply “unsubscribe”.`;
    if(!body.includes('To stop future marketing emails'))body+=footer;
    const commitment=input.commitment===true||/\b(?:we|i)\s+(?:hereby\s+)?(?:offer\s+(?:you\s+)?\$|agree to pay|will (?:buy|purchase)|accept (?:your|the) offer|commit to|guarantee (?:closing|payment))|\b(?:signed contract|binding offer|execute this contract)\b/i.test(body);
    const saved=store.put(owner,'communication',{propertyId:property?.id||null,direction:'outbound-draft',channel:'gmail',to,subject,body,intent,commitment,status:'draft',contactId:contact?.id||null,disclosure:'Internal draft. Nothing has been sent.'},{id:input.id,propertyId:property?.id||null});
    store.db.prepare('DELETE FROM approvals WHERE owner=? AND draft_id=? AND used_at IS NULL').run(owner,saved.id);
    return preview(owner,saved.id);
  }
  function checks(owner,draft) {
    const s=store.settings(owner),issues=[];
    if(isStopped(owner))issues.push('Emergency stop is active.');
    if(!gmail.status(owner).connected)issues.push('Dedicated Gmail is not connected.');
    if(!s.businessName||!s.postalAddress||!s.addressConfirmed)issues.push('Save and confirm your business name and valid physical postal address.');
    if(!s.postalAddress||!draft.body.includes(s.postalAddress))issues.push('The draft must contain your current valid postal address.');
    if(!/advertisement|advertising/i.test(draft.body))issues.push('Identify the commercial message as advertising.');
    if(!/reply.*unsubscribe/i.test(draft.body))issues.push('Include the reply-to-unsubscribe instruction.');
    if(store.db.prepare('SELECT email FROM suppression WHERE owner=? AND email=?').get(owner,draft.to))issues.push('This recipient is on your suppression list.');
    if(draft.commitment)issues.push('Formal offers, financial commitments and contracts remain internal drafts in this MVP.');
    if(/\[(?:your |valid |business )/.test(draft.body))issues.push('Replace the draft placeholders.');
    if(store.db.prepare('SELECT id FROM deliveries WHERE owner=? AND fingerprint=?').get(owner,fingerprint(owner,draft)))issues.push('This exact message already has a delivery attempt. Check its recorded outcome before any follow-up.');
    const today=now()-86400000;
    if(Number(store.db.prepare('SELECT COUNT(*) AS n FROM deliveries WHERE owner=? AND created_at>?').get(owner,today).n)>=10)issues.push('The MVP limit of ten reviewed messages per 24 hours has been reached.');
    return issues;
  }
  function preview(owner,id) {const draft=readDraft(owner,id);return {...draft,hash:hash(owner,draft),sendBlocks:checks(owner,draft)};}
  function approve(owner,{draftId,hash:reviewedHash,reviewed}) {
    if(reviewed!==true)throw fail('Review the exact recipient, subject and body before approving.',403);
    const draft=readDraft(owner,draftId),current=hash(owner,draft);
    if(reviewedHash!==current)throw fail('This draft or sending account changed. Review it again.',409);
    const blocks=checks(owner,draft);if(blocks.length)throw fail(blocks.join(' '),409);
    const id=randomUUID(),expiresAt=now()+10*60000;
    store.db.prepare('INSERT INTO approvals(id,owner,draft_id,hash,expires_at) VALUES(?,?,?,?,?)').run(id,owner,draftId,current,expiresAt);
    store.history(owner,draft.propertyId,'email.approved',draftId,{hash:current,to:draft.to,expiresAt});
    return {approvalId:id,draftId,hash:current,expiresAt,status:'approved-not-sent'};
  }
  async function send(owner,{draftId,approvalId},{signal}={}) {
    signal?.throwIfAborted();const draft=readDraft(owner,draftId),current=hash(owner,draft),blocks=checks(owner,draft);
    if(blocks.length)throw fail(blocks.join(' '),409);
    const deliveryId=randomUUID();
    store.transaction(()=>{
      const approval=store.db.prepare('SELECT * FROM approvals WHERE id=? AND owner=? AND draft_id=?').get(approvalId||'',owner,draftId);
      if(!approval||approval.used_at||approval.expires_at<now()||approval.hash!==current)throw fail('A current, unused approval for this exact email is required.',403);
      store.db.prepare('UPDATE approvals SET used_at=? WHERE id=?').run(now(),approval.id);
      store.db.prepare('INSERT INTO deliveries(id,owner,draft_id,fingerprint,status,created_at) VALUES(?,?,?,?,?,?)').run(deliveryId,owner,draftId,fingerprint(owner,draft),'submitting',now());
      store.history(owner,draft.propertyId,'email.submitting',draftId,{deliveryId,to:draft.to,hash:current});
    });
    const from=address(gmail.status(owner).email),encodedSubject='=?UTF-8?B?'+Buffer.from(draft.subject).toString('base64')+'?=';
    const body=Buffer.from(draft.body).toString('base64').match(/.{1,76}/g).join('\r\n');
    const raw=Buffer.from(`From: ${from}\r\nTo: ${draft.to}\r\nReply-To: ${from}\r\nSubject: ${encodedSubject}\r\nMessage-ID: <atlas-${deliveryId}@localhost>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${body}`).toString('base64url');
    try {
      if(isStopped(owner))throw fail('Emergency stop became active before submission.',409);
      signal?.throwIfAborted();const result=await gmail.send(owner,raw,{signal});
      if(!result.id)throw fail('Gmail did not return a delivery ID. Check Sent mail before trying anything else.',502);
      store.db.prepare("UPDATE deliveries SET status='accepted',provider_id=? WHERE id=?").run(result.id,deliveryId);
      store.put(owner,'communication',{...draft,status:'accepted-by-gmail',gmailId:result.id,deliveryId},{id:draft.id,propertyId:draft.propertyId});
      store.history(owner,draft.propertyId,'email.accepted',draft.id,{deliveryId,gmailId:result.id});
      return {deliveryId,gmailId:result.id,status:'accepted-by-gmail',summary:'Gmail accepted the message. Recipient delivery and reading are not confirmed.'};
    }catch(error){
      store.db.prepare("UPDATE deliveries SET status='uncertain' WHERE id=?").run(deliveryId);
      store.history(owner,draft.propertyId,'email.uncertain',draft.id,{deliveryId,error:'Submission did not complete with a confirmed provider response.'});
      throw fail('This delivery attempt has an uncertain outcome. Check Gmail Sent mail. Atlas will not automatically retry this message.',502);
    }
  }
  function suppress(owner,{email,reason}) {email=address(email);store.db.prepare('INSERT INTO suppression(owner,email,reason,created_at) VALUES(?,?,?,?) ON CONFLICT(owner,email) DO UPDATE SET reason=excluded.reason').run(owner,email,text(reason||'Manual opt-out',1000),now());store.history(owner,null,'email.suppressed',null,{email});return {email,suppressed:true};}
  return {identity,draft,preview,approve,send,suppress,suppression:owner=>store.db.prepare('SELECT email,reason,created_at AS createdAt FROM suppression WHERE owner=? ORDER BY created_at DESC').all(owner),deliveries:owner=>store.db.prepare('SELECT id,draft_id AS draftId,status,provider_id AS providerId,created_at AS createdAt FROM deliveries WHERE owner=? ORDER BY created_at DESC LIMIT 100').all(owner)};
}
