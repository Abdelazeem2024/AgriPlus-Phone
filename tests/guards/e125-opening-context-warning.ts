/**
 * E125: كشف السياق — أول استخدام / محل شغّال قبل كده / نشاط قائم — والتحذير
 * قبل الاعتماد لو فيه نشاط مسجّل.
 *
 * ليه ده أهم تحذير في الشاشة: صاحب محل شغّال بيدخل بضاعة أول المدة وهو عنده
 * استلامات مسجّلة بالفعل. لو اعتمد من غير ما يقرا التحذير، المخزون بيتضاعف
 * وقيمة المخزون بتتضاعف، وده رقم كبير بيبان في أول جرد. الحارس بيقيس إن
 * التحذير بيطلع من الاعتماد نفسه (مش من الشاشة بس) وإنه بيتغيّر مع الحالة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { openingContext } from '../../src/lib/openingStock';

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

// ── 1) أول استخدام: مفيش تحذير ──
const first = openingContext({ invoices: [], stockMovements: [], stockReceipts: [] });
assert.strictEqual(first.kind, 'first', 'مفيش نشاط = أول استخدام');
assert.strictEqual(first.warnBeforeApprove, false, 'وأول استخدام مايتحذّرش');
assert.ok(first.message.includes('أول مرة'), 'والرسالة بتقولها: ' + first.message);

// ── 2) محل شغّال قبل كده: استلامات وحركات بس، مفيش بيع ──
const working = openingContext({
  invoices: [],
  stockMovements: [{ id: 'm', type: 'in', quantity: 1, date: '2026-01-01', productId: 'p1', productName: 'x', reference: '', notes: '' }] as any,
  stockReceipts: [{ id: 's', totalValue: 10 }] as any
});
assert.strictEqual(working.kind, 'working', 'استلامات وحركات = محل شغّال');
assert.strictEqual(working.warnBeforeApprove, true, 'وبيتحذّر');
assert.ok(working.message.includes('حركة مخزون'), 'وبيقول عنده كام حركة: ' + working.message);

// ── 3) نشاط قائم: فيه بيع مسجّل ──
const existing = openingContext({
  invoices: [{ id: 'i' }, { id: 'j' }] as any,
  stockMovements: [], stockReceipts: []
});
assert.strictEqual(existing.kind, 'existing', 'فيه فواتير = نشاط قائم');
assert.strictEqual(existing.warnBeforeApprove, true, 'وبيتحذّر');
assert.ok(existing.message.includes('فاتورة بيع'), 'وبيقول كام فاتورة: ' + existing.message);

// ── 4) التحذير جزء من نتيجة الاعتماد نفسها ──
const seeded = makeData({ representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }], products: [product('p1', 'صنف 1')] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

// محل شغّال: استلام مسجّل قبل بضاعة أول المدة
await app.act(async () => {
  app.ctx().addStockReceipt({
    representativeId: 'r1', representativeName: 'مندوب', date: '2026-01-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف 1', quantity: 10, unitCost: 10 }]
  } as any);
});
let docId = '';
await app.act(async () => { docId = app.ctx().createOpeningDoc({ date: '2026-01-01' }).id; });
await app.act(async () => { app.ctx().updateOpeningDoc(docId, { lines: [line()] }); });

let warnings: string[] = [];
await app.act(async () => {
  const res = app.ctx().approveOpeningDoc(docId);
  assert.strictEqual(res.ok, true, 'الاعتماد نجح: ' + JSON.stringify(res.errors));
  warnings = res.warnings;
});
assert.ok(warnings.some(w => w.includes('حركة مخزون') && w.includes('ما تسجّلهاش تاني')),
  'الاعتماد بيرجّع تحذير السياق نفسه، مش الشاشة بس: ' + JSON.stringify(warnings));

// ── 5) وقاعدة نضيفة: نفس الدالة بتقول «أول استخدام» من غير تحذير ──
const cleanCtx = openingContext({ invoices: [], stockMovements: [], stockReceipts: [] });
assert.strictEqual(cleanCtx.warnBeforeApprove, false, 'قاعدة نضيفة مالهاش تحذير سياق');

await app.unmount();
console.log('PASS E125: الشاشة بتفرّق بين أول استخدام ومحل شغّال ونشاط قائم، والتحذير بيطلع من الاعتماد نفسه قبل ما المخزون يتضاعف');
