/**
 * E407 (r52 / AGP-190): شاشة المرتجع بتدمج بنفس الصنف وتاخد سعر أول سطر.
 * المقاس على r51: فاتورة بسطرين لنفس الصنف 5@100 و3@90 ⇒ الشاشة أضافت سطر
 * واحد «× 1 — 100.00» وسقفها ٥ بدل ٨.
 * الحارس بيدخل من الشاشة: يفتح «تسجيل مرتجع»، يختار العميل والفاتورة، يضيف
 * الصنف ٦ وحدات، ويقيس السطور الناتجة (٥ بسعر ١٠٠ + ١ بسعر ٩٠).
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  customers: [{ id: 'c1', name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'fertilizer', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-01',
    items: [
      { productId: 'p1', productName: 'يوريا', quantity: 5, unitPrice: 100, total: 500 },
      { productId: 'p1', productName: 'يوريا', quantity: 3, unitPrice: 90, total: 270 }
    ],
    subtotal: 770, discount: 0, total: 770, paid: 770, remaining: 0, notes: '', createdAt: now, updatedAt: now }],
  collections: [{ id: 'col1', customerId: 'c1', customerName: 'أحمد', invoiceId: 'inv1', amount: 770, date: '2026-12-01', createdAt: now }]
})) } });
const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const Page: any = (await import('../../src/pages/CustomerReturns')).default;
const Wrapper = () => React.createElement(MemoryRouter, null, React.createElement(Page, null));
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;
const app = await renderApp(Wrapper);
const doc: any = (globalThis as any).document;

const setNative = async (el: any, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value')!.set!;
  await app.act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new (globalThis as any).Event('input', { bubbles: true }));
    el.dispatchEvent(new (globalThis as any).Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 30));
  });
};

const openBtn = Array.from(doc.querySelectorAll('button')).find((b: any) => /تسجيل مرتجع/.test(String(b.textContent || ''))) as any;
assert.ok(openBtn, 'زرار «تسجيل مرتجع»');
await app.act(async () => { openBtn.click(); await new Promise(r => setTimeout(r, 40)); });

const selects = Array.from(doc.querySelectorAll('select')) as any[];
const custSel = selects.find((el: any) => Array.from(el.options || []).some((o: any) => String(o.textContent).includes('أحمد')));
assert.ok(custSel, 'اختيار العميل');
await setNative(custSel, 'c1');

const invSel = Array.from(doc.querySelectorAll('select')).find((el: any) => Array.from(el.options || []).some((o: any) => String(o.textContent).includes('INV-1')));
assert.ok(invSel, 'اختيار الفاتورة');
await setNative(invSel, 'inv1');

// اختيار الصنف من قايمة البحث
const search = Array.from(doc.querySelectorAll('input')).find((el: any) => /ابحث عن صنف/.test(String(el.placeholder || ''))) as any;
assert.ok(search, 'خانة بحث الصنف');
await setNative(search, 'يوريا');
// القايمة بتترسم في portal على body — بناخد آخر تطابق ونستبعد سطور «× كمية»
const pickOpt = () => Array.from(doc.querySelectorAll('button, li, div[role="option"]'))
  .filter((el: any) => /يوريا/.test(String(el.textContent || '')) && !/×/.test(String(el.textContent || '')) && !/إضافة/.test(String(el.textContent || '')))
  .pop() as any;
const pick = pickOpt();
assert.ok(pick, 'الصنف ظهر في القايمة');
await app.act(async () => {
  pick.dispatchEvent(new (globalThis as any).MouseEvent('mousedown', { bubbles: true }));
  pick.dispatchEvent(new (globalThis as any).MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 40));
});

// الكمية ٥ (السطر الأول كامل) ثم ١ (السطر التاني) — الاختيار بيرجّع الكمية ١
const qtyInput = Array.from(doc.querySelectorAll('input[data-num-input="1"]')).find((el: any) => /الكمية/.test(String(el.placeholder || ''))) as any;
assert.ok(qtyInput, 'خانة الكمية');
await setNative(qtyInput, '5');

const addBtn = Array.from(doc.querySelectorAll('button')).find((b: any) => String(b.textContent || '').trim() === 'إضافة') as any;
assert.ok(addBtn, 'زرار الإضافة');
await app.act(async () => { addBtn.click(); await new Promise(r => setTimeout(r, 50)); });

// السطر التاني: نفس الصنف بسعر ٩٠
await setNative(search, 'يوريا');
const pick2 = pickOpt();
assert.ok(pick2, 'الصنف ظهر تاني في القايمة');
await app.act(async () => {
  pick2.dispatchEvent(new (globalThis as any).MouseEvent('mousedown', { bubbles: true }));
  pick2.dispatchEvent(new (globalThis as any).MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 40));
});
const qty2 = Array.from(doc.querySelectorAll('input[data-num-input="1"]')).find((el: any) => /الكمية/.test(String(el.placeholder || ''))) as any;
await setNative(qty2, '1');
const add2 = Array.from(doc.querySelectorAll('button')).find((b: any) => String(b.textContent || '').trim() === 'إضافة') as any;
await app.act(async () => { add2.click(); await new Promise(r => setTimeout(r, 50)); });

const listItems = Array.from(doc.querySelectorAll('ul li')).map((li: any) => String(li.textContent || '')).filter(t => /يوريا/.test(t));
assert.strictEqual(listItems.length, 2,
  `لازم يبقى فيه سطرين للصنف (٥ بسعر الفاتورة الأول + ١ بسعر السطر التاني) — طلع ${listItems.length}: ${JSON.stringify(listItems)}`);
assert.ok(listItems.some(t => /٩٠|90/.test(t)), 'والسطر التاني بسعر ٩٠: ' + JSON.stringify(listItems));
console.log('PASS e407: شاشة المرتجع بتحفظ سطر الفاتورة — سطرين بسعرين مختلفين');
