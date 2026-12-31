import assert from 'node:assert';
let n=0;const ok=(v:any,l:string)=>{n++;assert.ok(v,l)};const eq=(a:any,b:any,l:string)=>{n++;assert.strictEqual(a,b,`${l}: ${a}!==${b}`)};
const ar:any=await import('../../src/lib/archiveData');
const st:any=await import('../../src/lib/statement');
const data={customers:[{id:'c1',name:'مستمر',openingBalance:0},{id:'c2',name:'قديم',openingBalance:0}],
invoices:[
{id:'old-paid',customerId:'c1',date:'2022-01-01',total:1000,items:[]},
{id:'old-later',customerId:'c1',date:'2022-02-01',total:500,items:[]},
{id:'old-unpaid',customerId:'c1',date:'2022-03-01',total:700,items:[]},
{id:'old-over',customerId:'c2',date:'2022-01-01',total:100,items:[]},
{id:'recent',customerId:'c1',date:'2025-01-01',total:300,items:[]}],
collections:[
{id:'p1',customerId:'c1',invoiceId:'old-paid',amount:1000,date:'2022-01-01'},
{id:'p2',customerId:'c1',invoiceId:'old-later',amount:500,date:'2024-06-01'},
{id:'p3',customerId:'c2',invoiceId:'old-over',amount:150,date:'2022-01-02'}],
returns:[],customerSettlements:[],settings:{}};
const plan=ar.planPaidInvoiceArchive(data,'2025-12-31');
eq(plan.invoiceIds.sort().join(','),'old-later,old-paid','only fully paid >3y');
eq(plan.remaining.customers.length,2,'customer data never deleted');
eq(st.customerBalance('c1',data),1000,'before balance');eq(st.customerBalance('c1',plan.remaining),1000,'after balance');
eq(st.customerBalance('c2',plan.remaining),-50,'overpaid credit preserved');
const restored=ar.mergePaidInvoiceArchive(plan.remaining,JSON.parse(JSON.stringify(plan.archive)));
eq(restored.counts.invoices,2,'archive restore merge');eq(restored.data.invoices.length,5,'all invoices back');
eq(st.customerBalance('c1',restored.data),1000,'restored balance');
const again=ar.mergePaidInvoiceArchive(restored.data,plan.archive);eq(again.totalAdded,0,'restore twice no duplicates');
let conflict=false;try{ar.mergePaidInvoiceArchive(restored.data,{...plan.archive,invoices:[{...plan.archive.invoices[0],total:999}]})}catch{conflict=true}ok(conflict,'conflict rejected');
console.log(`e1033-owner-decisions-7: ${n} checks PASS`);process.exit(0);
// verifier residuals are covered by e1034
