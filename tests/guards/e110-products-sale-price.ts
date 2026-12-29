/**
 * E110: سعر البيع في فورم الصنف.
 *
 * اللي كان بيحصل: فورم الصنف فيه الاسم والمادة الفعالة والشركة والحد الأدنى
 * بس — مفيش خانة سعر بيع. فكل صنف بيتحفظ بـsalePrice = 0، وصاحب المحل
 * مضطر يكتب السعر بيده في كل فاتورة.
 *
 * الحارس ده بيرسم الشاشة الحقيقية ويدوس بنفسه: يفتح الفورم، يحاول يحفظ من
 * غير سعر (لازم يترفض)، يحفظ بسعر (لازم يتحفظ بالسعر)، ويفتح التعديل
 * (لازم يعرض السعر المحفوظ).
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';
import Products from '../../src/pages/Products';

const W = () => (globalThis as any).window;
const D = () => (globalThis as any).document;

const setVal = (el: any, v: string) => {
  const proto = el.tagName === 'TEXTAREA' ? W().HTMLTextAreaElement.prototype : W().HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v);
  el.dispatchEvent(new (W().Event)('input', { bubbles: true }));
};
const click = (el: any) => el.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true }));
const btnByText = (t: string) => [...D().querySelectorAll('button')].find((b: any) => (b.textContent || '').includes(t));
const byPh = (p: string) => D().querySelector(`form input[placeholder="${p}"]`); // فورم الصنف نفسه، مش الإضافة السريعة اللي فوقه
const submitForm = async (app: any) => {
  await app.act(async () => {
    const f = D().querySelector('form');
    assert.ok(f, 'الفورم موجود');
    f.dispatchEvent(new (W().Event)('submit', { bubbles: true, cancelable: true }));
  });
};

// ── 1) الإضافة: الخانة موجودة، والسعر مطلوب ──
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(makeData()) } });
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
let app = await renderApp(Products);
await app.act(async () => { click(btnByText('إضافة صنف')); });
assert.ok(byPh('اسم الصنف'), 'فورم الإضافة فتح');

const priceInput = byPh('سعر البيع');
assert.ok(priceInput, 'فورم الصنف فيه خانة «سعر البيع» (كانت ناقصة تماماً، فكل صنف بيتحفظ بصفر)');

await app.act(async () => { setVal(byPh('اسم الصنف'), 'مانكوزيب 80'); });
await submitForm(app);
assert.strictEqual(app.ctx().data.products.length, 0, 'صنف من غير سعر بيع مايتحفظش');
assert.ok(alerts.some(a => a.includes('سعر البيع')), 'ورسالة الرفض بتقول إن سعر البيع مطلوب: ' + JSON.stringify(alerts));

// ── 2) بسعر: يتحفظ بالسعر المكتوب ──
await app.act(async () => { setVal(priceInput, '15'); });
await submitForm(app);
const saved = app.ctx().data.products;
assert.strictEqual(saved.length, 1, 'الصنف اتحفظ بعد ما السعر اتكتب');
assert.strictEqual(Number(saved[0].salePrice), 15, 'وسعر البيع اتحفظ زي ما اتكتب: ' + saved[0].salePrice);

// ── 3) التعديل: بيعرض السعر المحفوظ ──
// (بنكمل على نفس الشاشة: الذاكرة الداخلية للمخزن بتحمل أحدث بيانات، وإعادة
// تركيب الشاشة من localStorage في نفس العملية بتقرأ الكاش مش الملف.)
const pencil = D().querySelector('tbody tr button');
assert.ok(pencil, 'زرار تعديل الصنف موجود');
await app.act(async () => { click(pencil); });
assert.ok((D().body.textContent || '').includes('تعديل صنف'), 'فورم التعديل فتح');
const editPrice: any = byPh('سعر البيع');
assert.ok(editPrice, 'فورم التعديل فيه خانة سعر البيع');
assert.strictEqual(editPrice.value, '15', 'وبيعرض السعر المحفوظ: ' + editPrice.value);
await app.unmount();

// جوه الراوتر التركيز لسه شغال (U-17): ?focus= بيوصل للخطاف زي ما هو،
// وبرّه الراوتر الصفحة فوق اشتغلت بلا رمي — الاتنين مع بعض.
{
  const React = await import('react');
  const { MemoryRouter } = await import('react-router-dom');
  const { useFocusRecord } = await import('../../src/lib/useFocusRecord');
  let seen = '';
  function Probe() { seen = useFocusRecord(['p1'], () => {}); return null; }
  const app3 = await renderApp(function Wrap() {
    return React.createElement(MemoryRouter, { initialEntries: ['/products?focus=p1'] },
      React.createElement(Probe, null));
  });
  assert.strictEqual(seen, 'p1', 'جوه الراوتر focus=p1 بيوصل للخطاف');
  await app3.unmount();
}

console.log('PASS E110: سعر البيع موجود ومطلوب في الإضافة والتعديل، وبيتحفظ وبيتعرض');
