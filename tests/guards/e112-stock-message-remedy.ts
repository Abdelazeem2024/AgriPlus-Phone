/**
 * E112: البيع أكتر من المخزون — تحذير بيسأل ويسمّي الفرق، مش رفض صامت.
 *
 * التاريخ: الحارس ده كان بيتأكد إن البيع **مرفوض** والرسالة بتقول الحل. قرار المالك
 * (١١ ديسمبر، ومنقول لنسخة الهاتف ١٣ ديسمبر ٢٠٢٦): البيع أكتر من المخزون **مسموح** —
 * المخزون ينزل للسالب، والصنف بيظهر «رصيد سالب — محتاج جرد». اللي مرفوض هو الرفض
 * الصامت: محل باع بضاعة قبل ما يسجّل استلامها لازم يقدر يسجّل البيعة.
 *
 * الحارس بيرسم شاشة الفاتورة الحقيقية ويقيس الحالتين:
 *   أ) المستخدم رفض التحذير ⇒ مفيش سطر اتضاف.
 *   ب) المستخدم أكّد ⇒ السطر اتضاف، والمخزون هينزل تحت الصفر (وده مسموح).
 * والتحذير لازم يسمّي المتاح والمطلوب والفرق، ويقول منين بتيجي البضاعة
 * (فاتورة شراء / بضاعة أول المدة) — الرسالة اللي الحارس القديم كان بيحميها.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';
import NewInvoice from '../../src/pages/NewInvoice';

const W = () => (globalThis as any).window;
const D = () => (globalThis as any).document;
const setVal = (el: any, v: string) => {
  Object.getOwnPropertyDescriptor(W().HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new (W().Event)('input', { bubbles: true }));
};

const seeded = makeData({
  products: [{
    id: 'p1', name: 'مانكوزيب', tradeName: '', activeIngredient: '', concentration: '',
    company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 15, minStock: 0, currentStock: 0,
    category: 'insecticide', notes: '', active: true,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  }]
});
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(seeded) } });
const alerts: string[] = [];
const confirms: string[] = [];
let confirmAnswer = false;
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = (m: string) => { confirms.push(String(m)); return confirmAnswer; };

const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const Wrap = () => React.createElement(MemoryRouter, null, React.createElement(NewInvoice));
const app = await renderApp(Wrap);

/** يختار الصنف من البحث ويدوس «إضافة صنف» */
async function addLineOnce() {
  const search = D().querySelector('input[placeholder="اكتب أول حرف من اسم الصنف..."]');
  assert.ok(search, 'خانة بحث الأصناف موجودة');
  // نصفي الخانة الأول: الكتابة على نفس القيمة مش بتعمل تغيير في React، والاختيار
  // السابق بيفضل ماسك الصنف فالقايمة تفضل مخفية.
  await app.act(async () => { setVal(search, ''); });
  await app.act(async () => { setVal(search, 'مانكوزيب'); });
  const option = [...D().querySelectorAll('button')].find((b: any) => (b.textContent || '').includes('مخزون'));
  assert.ok(option, 'الصنف ظهر في نتائج البحث');
  await app.act(async () => { option.dispatchEvent(new (W().MouseEvent)('mousedown', { bubbles: true })); });
  const addBtn = [...D().querySelectorAll('button')].find((b: any) => (b.textContent || '').includes('إضافة صنف'));
  assert.ok(addBtn, 'زرار إضافة الصنف موجود');
  await app.act(async () => { addBtn.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true })); });
}

// ── أ) المستخدم رفض التحذير: مفيش سطر ───────────────────────────────────
confirmAnswer = false;
await addLineOnce();
const warn = confirms.find((c) => c.includes('أكتر من المخزون'));
assert.ok(warn, 'تحذير البيع أكتر من المخزون ظهر قبل الإضافة: ' + JSON.stringify(confirms));
assert.ok(warn!.includes('المتاح'), 'التحذير بيسمّي المتاح: ' + warn);
assert.ok(warn!.includes('المطلوب'), 'والتحذير بيسمّي المطلوب: ' + warn);
assert.ok(warn!.includes('الفرق'), 'والفرق: ' + warn);
assert.ok(warn!.includes('فاتورة شراء'), 'وبيقول إن المخزون بييجي من فاتورة شراء: ' + warn);
assert.ok(warn!.includes('بضاعة أول المدة'), 'وإن البضاعة القديمة من «بضاعة أول المدة»: ' + warn);
assert.ok(warn!.includes('رصيد سالب'), 'وبيقول إن الرصيد هينزل سالب وهيتعلّم «محتاج جرد»: ' + warn);
assert.strictEqual(D().querySelectorAll('tbody tr').length, 0, 'الرفض بيمنع إضافة السطر — مفيش سطر اتضاف');

// ── ب) المستخدم أكّد: السطر بيتضاف ─────────────────────────────────────
confirmAnswer = true;
await addLineOnce();
assert.strictEqual(D().querySelectorAll('tbody tr').length, 1, 'التأكيد بيسمح بإضافة السطر (البيع أكتر من المخزون مسموح)');
await app.unmount();

console.log('PASS E112: البيع أكتر من المخزون بيحذّر ويسمّي المتاح/المطلوب/الفرق والحل، والسطر بيتضاف بعد التأكيد بس');
