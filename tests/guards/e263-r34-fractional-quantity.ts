/**
 * E263 (R34، قرار المالك: الكسور مقبولة بلا تقريب قسري): خانة الكمية في الشاشات
 * الخمسة لازم تحفظ ٠٫٥ زي ما هي.
 *
 * العيب المقاس: الخانات كانت `min={1}`، و`NumberInput` في `onBlur` بيعمل
 * `Math.max(min, n)` ⇒ ٠٫٥ بترجع **١** بصمت: الفاتورة بضعف الكمية، المخزون يقل
 * غلط، طبقة الاستلام تتضخّم، ورصيد العميل يتقفل بالضعف. المتجر كان سليم —
 * العيب في الفورم بس، فالحارس لازم يكتب في الحقل نفسه.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
// كاش المتجر في الذاكرة بيفضل بين المقاطع — بنصفّره عشان كل مقطع يبدأ من بذره
const storeMod: any = await import('../../src/db/storage');
const seed = (data: any) => { setupDom({ storage: { 'agri-plus-data': JSON.stringify(data) } }); storeMod.restoreMemoryCache(data); };

const now = '2026-12-14T00:00:00.000Z';
const D = () => (globalThis as any).document;
const Win = () => (globalThis as any).window;
const setVal = (el: any, v: string) => {
  Object.getOwnPropertyDescriptor(Win().HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new (Win().Event)('input', { bubbles: true }));
};
// React بيسمع onBlur عن طريق focusout (بيفقّع)، و`blur` لوحده ما بيوصلش للهاندلر —
// وده اللي كان بيخلّي الحارس يعدّي والعيب موجود
const blur = (el: any) => {
  el.dispatchEvent(new (Win().Event)('blur', { bubbles: false }));
  el.dispatchEvent(new (Win().Event)('focusout', { bubbles: true }));
};
const alerts: string[] = [];
const hookDialogs = () => {
  Win().alert = (m: string) => { alerts.push(String(m)); };
  Win().confirm = () => true;
};

/** أول خانة رقمية في صف زرار «إضافة» — دي خانة الكمية في الخمس شاشات */
function qtyField() {
  // ١) خانة معروفة بالـplaceholder (استلام/مرتجع عميل)
  const byPh = [...D().querySelectorAll('input')].find((i: any) => /عدد العبوات|^الكمية$/.test(i.placeholder || ''));
  if (byPh) return byPh;
  // ٢) أول خانة رقمية في صف زرار «إضافة»
  const addBtn = [...D().querySelectorAll('button')].find((b: any) => /إضافة/.test(b.textContent || ''));
  if (addBtn?.parentElement) {
    const input = addBtn.parentElement.querySelector('input');
    if (input) return input;
  }
  // ٣) أي خانة رقمية في الصفحة
  const anyNum = D().querySelector('input[data-num-input="1"]') || D().querySelector('input');
  assert.ok(anyNum, 'فيه خانة كمية في الشاشة');
  return anyNum;
}
async function typeHalf(app: any, input: any) {
  await app.act(async () => { setVal(input, '0.5'); });
  await app.act(async () => { blur(input); await new Promise(r => setTimeout(r, 20)); });
  return String(input.value);
}

const base = (extra: any = {}) => makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'مانكوزيب', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'كجم',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  ...extra
});
const React = await import('react');
const { MemoryRouter, Routes, Route } = await import('react-router-dom');
const wrapEdit = (C: any, id: string) => {
  const InRoute = () => React.createElement(MemoryRouter, { initialEntries: ['/invoices/edit/' + id] },
    React.createElement(Routes, null, React.createElement(Route, { path: '/invoices/edit/:id', element: React.createElement(C) })));
  return InRoute;
};
const wrap = (C: any) => { const InRouter = () => React.createElement(MemoryRouter, null, React.createElement(C)); return InRouter; };

