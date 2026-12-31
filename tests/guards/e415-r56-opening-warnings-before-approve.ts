/**
 * E415 (r56 / AGP-114 · C-16 · P-063): تحذيرات «بضاعة أول المدة» كانت بتظهر
 * **بعد** الاعتماد بس. يعني الموظف داس «اعتماد» وهو مش شايف إن المخزون هيتضاعف
 * أو إن المستند بتاريخ مستقبلي، والتحذير بيوصله بعد ما الكتابة حصلت.
 *
 * الحارس بيقيس:
 *  ١) محل نضيف: المعاينة بترجّع صفر تحذيرات (مش تحذير دائم زي ما كان).
 *  ٢) محل شغّال: المعاينة بترجّع تحذير السياق **قبل** أي كتابة، والمستند بيفضل
 *     مسودة والمخزون ما بيتحركش.
 *  ٣) التحذير اللي اتقرا قبل الدوسة هو بالحرف اللي بيرجع بعد الاعتماد (مفيش انحراف).
 *  ٤) مستند بتاريخ مستقبلي: المعاينة بتوسمه وتحذّر منه قبل الاعتماد.
 * المقاس على r51: مفيش معاينة أصلاً ⇒ أحمر.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const now = '2026-12-01T00:00:00.000Z';
const product = (id: string, name: string) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0,
  category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now
});
const line = () => ({
  id: `l-${Math.random().toString(36).slice(2, 8)}`,
  productId: 'p1', productName: 'صنف 1', unit: 'عبوة', quantity: 2,
  unitCost: 10, costKnown: true, supplierCompany: '', representativeId: '',
  representativeName: '', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي'
});

setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({ representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }], products: [product('p1', 'صنف 1')] })) } });
const app = await renderApp();

// ── ١) محل نضيف: صفر تحذيرات في المعاينة ──
let cleanId = '';
await app.act(async () => { cleanId = app.ctx().createOpeningDoc({ date: '2026-01-01', requestId: 'e415-clean' }).id; });
await app.act(async () => { app.ctx().updateOpeningDoc(cleanId, { lines: [line()] }); });
let cleanPv: any;
await app.act(async () => { cleanPv = app.ctx().previewOpeningDoc(cleanId); });
assert.ok(cleanPv, 'فيه معاينة اعتماد بترجّع التحذيرات قبل الكتابة');
assert.deepStrictEqual(cleanPv.warnings, [], 'محل نضيف: مفيش تحذير قبل الاعتماد — طلع: ' + JSON.stringify(cleanPv.warnings));
await app.act(async () => { app.ctx().cancelOpeningDoc(cleanId); });

// ── محل شغّال: استلام مسجّل بالفعل ⇒ الاعتماد هيتحذّر من مضاعفة المخزون ──
await app.act(async () => {
  app.ctx().addStockReceipt({
    representativeId: 'r1', representativeName: 'مندوب', date: '2026-01-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف 1', quantity: 10, unitCost: 10 }]
  } as any);
});
let docId = '';
await app.act(async () => { docId = app.ctx().createOpeningDoc({ date: '2026-01-01', requestId: 'e415-working' }).id; });
await app.act(async () => { app.ctx().updateOpeningDoc(docId, { lines: [line()] }); });

const stockBefore = app.ctx().data.products.find((p: any) => p.id === 'p1')!.currentStock;

// ── ٢) المعاينة قبل الاعتماد: فيها التحذير، وما بتكتبش حاجة ──
let pv: any;
await app.act(async () => { pv = app.ctx().previewOpeningDoc(docId); });
assert.strictEqual(pv.ok, true, 'مفيش أخطاء في المستند: ' + JSON.stringify(pv.errors));
assert.ok(pv.warnings.length > 0, 'المعاينة بترجّع تحذيرات قبل الدوسة: ' + JSON.stringify(pv.warnings));
assert.ok(pv.warnings.some((w: string) => w.includes('حركة مخزون')),
  'وفيها تحذير السياق (المخزون هيتضاعف): ' + JSON.stringify(pv.warnings));

const docAfterPreview = app.ctx().data.openingStockDocs.find((d: any) => d.id === docId)!;
assert.strictEqual(docAfterPreview.status, 'draft', 'المعاينة ما بتحوّلش المستند لمعتمد');
const stockAfterPreview = app.ctx().data.products.find((p: any) => p.id === 'p1')!.currentStock;
assert.strictEqual(stockAfterPreview, stockBefore, 'والمعاينة ما بتحرّكش المخزون');

// ── ٣) الاعتماد بيرجّع نفس التحذيرات بالحرف ──
let approved: any;
await app.act(async () => { approved = app.ctx().approveOpeningDoc(docId, { warningsSeen: true }); });
assert.strictEqual(approved.ok, true, 'الاعتماد نجح: ' + JSON.stringify(approved.errors));
assert.deepStrictEqual(approved.warnings, pv.warnings,
  'التحذير اللي اتقرا قبل الدوسة هو نفسه اللي بيرجع بعدها — مفيش تحذير بيظهر بعد الاعتماد بس');

// ── ٤) مستند بتاريخ مستقبلي: المعاينة بتقولها قبل الاعتماد وبتوسمه ──
const future = (() => { const d = new Date(); d.setDate(d.getDate() + 180); return d.toISOString().slice(0, 10); })(); // نسبي: الثابت 2099 كان خارج مدى القبول أصلاً ويقلب مع الوقت
await app.act(async () => {
  const id = app.ctx().createOpeningDoc({ date: future, requestId: 'e415-future' }).id;
  app.ctx().updateOpeningDoc(id, { lines: [line()] });
  const fv = app.ctx().previewOpeningDoc(id);
  assert.strictEqual(fv.isFutureDoc, true, 'المعاينة بتعرف إن المستند بتاريخ مستقبلي');
  assert.ok(fv.warnings.some((w: string) => w.includes(future) && w.includes('بعد النهارده')),
    'وبتحذّر منه قبل الاعتماد: ' + JSON.stringify(fv.warnings));
  app.ctx().cancelOpeningDoc(id);
});

await app.unmount();
console.log('PASS e415: تحذيرات أول المدة بتتعرض قبل الاعتماد، والمعاينة ما بتكتبش حاجة');
