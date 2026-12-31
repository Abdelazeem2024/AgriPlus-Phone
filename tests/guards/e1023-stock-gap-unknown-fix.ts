/** E1023: فجوة طبقات/تصحيح مجهول — أرقام PDF 1.7.55 بنود 2/3/9/10 */
import assert from 'node:assert';
const rb: any = await import('../../src/lib/importStockRebuild');
const uc: any = await import('../../src/lib/unknownCostFix');
const st: any = await import('../../src/db/storage');
let n=0; const ok=(v:any,l:string)=>{n++;assert.ok(v,l)};
const prod=(stock:number)=>({id:'p1',name:'كالسيوم',currentStock:stock,purchasePrice:60,salePrice:100,minStock:0});
// 2 موثقة
let d:any={products:[prod(10)],inventoryLayers:[],stockReceipts:[{id:'r1',date:'2026-01-01',items:[{productId:'p1',quantity:10,unitCost:60}]}],invoices:[],returns:[],representativeReturns:[],openingStockDocs:[],stockMovements:[]};
let out=rb.reconcileStockLayers(d);
ok(out.inventoryLayers.length===1 && out.inventoryLayers[0].quantity===10 && out.inventoryLayers[0].unitCost===60,'documented gap built 10@60=600');
// 2 بلا مستندات
out=rb.reconcileStockLayers({products:[prod(10)],inventoryLayers:[],stockReceipts:[],invoices:[],returns:[],representativeReturns:[],openingStockDocs:[],stockMovements:[]});
ok(out.inventoryLayers[0].quantity===10 && out.inventoryLayers[0].costUnknown===true,'undocumented explicit unknown 10');
ok(uc.listUnknownCostIssues(out).some((i:any)=>i.kind==='layer'&&i.unknownQty===10),'gap correctable');
ok(JSON.stringify(rb.reconcileStockLayers(out))===JSON.stringify(out),'idempotent');
// 3 جزئي + تحذير بالأرقام
d={products:[prod(10)],inventoryLayers:[{id:'l1',productId:'p1',quantity:4,unitCost:60,receiptId:'r1',date:'2026-01-01'}],stockReceipts:[],invoices:[],returns:[],representativeReturns:[],openingStockDocs:[],stockMovements:[]};
out=rb.reconcileStockLayers(d);
ok(out.inventoryLayers.reduce((s:any,l:any)=>s+l.quantity,0)===10,'4 known + 6 unknown =10');
const warn=st.importDataWarnings({products:[prod(0)],inventoryLayers:[{id:'l1',productId:'p1',quantity:10,unitCost:60}]}).join(' ');
ok(warn.includes('رصيد 0')&&warn.includes('طبقات 10')&&warn.includes('فرق 10 وحدة')&&warn.includes('600'),'surplus warning units/value');
// 9 بعد حذف بيع: طبقة مرتجعة 4 + فجوة 6
out=rb.reconcileStockLayers({products:[prod(10)],inventoryLayers:[{id:'ret',productId:'p1',quantity:4,unitCost:0,costUnknown:true,receiptId:'ret-i1',date:''}],stockReceipts:[],invoices:[],returns:[],representativeReturns:[],openingStockDocs:[],stockMovements:[]});
ok(out.inventoryLayers.reduce((s:any,l:any)=>s+l.quantity,0)===10,'delete gap healed 4+6');
// 10 أول مدة
d={products:[prod(6)],inventoryLayers:[{id:'l1',productId:'p1',quantity:6,unitCost:0,costUnknown:true,receiptId:'o1',originReceiptId:'o1',sourceLineIndex:0,date:'2026-01-01'}],
openingStockDocs:[{id:'o1',status:'approved',date:'2026-01-01',approvedValue:0,lines:[{productId:'p1',quantity:10,unitCost:null,costKnown:false,layerId:'l1'}]}],
invoices:[{id:'i1',date:'2026-01-02',items:[{productId:'p1',quantity:4,unitPrice:100,total:400,costSlices:[{quantity:4,unitCost:0,costUnknown:true,receiptId:'o1',sourceLineIndex:0}]}]}],
stockReceipts:[],returns:[],representativeReturns:[]};
let issues=uc.listUnknownCostIssues(d);
ok(issues.length===1&&issues[0].kind==='opening'&&issues[0].unknownQty===10,'opening original 10, deduped');
let res=uc.applyUnknownCostCorrection(d,'opening:o1:0',{unitCost:60,sourceNote:'فاتورة مورد'});
ok(res.ok&&res.audit.amount===600&&res.data.openingStockDocs[0].approvedValue===600,'opening audit/approved 600');
ok(res.data.inventoryLayers[0].quantity===6&&res.data.inventoryLayers[0].unitCost===60,'layer 6@60');
ok(res.data.invoices[0].items[0].costSlices[0].unitCost===60,'slice 4@60');
// 10 سطران
d={products:[prod(15)],inventoryLayers:[
{id:'l1',productId:'p1',quantity:10,unitCost:0,costUnknown:true,receiptId:'r1',originReceiptId:'r1',sourceLineIndex:0,date:''},
{id:'l2',productId:'p1',quantity:5,unitCost:0,costUnknown:true,receiptId:'r1',originReceiptId:'r1',sourceLineIndex:1,date:''}],
stockReceipts:[{id:'r1',date:'2026-01-01',totalValue:0,items:[{productId:'p1',quantity:10,unitCost:null},{productId:'p1',quantity:5,unitCost:null}]}],
invoices:[],returns:[],representativeReturns:[],openingStockDocs:[]};
res=uc.applyUnknownCostCorrection(d,'receipt:r1:0',{unitCost:60,sourceNote:'فاتورة مورد'});
ok(res.ok&&res.data.stockReceipts[0].totalValue===600,'first line total 600');
ok(res.data.inventoryLayers[0].unitCost===60&&res.data.inventoryLayers[1].costUnknown===true,'second layer untouched unknown');
res=uc.applyUnknownCostCorrection(res.data,'receipt:r1:1',{unitCost:70,sourceNote:'فاتورة مورد'});
ok(res.ok&&res.data.stockReceipts[0].totalValue===950,'second 950');
ok(res.data.inventoryLayers.reduce((s:any,l:any)=>s+l.quantity*l.unitCost,0)===950,'layers 950');
// جزئي طبقة مصدر مرفوض
res=uc.applyUnknownCostCorrection(d,'layer:l1',{unitCost:60,quantity:3,sourceNote:'فاتورة مورد'});
ok(!res.ok&&res.message.includes('لن يتمدد'),'partial layer rejected named');
console.log(`e1023-stock-gap-unknown-fix: ${n} checks PASS`);
// جزئي موثّق: طبقة 4 من استلام 10@60 ⇒ اعتماد الموثّق 10@60 لا مجهول 6
out=rb.reconcileStockLayers({products:[prod(10)],inventoryLayers:[{id:'l1',productId:'p1',quantity:4,unitCost:60,receiptId:'r1',originReceiptId:'r1',sourceLineIndex:0,date:'2026-01-01'}],stockReceipts:[{id:'r1',date:'2026-01-01',items:[{productId:'p1',quantity:10,unitCost:60}]}],invoices:[],returns:[],representativeReturns:[],openingStockDocs:[],stockMovements:[]});
ok(out.inventoryLayers.reduce((s:any,l:any)=>s+l.quantity*(l.unitCost||0),0)===600 && !out.inventoryLayers.some((l:any)=>l.costUnknown),'partial documented rebuilt 600');
// غامض قديم: بند الطبقة يفضل ظاهرًا كطريق تصحيح
d={products:[prod(15)],inventoryLayers:[{id:'l1',productId:'p1',quantity:10,unitCost:0,costUnknown:true,receiptId:'r1',date:''},{id:'l2',productId:'p1',quantity:5,unitCost:0,costUnknown:true,receiptId:'r1',date:''}],stockReceipts:[{id:'r1',date:'2026-01-01',totalValue:0,items:[{productId:'p1',quantity:10,unitCost:null},{productId:'p1',quantity:5,unitCost:null}]}],invoices:[],returns:[],representativeReturns:[],openingStockDocs:[]};
ok(uc.listUnknownCostIssues(d).some((i:any)=>i.kind==='layer'),'ambiguous legacy layer issue visible');
res=uc.applyUnknownCostCorrection(d,'layer:l1',{unitCost:60,sourceNote:'فاتورة مورد'});
ok(res.ok&&res.data.inventoryLayers[0].unitCost===60,'ambiguous layer correctable directly');
console.log('e1023 residuals: 3 checks PASS');
