/**
 * E269 (R36): بوابتين على الفلوس والمسح.
 *  أ) A-09 معمَّمة: كل حقل فلوس بخانتين عشريتين — خصم · إجمالي فاتورة · مبلغ مسترد
 *     في المرتجع · تكلفة استلام (كانت على سعر السطر بس، فخصم ٠٫٠٠٥ عدّى والفاتورة
 *     اتخزنت بـ١٩٩٫٩٩٥).
 *  ب) D-04: «حذف جميع البيانات» بيفضّي **كل** أقسام الـstate — الحارس بيلف على
 *     مفاتيح الـstate نفسه، مش قايمة ثابتة، فمستند أول مدة مايفضلش يتيم.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '9977' }
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const alerts: string[] = [];
let confirmAnswer = true;
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = () => confirmAnswer;
const app = await renderApp();
const store = app.ctx() as any;

const invoice = (extra: any = {}) => ({
  customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
  subtotal: 200, discount: 0, total: 200, ...extra
});

// ── أ) خصم ٠٫٠٠٥ ⇒ مرفوض ──
let r: any;
await app.act(async () => { r = store.addInvoice(invoice({ discount: 0.005, total: 199.995 }) as any); });
assert.strictEqual(r, false, 'خصم ٠٫٠٠٥ مرفوض');
assert.ok(alerts.some(a => /الخصم بخانتين/.test(a)), `ورسالته بتقول السبب — ${alerts.join(' | ')}`);
assert.strictEqual((savedData().invoices || []).length, 0, 'ومااتسجلتش فاتورة');

// ── ب) خصم ٠٫٠٠٥ في التعديل ⇒ مرفوض ──
await app.act(async () => { r = store.addInvoice(invoice() as any); });
assert.strictEqual(r, true, 'فاتورة عادية اتسجلت');
const invId = savedData().invoices[0].id;
await app.act(async () => { r = store.updateInvoice(invId, { discount: 0.005 } as any); });
assert.strictEqual(r, false, 'تعديل الخصم بـ٠٫٠٠٥ مرفوض');
assert.strictEqual(Number(savedData().invoices[0].discount), 0, 'والخصم مااتغيّرش');

// ── ج) مبلغ مسترد بثلاث خانات في المرتجع ⇒ مرفوض ──
await app.act(async () => {
  r = store.addReturn({ customerId: 'c1', customerName: 'عميل', invoiceId: invId, date: '2026-12-02',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    total: 100, refundAmount: 0.005, notes: '' } as any);
});
assert.strictEqual(r, false, 'المبلغ المسترد ٠٫٠٠٥ مرفوض');

// ── د) تكلفة استلام بثلاث خانات ⇒ مرفوض ──
await app.act(async () => {
  r = store.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-03', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60.005 }], paidAmount: 0 } as any);
});
assert.strictEqual(r, false, 'تكلفة الاستلام ٦٠٫٠٠٥ مرفوضة');

// ── هـ) D-04: المسح بيفضّي كل مفتاح في الـstate ──
{
  // نضيف مستند أول مدة عشان نتأكد إنه بيتفضّى
  const before: any = savedData();
  before.openingStockDocs = [{ id: 'doc1', date: '2026-12-01', lines: [{ productId: 'p1', quantity: 1, unitCost: 10 }], adjustments: [], approvedValue: 10, approved: true }];
  await app.act(async () => { store.importData?.(before); });
  const stateKeys = Object.keys(app.ctx().data || {});
  assert.ok(stateKeys.includes('openingStockDocs'), 'الـstate فيه openingStockDocs');
  let ok: any;
  await app.act(async () => { ok = await app.ctx().clearAllData('9977', 'حذف'); });
  assert.strictEqual(ok, true, 'المسح اتنفذ');
  const after: any = savedData();
  const leftovers = stateKeys.filter(k => {
    const v = after[k];
    if (Array.isArray(v)) return v.length > 0;
    return false;
  });
  assert.deepStrictEqual(leftovers, [], `أقسام فضلت بعد المسح: ${leftovers.join('، ')}`);
  assert.ok(!(after.openingStockDocs || []).length, 'ومستندات أول المدة اتمسحت');
}
await app.unmount();
console.log('PASS E269: الخصم/المسترد/تكلفة الاستلام بخانتين عشريتين، والمسح بيفضّي كل مفاتيح الـstate (مفيش مستند يتيم)');
