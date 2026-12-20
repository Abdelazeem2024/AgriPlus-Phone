/**
 * E358 (r46 / E-08b): مرتجع مندوب بتكلفة غير معروفة — النص الظاهر، مش الـflag.
 * العيب المقاس على r45: بند تكلفته مجهولة كان بيتسجل ٠ بلا كلمة: الشاشة تطبع
 * الإجمالي ٠، الرصيد ما يتحركش، الكشف يطبع ٠ — المحل بيرجّع بضاعة ويتحاسب عليها صفر.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { previewLayerCost } from '../../src/lib/layerCost';

const here = path.dirname(fileURLToPath(import.meta.url));
const now = '2026-12-12T00:00:00.000Z';

{
  const layers: any = [
    { id: 'l1', productId: 'p1', quantity: 3, unitCost: 100, receiptId: 'sr1', date: '2026-12-01' },
    { id: 'l2', productId: 'p1', quantity: 5, unitCost: 0, receiptId: 'sr1', date: '2026-12-01' }
  ];
  const preview = previewLayerCost(layers, [{ productId: 'p1', quantity: 6 }]);
  assert.strictEqual(preview.unknownQty, 3, `٣ وحدات مجهولة — طلع ${preview.unknownQty}`);
  assert.strictEqual(preview.total, 300, `والإجمالي بالمعروف بس ٣٠٠ — طلع ${preview.total}`);
}

const seeded = makeData({
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'مبيد', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 0, salePrice: 200, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  stockReceipts: [{ id: 'sr1', representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-01', totalValue: 500, paidAmount: 0,
    items: [{ productId: 'p1', productName: 'مبيد', quantity: 10, unitCost: 50 }], createdAt: now, updatedAt: now }],
  inventoryLayers: [
    { id: 'l1', productId: 'p1', quantity: 5, unitCost: 50, receiptId: 'sr1', date: '2026-12-01' },
    { id: 'l2', productId: 'p1', quantity: 5, unitCost: 0, receiptId: 'sr1', date: '2026-12-01' }
  ]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;

const app = await renderApp();
const ctx = () => app.ctx();

await app.act(async () => {
  ctx().addRepresentativeReturn({
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-05', notes: '',
    items: [{ productId: 'p1', productName: 'مبيد', quantity: 8, unitPrice: 0, manualUnitValue: 50 }],
    totalValue: 150, costUnknownQty: 3
  } as any);
});
const saved = (savedData().representativeReturns || [])[0] as any;
assert.ok(saved, 'المرتجع اتحفظ');
assert.strictEqual(Number(saved.costUnknownQty), 3, `وعدد الوحدات المجهولة محفوظ — طلع ${saved.costUnknownQty}`);

{
  const React = await import('react');
  const { MemoryRouter, Routes, Route } = await import('react-router-dom');
  const Statement = (await import('../../src/pages/RepresentativeStatement')).default;
  const Screen = () => React.createElement(MemoryRouter, { initialEntries: ['/reps/rep1/statement'] },
    React.createElement(Routes, null,
      React.createElement(Route, { path: '/reps/:id/statement', element: React.createElement(Statement, null) })));
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(savedData()) } });
  const app2 = await renderApp(Screen);
  await app2.act(async () => { await new Promise(r => setTimeout(r, 30)); });
  const body = ((globalThis as any).document.body.textContent || '') as string;
  assert.ok(/قيمة يدوية محسوبة/.test(body), `الكشف بيقول «قيمة يدوية محسوبة» بالكلام — ${body.slice(0, 200)}`);
}

{
  const page = fs.readFileSync(path.join(here, '../../src/pages/RepresentativeReturns.tsx'), 'utf8');
  assert.ok(/تكلفة غير معروفة/.test(page) && /يدويًا/.test(page), 'فورم المرتجع بيعرض التكلفة المجهولة والقيمة اليدوية');
  assert.ok(/costUnknownQty:\s*unknownQty/.test(page), 'وبيبعت العدد للمتجر');
}

console.log('PASS E358: مرتجع المندوب المجهول بقيمة يدوية موثقة ومكتوبة في الفورم والكشف، مش ٠ بصامت');
