/**
 * E164: تكلفة النقص المجهولة بتظهر في سجل التدقيق في التلات حالات.
 *
 * العيب اللي اتقاس (0768edab): صنف رصيده ٥ و**صفر طبقات**، تسوية لصفر ⇒ سطر
 * التسوية مظبوط (`costUnknown:true`) لكن سجل التدقيق ما ذكرش الـ٥ وحدات
 * المجهولة خالص، لأن التجميع كان مربوط بوجود كمية مخصومة من الطبقات.
 *
 * التلات حالات في نفس التطبيق (٣ أصناف) عشان ذاكرة `storage` ما تلوّثش القياس:
 *  ١) صفر طبقات، رصيد ٥ ⇒ «تكلفة النقص 0» + «5 وحدة بتكلفة غير معروفة».
 *  ٢) طبقتان ٢×١٠ (تغطي ٢)، رصيد ٥ ⇒ «20» + «3 وحدات مجهولة».
 *  ٣) طبقتان بسعرين ١٠ و٣٠ (تغطي ٢)، رصيد ٥ ⇒ «40» + «3 وحدات مجهولة».
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const mk = (id: string, name: string) => ({ id, name, currentStock: 5, purchasePrice: 10, salePrice: 20, unit: 'شيكارة', minStock: 0, category: '', barcode: '', createdAt: '2026-12-13' });
const products = [mk('pA', 'صنف أ'), mk('pB', 'صنف ب'), mk('pC', 'صنف ج'),
  { id: 'pZ', name: 'بذور', currentStock: 0, purchasePrice: 5, salePrice: 8, unit: 'كيس', minStock: 0, category: '', barcode: '', createdAt: '2026-12-13' }] as any;
const layers = [
  // pB: طبقتان بتكلفة ١٠ (تغطي ٢)
  { id: 'b1', productId: 'pB', quantity: 1, unitCost: 10, date: '2026-12-01' },
  { id: 'b2', productId: 'pB', quantity: 1, unitCost: 10, date: '2026-12-02' },
  // pC: طبقتان بسعرين ١٠ و٣٠ (تغطي ٢)
  { id: 'c1', productId: 'pC', quantity: 1, unitCost: 10, date: '2026-12-01' },
  { id: 'c2', productId: 'pC', quantity: 1, unitCost: 30, date: '2026-12-02' }
] as any;
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({ products, inventoryLayers: layers })));
W().window.confirm = () => true;
W().window.alert = () => {};

const app = await renderApp();
const ctx: any = app.ctx();
let doc: any;
await app.act(async () => {
  doc = ctx.createOpeningDoc({ date: '2026-12-13', createdBy: 'المالك', requestId: 'd1' });
  ctx.updateOpeningDoc(doc.id, { lines: [{ id: 'l', productId: 'pZ', productName: 'بذور', unit: 'كيس', quantity: 1, unitCost: 5, costKnown: true }] } as any);
  ctx.approveOpeningDoc(doc.id);
  await new Promise(r => setTimeout(r, 40));
});

const rows = [
  { id: 'pA', expectKnown: /تكلفة النقص 0/, expectUnknown: /5 وحدة بتكلفة غير معروفة/, label: 'صفر طبقات' },
  { id: 'pB', expectKnown: /تكلفة النقص 20/, expectUnknown: /3 وحدة بتكلفة غير معروفة/, label: '٢×١٠' },
  { id: 'pC', expectKnown: /تكلفة النقص 40/, expectUnknown: /3 وحدة بتكلفة غير معروفة/, label: '١٠ و٣٠' }
];

for (const r of rows) {
  let res: any;
  const beforeIds = new Set(((savedData() || {}).auditLogs || []).map((l: any) => l.id));
  await app.act(async () => {
    res = ctx.addOpeningStocktake(doc.id, [{ productId: r.id, newQty: 0 }], { notes: 'جرد ' + r.label, requestId: 't-' + r.id });
    await new Promise(res2 => setTimeout(res2, 50));
  });
  assert.ok(res.ok, r.label + ': التسوية نجحت ' + JSON.stringify(res.errors));
  const saved: any = savedData() || {};
  const adj = (saved.openingStockDocs || []).find((d: any) => d.id === doc.id).adjustments.slice(-1)[0];
  const row = (adj.stocktake || []).find((x: any) => x.productId === r.id);
  assert.strictEqual(row.costUnknown, true, r.label + ': سطر التسوية موسَّم غير معروف');
  // سطر التدقيق الجديد = اللي مش موجود في اللقطة اللي قبل النداء (الترتيب مش مضمون)
  const audit = (saved.auditLogs || []).find((l: any) => l.action === 'opening_stocktake' && !beforeIds.has(l.id));
  const details = String(audit.details || '');
  assert.ok(r.expectKnown.test(details), r.label + ': ' + r.expectKnown + ' — طلع: ' + details);
  assert.ok(r.expectUnknown.test(details), r.label + ': ' + r.expectUnknown + ' — طلع: ' + details);
}

await app.unmount();
console.log('PASS E164: صفر طبقات ⇒ «تكلفة النقص 0 + 5 وحدات مجهولة» · ٢×١٠ ⇒ 20+3 · ١٠ و٣٠ ⇒ 40+3 — التلاتة بنفس الصيغة');
