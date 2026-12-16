/**
 * E382 (r52 / AGP-059): إعادة التسمية بتنعكس على المستندات — عميل · مندوب · صنف.
 *
 * المقاس على r51: عميل «عميل» عنده فاتورة ⇒ إعادة تسميته لـ«عميل جديد» ⇒ الفاتورة
 * لسه بتعرض «عميل». القرار (المالك): الاسم على المستند يتبع السجل الحالي.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const W = () => (globalThis as any).window;
const seeded: any = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 60, createdAt: now, date: '2026-12-01' }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100, paid: 0, remaining: 100, notes: '', createdAt: now, updatedAt: now }],
  stockReceipts: [{ id: 's1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }], totalValue: 300, paidAmount: 0, createdAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
W().alert = () => {};
W().confirm = () => true;
const storage: any = await import('../../src/db/storage');
storage.restoreMemoryCache?.(null);
const app = await renderApp();
const ctx = () => app.ctx() as any;

await app.act(async () => {
  const c = savedData().customers.find((x: any) => x.id === 'c1');
  ctx().updateCustomer('c1', { ...c, name: 'عميل جديد' } as any);
});
const inv = (savedData().invoices || [])[0] as any;
assert.strictEqual(inv.customerName, 'عميل جديد', `الفاتورة بتعرض الاسم الجديد — طلعت «${inv.customerName}»`);

await app.act(async () => {
  const r = savedData().representatives.find((x: any) => x.id === 'r1');
  ctx().updateRepresentative('r1', { ...r, name: 'مندوب جديد' } as any);
});
const rc = (savedData().stockReceipts || [])[0] as any;
assert.strictEqual(rc.representativeName, 'مندوب جديد', `إذن الاستلام بيعرض اسم المندوب الجديد — طلع «${rc.representativeName}»`);

await app.act(async () => {
  const p = savedData().products.find((x: any) => x.id === 'p1');
  ctx().updateProduct('p1', { ...p, name: 'صنف جديد' } as any);
});
const inv2 = (savedData().invoices || [])[0] as any;
const rc2 = (savedData().stockReceipts || [])[0] as any;
assert.strictEqual(inv2.items[0].productName, 'صنف جديد', `سطر الفاتورة بيعرض اسم الصنف الجديد — طلع «${inv2.items[0].productName}»`);
assert.strictEqual(rc2.items[0].productName, 'صنف جديد', `وسطر الاستلام كذلك — طلع «${rc2.items[0].productName}»`);
assert.strictEqual((savedData().products || [])[0].name, 'صنف جديد', 'وسجل الصنف محدَّث');

await app.unmount();

const React = await import('react');
const { MemoryRouter, Routes, Route } = await import('react-router-dom');
const { default: Invoices } = await import('../../src/pages/Invoices');
const { default: CustomerStatement } = await import('../../src/pages/CustomerStatement');
const wrap = (path: string, pattern: string, Comp: any) => {
  const Wrap = () => React.createElement(MemoryRouter, { initialEntries: [path] },
    React.createElement(Routes, null, React.createElement(Route, { path: pattern, element: React.createElement(Comp) })));
  return Wrap;
};
const invApp = await renderApp(wrap('/invoices', '/invoices', Invoices));
const invText = String((globalThis as any).document.body.textContent || '');
assert.ok(invText.includes('عميل جديد'), 'قايمة الفواتير بتعرض الاسم الجديد');
await invApp.unmount();

const stApp = await renderApp(wrap('/customers/c1/statement', '/customers/:id/statement', CustomerStatement));
const stText = String((globalThis as any).document.body.textContent || '');
assert.ok(stText.includes('عميل جديد'), 'كشف الحساب بيعرض الاسم الجديد');
await stApp.unmount();

console.log('PASS E382: إعادة تسمية العميل والمندوب والصنف بتنعكس على الفاتورة والاستلام والكشف — مفيش نسختين من الاسم');
