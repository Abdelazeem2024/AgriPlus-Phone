/**
 * E428 (AGP-086 — حارس سلوكي على الشاشة، بديل قراءة الكود في e411):
 * قوايم اقتراح «بضاعة أول المدة» لازم تعرض الأصناف والمناديب **النشطين بس**.
 *
 * e411 كان بيقرا نص الكود بـregex — المدقق أثبت إن البند سليم بالشاشة، بس
 * الحارس نفسه ماكانش بيقيس السلوك. ده بيدوس على الشاشة الحقيقية ويقرا
 * `datalist` الاقتراح زي ما المستخدم بيشوفها.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const product = (id: string, name: string, active: boolean) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'fertilizer',
  notes: '', active, createdAt: now, updatedAt: now
});
const rep = (id: string, name: string, active: boolean) => ({ id, name, phone: '', region: '', active, openingBalance: 0, createdAt: now, updatedAt: now });

setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(makeData({
  products: [product('p1', 'يوريا نشط', true), product('p2', 'صنف موقوف', false)],
  representatives: [rep('r1', 'مندوب نشط', true), rep('r2', 'مندوب موقوف', false)]
})) } });
const W = () => (globalThis as any);
W().window.confirm = () => true;
W().window.alert = () => {};

const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const Page = (await import('../../src/pages/OpeningStock')).default;
const Wrap = () => React.createElement(MemoryRouter, null, React.createElement(Page));
const app = await renderApp(Wrap);
const D = () => (globalThis as any).document;

// افتح مستند جديد عشان قوايم الاقتراح تترسم
const newBtn: any = [...D().querySelectorAll('button')].find((b: any) => /مستند/.test(String(b.textContent || '')) && /جديد/.test(String(b.textContent || '')));
assert.ok(newBtn, 'زرار «مستند جديد» موجود');
await app.act(async () => {
  newBtn.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 80));
});

const values = (id: string): string[] => [...D().querySelectorAll(`datalist#${id} option`)].map((o: any) => String(o.getAttribute('value') || ''));
const prods = values('opening-products');
const reps = values('opening-reps');
assert.ok(prods.length > 0, 'قايمة اقتراح الأصناف ظاهرة في الشاشة: ' + JSON.stringify(prods));
assert.ok(prods.includes('يوريا نشط'), 'الصنف النشط موجود في الاقتراح: ' + JSON.stringify(prods));
assert.ok(!prods.includes('صنف موقوف'), 'والصنف الموقوف مش في الاقتراح: ' + JSON.stringify(prods));
assert.ok(reps.includes('مندوب نشط'), 'المندوب النشط موجود: ' + JSON.stringify(reps));
assert.ok(!reps.includes('مندوب موقوف'), 'والمندوب الموقوف مش موجود: ' + JSON.stringify(reps));

await app.unmount();
console.log('PASS e428: اقتراحات الشاشة (أصناف ومناديب) نشطين بس — مقاس بالدوس على الشاشة');
