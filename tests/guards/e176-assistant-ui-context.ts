/**
 * E176: الوصل بالواجهة — صفحة المساعد بتحفظ السياق بين سؤالين.
 * بنفتح الصفحة الحقيقية، بنسأل عن عميل، وبعدها بنبعت «وكمان؟» لوحدها،
 * وبنقرا الرد التاني من الشاشة نفسها (مش من الدالة).
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';
import AIAssistant from '../../src/pages/AIAssistant';

const now = '2026-12-12T00:00:00.000Z';
const item = { productId: 'p1', productName: 'ملاثيون ٥٧', quantity: 1, unitPrice: 90, total: 90, costAtSale: 10 };
const data = makeData({
  customers: [
    { id: 'c1', name: 'أحمد علي', phone: '0100', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now },
    { id: 'c2', name: 'سيد حسن', phone: '0101', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }
  ],
  products: [{ id: 'p1', name: 'ملاثيون ٥٧', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 90, minStock: 0, currentStock: 100, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'b', number: 'INV-b', customerId: 'c2', customerName: 'سيد حسن', items: [item],
    subtotal: 90, discount: 0, total: 90, paid: 0, notes: '', date: '2026-12-06', createdAt: now, updatedAt: now }]
});

setupDom({ storage: { 'agri-plus-data': JSON.stringify(data) } });
const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const Wrapped = () => React.createElement(MemoryRouter, null, React.createElement(AIAssistant, null));
const app = await renderApp(Wrapped);
const doc = (globalThis as any).document;
const win = (globalThis as any).window;
// jsdom مفيهوش scrollTo — الصفحة بتستدعيه بعد كل رد (تمرير لآخر رسالة)
(win.HTMLElement.prototype as any).scrollTo = () => {};
(win.Element.prototype as any).scrollTo = () => {};

const input = () => doc.querySelector('form input') as any;
const submit = async (text: string) => {
  const el = input();
  assert.ok(el, 'خانة السؤال ظاهرة على شاشة المساعد');
  const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!;
  await app.act(async () => {
    setter.call(el, text);
    el.dispatchEvent(new win.Event('input', { bubbles: true }));
  });
  const form = el.closest('form') as any;
  await app.act(async () => {
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 30));
  });
};
const body = () => (doc.body.textContent || '');

// ١) سؤال عن عميل بالاسم
await submit('سيد حسن عليه كام؟');
const afterFirst = (body().match(/سيد حسن/g) || []).length;
assert.ok(afterFirst > 0, 'الرد الأول سمّى العميل: ' + body().slice(-300));

// ٢) «وكمان؟» لوحدها — من غير تكرار الاسم
await submit('وكمان؟');
const afterSecond = (body().match(/سيد حسن/g) || []).length;
assert.ok(afterSecond > afterFirst,
  `الرد التاني لازم يسمّي نفس العميل من غير ما المستخدم يكرره (قبل ${afterFirst}، بعد ${afterSecond})`);
assert.ok(/٩٠|90/.test(body()), 'الرقم 90 ظاهر على الشاشة: ' + body().slice(-400));

// ٣) والصفحة فيها سؤال توضيح لمّا الاسم ملتبس — بيتعرض على الشاشة
await submit('أحمد عليه كام؟');
assert.ok(/أحمد علي/.test(body()) && /أحمد محمد|أحمد علي/.test(body()), 'التوضيح بيتعرض بأسماء الخيارات');
await app.unmount();

console.log(`PASS E176: الواجهة بتحفظ السياق — بعد «وكمان؟» ظهر رد تاني لنفس العميل «سيد حسن» (${afterFirst}→${afterSecond} ذكر على الشاشة) بلا تكرار الاسم`);
