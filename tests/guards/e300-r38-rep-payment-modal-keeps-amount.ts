/**
 * E300 (R38 / B-11): شاشة مدفوعات المندوبين ما تقفلش النافذة غير لما المتجر
 * يقول إنه حفظ.
 *
 * العيب المقاس (المراجع على r38): `submit` بينادي `addPayment`/`updatePayment`
 * وبعدها `setShow(false)` على طول، بلا فحص للنتيجة — دفعة مرفوضة (مبلغ بخانتين
 * عشريتين وزيادة، أو صف مش موجود) كانت بتضيع والنافذة تقفل كأنها نجحت.
 * التحصيلات والاستلام والمرتجعات اتصلحوا قبل كده — دي كانت الشاشة الباقية.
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
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', address: '', notes: '', createdAt: now, updatedAt: now }],
  payments: [{ id: 'pay1', representativeId: 'r1', representativeName: 'مندوب', amount: 100, date: '2026-12-10', notes: '', createdAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const alerts: string[] = [];
Win().alert = (m: string) => { alerts.push(String(m)); };
Win().confirm = () => true;

const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const RepPayments = (await import('../../src/pages/RepPayments')).default;
const Wrap = () => React.createElement(MemoryRouter, null, React.createElement(RepPayments));
const app = await renderApp(Wrap);

const amountInput = () => D().querySelector('input[placeholder="المبلغ"]');
const submitForm = async () => {
  const form = D().querySelector('form');
  assert.ok(form, 'النموذج موجود');
  await app.act(async () => { form.dispatchEvent(new (Win().Event)('submit', { bubbles: true, cancelable: true })); });
  // جودة حارس (١٦ ديسمبر): القراءة من التخزين بعد الـsubmit كانت على طول — تحت
  // حمل المعالج الحفظ ممكن ما يكونش خلص. مهلة قصيرة بتخلّي «اتسجل» و«ماتسجلش»
  // الاتنين مقاسين على حالة مستقرة.
  await app.act(async () => { await new Promise(r => setTimeout(r, 150)); });
};
const openAdd = async () => {
  const open = buttonWith(/تسجيل دفعة|دفعة جديدة|إضافة/);
  assert.ok(open, 'زرار إضافة الدفعة موجود');
  await app.act(async () => { open.dispatchEvent(new (Win().MouseEvent)('click', { bubbles: true })); });
  assert.ok(amountInput(), 'النافذة فتحت وفيها خانة المبلغ');
};

// ── ١) إضافة بمبلغ ٥٠٫٠٠٥: المتجر بيرفض ⇒ النافذة تفضل مفتوحة والمبلغ مكانه ──
await openAdd();
const sel = D().querySelector('select');
assert.ok(sel, 'خانة المندوب موجودة');
await app.act(async () => { setSelect(sel, 'r1'); });
await app.act(async () => { setInput(amountInput(), '50.005'); });
await submitForm();

// بوابة خانة الفلوس (invalidMoneyText) بترفض 50.005 قبل المتجر برسالة «مش رقم»
assert.ok(alerts.some(a => /خانتين عشريتين|مش رقم/.test(a)), `رسالة الرفض ظهرت — التنبيهات: ${alerts.join(' | ').slice(0, 200)}`);
assert.strictEqual((savedData().payments || []).length, 1, 'مافيش دفعة جديدة اتسجلت');
assert.ok(amountInput(), 'النافذة لسه مفتوحة بعد الرفض');
assert.strictEqual(String((amountInput() as any).value), '50.005', `والمبلغ لسه مكانه — طلع «${(amountInput() as any).value}»`);

// ── ٢) نفس النافذة بمبلغ سليم: بتتحفظ وتقفل ──
await app.act(async () => { setInput(amountInput(), '50'); });
await submitForm();
assert.strictEqual((savedData().payments || []).length, 2, 'الدفعة السليمة اتسجلت');
assert.strictEqual(Number(savedData().payments[1].amount), 50, 'بمبلغ ٥٠');
assert.strictEqual(amountInput(), null, 'والنافذة قفلت بعد الحفظ');

// ── ٣) تعديل دفعة لـ٥٠٫٠٠٥: المتجر بيرفض ⇒ النافذة تفضل مفتوحة والقيمة القديمة ما اتغيرتش ──
const editBtn = D().querySelector('button[title="تعديل"]');
assert.ok(editBtn, 'زرار تعديل الدفعة موجود');
await app.act(async () => { editBtn.dispatchEvent(new (Win().MouseEvent)('click', { bubbles: true })); });
assert.ok(amountInput(), 'نافذة التعديل فتحت');
const before = savedData().payments.map((x: any) => Number(x.amount)).join(',');
await app.act(async () => { setInput(amountInput(), '100.005'); });
await submitForm();
assert.strictEqual(savedData().payments.map((x: any) => Number(x.amount)).join(','), before, 'المبلغ ماتغيرش في المتجر بعد الرفض');
assert.ok(amountInput(), 'ونافذة التعديل لسه مفتوحة');

// ── ٤) تعديل بمبلغ سليم: بيتحفظ وتقفل ──
await app.act(async () => { setInput(amountInput(), '120.5'); });
await submitForm();
assert.ok(savedData().payments.some((x: any) => Math.abs(Number(x.amount) - 120.5) < 0.005), 'التعديل السليم اتسجل');
assert.strictEqual(amountInput(), null, 'ونافذة التعديل قفلت');

await app.unmount();
console.log('PASS E300: نافذة دفعات المندوب ما تقفلش ولا تضيّع المبلغ لما المتجر يرفض (إضافة وتعديل)');
