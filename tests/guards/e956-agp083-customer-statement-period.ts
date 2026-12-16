/**
 * E956 (AGP-083): فلتر فترة لكشف حساب العميل.
 *
 * المقاس على r59d: كشف العميل مالوش أي فلتر تاريخ — الكشف بيطلع كل الحركات من
 * أول يوم، ومفيش طريقة أعمل كشف «من … إلى …» ولا أعرف المُرحَّل.
 * الحارس بيدخل من الشاشة: يحدد «من» و«إلى» ويقيس (١) ظهور سطر المُرحَّل،
 * (٢) إن الحركات اللي بره الفترة اختفت. (حساب الفترة نفسه في e957.)
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';
import { buildCustomerStatement } from '../../src/lib/statement';
console.log('E956 · AGP-083 · كشف العميل بفلتر فترة');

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
// ── ٢) الشاشة: فلتر «من» بيشيل الحركات القديمة وبيظهر المُرحَّل ──
const React = await import('react');
const { MemoryRouter, Routes, Route } = await import('react-router-dom');
const Page: any = (await import('../../src/pages/CustomerStatement')).default;
const Wrapper = () => React.createElement(MemoryRouter, { initialEntries: ['/customers/c1/statement'] },
  React.createElement(Routes, null,
    React.createElement(Route, { path: '/customers/:id/statement', element: React.createElement(Page) })));
const app = await renderApp(Wrapper);
const doc: any = (globalThis as any).document;
const Str = (v: any) => String(v || '');
const norm = (t: string) => t.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

const setNative = async (el: any, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value')!.set!;
  await app.act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new (globalThis as any).Event('input', { bubbles: true }));
    el.dispatchEvent(new (globalThis as any).Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 40));
  });
};

const fromInput = doc.querySelector('[data-testid="statement-from-date"]') as any;
assert.ok(fromInput, 'خانة «من» موجودة في كشف العميل');
const toInput = doc.querySelector('[data-testid="statement-to-date"]') as any;
assert.ok(toInput, 'خانة «إلى» موجودة في كشف العميل');

const bodyRows = () => Array.from(doc.querySelectorAll('tbody tr')) as any[];
assert.ok(bodyRows().length >= 3, `قبل الفلتر الكشف فيه كل الحركات (3)، طلع ${bodyRows().length}`);

await setNative(fromInput, '2026-12-05');
const rowsAfter = bodyRows();
const rowText = rowsAfter.map((r: any) => Str(r.textContent)).join(' || ');
assert.strictEqual(rowsAfter.length, 2, `بعد الفلتر: سطر مُرحَّل + حركة واحدة = 2، طلع ${rowsAfter.length} — ${rowText}`);
assert.ok(/مُرحَّل/.test(rowText), `سطر المُرحَّل ظاهر — ${rowText}`);
assert.ok(/600/.test(norm(rowText)), `المُرحَّل 600 — ${rowText}`);
assert.ok(!/فاتورة بيع/.test(rowText) && /تحصيل — فاتورة INV-1/.test(rowText), `فاتورة 12-01 (قبل الفترة) اختفت وسطر التحصيل يسميها (U-089) — ${rowText}`);

await app.unmount();
console.log('PASS E956: كشف العميل بياخد فترة — مُرحَّل 600 + حركة 200 = رصيد 400، والحركات اللي بره الفترة اختفت');
