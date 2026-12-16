/**
 * E30: كشف المندوب المفلتر لازم يبدأ برصيد مُرحَّل من قبل الفترة،
 * والرصيد المتبقي = المُرحَّل + حركة الفترة (مش صافي الفترة لوحده).
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
import RepresentativeStatement from '../../src/pages/RepresentativeStatement';
import { formatCurrency } from '../../src/lib/utils';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', balance: 0, notes: '', createdAt: now, updatedAt: now }],
  products: [{
    id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now
  }],
  stockReceipts: [{
    id: 'sr-jan', representativeId: 'rep1', representativeName: 'مندوب',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 10, total: 100 }],
    totalValue: 100, paidAmount: 0, date: '2026-01-10', notes: '', createdAt: '2026-01-10T00:00:00.000Z'
  }],
  payments: [{
    id: 'pay-feb', representativeId: 'rep1', representativeName: 'مندوب',
    amount: 40, date: '2026-02-05', notes: 'دفعة', createdAt: '2026-02-05T00:00:00.000Z'
  }]
});

// الراوتر مطلوب لأن الصفحة بتقرأ :id من المسار
const React = await import('react');
const { MemoryRouter, Routes, Route } = await import('react-router-dom');
function Screen() {
  return React.createElement(MemoryRouter, { initialEntries: ['/reps/rep1/statement'] },
    React.createElement(Routes, null,
      React.createElement(Route, { path: '/reps/:id/statement', element: React.createElement(RepresentativeStatement, null) })));
}

setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp(Screen);
const doc = (globalThis as any).document;
const win = (globalThis as any).window;
const setVal = (el: any, v: string) => {
  const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, v);
  el.dispatchEvent(new win.Event('input', { bubbles: true }));
  el.dispatchEvent(new win.Event('change', { bubbles: true }));
};

// فلترة على فبراير فقط: يناير قبل الفترة
const dates = doc.querySelectorAll('input[type="date"]');
assert.ok(dates.length >= 1, 'فيه خانة تاريخ');
await app.act(async () => { setVal(dates[0], '2026-02-01'); });
await app.act(async () => { await new Promise(r => setTimeout(r, 20)); });

const body = doc.body.textContent || '';
assert.ok(body.includes('رصيد مُرحَّل'), 'فيه سطر رصيد مُرحَّل في الكشف');
const openingRow = doc.querySelector('[data-testid="rep-opening"]');
assert.ok(openingRow, 'السطر ظاهر في الجدول');
assert.ok((openingRow!.textContent || '').includes(formatCurrency(100)), 'المُرحَّل = 100 (استلام يناير)');

// الرصيد المتبقي = 100 - 40 = 60، مش -40
assert.ok(body.includes(formatCurrency(60)), 'الرصيد المتبقي 60');
const card = [...doc.querySelectorAll('p')].find((p: any) => (p.textContent || '').includes('الرصيد المتبقي'));
assert.ok(card, 'كارت الرصيد المتبقي موجود');
const cardValue = (card!.parentElement!.textContent || '');
assert.ok(cardValue.includes(formatCurrency(60)), 'الكارت بيعرض 60: ' + cardValue);
assert.ok(!cardValue.includes(formatCurrency(-40)), 'الكارت مش بيعرض صافي الفترة سالب');
await app.unmount();
console.log('PASS E30: الكشف المفلتر بيبدأ برصيد مُرحَّل والرصيد المتبقي 60');
