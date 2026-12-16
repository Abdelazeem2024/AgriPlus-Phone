/**
 * E288 (R38): اتجاه رصيد المندوب في الكشف — مين ليه عند مين.
 *
 * العيب المقاس (الكمبيوتر، وطلع موجود في الهاتف كمان بنفس القلب):
 * الشاشة كانت بتقول `رصيد موجب ⇒ «المحل مديون للمندوب»`، والحقيقة إن الموجب
 * (استلم أكتر مما دفع) = **المستحق للمندوب على المحل**، والسالب (دفع أكتر مما
 * استلم) = **المستحق للمحل على المندوب**. يعني الكلام كان مقلوب، والموظف يقرأ
 * عكس الحقيقة. (الرقم نفسه ماكانش بيتطبّع بـabs — الإشارة كانت بتطلع صح.)
 *
 * الحارس بيرسم كشف المندوب فعلياً ويقرا النص المطبوع في الحالتين المقاستين:
 *  (أ) استلام ٦٠ ومدفوع ٨٠ ⇒ −٢٠ ⇒ «المستحق للمحل على المندوب»
 *  (ب) استلام ٦٠ ومدفوع ١٠٠ ⇒ −٤٠ ⇒ «المستحق للمحل على المندوب»
 *  (ج) استلام ١٠٠ ومدفوع ٤٠ ⇒ +٦٠ ⇒ «المستحق للمندوب على المحل»
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const D = () => (globalThis as any).document;

async function renderStatement(data: any) {
  const seed = makeData(data);
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  // كاش المتجر في الذاكرة بيفضل بين السيناريوهات — بنصفّره عشان كل حالة تبدأ من بذرتها
  const storeMod: any = await import('../../src/db/storage');
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  (globalThis as any).window.confirm = () => true;
  (globalThis as any).window.alert = () => {};
  const React = await import('react');
  const { MemoryRouter, Routes, Route } = await import('react-router-dom');
  const Page = (await import('../../src/pages/RepresentativeStatement')).default;
  const Wrap = () => React.createElement(MemoryRouter, { initialEntries: ['/representatives/rp1/statement'] },
    React.createElement(Routes, null,
      React.createElement(Route, { path: '/representatives/:id/statement', element: React.createElement(Page) })));
  const app = await renderApp(Wrap);
  const text = String(D().body.textContent || '');
  await app.unmount();
  return text;
}

const rep = { id: 'rp1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };
const base = (received: number, paid: number) => ({
  representatives: [rep], products: [],
  stockReceipts: [{ id: 's1', representativeId: 'rp1', items: [], totalValue: received, paidAmount: paid, date: '2026-12-10' }],
  payments: paid > 0 ? [{ id: 'pay1', receiptId: 's1', representativeId: 'rp1', amount: paid, date: '2026-12-10' }] : [],
  representativeReturns: [], invoices: [], collections: [], returns: []
});

// (أ) −٢٠: دفع أكتر مما استلم ⇒ المستحق للمحل على المندوب
{
  const text = await renderStatement(base(60, 80));
  assert.ok(/المستحق للمحل على المندوب/.test(text), `(أ) الكشف بيقول «المستحق للمحل على المندوب» — النص: ${text.slice(0, 200)}`);
  assert.ok(!/المحل مديون للمندوب/.test(text), '(أ) ومش بيقول العكس');
  // الشاشة بتطبع بالأرقام العربية (ar-EG) — «٢٠٫٠٠»
  assert.ok(/٢٠/.test(text), `(أ) والرقم ٢٠ ظاهر بإشارته — ${text.slice(0, 120)}`);
}

// (ب) −٤٠: نفس الاتجاه
{
  const text = await renderStatement(base(60, 100));
  assert.ok(/المستحق للمحل على المندوب/.test(text), `(ب) الكشف بيقول «المستحق للمحل على المندوب» — ${text.slice(0, 200)}`);
  assert.ok(/٤٠/.test(text), `(ب) والرقم ٤٠ ظاهر — ${text.slice(0, 200)}`);
}

// (ج) +٦٠: استلم أكتر مما دفع ⇒ المستحق للمندوب على المحل
{
  const text = await renderStatement(base(100, 40));
  assert.ok(/المستحق للمندوب على المحل/.test(text), `(ج) الكشف بيقول «المستحق للمندوب على المحل» — ${text.slice(0, 200)}`);
  assert.ok(!/المستحق للمحل على المندوب/.test(text), '(ج) ومش بيقول العكس');
}
console.log('PASS E288: الكشف بيقول مين ليه عند مين صح في الحالتين (موجب وسالب)، والرقم بيتطبع بإشارته');
