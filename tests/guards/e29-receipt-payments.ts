/**
 * E29: حذف الاستلام يمسح الدفعة المرتبطة بمعرّفها فقط، لا أي دفعة ملاحظتها
 * تحتوي نفس الحروف.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{
    id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now
  }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
await app.act(async () => {
  app.ctx().addStockReceipt({
    representativeId: 'r1', representativeName: 'مندوب',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 10 }],
    paidAmount: 50, date: '2026-12-01', notes: ''
  });
});
const receipt = savedData().stockReceipts[0];
const slice = receipt.id.slice(0, 8);
// دفعة تانية مستقلة، ملاحظتها فيها نفس أول 8 حروف (مصادفة)
await app.act(async () => {
  app.ctx().addPayment({
    representativeId: 'r1', representativeName: 'مندوب', amount: 70, date: '2026-12-02',
    notes: 'دفعة قديمة — مرجع ' + slice
  });
});
assert.strictEqual(savedData().payments.length, 2);
await app.act(async () => { app.ctx().deleteStockReceipt(receipt.id); });
const payments = savedData().payments;
assert.strictEqual(payments.length, 1, 'دفعة واحدة فقط تُمسح');
assert.strictEqual(payments[0].amount, 70, 'الدفعة المستقلة تبقى');
console.log('PASS E29: حذف الاستلام يمسح دفعته فقط');
await app.unmount();
