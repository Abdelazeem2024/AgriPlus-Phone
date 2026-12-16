import { setupDom, renderApp, makeData } from '../lib/harness';
const now = '2026-12-15T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب أول', phone: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0, category: 'fertilizer', notes: '', createdAt: now, updatedAt: now }],
  stockReceipts: [
    { id: 's1', representativeId: 'r1', date: '2026-01-05', items: [{ productId: 'p1', productName: 'يوريا', quantity: 5, unitCost: 200 }], totalValue: 1000, createdAt: now, updatedAt: now },
    { id: 's2', representativeId: 'r1', date: '2026-03-02', items: [{ productId: 'p1', productName: 'يوريا', quantity: 5, unitCost: 0 }], totalValue: 0, createdAt: now, updatedAt: now }
  ],
  payments: [{ id: 'pay1', representativeId: 'r1', date: '2026-01-20', amount: 400, notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const React = await import('react');
const { MemoryRouter, Routes, Route } = await import('react-router-dom');
const Page = (await import('../../../src/pages/RepresentativeStatement')).default;
const Wrap = () => React.createElement(MemoryRouter, { initialEntries: ['/representatives/r1/statement'] },
  React.createElement(Routes, null, React.createElement(Route, { path: '/representatives/:id/statement', element: React.createElement(Page) })));
const app = await renderApp(Wrap);
const doc = () => (globalThis as any).document;
const win = () => (globalThis as any).window;
const dates = [...doc().querySelectorAll('input[type=date]')] as any[];
console.log('date inputs:', dates.length);
if (dates.length >= 2) {
  await app.act(async () => {
    Object.getOwnPropertyDescriptor(win().HTMLInputElement.prototype, 'value')!.set!.call(dates[1], '2026-01-31');
    dates[1].dispatchEvent(new (win().Event)('input', { bubbles: true }));
  });
  await app.act(async () => { await new Promise(r => setTimeout(r, 30)); });
}
const bal = doc().querySelector('[data-testid="statement-balance"]');
console.log('BALANCE CELL:', JSON.stringify((bal && bal.textContent || '').trim().slice(0, 160)));
const body = (doc().body.textContent || '');
console.log('HAS_NOT_COMPUTED:', /مش محسوب|—/.test(body));
console.log('HAS_600:', /600/.test(body));
