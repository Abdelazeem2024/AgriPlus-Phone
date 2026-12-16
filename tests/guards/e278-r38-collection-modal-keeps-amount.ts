/**
 * E278 (R38 / B-11 من الشاشة): نافذة التحصيل ما تقفلش وتفضّي الخانات غير لما
 * المتجر يقول إنه حفظ.
 *
 * العيب المقاس (المراجع على r37): تحصيل ٥٠٫٠٠٥ ⇒ المتجر رفض والرسالة ظهرت،
 * بس النافذة **قفلت** والمبلغ اللي كتبه الموظف ضاع. السبب: `submit` كان
 * بينادي `addCollection` وبعدها `setShow(false)` على طول، بلا فحص للنتيجة.
 * باقي التلات شاشات (استلام · مرتجع مندوب · مرتجع عميل) اتصلحوا في r37 بـ
 * `if (!saved) return;` — التحصيلات كانت الوحيدة الباقية.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const D = () => (globalThis as any).document;
const Win = () => (globalThis as any).window;
const setInput = (el: any, v: string) => {
  Object.getOwnPropertyDescriptor(Win().HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new (Win().Event)('input', { bubbles: true }));
};
const setSelect = (el: any, v: string) => {
  Object.getOwnPropertyDescriptor(Win().HTMLSelectElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new (Win().Event)('change', { bubbles: true }));
};
const buttonWith = (re: RegExp) => [...D().querySelectorAll('button')].find((b: any) => re.test((b.textContent || '').trim()));

const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  // فاتورة مفتوحة — من غيرها المتجر بيرفض التحصيل «على الفواتير» (قاعدة قائمة)
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200, paid: 0, remaining: 200, notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const alerts: string[] = [];
Win().alert = (m: string) => { alerts.push(String(m)); };
Win().confirm = () => true;

const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const Collections = (await import('../../src/pages/Collections')).default;
const Wrap = () => React.createElement(MemoryRouter, null, React.createElement(Collections));
const app = await renderApp(Wrap);

const amountInput = () => D().querySelector('input[placeholder="المبلغ"]');
const openForm = async () => {
  const open = buttonWith(/تسجيل تحصيل/);
  assert.ok(open, 'زرار «تسجيل تحصيل» موجود');
  await app.act(async () => { open.dispatchEvent(new (Win().MouseEvent)('click', { bubbles: true })); });
  assert.ok(amountInput(), 'النافذة فتحت وفيها خانة المبلغ');
};
const submitForm = async () => {
  const form = D().querySelector('form');
  assert.ok(form, 'النموذج موجود');
  await app.act(async () => { form.dispatchEvent(new (Win().Event)('submit', { bubbles: true, cancelable: true })); });
  // جودة حارس (١٦ ديسمبر): القراءة من التخزين بعد الـsubmit كانت على طول — تحت
  // حمل المعالج الحفظ ممكن ما يكونش خلص. مهلة قصيرة بتخلّي «اتسجل» و«ماتسجلش»
  // الاتنين مقاسين على حالة مستقرة.
  await app.act(async () => { await new Promise(r => setTimeout(r, 150)); });
};

// ── ١) مبلغ بخانتين عشريتين وزيادة: المتجر بيرفض ⇒ النافذة تفضل مفتوحة والمبلغ مكانه ──
await openForm();
const sel = D().querySelector('select');
await app.act(async () => { setSelect(sel, 'c1'); });
await app.act(async () => { setInput(amountInput(), '50.005'); });
await submitForm();

// بوابة خانة الفلوس (invalidMoneyText) بترفض 50.005 قبل المتجر برسالة «مش رقم»
assert.ok(alerts.some(a => /خانتين عشريتين|مش رقم/.test(a)), `رسالة الرفض ظهرت — التنبيهات: ${alerts.join(' | ').slice(0, 200)}`);
assert.strictEqual((savedData().collections || []).length, 0, 'مافيش تحصيل اتسجل');
assert.ok(amountInput(), 'النافذة لسه مفتوحة بعد الرفض (خانة المبلغ موجودة)');
assert.strictEqual(String((amountInput() as any).value), '50.005', `والمبلغ اللي كتبه الموظف لسه مكانه — طلع «${(amountInput() as any).value}»`);

// ── ٢) نفس النافذة بمبلغ سليم: بتتحفظ وتقفل ──
await app.act(async () => { setInput(amountInput(), '50'); });
await submitForm();

assert.strictEqual((savedData().collections || []).length, 1, 'التحصيل السليم اتسجل');
assert.strictEqual(Number(savedData().collections[0].amount), 50, 'بمبلغ ٥٠');
assert.strictEqual(amountInput(), null, 'والنافذة قفلت بعد الحفظ');
await app.unmount();
console.log('PASS E278: نافذة التحصيل ما تقفلش ولا تفضّي المبلغ لما المتجر يرفض، وبتقفل بعد الحفظ بس');
