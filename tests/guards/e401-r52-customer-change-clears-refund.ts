/**
 * E401 (r52 / AGP-127): تغيير العميل بيسيب المسترد مكتوب.
 * المقاس على r51: مرتجع لعميل «أ» بمسترد ٥٠، وبعد تحويل العميل لـ«ب» المسترد
 * فضل ٥٠ (`CustomerReturns.tsx` بيصفّر `invoiceId` بس) ⇒ كاش محسوب لعميل تاني.
 * الحارس بيدخل من الشاشة نفسها: يختار عميل، يكتب ٥٠، يغيّر العميل، ويقيس الخانة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  customers: [
    { id: 'c1', name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now },
    { id: 'c2', name: 'بدر', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }
  ],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }]
})) } });
const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const Page: any = (await import('../../src/pages/CustomerReturns')).default;
const Wrapper = () => React.createElement(MemoryRouter, null, React.createElement(Page, null));
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;
const app = await renderApp(Wrapper);
const doc: any = (globalThis as any).document;

const setValue = async (el: any, value: string) => {
  const proto = el.constructor.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  setter.call(el, value);
  await app.act(async () => {
    el.dispatchEvent(new (globalThis as any).Event('input', { bubbles: true }));
    el.dispatchEvent(new (globalThis as any).Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 30));
  });
};

// افتح نافذة «تسجيل مرتجع»
const openBtn = Array.from(doc.querySelectorAll('button')).find((b: any) => /تسجيل مرتجع|مرتجع جديد|إضافة مرتجع/.test(String(b.textContent || ''))) as any;
assert.ok(openBtn, 'فيه زرار يفتح تسجيل مرتجع');
await app.act(async () => { openBtn.click(); await new Promise(r => setTimeout(r, 40)); });

const selects = Array.from(doc.querySelectorAll('select')) as any[];
const select = selects.find((el: any) => Array.from(el.options || []).some((o: any) => String(o.textContent).includes('أحمد')));
assert.ok(select, 'نافذة المرتجع فيها اختيار العميل (عدد القوايم: ' + selects.length + ')');
await setValue(select, 'c1');

const numInputs = Array.from(doc.querySelectorAll('input[data-num-input="1"]')) as any[];
const refundInput = numInputs.find((el: any) => /المسترد/.test(String(el.closest('div')?.textContent || '')));
assert.ok(refundInput, 'وفيها خانة المبلغ المسترد (خانات الأرقام: ' + numInputs.length + ')');
await setValue(refundInput, '50');
assert.strictEqual(String(refundInput.value), '50', 'المسترد اتكتب ٥٠');

// غيّر العميل — زي المستخدم: الخانة بتفقد التركيز الأول
await app.act(async () => {
  refundInput.blur();
  refundInput.dispatchEvent(new (globalThis as any).Event('focusout', { bubbles: true }));
  refundInput.dispatchEvent(new (globalThis as any).Event('blur', { bubbles: true }));
  await new Promise(r => setTimeout(r, 30));
});
await setValue(select, 'c2');
const after = String(refundInput.value || '');
assert.ok(after === '' || after === '0',
  `المسترد لازم يتصفّر مع تغيير العميل — فضل «${after}»`);
console.log('PASS e401: تغيير العميل بيصفّر المسترد من الشاشة نفسها');
