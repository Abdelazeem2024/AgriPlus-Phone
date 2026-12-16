/**
 * E180: إلغاء مرتجع مدفوع كاش بيسأل سؤال واحد — ومش بيمسح أثر الكاش.
 *
 * القاعدة (قرار المالك، ١٣ ديسمبر): لو `refundAmount > 0` لازم قرار صريح.
 *  • «أيوه» (رجّع الكاش) ⇒ قيد عكسي كامل: الرصيد يرجع زي ما كان قبل المرتجع.
 *  • «لأ» ⇒ المرتجع يتلغي والبضاعة ترجع، والكاش يفضل مديونية على العميل.
 *  • من غير إجابة ⇒ **رفض**، مفيش اختيار بدال المستخدم.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { buildCustomerStatement } from '../../src/lib/statement';

const now = '2026-12-13T00:00:00.000Z';
const seeded = makeData({
  customers: [
    { id: 'c1', name: 'عميل أ', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now },
    { id: 'c2', name: 'عميل ب', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }
  ],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
const balanceOf = (customerId: string) => {
  const d = savedData();
  return buildCustomerStatement(d.customers.find((c: any) => c.id === customerId), d, 'summary').balance;
};

await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 4, unitCost: 60 }] });
});

const scenario = async (customerId: string, name: string) => {
  await app.act(async () => {
    store.addInvoice({ customerId, customerName: name,
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
      subtotal: 100, discount: 0, total: 100, notes: '', date: '2026-12-02' }, 100);
  });
  const invoiceId = savedData().invoices.filter((i: any) => i.customerId === customerId).slice(-1)[0].id;
  const before = balanceOf(customerId);
  await app.act(async () => {
    store.addReturn({ invoiceId, customerId, customerName: name,
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
      total: 100, refundAmount: 100, date: '2026-12-03', notes: '' });
  });
  const ret = savedData().returns.filter((r: any) => r.customerId === customerId).slice(-1)[0];
  assert.strictEqual(Number(ret.refundAmount), 100, 'المرتجع اتسجل بكاش 100');
  assert.strictEqual(balanceOf(customerId), before, 'بعد المرتجع بكاش كامل الرصيد زي ما هو');
  return { ret, before };
};

// «لأ» — الكاش يفضل مديونية
const a = await scenario('c1', 'عميل أ');
const refused = store.cancelReturn(a.ret.id, 'إلغاء من غير قرار');
assert.strictEqual(refused, false, 'الإلغاء من غير إجابة على سؤال الكاش لازم يترفض');
assert.ok(!savedData().returns.find((r: any) => r.id === a.ret.id).cancelledAt, 'المرتجع ما اتلغاش لما الإجابة غايبة');
const noCash = store.cancelReturn(a.ret.id, 'العميل ما رجّعش الكاش', { cashReturned: false });
assert.strictEqual(noCash, true, 'الإلغاء بـ«لأ» نجح');
assert.strictEqual(balanceOf('c1'), a.before + 100, `«لأ»: الرصيد = ${a.before} + 100 = ${a.before + 100} (الكاش مديونية)، طلع ${balanceOf('c1')}`);

// «أيوه» — قيد عكسي كامل
const b = await scenario('c2', 'عميل ب');
const yesCash = store.cancelReturn(b.ret.id, 'العميل رجّع الكاش', { cashReturned: true });
assert.strictEqual(yesCash, true, 'الإلغاء بـ«أيوه» نجح');
assert.strictEqual(balanceOf('c2'), b.before, `«أيوه»: الرصيد يرجع زي ما كان قبل المرتجع (${b.before})، طلع ${balanceOf('c2')}`);

const d = savedData();
assert.strictEqual(d.products[0].currentStock, 2, `المخزون بعد الإلغاءين = 2، طلع ${d.products[0].currentStock}`);

console.log(`PASS E180: من غير إجابة ⇒ مرفوض · «لأ» ⇒ الرصيد ${a.before}+100=${a.before + 100} (كاش مديونية) · «أيوه» ⇒ الرصيد ${b.before} زي قبل المرتجع · المخزون رجع 2`);
