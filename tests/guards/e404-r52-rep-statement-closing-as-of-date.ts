/**
 * E404 (r52 / AGP-124): «الرصيد المتبقي» في كشف المندوب بيتجاهل فلتر التاريخ.
 * المقاس على r51: استلام ١٠٠ (١/١١) + دفعة ٤٠ (١/١٢) والفلتر «إلى ٣٠ نوفمبر»
 * ⇒ الصفوف بتجمع ١٠٠ والمدين ١٠٠ والدائن ٠٠٫٠٠ لكن «الرصيد المتبقي» ٦٠ —
 * الختامي كان بيجي من `repBalance` كل الزمن.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', region: '', commissionRate: 0, active: true, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 100, salePrice: 150, minStock: 0, currentStock: 0, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  stockReceipts: [{ id: 'r1', representativeId: 'rep1', representativeName: 'مندوب', date: '2026-11-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitCost: 100 }], totalValue: 100, createdAt: now }],
  payments: [{ id: 'pay1', representativeId: 'rep1', representativeName: 'مندوب', amount: 40, date: '2026-12-02', createdAt: now }]
})) } });
const React = await import('react');
const { MemoryRouter, Routes, Route } = await import('react-router-dom');
const Page: any = (await import('../../src/pages/RepresentativeStatement')).default;
const Wrapper = () => React.createElement(MemoryRouter, { initialEntries: ['/representatives/rep1'] },
  React.createElement(Routes, null,
    React.createElement(Route, { path: '/representatives/:id', element: React.createElement(Page, null) })));
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;
const app = await renderApp(Wrapper);
const doc: any = (globalThis as any).document;

// الفلتر: إلى ٣٠ نوفمبر
const dateInputs = Array.from(doc.querySelectorAll('input[type="date"]')) as any[];
assert.ok(dateInputs.length >= 2, 'فيه خانتا تاريخ للفترة');
await app.act(async () => {
  const el = dateInputs[1];
  const setter = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value')!.set!;
  setter.call(el, '2026-11-30');
  el.dispatchEvent(new (globalThis as any).Event('input', { bubbles: true }));
  el.dispatchEvent(new (globalThis as any).Event('change', { bubbles: true }));
  await new Promise(r => setTimeout(r, 40));
});
const balEl: any = doc.querySelector('[data-testid="statement-balance"]');
assert.ok(balEl, 'فيه خانة الرصيد المتبقي');
const shown = String(balEl.textContent || '')
  .replace(/[٠-٩]/g, (d: string) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  .replace(/\u066B/g, '.').replace(/\u066C/g, '').replace(/,/g, '')
  .replace(/[^0-9.-]/g, '');
const value = parseFloat(shown);
assert.strictEqual(value, 100,
  `الرصيد لحد ٣٠ نوفمبر = الاستلام ١٠٠ (الدفعة ٢/١٢ برّه الفترة) — طلع ${value}`);
console.log('PASS e404: الرصيد المتبقي بيتحسب لحد آخر التاريخ المفلتر — ١٠٠ مش ٦٠');
