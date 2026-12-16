/**
 * E964 (E204 / AGP — خانات المرتجعات): «المبلغ المسترد» فيه نص مش رقم ⇒ **الحفظ
 * مرفوض** والخطأ بيظهر — مقاس بالسلوك على الصفحة الحقيقية، مش بالاسم.
 *
 * e204 القديم كان بيقرا نص الكود: بيتأكد إن `onInvalid={setRefundInvalid}` و
 * `invalidMoneyText()` **مكتوبين** في `CustomerReturns.tsx`. المكتوب مش الموصول:
 * لو الخانة مش بتبلّغ الحالة أو الحفظ مش بيفحصها، الحارس يفضل أخضر والمستخدم
 * يحفظ مبلغ صفر وهو مكتوب «abc».
 *
 * الحارس ده بيدوس الصفحة: بيكتب `abc` في خانة المبلغ المسترد، يدوس حفظ، ويتأكد
 * إن **مفيش مرتجع اتسجل** وإن الرسالة اسمها. والتحكم السالب: نفس الصفحة بخانة
 * فاضية مش بتطلع رسالة «مش رقم» (يعني الرفض جاي من الخانة نفسها مش من أي رفض عام).
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

console.log('E964 · e204 · «المبلغ المسترد» بنص مش رقم بيمنع الحفظ — سلوكي على الصفحة');

const now = '2026-12-15T00:00:00.000Z';
const seed: any = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }],
    subtotal: 500, discount: 0, total: 500, paid: 0, remaining: 500, notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });

const W = () => (globalThis as any).window;
const D = () => (globalThis as any).document;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = () => true;

const Page = (await import('../../src/pages/CustomerReturns')).default;
const app = await renderApp(Page);
const sleep = (ms: number) => app.act(async () => { await new Promise(r => setTimeout(r, ms)); });
await sleep(60);

const returns = () => (savedData()?.returns || []);

// النموذج بيظهر بعد ما تدوس «تسجيل مرتجع عميل»
const openBtn = [...D().querySelectorAll('button')].find((b: any) => /تسجيل مرتجع عميل/.test(b.textContent || ''));
assert.ok(openBtn, 'زرار «تسجيل مرتجع عميل» موجود');
await app.act(async () => { openBtn.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true })); });
await sleep(80);

// خانة «المبلغ المسترد نقداً للعميل»: الـlabel وبعده الـinput
const label = [...D().querySelectorAll('label')].find((l: any) => /المبلغ المسترد/.test(l.textContent || ''));
assert.ok(label, 'خانة «المبلغ المسترد نقداً للعميل» موجودة في الصفحة');
const refundInput: any = label.parentElement.querySelector('input');
assert.ok(refundInput, 'فيها input');
const form: any = D().querySelector('form');
assert.ok(form, 'الصفحة فيها نموذج حفظ');

const typeInto = async (el: any, v: string) => {
  await app.act(async () => {
    Object.getOwnPropertyDescriptor(W().HTMLInputElement.prototype, 'value')!.set!.call(el, v);
    el.dispatchEvent(new (W().Event)('input', { bubbles: true }));
  });
  await sleep(30);
};
const submit = async () => {
  await app.act(async () => { form.dispatchEvent(new (W().Event)('submit', { bubbles: true, cancelable: true })); });
  await sleep(150);
};

// ── ١) «abc» في المبلغ المسترد ⇒ مفيش حفظ + رسالة بتسمّي النص ──
const before = returns().length;
await typeInto(refundInput, 'abc');
await submit();
assert.strictEqual(returns().length, before,
  `نص مش رقم في «المبلغ المسترد» مايحفظش مرتجع — العدد قبل ${before} وبعد ${returns().length}`);
const bad = alerts.filter(a => /مش رقم/.test(a));
assert.ok(bad.length >= 1, 'وظهرت رسالة «مش رقم» — التنبيهات: ' + alerts.join(' | ').slice(0, 200));
assert.ok(bad.some(a => /abc/.test(a)), 'والرسالة بتسمّي اللي اتكتب (abc) — ' + bad.join(' | ').slice(0, 160));

// ── ٢) تحكّم سالب: خانة فاضية ⇒ مفيش رسالة «abc» تاني (الرفض من الخانة نفسها) ──
const alertsBefore = alerts.length;
await typeInto(refundInput, '');
await submit();
const newAlerts = alerts.slice(alertsBefore);
assert.ok(!newAlerts.some(a => /abc/.test(a)),
  'الخانة الفاضية مابتطلعش رسالة عن «abc» — الجديد: ' + newAlerts.join(' | ').slice(0, 200));
assert.strictEqual(returns().length, before, 'ولسه مفيش حفظ (الصفحة محتاجة عميل وبنود)');

await app.unmount();
console.log('PASS E964: «abc» في المبلغ المسترد منع الحفظ وطلع رسالة بتسمّيه، والخانة الفاضية مابتطلعش نفس الرفض');
