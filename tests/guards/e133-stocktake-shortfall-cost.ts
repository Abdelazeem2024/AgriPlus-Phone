/**
 * E133: تسوية نقص الجرد بتسجّل **تكلفة النقص**، مش صفر.
 *
 * اللي كان بيحصل: تسوية الجرد بتخصم الطبقات FIFO صح (التقييم كان سليم)، لكن سطر
 * التسوية وسجل التدقيق كانوا بيتكتبوا بتكلفة صفر — فمستند جرد بيقول للمحاسب إن
 * اللي نقص مالوش قيمة. ده رقم في ورقة بيتقرأ، مش تفصيلة.
 *
 * الحارس ده بيقيس من المسار الحقيقي:
 *  - طبقة ١٠×١٠٠، تسوية تنزّل المخزون ١٠ ← ٦ ⇒ سطر التسوية تكلفته ١٠٠، وسجل
 *    التدقيق بيقول «تكلفة النقص 400».
 *  - طبقة تكلفتها غير معروفة (صفر) ⇒ السطر بيتوسم «غير معروفة» والتكلفة صفر
 *    (مش رقم متخيَّل)، وسجل التدقيق بيقول إن فيه وحدات بتكلفة غير معروفة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const mkProduct = (id: string, name: string): any => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 0, salePrice: 200, minStock: 0, currentStock: 0, category: 'insecticide',
  notes: '', createdAt: now, updatedAt: now
});
const seeded = makeData({
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [mkProduct('p1', 'صنف معروف'), mkProduct('p2', 'صنف مجهول')]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;

const app = await renderApp();
const ctx = () => app.ctx();
const product = (id: string) => savedData().products.find((p: any) => p.id === id);

// بضاعة أول المدة نفسها بتعمل الطبقات: ١٠×١٠٠ للصنف ١، و٨ بتكلفة غير معروفة للصنف ٢
let doc: any;
await app.act(async () => {
  doc = ctx().createOpeningDoc({
    date: '2026-12-11', createdBy: 'اختبار', notes: '',
    lines: [
      { id: 'l1', productId: 'p1', productName: 'صنف معروف', unit: 'عبوة', quantity: 10, unitCost: 100, costKnown: true, supplierCompany: '', representativeId: '', representativeName: '', batchNumber: '' },
      { id: 'l2', productId: 'p2', productName: 'صنف مجهول', unit: 'عبوة', quantity: 8, unitCost: null, costKnown: false, supplierCompany: '', representativeId: '', representativeName: '', batchNumber: '' }
    ]
  } as any);
});
await app.act(async () => {
  const res = ctx().approveOpeningDoc(doc.id);
  assert.ok(res.ok, 'الاعتماد نجح: ' + JSON.stringify(res.errors));
});
const approved = savedData().openingStockDocs.find((d: any) => d.id === doc.id);
assert.strictEqual(approved.status, 'approved', 'المستند اتعمد');
assert.strictEqual(product('p1').currentStock, 10, 'مخزون الصنف ١ = ١٠');
assert.strictEqual(product('p2').currentStock, 8, 'مخزون الصنف ٢ = ٨');

await app.act(async () => {
  ctx().addOpeningStocktake(doc.id, [
    { productId: 'p1', newQty: 6 },
    { productId: 'p2', newQty: 5 }
  ], { date: '2026-12-12', createdBy: 'اختبار' });
});

const after = savedData().openingStockDocs.find((d: any) => d.id === doc.id);
const adj = after.adjustments[after.adjustments.length - 1];
assert.ok(adj && adj.kind === 'stocktake', 'التسوية اتسجلت');
const row1 = adj.stocktake.find((r: any) => r.productId === 'p1');
const row2 = adj.stocktake.find((r: any) => r.productId === 'p2');
assert.strictEqual(row1.diff, -4, 'نقص الصنف ١ = ٤');
assert.strictEqual(row1.unitCost, 100, 'تكلفة النقص = ١٠٠ من الطبقة اللي اتخصمت، طلعت ' + row1.unitCost);
assert.notStrictEqual(row1.unitCost, 0, 'مش صفر (ده العيب القديم)');
assert.ok(!row1.costUnknown, 'والتكلفة معروفة');
assert.strictEqual(row2.diff, -3, 'نقص الصنف ٢ = ٣');
assert.ok(row2.costUnknown === true, 'نقص الطبقة المجهولة بيتوسم «غير معروفة»');
assert.strictEqual(row2.unitCost, 0, 'وتكلفته صفر معلن، مش رقم متخيَّل');

const audit = (savedData().auditLogs || []).filter((l: any) => l.action === 'opening_stocktake').pop();
assert.ok(audit, 'سجل التدقيق موجود');
assert.ok(String(audit.details).includes('تكلفة النقص 400'), 'وسجل التدقيق بيقول تكلفة النقص ٤٠٠: ' + audit.details);
assert.ok(String(audit.details).includes('غير معروفة'), 'وبيعلن الوحدات المجهولة: ' + audit.details);

await app.unmount();
console.log('PASS E133: تسوية النقص بتسجّل تكلفة الطبقات (٤×١٠٠ = ٤٠٠)، والمجهول بيتوسم «غير معروفة» مش صفر صامت');
