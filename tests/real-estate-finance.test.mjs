import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateDeal} from '../real-estate/finance.mjs';
export const deal={address:'Fictional test property',arv:{low:280000,base:300000,high:320000},repairs:{low:30000,base:40000,high:50000},holdingCosts:10000,acquisitionFixed:2000,resaleFixed:3000,acquisitionPercent:2,resalePercent:6,investorProfit:45000,assignmentFee:15000,wholesalerExpenses:2500,sellerPrice:160000};
test('Phase 2: Decimal math solves percentage acquisition costs and reconciles net income',async()=>{
  const r=await calculateDeal(deal);assert.equal(r.scenarios[1].investorPurchasePrice,'178431.37');assert.equal(r.maximumSellerOffer,'160931.37');assert.equal(r.expectedNetProfitBeforeTaxes,'15931.37');assert.equal(r.scenarios[1].netAtMaximumOfferBeforeTaxes,'15000.00');
  assert.equal(r.scenarios[0].maximumSellerOffer,'132696.08');assert.equal(r.scenarios[2].maximumSellerOffer,'189166.67');assert.equal(r.recommendation,'investigate');
  assert.match(r.confidence.meaning,/not a probability/);
});
test('Phase 2: missing inputs, invalid ranges and unsupported comps never become made-up financial facts',async()=>{
  const partial=await calculateDeal({address:'Test',arv:{low:100,base:200,high:300}});assert.equal(partial.scenarios.length,0);assert.equal(partial.maximumSellerOffer,null);assert.ok(partial.missing.includes('holdingCosts'));
  await assert.rejects(calculateDeal({...deal,arv:{low:10,base:5,high:20}}),/low <= base/);
  await assert.rejects(calculateDeal({...deal,acquisitionPercent:'NaN'}),/outside/);
  const comps=await calculateDeal({...deal,comps:[{address:'An active listing',salePrice:999999,status:'active'}]});assert.equal(comps.supportingComps.length,0);assert.equal(comps.excludedComps.length,1);
});
test('Phase 2: explicit zero costs work; large decimal values round once; unsupported seller prices stay unknown',async()=>{
  const zero={...deal,arv:{low:'100.01',base:'100.01',high:'100.01'},repairs:{low:0,base:0,high:0},holdingCosts:0,acquisitionFixed:0,resaleFixed:0,acquisitionPercent:0,resalePercent:0,investorProfit:0,assignmentFee:10,wholesalerExpenses:'0.01',sellerPrice:null};
  const r=await calculateDeal(zero);assert.equal(r.maximumSellerOffer,'90.00');assert.equal(r.expectedNetProfitBeforeTaxes,null);assert.equal(r.scenarios.length,3);
});
test('Phase 2: supported closed comps yield a transparent ARV range and nonviable purchasing capacity cannot turn into negative transaction costs',async()=>{
  const saleDate=new Date(Date.now()-86400000).toISOString().slice(0,10),comps=[280000,300000,320000].map((salePrice,i)=>({id:'test-comp-'+i,address:'Fictional comp '+i,status:'sold',userVerified:true,saleDate,source:'Fictional verified test record',salePrice,squareFeet:1500,adjustment:0,comparabilityNotes:'User comparison of size, condition and location'}));
  const r=await calculateDeal({...deal,arv:null,comps});assert.deepEqual(r.arv,{low:'280000.00',base:'300000.00',high:'320000.00'});assert.equal(r.supportingComps.length,3);
  const reject=await calculateDeal({...deal,investorProfit:900000});assert.equal(reject.scenarios[1].investorPurchasePrice,'0.00');assert.equal(reject.scenarios[1].acquisitionCosts,'2000.00');assert.equal(reject.recommendation,'reject');
});
