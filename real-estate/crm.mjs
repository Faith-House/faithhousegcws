import {fail,text,PIPELINE,normalizeAddress} from './store.mjs';

const number=(v,name)=>{if(v===''||v==null)return null;const n=Number(v);if(typeof v==='boolean'||!Number.isFinite(n)||n<0||n>1e10)throw fail('Enter a valid '+name+'.');return n;};
const email=v=>{v=text(v,254);if(v&&!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v))throw fail('Enter a valid email address.');return v.toLowerCase();};
const date=v=>{if(!v)return null;if(!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?(?:\.\d{3})?Z)?$/.test(v)||!Number.isFinite(Date.parse(v)))throw fail('Use an ISO date.');return v;};
export function createCRM({store,now=Date.now}) {
  function save(owner,kind,input) {
    const {id}=input;let data,dedup=null,propertyId=input.propertyId||null;
    switch(kind) {
      case 'property': {
        const address=text(input.address,500,true);dedup=normalizeAddress(address);
        const stage=input.stage||'New Lead';if(!PIPELINE.includes(stage))throw fail('Choose a valid pipeline stage.');
        data={address,city:text(input.city,120),state:text(input.state||'TX',80),postalCode:text(input.postalCode,30),propertyType:text(input.propertyType,80),squareFeet:number(input.squareFeet,'square footage'),askingPrice:number(input.askingPrice,'asking price'),stage,source:text(input.source,2000),authorization:text(input.authorization,1000),notes:text(input.notes,12000),facts:input.facts&&typeof input.facts==='object'?input.facts:{}};propertyId=null;break;
      }
      case 'seller': data={name:text(input.name,200,true),email:email(input.email),phone:text(input.phone,60),notes:text(input.notes,12000),motivation:text(input.motivation,1500),motivationStatus:input.motivationStatus==='stated'?'stated':'unverified',permission:text(input.permission,1000),propertyId};break;
      case 'buyer': {
        const areas=Array.isArray(input.areas)?input.areas:String(input.areas||'').split(',');
        const types=Array.isArray(input.propertyTypes)?input.propertyTypes:String(input.propertyTypes||'').split(',');
        data={name:text(input.name,200,true),email:email(input.email),areas:areas.map(v=>text(v,120)).filter(Boolean).slice(0,30),propertyTypes:types.map(v=>text(v,80)).filter(Boolean).slice(0,20),minPrice:number(input.minPrice,'minimum budget'),maxPrice:number(input.maxPrice,'maximum budget'),fundsVerified:input.fundsVerified===true,fundsVerifiedAt:input.fundsVerified===true?date(input.fundsVerifiedAt):null,proofSource:text(input.proofSource,2000),notes:text(input.notes,8000),interest:input.interest&&typeof input.interest==='object'?input.interest:{}};
        if(data.fundsVerified&&(!data.proofSource||!data.fundsVerifiedAt))throw fail('Record the proof of funds source and verification date.');
        if(data.minPrice!=null&&data.maxPrice!=null&&data.minPrice>data.maxPrice)throw fail('Minimum budget exceeds maximum budget.');
        dedup=data.email||null;break;
      }
      case 'comp':
        if(!propertyId)throw fail('Select a property for this comparable sale.');
        data={propertyId,address:text(input.address,500,true),source:text(input.source,2000,true),saleDate:date(input.saleDate),salePrice:number(input.salePrice,'closed sale price'),squareFeet:number(input.squareFeet,'square footage'),adjustment:input.adjustment==null||input.adjustment===''?null:Number(input.adjustment),status:input.status==='sold'?'sold':'unverified',userVerified:input.userVerified===true,comparabilityNotes:text(input.comparabilityNotes,3000)};
        if(data.adjustment!==null&&!Number.isFinite(data.adjustment))throw fail('Enter a finite comparable adjustment.');break;
      case 'task': data={propertyId,title:text(input.title,300,true),dueAt:date(input.dueAt),completed:input.completed===true,notes:text(input.notes,4000),kind:input.kind==='follow-up'?'follow-up':'task'};break;
      case 'offer': data={propertyId,amount:number(input.amount,'offer amount'),notes:text(input.notes,6000),status:'internal-draft',commitment:false};break;
      case 'contract': data={propertyId,title:text(input.title,300,true),content:text(input.content,50000,true),source:text(input.source,2000),reviewedBy:text(input.reviewedBy,200),deadlines:Array.isArray(input.deadlines)?input.deadlines.slice(0,30).map(d=>({label:text(d.label,200,true),date:date(d.date)})):[],status:'review-only',signed:false};break;
      case 'outcome': data={propertyId,result:text(input.result,300,true),transcript:text(input.transcript,50000),actualAssignmentReceived:number(input.actualAssignmentReceived,'actual assignment received'),actualWholesalerExpenses:number(input.actualWholesalerExpenses,'actual wholesaler expenses'),analysisId:text(input.analysisId,100),notes:text(input.notes,10000)};
        if(data.analysisId){const a=store.get(owner,'analysis',data.analysisId);if(a.propertyId!==propertyId)throw fail('The analysis belongs to another property.');}break;
      case 'communication': data={propertyId,direction:input.direction==='inbound'?'inbound':'note',contactId:text(input.contactId,100),subject:text(input.subject,300),body:text(input.body,50000,true),channel:'manual-note',category:text(input.category,100),requiresAttention:input.requiresAttention===true};break;
      default:throw fail('This record type cannot be edited here.');
    }
    return store.put(owner,kind,data,{id,propertyId,dedup});
  }
  function importLeads(owner,{rows,authorization,source}) {
    text(authorization,2000,true);text(source,2000,true);
    if(!Array.isArray(rows)||rows.length>500)throw fail('Import at most 500 authorized leads at once.');
    const result={imported:[],duplicates:[],errors:[]};
    for(let i=0;i<rows.length;i++)try{result.imported.push(save(owner,'property',{...rows[i],id:undefined,source,authorization}).id);}catch(error){(error.status===409?result.duplicates:result.errors).push({row:i+1,error:error.message});}
    return result;
  }
  function match(owner,propertyId) {
    const property=store.get(owner,'property',propertyId),savedAnalysis=store.list(owner,'analysis',propertyId)[0],analysis=savedAnalysis?.result;
    const price=analysis?.scenarios?.[1]?.investorPurchasePrice??property.askingPrice;
    return store.list(owner,'buyer').map(buyer=>{
      const missing=[],mismatches=[],evidence=[];
      if(!property.city||!buyer.areas.length)missing.push('Location criteria');
      else if(!buyer.areas.some(a=>a.toLowerCase()===property.city.toLowerCase()||a.toLowerCase()===property.postalCode.toLowerCase()))mismatches.push('Outside saved buying areas');else evidence.push('Buying area matches');
      if(!property.propertyType||!buyer.propertyTypes.length)missing.push('Property type criteria');
      else if(!buyer.propertyTypes.some(t=>t.toLowerCase()===property.propertyType.toLowerCase()))mismatches.push('Property type differs');else evidence.push('Property type matches');
      if(price==null||buyer.maxPrice==null)missing.push('Price or budget');
      else if(Number(price)>buyer.maxPrice||(buyer.minPrice!=null&&Number(price)<buyer.minPrice))mismatches.push('Outside saved budget');else evidence.push('Estimated price fits budget');
      const age=buyer.fundsVerifiedAt?now()-Date.parse(buyer.fundsVerifiedAt):Infinity;
      if(!buyer.fundsVerified||age<0||age>90*86400000)missing.push('Current proof of funds (within 90 days)');
      return {buyerId:buyer.id,name:buyer.name,email:buyer.email,priceUsed:price,priceIsEstimate:!savedAnalysis?.input?.buyerPriceVerified,status:mismatches.length?'not-a-match':missing.length?'potential-match':'criteria-match',evidence,missing,mismatches,note:'A criteria match is not a commitment to purchase. Confirm funds and deal terms directly.'};
    }).sort((a,b)=>a.mismatches.length-b.mismatches.length||a.missing.length-b.missing.length);
  }
  function briefing(owner) {
    const properties=store.list(owner,'property'),tasks=store.list(owner,'task').filter(t=>!t.completed),inbound=store.list(owner,'communication').filter(c=>c.direction==='inbound'&&c.requiresAttention);
    const active=properties.filter(p=>!['Closed','Lost'].includes(p.stage));
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago'}).format(new Date(now()));
    const isOverdue=t=>/^\d{4}-\d{2}-\d{2}$/.test(t.dueAt)?t.dueAt<today:Date.parse(t.dueAt)<now();
    const overdue=tasks.filter(t=>t.dueAt&&isOverdue(t));
    const upcoming=tasks.filter(t=>t.dueAt&&!isOverdue(t)&&Date.parse(t.dueAt)<=now()+7*86400000);
    const gaps=active.map(p=>({propertyId:p.id,address:p.address,missing:[!p.source&&'Lead source',!store.list(owner,'comp',p.id).length&&'Comparable sales',!store.list(owner,'analysis',p.id).length&&'Financial analysis',!store.list(owner,'seller',p.id).length&&'Seller contact'].filter(Boolean)})).filter(p=>p.missing.length);
    return {asOf:new Date(now()).toISOString(),activeLeads:active.length,stages:Object.fromEntries(PIPELINE.map(s=>[s,properties.filter(p=>p.stage===s).length])),overdue,upcoming,attention:inbound,missingInformation:gaps,note:'Summary of saved records only. No external leads or inbox messages were fetched by this command.'};
  }
  function rank(owner) {
    return store.list(owner,'property').filter(p=>!['Closed','Lost'].includes(p.stage)).map(property=>{
      const analysis=store.list(owner,'analysis',property.id)[0]?.result;
      return {propertyId:property.id,address:property.address,stage:property.stage,source:property.source,recommendation:analysis?.recommendation||'investigate',confidence:analysis?.confidence||{score:0,meaning:'Not analyzed'},potentialNet:analysis?.expectedNetProfitBeforeTaxes??null,missing:analysis?.missing||['Analysis required']};
    }).sort((a,b)=>b.confidence.score-a.confidence.score||Number(b.potentialNet??-1e12)-Number(a.potentialNet??-1e12));
  }
  return {save,importLeads,match,briefing,rank};
}
