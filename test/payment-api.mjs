import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
globalThis.localStorage={getItem:()=>JSON.stringify({state:{token:'fixture-token'}})};
let response;
globalThis.fetch=async()=>response;
const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
  compilerOptions: {module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022},
}).outputText;
const cmsModule = 'data:text/javascript;base64,' + Buffer.from(compile('../src/api/blogCms.ts')).toString('base64');
const code = compile('../src/api/api.ts')
  .replace(/import \{ emailService \} from ['"]\.\.\/services\/emailService['"];?/, 'const emailService = {};')
  .replace(/(['"])\.\/blogCms\1/, JSON.stringify(cmsModule))
  .replaceAll('import.meta.env.PROD','false');
const {api}=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
for(const bad of [null,{success:true},{success:true,is3D:false},{success:true,is3D:true,html:'x',invoiceId:'id'},{success:true,is3D:true,html:'',invoiceId:'id',receiptToken:'receipt'}]) {
  response=new Response(JSON.stringify(bad));await assert.rejects(api.payWithSipay({}));
}
response=new Response(JSON.stringify({success:true,is3D:true,html:'x',invoiceId:'id',receiptToken:'receipt'}));assert.equal((await api.payWithSipay({})).invoiceId,'id');
const recovered={success:true,is3D:false,recoveryOnly:true,invoiceId:'id',receiptToken:'receipt'};
response=new Response(JSON.stringify(recovered));assert.equal((await api.payWithSipay({})).recoveryOnly,true);
response=new Response(JSON.stringify(recovered));assert.equal((await api.resumePayment('key')).invoiceId,'id');
for(const bad of [null,{}, {...recovered,is3D:true},{...recovered,receiptToken:''},{...recovered,recoveryOnly:false}]) {
  response=new Response(JSON.stringify(bad));await assert.rejects(api.resumePayment('key'));
}
for(const bad of [null,{}, {invoice_id:'other',status:'SUCCESS',amount:100,action_type:'membership'},
  {invoice_id:'id',status:'SUCCESS',amount:'100',action_type:'membership'}, {invoice_id:'id',status:'unknown',amount:100,action_type:'membership'}]) {
  response=new Response(JSON.stringify(bad));await assert.rejects(api.getPaymentStatus('id','receipt'));
}
for(const status of ['PENDING','FAILED','SUCCESS','PAID']) {
  response=new Response(JSON.stringify({invoice_id:'id',status,amount:100,action_type:'membership'}));assert.equal((await api.getPaymentStatus('id','receipt')).status,status);
}
response=new Response('Unavailable',{status:503});await assert.rejects(api.getPaymentStatus('id','receipt'));
console.log('Real payment API: initiation/receipt and result shape/target/status/amount, HTTP errors preserved. Controlled fetch; no real payment.');

const paidPrices = {'4_MONTHS':500,'8_MONTHS':800,'12_MONTHS':1200};
const freePrices = {'4_MONTHS':0,'8_MONTHS':0,'12_MONTHS':0};
const offer = {
  id:'22fa017a-a2a1-485f-bf52-a359284088e8', group_name:'Diamond', prices:paidPrices,
  terms_version:'standard', terms_text:'Fixture terms', expires_at:'2026-12-14T16:55:20.000Z',
  accepted_at:null, activation_status:null,
};
const readOffer = changes => {
  response = new Response(JSON.stringify({mode:'offer',visitRight:null,offer:{...offer,...changes}}));
  return api.getMembershipOffer();
};
assert.deepEqual((await readOffer({})).offer, offer);
assert.equal((await readOffer({activation_status:'NEW_MEMBER'})).offer.activation_status, 'NEW_MEMBER');
for (const origin of ['admin-uzlastirma','admin-hediye','admin-dogrudan']) {
  const freeOffer = {...offer,terms_version:origin,prices:freePrices,activation_status:'NEW_MEMBER'};
  assert.deepEqual((await readOffer(freeOffer)).offer, freeOffer);
}
for (const changes of [
  {prices:freePrices},
  {prices:freePrices,activation_status:'NEW_MEMBER'},
  {prices:freePrices,terms_version:'admin-hediye'},
  {prices:freePrices,terms_version:'admin-uzlastirma',activation_status:'BLOCKED'},
  {prices:{...freePrices,'4_MONTHS':-1},terms_version:'admin-uzlastirma',activation_status:'NEW_MEMBER'},
  {prices:{...freePrices,'4_MONTHS':500},terms_version:'admin-uzlastirma',activation_status:'NEW_MEMBER'},
  {prices:{...freePrices,'12_MONTHS':'0'},terms_version:'admin-uzlastirma',activation_status:'NEW_MEMBER'},
  {prices:{'4_MONTHS':0},terms_version:'admin-uzlastirma',activation_status:'NEW_MEMBER'},
]) await assert.rejects(readOffer(changes), /Üyelik teklifi doğrulanamadı/);
console.log('Membership offer client contract PASS: activated admin records and paid checkout price validation.');
