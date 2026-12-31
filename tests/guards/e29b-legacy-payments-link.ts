/**
 * E29: الصفوف القديمة (بلا معرّف) تتربط بالنص المطبَّع في مسار التحميل
 * المشترك (حاسوب وموبايل)، وحذف الاستلام بيمسحها حتى لو المسافات مختلفة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData } from './lib/harness';
import { normalizeData, getLastLegacyLinkReport } from '../../src/db/storage';

const now = '2026-12-12T00:00:00.000Z';
const receipt = {
  id: 'rcpt-12345678-abcd', representativeId: 'rep1', representativeName: 'مندوب',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 10, total: 10 }],
  totalValue: 10, paidAmount: 10, date: '2026-12-01', notes: '', createdAt: now
};
const pay = (id: string, notes: string, extra: any = {}) => ({
  id, representativeId: 'rep1', representativeName: 'مندوب', amount: 10,
  date: '2026-12-01', notes, createdAt: now, ...extra
});
const seeded: any = {
  customers: [], representatives: [{ id: 'rep1', name: 'مندوب', phone: '', balance: 0, notes: '', createdAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [], collections: [], returns: [],
  stockReceipts: [receipt],
  // B4: وحدة الاستلام ليها طبقتها (١) وباقي الرصيد من غيره (٤) — بلا طبقة
  // للاستلام بيتحسب مستهلكًا كاملًا وحذفه مرفوض، وده مش موضوع الحارس.
  inventoryLayers: [{ id: 'l0', productId: 'p1', quantity: 1, unitCost: 10, receiptId: receipt.id, date: '2026-12-01' }, { id: 'l1', productId: 'p1', quantity: 4, unitCost: 10, receiptId: 'other', date: '2026-01-01' }],
  payments: [
    pay('pay1', 'سداد مع فاتورة استلام rcpt-123'),
    pay('pay2', 'سداد مع فاتورة استلام rcpt-123   '),
    pay('pay3', 'سداد   مع فاتورة استلام rcpt-123'),
    pay('pay4', 'سداد نقدي'),
    pay('pay5', 'سداد مع فاتورة استلام rcpt-123', { receiptId: 'keep-me' })
  ],
  stockMovements: [], auditLogs: [], representativeReturns: [],
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '1234' },
  license: { activated: false, type: 'trial', machineId: '' }, trialStart: new Date().toISOString() // نسبي: الثابت 2026-12-12 كان بيقفل التجربة ~2027-01-11 فيفشل الحذف
};

// مسار التحميل المشترك (نفس الدالة اللي بيستخدمها الموبايل والحاسوب)
const linked = normalizeData(JSON.parse(JSON.stringify(seeded)));
const byId: Record<string, any> = {};
for (const p of linked.payments) byId[p.id] = p;
assert.strictEqual(byId.pay1.receiptId, receipt.id, 'المطابقة التامة تتربط');
assert.strictEqual(byId.pay2.receiptId, receipt.id, 'مسافة زايدة في الآخر تتربط');
assert.strictEqual(byId.pay3.receiptId, receipt.id, 'مسافتين في النص تتربط');
assert.ok(!byId.pay4.receiptId, 'السداد الحر لا يُربط');
assert.strictEqual(byId.pay5.receiptId, 'keep-me', 'الربط القائم لا يُلمس');
const report = getLastLegacyLinkReport();
assert.strictEqual(report?.paymentsLinked, 3, 'تقرير الربط يقول 3');
assert.strictEqual(report?.paymentsAmbiguous, 0);

// حذف الاستلام: الدفعات القديمة كلها بتروح، والحرة بتفضل
setupDom({ storage: { 'agri-plus-data': JSON.stringify(linked) } });
const app = await renderApp();
let deleted: any; await app.act(async () => { deleted = app.ctx().deleteStockReceipt(receipt.id, { silent: true }); });
assert.strictEqual(deleted, true, 'حذف الاستلام نفسه نجح');
const left = savedData().payments.map((p: any) => p.id).sort();
assert.deepStrictEqual(left, ['pay4', 'pay5'], 'مافيش دفعة معلّقة على استلام محذوف');
console.log('PASS E29: الربط القديم بالنص المطبَّع، والحذف بيمسح الدفعات');
await app.unmount();
