/**
 * E163: سجل تسوية الجرد ما يقولش رقم مضلِّل لما الطبقات أقل من الرصيد
 *       + مفتاح التحديث بيتحقن **قبل** البناء (وإلا التطبيق بيتشحن بقناة مقفولة).
 *
 * (أ) العيب اللي اتقاس: رصيد ٥ وطبقات تغطي ٢ بس، تسوية لصفر ⇒ السجل كان بيقول
 *     «تكلفة النقص ٢٠» من غير ما يقول إن ٣ وحدات تكلفتها مجهولة، وسطر التسوية
 *     مكانش بيوسّم `costUnknown`.
 * (ب) الوركفلو: خطوة حقن المفتاح كانت **بعد** `npm run build`، فـdist بيتبنى من
 *     غير المفتاح، والتطبيق بيطلع بقناة تحديث ميتة رغم إن السر متظبّط.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const product = { id: 'p1', name: 'سماد يوريا', currentStock: 5, purchasePrice: 10, salePrice: 20, unit: 'شيكارة', minStock: 0, category: '', barcode: '', createdAt: '2026-12-13' } as any;
const product2 = { id: 'p2', name: 'بذور', currentStock: 0, purchasePrice: 5, salePrice: 8, unit: 'كيس', minStock: 0, category: '', barcode: '', createdAt: '2026-12-13' } as any;
// الطبقات تغطي وحدتين بس (٢×١٠)، والرصيد ٥ ⇒ ٣ وحدات بلا تكلفة
const layers = [
  { id: 'l1', productId: 'p1', quantity: 1, unitCost: 10, date: '2026-12-01' },
  { id: 'l2', productId: 'p1', quantity: 1, unitCost: 10, date: '2026-12-02' }
] as any;
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({ products: [product, product2], inventoryLayers: layers })));
W().window.confirm = () => true;
W().window.alert = () => {};

const app = await renderApp();
const ctx: any = app.ctx();
let doc: any, res: any;
await app.act(async () => {
  doc = ctx.createOpeningDoc({ date: '2026-12-13', createdBy: 'المالك', requestId: 'd1' });
  ctx.updateOpeningDoc(doc.id, { lines: [{ id: 'l', productId: 'p2', productName: 'بذور', unit: 'كيس', quantity: 1, unitCost: 5, costKnown: true }] } as any);
  ctx.approveOpeningDoc(doc.id);
  await new Promise(r => setTimeout(r, 40));
});
await app.act(async () => {
  res = ctx.addOpeningStocktake(doc.id, [{ productId: 'p1', newQty: 0 }], { notes: 'جرد', requestId: 't1' });
  await new Promise(r => setTimeout(r, 50));
});
assert.ok(res.ok, 'التسوية نجحت: ' + JSON.stringify(res.errors));

const saved: any = savedData() || {};
const adj = (saved.openingStockDocs || []).find((d: any) => d.id === doc.id).adjustments.slice(-1)[0];
const row = (adj.stocktake || []).find((r: any) => r.productId === 'p1');
assert.strictEqual(row.diff, -5, 'النقص ٥');
assert.strictEqual(row.costUnknown, true, 'سطر التسوية موسَّم «تكلفة غير معروفة» للـ٣ وحدات اللي الطبقات ما غطتهاش');
const audit = (saved.auditLogs || []).filter((l: any) => l.action === 'opening_stocktake').pop();
const details = String(audit.details || '');
assert.ok(/تكلفة النقص 20/.test(details), 'السجل بيقول التكلفة المعروفة ٢٠ (٢×١٠): ' + details);
assert.ok(/3 وحدة بتكلفة غير معروفة/.test(details), 'وبيقول ٣ وحدات تكلفتها مجهولة: ' + details);

// ── (ب) ترتيب الوركفلو: الحقن قبل البناء، والفحص على dist والأصول ──────
const wf = fs.readFileSync('.github/workflows/build-android.yml', 'utf8');
const iInject = wf.indexOf('حقن مفتاح التحديث العام قبل البناء');
const iBuild = wf.indexOf('npm run build');
const iVerify = wf.indexOf('التأكد إن مفتاح التحديث دخل الأصول المبنية فعلاً');
assert.ok(iInject > 0 && iBuild > 0 && iVerify > 0, 'الخطوات التلاتة موجودة');
assert.ok(iInject < iBuild, 'الحقن قبل npm run build (كان بعده)');
assert.ok(iVerify > iBuild, 'وفحص الأصول المبنية بعد البناء');
assert.ok(/dist\/update-pubkey\.txt/.test(wf) && /assets\/public\/update-pubkey\.txt/.test(wf),
  'الفحص على الملف المنسوخ في dist وأصول أندرويد، مش على public/ بس');

await app.unmount();
console.log('PASS E163: نقص ٥ وطبقات غطّت ٢ ⇒ السجل «تكلفة النقص 20» + «3 وحدات بتكلفة غير معروفة» والسطر موسَّم · والوركفلو بيحقن المفتاح قبل البناء ويفحصه في dist والأصول');
