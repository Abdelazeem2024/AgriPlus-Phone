/**
 * E277 (R37 / A-09 البابين الناقصين): الفلوس بخانتين عشريتين في **دفعة المندوب**
 * و**تكلفة بضاعة أول المدة** (كانت ٥٠٫٠٠٥ و٦٠٫٠٠٥ بتتقبل).
 * وكمان: حراسة حذف الفاتورة بتقرا `dataRef.current` مش لقطة رندر قديمة —
 * تحصيل اتسجل في نفس الدورة كان بيتخطى، فاتحذفت الفاتورة وتحصيلها فضل معلّق.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }],
    subtotal: 200, discount: 0, total: 200, paid: 0, remaining: 200, paymentMethod: 'cash', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const store = app.ctx() as any;

// ١) دفعة مندوب ٥٠٫٠٠٥ ⇒ مرفوضة
let r: any;
await app.act(async () => {
  r = store.addPayment({ representativeId: 'rep1', representativeName: 'مندوب', amount: 50.005, date: '2026-12-02', notes: '' } as any);
});
assert.strictEqual(r, false, 'دفعة ٥٠٫٠٠٥ مرفوضة');
assert.strictEqual((savedData().payments || []).length, 0, 'ومااتسجلتش');
assert.ok(alerts.some(a => /بخانتين/.test(a)), `ورسالته بتقول السبب — ${alerts.join(' | ').slice(0, 100)}`);

// ٢) دفعة سليمة ٥٠٫٠٥ ⇒ مقبولة
await app.act(async () => {
  r = store.addPayment({ representativeId: 'rep1', representativeName: 'مندوب', amount: 50.05, date: '2026-12-02', notes: '' } as any);
});
assert.strictEqual(r, true, 'دفعة ٥٠٫٠٥ مقبولة');

// ٣) تكلفة بضاعة أول المدة ٦٠٫٠٠٥ ⇒ مرفوضة في التحقق
{
  const { validateOpeningLine } = await import('../../src/lib/openingStock');
  const errs = validateOpeningLine({ productId: 'p1', productName: 'صنف', quantity: 1, unitCost: 60.005, costKnown: true } as any, 0, savedData().products);
  assert.ok(errs.some(e => /بخانتين/.test(e)), `تكلفة أول المدة ٦٠٫٠٠٥ مرفوضة — الأخطاء: ${errs.join(' | ')}`);
  const ok = validateOpeningLine({ productId: 'p1', productName: 'صنف', quantity: 1, unitCost: 60.05, costKnown: true } as any, 0, savedData().products);
  assert.deepStrictEqual(ok, [], `و٦٠٫٠٥ مقبولة — الأخطاء: ${ok.join(' | ')}`);
}

// ٤) حراسة الحذف بتقرا الحالة الحية: تحصيل اتسجل دلوقتي يمنع الحذف
await app.act(async () => {
  store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 100, date: '2026-12-03', notes: '', invoiceId: 'inv1' } as any);
});
let del: any;
await app.act(async () => { del = store.deleteInvoice('inv1'); });
assert.strictEqual(del, false, 'حذف فاتورة عليها تحصيل مسجَّل في نفس الدورة مرفوض');
assert.strictEqual((savedData().invoices || []).length, 1, 'والفاتورة باقية');
assert.strictEqual((savedData().collections || []).length, 1, 'والتحصيل ما بقاش معلّق على فاتورة محذوفة');
await app.unmount();
console.log('PASS E277: دفعة ٥٠٫٠٠٥ وتكلفة أول مدة ٦٠٫٠٠٥ مرفوضتين، والحراسة بتقرا الحالة الحية (التحصيل بيمنع الحذف)');
