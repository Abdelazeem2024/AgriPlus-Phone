/**
 * E956 (AGP-083): فلتر فترة لكشف حساب العميل.
 *
 * المقاس على r59d: كشف العميل مالوش أي فلتر تاريخ — الكشف بيطلع كل الحركات من
 * أول يوم، ومفيش طريقة أعمل كشف «من … إلى …» ولا أعرف المُرحَّل.
 * الحارس ده بيقيس حساب الفترة نفسه (مُرحَّل / حركة الفترة / الرصيد) وفي الشاشة في e956.
 */
import assert from 'node:assert';
import { setupDom, makeData } from './lib/harness';
import { buildCustomerStatement, customerPeriodStatement } from '../../src/lib/statement';
console.log('E957 · AGP-083 · حساب فترة كشف العميل');

const now = '2026-12-15T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active',
    openingBalance: 100, openingBalanceDate: '2026-11-30', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '',
    unit: 'شيكارة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'fertilizer',
    notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 5, unitPrice: 100, total: 500 }],
    subtotal: 500, discount: 0, total: 500, paid: 0, remaining: 500, notes: '', createdAt: now, updatedAt: now }],
  collections: [{ id: 'col1', customerId: 'c1', customerName: 'أحمد', invoiceId: 'inv1', amount: 200,
    date: '2026-12-10', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });

// ── ١) الحساب: من 2026-12-05 ⇒ مُرحَّل 600 (مدة 100 + فاتورة 500)، حركة 200 دائن، الرصيد 400 ──
const st = buildCustomerStatement(seeded.customers[0], seeded, 'summary');
assert.strictEqual(st.balance, 400, `الرصيد الكلي = 100 + 500 − 200 = 400، طلع ${st.balance}`);

const period = customerPeriodStatement(st, { fromDate: '2026-12-05' });
assert.strictEqual(period.opening, 600, `المُرحَّل قبل 12-05 = 600، طلع ${period.opening}`);
assert.strictEqual(period.rows.length, 1, `حركات الفترة = 1، طلع ${period.rows.length}`);
assert.strictEqual(period.balance, 400, `رصيد الفترة = 400، طلع ${period.balance}`);
const upTo = customerPeriodStatement(st, { toDate: '2026-12-05' });
assert.strictEqual(upTo.balance, 600, `كشف لحد 12-05 = 600، طلع ${upTo.balance}`);
// سطر «مدة أول المدة» بيفضل حركة (تاريخه فاضي) — زي سلوكه في الكشف الكامل
assert.strictEqual(upTo.rows.length, 2, `لحد 12-05 = مدة + فاتورة، طلع ${upTo.rows.length}`);
const all = customerPeriodStatement(st, {});
assert.strictEqual(all.balance, 400, 'بلا فلتر ⇒ نفس الرصيد الكلي');
assert.strictEqual(all.rows.length, st.rows.length, 'بلا فلتر ⇒ كل الحركات');
const both = customerPeriodStatement(st, { fromDate: '2026-12-01', toDate: '2026-12-10' });
assert.strictEqual(both.balance, 400, `من 12-01 لـ12-10 = 400، طلع ${both.balance}`);
assert.strictEqual(both.opening, 100, `المُرحَّل قبل 12-01 = المدة 100، طلع ${both.opening}`);
console.log('PASS E957: حساب فترة كشف العميل — مُرحَّل 600 + حركة 200 = 400، ولحد 12-05 = 600');
