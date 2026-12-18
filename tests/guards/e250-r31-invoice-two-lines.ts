/** E250 (R31 / A-02): فاتورة بسطرين لنفس الصنف بسعرين — تعديل سطر ميغيّرش التاني، والحذف بيحذف سطره بس. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setLineQuantity, removeLine, findMergeTarget } from '../../src/lib/invoiceLines';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

// ── الوحدة: التعديل والحذف والدمج بمعرّف السطر ──
const lines = [
  { lineId: 'a', productId: 'p1', quantity: 6, unitPrice: 20, total: 120 },
  { lineId: 'b', productId: 'p1', quantity: 6, unitPrice: 25, total: 150 }
];
const afterQty = setLineQuantity(lines, 'b', 2);
assert.strictEqual(afterQty[0].quantity, 6, 'سطر أ ما اتغيّرش');
assert.strictEqual(afterQty[0].total, 120, 'وقيمته زي ما هي');
assert.strictEqual(afterQty[1].quantity, 2, 'سطر ب اتغيّر');
assert.strictEqual(afterQty[1].total, 50, 'وقيمته اتحدّثت ٢×٢٥');
const afterDel = removeLine(lines, 'a');
assert.strictEqual(afterDel.length, 1, 'الحذف بيحذف سطر واحد');
assert.strictEqual(afterDel[0].lineId, 'b', 'والسطر التاني فضل');
// الدمج بس لما الصنف والسعر يتطابقوا
assert.strictEqual(findMergeTarget(lines, 'p1', 25)?.lineId, 'b', 'نفس الصنف ونفس السعر ⇒ دمج في سطره');
assert.strictEqual(findMergeTarget(lines, 'p1', 30), undefined, 'نفس الصنف بسعر مختلف ⇒ سطر جديد');

// ── الشاشة: بقت بتستخدم معرّف السطر مش معرّف الصنف ──
const scr = readFileSync(new URL('../../src/pages/EditInvoice.tsx', import.meta.url), 'utf8');
assert.ok(/setLineQuantity\(items, item\.lineId, q\)/.test(scr), 'تعديل الكمية بمعرّف السطر');
assert.ok(/removeLine\(items, item\.lineId\)/.test(scr), 'والحذف بمعرّف السطر');
assert.ok(/key=\{item\.lineId\}/.test(scr), 'ومفتاح الصف بمعرّف السطر');
assert.ok(!/setItems\(items\.map\(i => i\.productId === item\.productId/.test(scr), 'مفيش تعديل بمعرّف الصنف فاضل');
assert.ok(/items: savedItems/.test(scr), 'والمعرّف الداخلي مش بيتحفظ في الفاتورة');

// ── التخزين: فاتورة فيها نفس الصنف مرتين بتتحفظ بسطرين ──
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 100, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [
      { productId: 'p1', productName: 'صنف', quantity: 6, unitPrice: 20, total: 120 },
      { productId: 'p1', productName: 'صنف', quantity: 6, unitPrice: 25, total: 150 }
    ], subtotal: 270, discount: 0, total: 270 } as any);
});
const d = savedData();
assert.strictEqual(d.invoices[0].items.length, 2, 'سطرين محفوظين لنفس الصنف');
assert.strictEqual(Number(d.invoices[0].total), 270, 'والإجمالي ٢٧٠');
console.log('PASS E250: سطرين لنفس الصنف بسعرين — التعديل والحذف بمعرّف السطر، والفاتورة بتتحفظ بسطرين');

// ── الشاشة الحقيقية: إضافة نفس الصنف بسعر مختلف لازم تفضل سطر جديد ──
// (الحارس كان بيقيس الوحدة والشاشة بالـgrep بس؛ لما الدمج في الشاشة بقى
// بالصنف لوحده، e250 فضل أخضر. دلوقتي بنرسم شاشة التعديل وندوس بنفسنا.)
{
  const invId = savedData().invoices[0].id;
  const { renderApp: render2 } = await import('./lib/harness');
  const React = await import('react');
  const { MemoryRouter, Routes, Route } = await import('react-router-dom');
  const EditInvoice = (await import('../../src/pages/EditInvoice')).default;
  const W = () => (globalThis as any).window;
  const D = () => (globalThis as any).document;
  const setVal = (el: any, v: string) => {
    Object.getOwnPropertyDescriptor(W().HTMLInputElement.prototype, 'value')!.set!.call(el, v);
    el.dispatchEvent(new (W().Event)('input', { bubbles: true }));
  };

  // الفاتورة تبقى سطر واحد بسعر ٢٥ (وسعر الشاشة ٢٠) — فالإضافة لازم تبقى سطر تاني.
  // بنغيّرها من المتجر نفسه (مش من التخزين) عشان الذاكرة تفضل متسقة.
  await app.act(async () => {
    store.updateInvoice(invId, {
      items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 25, total: 75 }],
      subtotal: 75, discount: 0, total: 75
    } as any);
  });
  W().alert = () => {};
  W().confirm = () => true;
  const Wrap = () => React.createElement(MemoryRouter, { initialEntries: ['/invoices/edit/' + invId] },
    React.createElement(Routes, null,
      React.createElement(Route, { path: '/invoices/edit/:id', element: React.createElement(EditInvoice) })));
  const app2 = await render2(Wrap);
  const rows = () => [...D().querySelectorAll('tbody tr')];
  assert.strictEqual(rows().length, 1, `الفاتورة بدأت بسطر واحد — طلع ${rows().length}`);

  async function addProductOnce() {
    const search = D().querySelector('input[placeholder="ابحث عن صنف..."]');
    assert.ok(search, 'خانة بحث الأصناف موجودة');
    await app2.act(async () => { setVal(search, ''); });
    await app2.act(async () => { setVal(search, 'صنف'); });
    const option = [...D().querySelectorAll('button')].find((b: any) => (b.textContent || '').includes('مخزون'));
    assert.ok(option, 'الصنف ظهر في نتائج البحث');
    await app2.act(async () => { option.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true })); });
    // M-011: سعر الإضافة بيبدأ بسعر سطر الفاتورة (٢٥) — الموظف يغيّره لـ٢٠ صراحة
    const priceInput = D().querySelector('input[placeholder="سعر البيع"]');
    assert.ok(priceInput, 'خانة سعر الإضافة موجودة وقابلة للتعديل (M-011)');
    await app2.act(async () => { setVal(priceInput, '20'); });
    const addBtn = [...D().querySelectorAll('button')].find((b: any) => (b.textContent || '').trim() === 'إضافة');
    assert.ok(addBtn, 'زرار الإضافة موجود');
    await app2.act(async () => { addBtn.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true })); });
  }

  // نفس الصنف بسعر ٢٥ موجود، والجديد بسعر ٢٠ ⇒ سطرين مش سطر واحد مدمج
  await addProductOnce();
  assert.strictEqual(rows().length, 2, `نفس الصنف بسعر مختلف ⇒ سطرين — طلع ${rows().length}`);
  const qtyOf = (r: any) => String((r.querySelector('input') as any).value);
  assert.strictEqual(qtyOf(rows()[0]), '3', `السطر القديم فضل ٣ — طلع ${qtyOf(rows()[0])}`);
  assert.strictEqual(qtyOf(rows()[1]), '1', `والسطر الجديد ١ — طلع ${qtyOf(rows()[1])}`);

  // ونفس السعر تاني ⇒ دمج في سطره (مش سطر تالت)
  await addProductOnce();
  assert.strictEqual(rows().length, 2, `نفس الصنف ونفس السعر ⇒ دمج — السطور ${rows().length}`);
  assert.strictEqual(qtyOf(rows()[1]), '2', `وكمية السطر المدمج ٢ — طلعت ${qtyOf(rows()[1])}`);
  assert.strictEqual(qtyOf(rows()[0]), '3', 'والسطر القديم ما اتلمسش');
  await app2.unmount();
  console.log('PASS E250b: شاشة التعديل بتضيف نفس الصنف بسعر مختلف كسطر جديد، وبتدمج بس لما السعر يتطابق');
}
