/**
 * E268 (R35 / F-9): صفر أو سالب في خانة الكمية ⇒ **رفض برسالة**، مش تحويل صامت.
 * العيب المقاس: كتابة 0 ⇒ الخانة بقت 0.0001، و-1 ⇒ 0.0001 كمان، بدون أي رسالة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const D = () => (globalThis as any).document;
const Win = () => (globalThis as any).window;
const setVal = (el: any, v: string) => {
  Object.getOwnPropertyDescriptor(Win().HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new (Win().Event)('input', { bubbles: true }));
};
const blur = (el: any) => {
  el.dispatchEvent(new (Win().Event)('blur', { bubbles: false }));
  el.dispatchEvent(new (Win().Event)('focusout', { bubbles: true }));
};
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'مانكوزيب', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'كجم',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const alerts: string[] = [];
Win().alert = (m: string) => { alerts.push(String(m)); };
Win().confirm = () => true;
const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const NewInvoice = (await import('../../src/pages/NewInvoice')).default;
const Wrap = () => React.createElement(MemoryRouter, null, React.createElement(NewInvoice));
const app = await renderApp(Wrap);

const qtyField = () => {
  const addBtn = [...D().querySelectorAll('button')].find((b: any) => /إضافة/.test(b.textContent || ''));
  assert.ok(addBtn, 'زرار الإضافة موجود');
  const input = addBtn.parentElement.querySelector('input');
  assert.ok(input, 'خانة الكمية');
  return input;
};

for (const bad of ['0', '-1']) {
  const f = qtyField();
  await app.act(async () => { setVal(f, bad); });
  await app.act(async () => { blur(f); await new Promise(r => setTimeout(r, 20)); });
  const invalid = D().querySelector('[data-num-invalid="1"]');
  assert.ok(invalid, `كتابة «${bad}» بتطلع رسالة — مفيش رسالة`);
  assert.ok(/أكبر من صفر/.test(String(invalid.textContent || '')), `والرسالة بتقول الكمية لازم تكون أكبر من صفر — «${String(invalid.textContent || '').trim()}»`);
  assert.strictEqual(String(f.value), bad, `والنص اللي كتبه فضل «${bad}» مش اتحوّل لـ0.0001 — طلع «${f.value}»`);
}

// والحفظ مرفوض طالما الخانة فيها صفر
const search = D().querySelector('input[placeholder="ابحث باسم العميل أو رقم الهاتف..."]');
const custSearch = D().querySelectorAll('input')[0];
await app.act(async () => { setVal(custSearch, 'عميل'); });
const custOption = [...D().querySelectorAll('button')].find((b: any) => (b.textContent || '').trim().startsWith('عميل'));
if (custOption) await app.act(async () => { custOption.dispatchEvent(new (Win().MouseEvent)('mousedown', { bubbles: true })); });
const saveBtn = [...D().querySelectorAll('button')].find((b: any) => /حفظ فاتورة البيع/.test(b.textContent || ''));
assert.ok(saveBtn, 'زرار الحفظ موجود');
await app.act(async () => { saveBtn.dispatchEvent(new (Win().MouseEvent)('click', { bubbles: true })); });
await app.act(async () => { await new Promise(r => setTimeout(r, 50)); });
assert.strictEqual((savedData().invoices || []).length, 0, 'والفاتورة مااتحفظتش بخانة صفر');
await app.unmount();
console.log('PASS E268: صفر والسالب في خانة الكمية ⇒ رسالة «أكبر من صفر» والنص بيفضل زي ما هو والحفظ مرفوض');
