/**
 * E124: حالة «ملغي» حالة حقيقية بتتشاف، مش كلمة في نموذج البيانات.
 *
 * المستند الملغي بيحتفظ برقمه وسطوره للأثر، وما بيدخلش مخزون ولا قيمة ولا
 * ملخص، ومايتعتمدش بعد الإلغاء. والحارس بيقيس الانتقال نفسه: مسودة → ملغي
 * مسموح، ومعتمد → ملغي مرفوض لأن كمياته دخلت المخزون بالفعل.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { openingTotals } from '../../src/lib/openingStock';

const now = '2026-12-01T00:00:00.000Z';
const product = (id: string, name: string) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0,
  category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now
});
const line = (over: Record<string, unknown> = {}) => ({
  id: `l-${Math.random().toString(36).slice(2, 8)}`,
  productId: 'p1', productName: 'صنف 1', unit: 'عبوة', quantity: 7,
  unitCost: 11, costKnown: true, supplierCompany: '', representativeId: '',
  representativeName: '', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي',
  ...over
});

const seeded = makeData({ products: [product('p1', 'صنف 1')] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

// ── 1) مسودة → ملغي: مسموح، والرقم والسطور محفوظين ──
let draftId = '';
let draftNumber = '';
await app.act(async () => {
  const doc = app.ctx().createOpeningDoc({ date: '2026-01-01' });
  draftId = doc.id;
  draftNumber = doc.number;
});
await app.act(async () => { app.ctx().updateOpeningDoc(draftId, { lines: [line({ quantity: 7, unitCost: 11 })] }); });
let res: { ok: boolean; error?: string } = { ok: false };
await app.act(async () => { res = app.ctx().cancelOpeningDoc(draftId); });
assert.strictEqual(res.ok, true, 'إلغاء مسودة مسموح: ' + res.error);

let d = savedData();
let doc = d.openingStockDocs.find((x: any) => x.id === draftId);
assert.strictEqual(doc.status, 'cancelled', 'الحالة بقت «ملغي» فعلاً');
assert.strictEqual(doc.number, draftNumber, 'الرقم محفوظ');
assert.strictEqual(doc.lines.length, 1, 'السطور محفوظة للأثر');
assert.strictEqual(doc.lines[0].quantity, 7, 'وبكمياتها');
assert.ok(doc.cancelledAt, 'ووقت الإلغاء مسجّل');

// ما دخلش مخزون ولا حركة ولا قيمة
assert.strictEqual(d.products.find((p: any) => p.id === 'p1').currentStock, 0, 'الملغي ما دخلش مخزون');
assert.strictEqual(d.inventoryLayers.length, 0, 'ولا كوّن طبقات');
assert.strictEqual(d.stockMovements.length, 0, 'ولا حركة');

// ما بيتحسبش في أي إجمالي
const approvedOnly = d.openingStockDocs.filter((x: any) => x.status === 'approved');
assert.strictEqual(approvedOnly.length, 0, 'الملغي مش داخل في المستندات المعتمدة');
assert.strictEqual(openingTotals(doc.lines).knownValue, 77, 'الملخص بيتحسب على السطور لوحده، مش على المستندات المعتمدة');

// ملغي مايتعتمدش
let approve: { ok: boolean; errors: string[] } = { ok: true, errors: [] };
await app.act(async () => { approve = app.ctx().approveOpeningDoc(draftId); });
assert.strictEqual(approve.ok, false, 'الملغي مايتعتمدش');
assert.ok(approve.errors.some(e => e.includes('ملغي')), 'والرسالة بتقول إنه ملغي: ' + JSON.stringify(approve.errors));

// الإلغاء مرة تانية مايغلطش
let again: { ok: boolean; error?: string } = { ok: false };
await app.act(async () => { again = app.ctx().cancelOpeningDoc(draftId); });
assert.strictEqual(again.ok, true, 'إلغاء ملغي تاني آمن (idempotent)');

// الملغي ينفع يتحذف نهائياً (مفيش أثر محاسبي عليه)
let del: { ok: boolean; error?: string } = { ok: false };
await app.act(async () => { del = app.ctx().deleteOpeningDoc(draftId); });
assert.strictEqual(del.ok, true, 'الملغي ينفع يتحذف: ' + del.error);
assert.strictEqual(savedData().openingStockDocs.length, 0, 'اتشال');

// ── 2) معتمد → ملغي: مرفوض، لأن الكميات دخلت المخزون ──
let approvedId = '';
await app.act(async () => { approvedId = app.ctx().createOpeningDoc({ date: '2026-01-02' }).id; });
await app.act(async () => { app.ctx().updateOpeningDoc(approvedId, { lines: [line({ quantity: 3, unitCost: 9 })] }); });
await app.act(async () => { assert.strictEqual(app.ctx().approveOpeningDoc(approvedId).ok, true, 'اعتماد سليم'); });
res = { ok: false };
await app.act(async () => { res = app.ctx().cancelOpeningDoc(approvedId); });
assert.strictEqual(res.ok, false, 'إلغاء معتمد مرفوض');
assert.ok((res.error || '').includes('تسوية'), 'والرسالة بتوجّه للتسوية: ' + res.error);
assert.strictEqual(savedData().openingStockDocs.find((x: any) => x.id === approvedId).status, 'approved',
  'وحالته فضلت معتمد');
assert.strictEqual(savedData().products.find((p: any) => p.id === 'p1').currentStock, 3, 'والمخزون ما اتلمسش');

await app.unmount();
console.log('PASS E124: «ملغي» حالة حقيقية — المسودة تتلغي وتحتفظ برقمها وسطورها وما بتدخلش أي حساب، والمعتمد مايتلغيش');
