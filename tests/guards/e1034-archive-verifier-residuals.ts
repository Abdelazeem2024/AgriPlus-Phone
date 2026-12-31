import assert from 'node:assert';let n=0;const ok=(v:any,l:string)=>{n++;assert.ok(v,l)};const eq=(a:any,b:any,l:string)=>{n++;assert.strictEqual(a,b,l)};
const ar:any=await import('../../src/lib/archiveData');
const data={customers:[{id:'c1',name:'عميل',phone:'1',openingBalance:0}],invoices:[{id:'i1',number:'220101-1',customerId:'c1',date:'2022-01-01',total:1000,items:[{}]}],collections:[{id:'p1',customerId:'c1',invoiceId:'i1',amount:1000,date:'2022-01-01'}],returns:[],customerSettlements:[],stockMovements:[],settings:{}};
const plan=ar.planPaidInvoiceArchive(data,'2025-12-31');
const changed={...plan.remaining,customers:[{id:'c1',name:'اسم جديد',phone:'2',openingBalance:0}]};
const restored=ar.mergePaidInvoiceArchive(changed,plan.archive);eq(restored.data.customers[0].phone,'2','existing customer kept');eq(restored.data.invoices.length,1,'invoice restored');
// E1038/D4: المكرر برقمه بيتخطى ويتحسب بدل رفض الاسترجاع كله
const dupMerge=ar.mergePaidInvoiceArchive({...plan.remaining,invoices:[{id:'new',number:'220101-1',customerId:'c1',date:'2026-01-01',total:5,items:[]}]},plan.archive);eq(dupMerge.counts.invoices,0,'duplicate number skipped not added');eq(dupMerge.rejectedDuplicates,2,'duplicate invoice+collection counted');
let noHash=false;const a2={...plan.archive};delete a2.integrityHash;try{ar.mergePaidInvoiceArchive(plan.remaining,a2)}catch{noHash=true}ok(noHash,'integrity mandatory');
console.log(`e1034-archive-verifier-residuals: ${n} checks PASS`);process.exit(0);
