/**
 * E298 (R38 / F-9 الجزء «تكلفة بعد استلام»): تعديل كمية فاتورة بعد استلام لاحق
 * لازم يسعّر من تكلفة الاستلام **المعروفة**، مش من صفر.
 *
 * العيب المقاس (المراجع، من الشاشة): بيع ١×١٠٠ والصنف بلا رصيد (التكلفة
 * «غير معروفة»)، وبعدين يوصل استلام ٢@٤٠، وبعدين الموظف يعدّل الفاتورة ⇒
 * التكلفة فضلت صفر والربح ١٠٠ بدل ٦٠، والطبقة قيمتها صفر.
 *
 * السبب: إعادة التسعير كانت بترجّع الوحدات المجهولة كطبقة **بسعر صفر** بتاريخ
 * الفاتورة (أقدم من الاستلام)، فبتتسحب الأول ⇒ البند يتسعّر من صفر. الوحدات
 * المجهولة عمرها ما استهلكت طبقة، فمش المفروض ترجع كطبقة تنافس الطبقات الحقيقية.
 *
 * الحارس بيقيس **من شاشة تعديل الفاتورة** (مش من المتجر).
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { computeProfit } from '../../src/lib/profit';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const D = () => (globalThis as any).document;
const Win = () => (globalThis as any).window;
const setVal = (el: any, v: string) => {
  Object.getOwnPropertyDescriptor(Win().HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new (Win().Event)('input', { bubbles: true }));
};

const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now };
const prod = { id: 'p1', name: 'مانكوزيب', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 2, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const invoice = {
  id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-10',
  items: [{ productId: 'p1', productName: 'مانكوزيب', quantity: 1, unitPrice: 100, total: 100,
    costAtSale: null, costShortfallQty: 1, costUnknown: true }],
  subtotal: 100, discount: 0, total: 100, paid: 0, remaining: 100, notes: '', createdAt: now, updatedAt: now
};
// الاستلام اللاحق: ٢@٤٠
const receipt = { id: 'rec1', representativeId: '', representativeName: '', date: '2026-12-12',
  items: [{ productId: 'p1', productName: 'مانكوزيب', quantity: 2, unitCost: 40 }], totalValue: 80, paidAmount: 0, notes: '', createdAt: now };

async function editQty(newQty: number) {
  const seed = makeData({
    customers: [cust], products: [prod], invoices: [invoice], stockReceipts: [receipt],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 2, unitCost: 40, receiptId: 'rec1', date: '2026-12-12' }]
  });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  (globalThis as any).window.confirm = () => true;
  (globalThis as any).window.alert = () => {};
  const React = await import('react');
  const { MemoryRouter, Routes, Route } = await import('react-router-dom');
  const Page = (await import('../../src/pages/EditInvoice')).default;
  const Wrap = () => React.createElement(MemoryRouter, { initialEntries: ['/invoices/inv1/edit'] },
    React.createElement(Routes, null,
      React.createElement(Route, { path: '/invoices/:id/edit', element: React.createElement(Page) })));
  const app = await renderApp(Wrap);

  // خانة الكمية في جدول السطور
  const qtyInput = D().querySelector('table input[data-num-input="1"]');
  assert.ok(qtyInput, 'خانة الكمية موجودة في الشاشة');
  await app.act(async () => { setVal(qtyInput, String(newQty)); });
  const save = [...D().querySelectorAll('button')].find((b: any) => /حفظ التعديلات/.test(b.textContent || ''));
  assert.ok(save, 'زرار «حفظ التعديلات» موجود');
  await app.act(async () => { save.dispatchEvent(new (Win().MouseEvent)('click', { bubbles: true })); });
  await app.act(async () => { await new Promise(r => setTimeout(r, 40)); });

  const d = savedData();
  const item = d.invoices[0].items[0];
  const profit = computeProfit(d.invoices, d.returns || [], d.products);
  await app.unmount();
  return { item, profit, invoice: d.invoices[0] };
}

// ── ١) تعديل الكمية ١⇒٢: التكلفة من الاستلام (٤٠ للوحدة) ──
{
  const { item, profit, invoice: inv } = await editQty(2);
  assert.strictEqual(Number(item.quantity), 2, 'الكمية بقت ٢');
  assert.strictEqual(Number(inv.total), 200, 'والإجمالي ٢٠٠');
  assert.strictEqual(Number(item.costAtSale), 40, `تكلفة الوحدة ٤٠ من الاستلام المعروف (مش صفر) — طلبت ${item.costAtSale}`);
  assert.ok(!item.costUnknown, 'والسطر مابقاش متوسّم «غير معروف»');
  assert.strictEqual(profit.cost, 80, `وإجمالي التكلفة ٢×٤٠ = ٨٠ — طلع ${profit.cost}`);
  assert.strictEqual(profit.netProfit, 120, `والربح ٢٠٠ − ٨٠ = ١٢٠ — طلع ${profit.netProfit}`);
}

// ── ٢) حفظ بلا تغيير بنود (١⇒١): تعديل وصفي لا يعيد تسعير مجهول (U-085) ──
// إعادة التسعير الصامتة كانت تغيّر ربح فترة ماضية وتستهلك طبقة بلا عملية مصدر.
{
  const { item, profit } = await editQty(1);
  assert.strictEqual(item.costAtSale, null, `المجهول يبقى مجهولًا بلا تغيير بنود — طلع ${item.costAtSale}`);
  assert.strictEqual(profit.known, false, 'والربح يفضل غير معروف لحد عملية مصدر صريحة');
}
console.log('PASS E298: تعديل كمية صريح بعد استلام لاحق بيسعّر ٤٠، وحفظ وصفي لا يعيد تسعير مجهول');