// ── ١) فاتورة بيع جديدة: الخانة ٠٫٥ ⇒ السطر ٠٫٥ ⇒ المخزون ٩٫٥ ──
{
  seed(base());
  const NewInvoice = (await import('../../src/pages/NewInvoice')).default;
  hookDialogs();
  const app = await renderApp(wrap(NewInvoice));
  const field = qtyField();
  const after = await typeHalf(app, field);
  assert.strictEqual(after, '0.5', `خانة الكمية فضلت ٠٫٥ بعد الـblur — بقت «${after}» (كانت بترجع ١)`);
  // اختيار الصنف وإضافته
  const search = D().querySelector('input[placeholder="ابحث عن اسم الصنف..."]') || D().querySelector('input[placeholder^="ابحث"]');
  assert.ok(search, 'خانة البحث موجودة');
  await app.act(async () => { setVal(search, ''); });
  await app.act(async () => { setVal(search, 'مانكوزيب'); });
  const option = [...D().querySelectorAll('button')].find((b: any) => /مخزون/.test(b.textContent || ''));
  assert.ok(option, 'الصنف ظهر');
  await app.act(async () => { option.dispatchEvent(new (Win().MouseEvent)('mousedown', { bubbles: true })); });
  const addBtn = [...D().querySelectorAll('button')].find((b: any) => /إضافة/.test(b.textContent || ''));
  await app.act(async () => { addBtn.dispatchEvent(new (Win().MouseEvent)('click', { bubbles: true })); });
  // السطر في الجدول بيعرض الكمية نصاً — بنقيس اللي **اتحفظ** بعد الحفظ
  const rowCells = [...D().querySelectorAll('tbody tr')].map((r: any) => (r.textContent || ''));
  assert.ok(rowCells.some(t => /0\.5/.test(t)), `سطر الفاتورة بكمية ٠٫٥ — السطور: ${rowCells.join(' | ')}`);
  // اختيار العميل من بحث العميل (الشاشة بتختار بـonMouseDown)
  const custSearch = D().querySelector('input[placeholder="ابحث باسم العميل أو رقم الهاتف..."]');
  assert.ok(custSearch, 'خانة بحث العميل موجودة');
  await app.act(async () => { setVal(custSearch, 'عميل'); });
  const custOption = [...D().querySelectorAll('button')].find((b: any) => (b.textContent || '').trim().startsWith('عميل'));
  assert.ok(custOption, 'العميل ظهر في القايمة');
  await app.act(async () => { custOption.dispatchEvent(new (Win().MouseEvent)('mousedown', { bubbles: true })); });
  const saveBtn = [...D().querySelectorAll('button')].find((b: any) => /حفظ فاتورة البيع/.test(b.textContent || ''));
  assert.ok(saveBtn, 'زرار الحفظ موجود');
  await app.act(async () => { saveBtn.dispatchEvent(new (Win().MouseEvent)('click', { bubbles: true })); });
  await app.act(async () => { await new Promise(r => setTimeout(r, 60)); });
  const saved: any = savedData();
  const inv = (saved.invoices || [])[0];
  assert.ok(inv, `الفاتورة اتحفظت — التنبيهات: ${alerts.join(' / ')}`);
  assert.strictEqual(Number(inv.items[0].quantity), 0.5, `الكمية المحفوظة ٠٫٥ — طلعت ${inv.items[0].quantity}`);
  assert.strictEqual(Number(inv.total), 50, `والإجمالي ٥٠ — طلع ${inv.total}`);
  assert.strictEqual(Number(saved.products[0].currentStock), 9.5, `والمخزون ١٠ ⇒ ٩٫٥ — طلع ${saved.products[0].currentStock}`);
  await app.unmount();
}

console.log('SECTION 2');
// ── ٢) استلام من مندوب: الخانة ٠٫٥ ⇒ السطر ٠٫٥ ⇒ طبقة ٠٫٥@٦٠ ──
{
  seed(base());
  const StockReceipts = (await import('../../src/pages/StockReceipts')).default;
  const app = await renderApp(wrap(StockReceipts));
  const field = qtyField();
  const after = await typeHalf(app, field);
  assert.strictEqual(after, '0.5', `خانة كمية الاستلام فضلت ٠٫٥ — بقت «${after}»`);
  await app.unmount();
}

console.log('SECTION 3');
// ── ٣) مرتجع عميل ──
{
  seed(base());
  const CustomerReturns = (await import('../../src/pages/CustomerReturns')).default;
  const app = await renderApp(wrap(CustomerReturns));
  const field = qtyField();
  const after = await typeHalf(app, field);
  assert.strictEqual(after, '0.5', `خانة كمية مرتجع العميل فضلت ٠٫٥ — بقت «${after}»`);
  await app.unmount();
}

console.log('SECTION 4');
// ── ٤) مرتجع مندوب ──
{
  seed(base());
  const RepresentativeReturns = (await import('../../src/pages/RepresentativeReturns')).default;
  const app = await renderApp(wrap(RepresentativeReturns));
  const field = qtyField();
  const after = await typeHalf(app, field);
  assert.strictEqual(after, '0.5', `خانة كمية مرتجع المندوب فضلت ٠٫٥ — بقت «${after}»`);
  await app.unmount();
}

console.log('SECTION 5');
// ── ٥) تعديل فاتورة: خانة سطر موجود + خانة الإضافة ──
{
  const seeded = base({
    invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
      items: [{ productId: 'p1', productName: 'مانكوزيب', quantity: 2, unitPrice: 100, total: 200 }],
      subtotal: 200, discount: 0, total: 200, paid: 0, remaining: 200, paymentMethod: 'cash', notes: '', createdAt: now, updatedAt: now }]
  });
  seed(seeded);
  const EditInvoice = (await import('../../src/pages/EditInvoice')).default;
  hookDialogs();
  const app = await renderApp(wrapEdit(EditInvoice, 'inv1'));
  await app.act(async () => { await new Promise(r => setTimeout(r, 30)); });
  // خانة سطر الفاتورة الموجودة: ٢ ⇒ ٠٫٥
  const rowQty = D().querySelector('tbody input');
  assert.ok(rowQty, `سطر الفاتورة موجود — نص الشاشة: ${(D().body.textContent || '').slice(0, 150)}`);
  const rowAfter = await typeHalf(app, rowQty);
  assert.strictEqual(rowAfter, '0.5', `كمية السطر في التعديل فضلت ٠٫٥ — بقت «${rowAfter}»`);
  const addField = qtyField();
  const addAfter = await typeHalf(app, addField);
  assert.strictEqual(addAfter, '0.5', `خانة إضافة سطر في التعديل فضلت ٠٫٥ — بقت «${addAfter}»`);
  await app.unmount();
}
console.log('PASS E263: ٠٫٥ بتفضل ٠٫٥ في الخمس شاشات (بيع جديد · تعديل · استلام · مرتجع عميل · مرتجع مندوب)');
