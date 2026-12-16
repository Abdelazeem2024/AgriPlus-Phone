/**
 * E958 (AGP-085 / P-033): زوج تعديل الاستلام لازم يقع في نفس يوم الحركة الأصلية.
 *
 * المقاس على r59d: تعديل استلام قديم (١٠ نوفمبر) كان بيسجّل «إلغاء قديم» بتاريخ
 * **النهارده** والكمية الجديدة بتاريخ الاستلام، **وبتشيل** الحركة الأصلية من
 * السجل. فمجموع حركات الاستلام = ‎-٤ والمخزون ٦، وكشف نوفمبر يطلع +١٠ من غير
 * مقابل وديسمبر −١٠ من غير مقابل: الرصيد الجاري مايجمعش على المخزون الحقيقي.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
console.log('E958 · AGP-085 · زوج حركات تعديل الاستلام في يومه');

const now = '2026-12-15T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة',
    purchasePrice: 0, salePrice: 200, minStock: 0, currentStock: 0, category: 'fertilizer',
    notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;

const app = await renderApp();
const ctx = () => app.ctx();

const RECEIPT_DATE = '2026-11-10';
await app.act(async () => {
  ctx().addStockReceipt({
    representativeId: 'rep1', representativeName: 'مندوب', date: RECEIPT_DATE, notes: '',
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 10, unitCost: 100 }]
  } as any);
});
const r1 = savedData().stockReceipts[0];
assert.ok(r1, 'الاستلام اتسجل');

await app.act(async () => {
  ctx().updateStockReceipt(r1.id, {
    representativeId: 'rep1', representativeName: 'مندوب', date: RECEIPT_DATE, notes: '',
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 6, unitCost: 100 }]
  } as any);
});
assert.strictEqual(savedData().products.find((p: any) => p.id === 'p1').currentStock, 6, 'المخزون ٦ بعد التعديل');

const mv = (savedData().stockMovements || []).filter((m: any) => m.productId === 'p1' && m.reference === r1.id);
assert.ok(mv.length >= 2, `حركات التعديل مسجلة (زوج)، العدد: ${mv.length}`);
const dates = mv.map((m: any) => String(m.date));
assert.ok(dates.every(d => d === RECEIPT_DATE),
  `كل حركات الزوج بتاريخ الاستلام (${RECEIPT_DATE})، طلعت: ${JSON.stringify(dates)}`);

const signed = (from: string, to: string) => mv
  .filter((m: any) => String(m.date) >= from && String(m.date) <= to)
  .reduce((s: number, m: any) => s + (m.type === 'in' ? Number(m.quantity) : -Number(m.quantity)), 0);
assert.strictEqual(signed('2026-11-01', '2026-11-30'), 6,
  `صافي حركة نوفمبر = ١٠ (الأصلية) − ١٠ (إلغاء) + ٦ (جديدة) = ٦ = المخزون، طلع ${signed('2026-11-01', '2026-11-30')}`);
assert.strictEqual(signed('2026-12-01', '2026-12-31'), 0,
  `مفيش حركة معلّقة في ديسمبر، طلع ${signed('2026-12-01', '2026-12-31')}`);

// الرصيد الجاري عبر الحركات = المخزون الحقيقي
const running = mv.reduce((s: number, m: any) => s + (m.type === 'in' ? Number(m.quantity) : -Number(m.quantity)), 0);
assert.strictEqual(running, 6, `مجموع الحركات = المخزون ٦، طلع ${running}`);

await app.unmount();
console.log('PASS E958: تعديل استلام قديم بيسجّل زوج في نفس يومه وبيسيب الأصل — نوفمبر ٦ وديسمبر صفر، والمجموع = المخزون');
