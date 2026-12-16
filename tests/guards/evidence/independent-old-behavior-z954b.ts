import { setupDom, renderApp, makeData, savedData } from '../lib/harness';
const now = '2026-12-15T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'أحمد', phone: '', address: '', notes: '', openingBalance: 0, status: 'active', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'fertilizer', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 5, unitPrice: 100, total: 500 }],
    subtotal: 500, discount: 0, total: 500, paid: 0, remaining: 500, notes: '', createdAt: now, updatedAt: now }],
  returns: [{ id: 'ret1', invoiceId: 'inv1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-05',
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 4, unitPrice: 100, total: 400, lineIndex: 0 }],
    total: 400, refundAmount: 0, notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const storeMod: any = await import('../../../src/db/storage');
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seeded)));
const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const Page = (await import('../../../src/pages/CustomerReturns')).default;
const Wrap = () => React.createElement(MemoryRouter, null, React.createElement(Page));
const app = await renderApp(Wrap);
const doc = () => (globalThis as any).document;
const win = () => (globalThis as any).window;
const click = async (el: any) => app.act(async () => { el.dispatchEvent(new (win().MouseEvent)('click', { bubbles: true })); });
const setVal = async (el: any, v: string) => app.act(async () => {
  Object.getOwnPropertyDescriptor(win().HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new (win().Event)('input', { bubbles: true }));
});
const setSel = async (el: any, v: string) => app.act(async () => {
  Object.getOwnPropertyDescriptor(win().HTMLSelectElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new (win().Event)('change', { bubbles: true }));
});
const btn = [...doc().querySelectorAll('button')].find((b: any) => /تسجيل مرتجع/.test(b.textContent || '')) as any;
await click(btn);
await app.act(async () => { await new Promise(r => setTimeout(r, 40)); });
let sels = [...doc().querySelectorAll('select')] as any[];
await setSel(sels[0], 'c1');
await app.act(async () => { await new Promise(r => setTimeout(r, 60)); });
sels = [...doc().querySelectorAll('select')] as any[];
console.log('selects after customer:', sels.length, sels.map((s: any) => [...s.options].length));
if (sels[1]) { await setSel(sels[1], 'inv1'); }
await app.act(async () => { await new Promise(r => setTimeout(r, 60)); });
const search = [...doc().querySelectorAll('input')].find((i: any) => /صنف/.test(i.placeholder || '')) as any;
await setVal(search, 'يوريا');
await app.act(async () => { await new Promise(r => setTimeout(r, 80)); });
const opts = [...doc().querySelectorAll('*')].filter((e: any) => /^يوريا —/.test((e.textContent || '').trim()) && e.children.length === 0) as any[];
console.log('leaf options:', opts.length, opts.map((o: any) => o.tagName + '.' + (o.className || '').slice(0, 20)));
if (opts.length) { const leaf = opts[0]; const chain = [leaf, leaf.parentElement, leaf.parentElement && leaf.parentElement.parentElement].filter(Boolean);
  for (const el of chain) { await app.act(async () => { el.dispatchEvent(new (win().MouseEvent)('mousedown', { bubbles: true })); el.dispatchEvent(new (win().MouseEvent)('click', { bubbles: true })); }); }
}
await app.act(async () => { await new Promise(r => setTimeout(r, 60)); });
console.log('search value now:', search.value);
const qtyInput = [...doc().querySelectorAll('input')].find((i: any) => /الكمية/.test(i.placeholder || '')) as any;
await setVal(qtyInput, '5');
await app.act(async () => { await new Promise(r => setTimeout(r, 30)); });
const addBtn = [...doc().querySelectorAll('button')].find((b: any) => (b.textContent || '').trim() === 'إضافة') as any;
await click(addBtn);
await app.act(async () => { await new Promise(r => setTimeout(r, 60)); });
const body = (doc().body.textContent || '');
const toLatin = (t: string) => t.replace(/[٠-٩]/g, (d: string) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const m = body.match(/يوريا\s*×\s*([٠-٩\d.]+)/);
console.log('FORM LINE QTY (raw):', m ? m[1] : 'NOT FOUND', '=>', m ? toLatin(m[1]) : '-');
// مسار تاني: هل المتجر نفسه بيقبل مرتجع أكبر من المتاح؟
try {
  const res = await app.act(async () => app.ctx().addReturn({
    invoiceId: 'inv1', customerId: 'c1', date: '2026-12-20', refundAmount: 0, notes: '',
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 5, unitPrice: 100, total: 500, lineIndex: 0 }]
  } as any));
  console.log('STORE addReturn (5 على سطر متبقي منه 1) =>', JSON.stringify(res));
} catch (e: any) {
  console.log('STORE addReturn threw:', String(e && e.message).slice(0, 200));
}
const after = savedData();
console.log('saved returns count:', after && after.returns && after.returns.length,
  '| saved qty on inv1 line0:', after && (after.returns || []).filter((r: any) => r.invoiceId === 'inv1').map((r: any) => (r.items || []).map((i: any) => i.quantity).join('+')).join(' / '));
