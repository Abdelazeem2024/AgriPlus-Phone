/**
 * E147: دوسة مزدوجة على «مستند جديد» في الشاشة = مستند واحد.
 *
 * العيب اللي اتقاس على الأرشيف (١٩:٠٠): `OpeningStock.tsx` كان بيجدّد توكن الضغطة
 * **جوه نفس الضغطة** بعد `createOpeningDoc`، فالدوسة التانية بتوصل بتوكن جديد
 * والمتجر بيعتبرها عملية جديدة ⇒ OPN-…-0001 و OPN-…-0002.
 * الإصلاح: التوكن بيتجدد لما المستخدم يعمل فعل جديد بنفسه (يعدّل سطر، يختار مستند،
 * يفتح جرد/دفعة)، مش بعد الحفظ. فالدوسة المزدوجة بتاخد نفس التوكن ⇒ مستند واحد،
 * والدوسة بعد تعديل حقيقي بتعدّي.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const product = { id: 'p1', name: 'سماد يوريا', currentStock: 0, purchasePrice: 15, salePrice: 20, unit: 'شيكارة', minStock: 0, category: '', barcode: '', createdAt: new Date().toISOString() } as any;
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({ products: [product] })));
W().confirm = () => true;
W().alert = () => {};

const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const Page = (await import('../../src/pages/OpeningStock')).default;
const Wrap = () => React.createElement(MemoryRouter, null, React.createElement(Page));
const app = await renderApp(Wrap);

const D = () => (globalThis as any).document;
const docsIn = () => ((savedData() || {}).openingStockDocs || []);
const findNewBtn = () => {
  const btns = [...D().querySelectorAll('button')];
  return btns.find((b: any) => /مستند/.test(String(b.textContent || '')) && /جديد|إنشاء/.test(String(b.textContent || '')));
};

const btn: any = findNewBtn();
assert.ok(btn, 'زرار «مستند جديد» موجود في الشاشة');
const before = docsIn().length;

// ── دوسة مزدوجة سريعة ──────────────────────────────────────────────────
await app.act(async () => {
  btn.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true }));
  btn.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 60));
});
const afterDouble = docsIn().length;
assert.strictEqual(afterDouble, before + 1,
  'دوسة مزدوجة ⇒ مستند واحد بس (كانت بتعمل ٢)، العدد: ' + before + ' ⇒ ' + afterDouble);
const nums = docsIn().map((d: any) => d.number);
assert.strictEqual(new Set(nums).size, nums.length, 'مفيش رقم مستند مكرر: ' + JSON.stringify(nums));

// ── دوسة تالتة بعد ما المستخدم عدّل سطر (فعل جديد بنفسه) ⇒ بتعدّي ──────
const inputs = [...D().querySelectorAll('input')];
const qtyInput: any = inputs.find((i: any) => /كمية|الكمية/.test(String(i.getAttribute('placeholder') || '')));
await app.act(async () => {
  if (qtyInput) {
    qtyInput.value = '5';
    qtyInput.dispatchEvent(new (W().Event)('input', { bubbles: true }));
  } else {
    // مفيش خانة كمية ظاهرة (المستند جديد وفاضي) ⇒ نضغط «إضافة سطر»
    const addBtn: any = [...D().querySelectorAll('button')].find((b: any) => /سطر/.test(String(b.textContent || '')));
    addBtn?.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true }));
  }
  await new Promise(r => setTimeout(r, 40));
});
await app.act(async () => {
  btn.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 60));
});
const afterThird = docsIn().length;
assert.strictEqual(afterThird, before + 2,
  'دوسة بعد فعل جديد بنفسه ⇒ مستند تاني (مسموح)، العدد: ' + afterThird);

console.log('PASS E147: دوسة مزدوجة على «مستند جديد» = مستند واحد (' + (before + 1) + ')، ودوسة بعد تعديل حقيقي = مستند تاني (' + afterThird + ')');
await app.unmount();
