import { setupDom, renderApp, makeData } from '../lib/harness';
const now = '2026-12-15T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'أحمد', phone: '', address: '', notes: '', openingBalance: 100, status: 'active', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'fertilizer', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 5, unitPrice: 100, total: 500 }],
    subtotal: 500, discount: 0, total: 500, paid: 0, remaining: 500, notes: '', createdAt: now, updatedAt: now }],
  collections: [{ id: 'col1', customerId: 'c1', customerName: 'أحمد', invoiceId: 'inv1', amount: 200, date: '2026-12-10', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const React = await import('react');
const { MemoryRouter, Routes, Route } = await import('react-router-dom');
const Page = (await import('../../../src/pages/CustomerStatement')).default;
const Wrap = () => React.createElement(MemoryRouter, { initialEntries: ['/statement/c1'] },
  React.createElement(Routes, null, React.createElement(Route, { path: '/statement/:id', element: React.createElement(Page) })));
const app = await renderApp(Wrap);
const doc = () => (globalThis as any).document;
console.log('date inputs on customer statement:', doc().querySelectorAll('input[type=date]').length);
console.log('all inputs:', doc().querySelectorAll('input').length, 'selects:', doc().querySelectorAll('select').length);
const body = (doc().body.textContent || '');
console.log('mentions opening balance row:', /مرحّل|مُرحَّل|رصيد افتتاحي/.test(body));
console.log('balance-ish text:', (body.match(/الرصيد[^\n]{0,40}/) || [''])[0].slice(0, 60));
