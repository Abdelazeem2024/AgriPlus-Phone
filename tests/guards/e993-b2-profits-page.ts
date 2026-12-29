/**
 * B2 (M-016): صفحة الأرباح مرسومة — ٦٠ فاتورة معروفة ١٠٠ + واحدة مجهولة
 * ٢٠٠ ⇒ إجمالي المبيعات ٦٢٠٠ ظاهر في التذييل رغم المجهول، التكلفة/الربح
 * موسومين «المعروف»، ترقيم ٥٠ + تحميل المزيد، وفلتر مقلوب برسالة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';
import Profits from '../../src/pages/Profits';
const W = () => (globalThis as any);
const latin = (s: string) => s
  .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  .replace(/[٬,]/g, '').replace(/٫/g, '.');
const now = '2026-01-01T00:00:00.000Z';
// ── M-016 صفحة الأرباح مرسومة: ٦١ فاتورة واحدة مجهولة ──
const invoices = Array.from({ length: 60 }, (_, i) => ({
  id: 'inv' + i, number: 'INV-' + i, customerId: 'c1', customerName: 'أحمد',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
  subtotal: 100, discount: 0, total: 100, paid: 0, notes: '', date: '2026-01-02', createdAt: now, updatedAt: now
}));
invoices.push({
  id: 'inv-unknown', number: 'INV-U', customerId: 'c1', customerName: 'أحمد',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200, costAtSale: 0, costUnknownQty: 2 } as any],
  subtotal: 200, discount: 0, total: 200, paid: 0, notes: '', date: '2026-01-03', createdAt: now, updatedAt: now
} as any);
setupDom({});
W().window.alert = () => {};
W().window.confirm = () => true;
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({
  customers: [{ id: 'c1', name: 'أحمد', phone: '0100', openingBalance: 0, status: 'active', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', createdAt: now, updatedAt: now }],
  invoices,
  settings: { name: 'محل', phone: '', address: '', currency: 'ج.م', profitPassword: '9977', profitRecoveryHash: 'pbkdf2$seed' },
  savedAt: new Date().toISOString(), revision: 5, writeToken: 'seed'
})));
let app = await renderApp(Profits);
const doc = W().document;
const setter = Object.getOwnPropertyDescriptor(W().window.HTMLInputElement.prototype, 'value')!.set!;
const setInput = async (input: any, value: string) => {
  await app.act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new (W().window.Event)('input', { bubbles: true }));
    input.dispatchEvent(new (W().window.Event)('change', { bubbles: true }));
  });
};
const pass = doc.querySelector('input[type="password"]');
assert.ok(pass, 'الأرباح مقفولة الأول');
await setInput(pass, '9977');
await app.act(async () => {
  pass.closest('form').dispatchEvent(new (W().window.Event)('submit', { bubbles: true, cancelable: true }));
});
for (let i = 0; i < 40 && !doc.querySelector('tfoot'); i++) {
  await app.act(async () => { await new Promise(r => setTimeout(r, 25)); });
}
const footerText = latin(doc.querySelector('tfoot')?.textContent || '');
assert.ok(/6200/.test(footerText), 'إجمالي مبيعات ٦٠×١٠٠+٢٠٠=٦٢٠٠ ظاهر رغم المجهول: ' + footerText);
assert.ok(/المعروف/.test(footerText), 'والتكلفة/الربح موسومين بالمعروف: ' + footerText);
assert.ok(/تحميل المزيد/.test(doc.body.textContent || ''), 'زر تحميل المزيد للترقيم');
assert.ok((doc.querySelectorAll('tbody tr').length) <= 50, 'المعروض ٥٠ بس');
const dateInputs = [...doc.querySelectorAll('input[type="date"]')];
assert.ok(dateInputs.length >= 2, 'فلتر تاريخين');
await setInput(dateInputs[0], '2026-02-01');
await setInput(dateInputs[1], '2026-01-01');
assert.ok(doc.querySelector('[data-testid="profits-inverted-filter"]'),
  'فلتر مقلوب له رسالة صريحة');
await app.unmount();


console.log('PASS E993: أرباح ٦٢٠٠ مع مجهول، معروف موسوم، ترقيم ٥٠، فلتر مقلوب برسالة');
