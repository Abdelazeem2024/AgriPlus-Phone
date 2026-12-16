/**
 * E279 (R38 / بضاعة أول المدة): قواعد الفلوس على **حفظ المسودة** مش على الاعتماد بس.
 *
 * العيب المقاس (المراجع على r37): تكلفة ٦٠٫٠٠٥ في سطر المسودة ⇒ «حفظ المسودة»
 * بيقبلها بلا كلمة، و«اعتماد المستند» هو اللي بيرفضها. يعني فلوس بثلاث خانات
 * تدخل المسودة وتفضل فيها، والرفض يبان في لحظة تانية كأنه عيب جديد.
 * نفس البوابة لازم تكون على مسار الحفظ.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { emptyOpeningLine } from '../../src/lib/openingStock';

const now = '2026-12-14T00:00:00.000Z';
const D = () => (globalThis as any).document;
const Win = () => (globalThis as any).window;
const setInput = (el: any, v: string) => {
  Object.getOwnPropertyDescriptor(Win().HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new (Win().Event)('input', { bubbles: true }));
};
const buttonWith = (re: RegExp) => [...D().querySelectorAll('button')].find((b: any) => re.test((b.textContent || '').trim()));

const seeded = makeData({
  products: [{ id: 'p1', name: 'مانكوزيب', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const alerts: string[] = [];
Win().alert = (m: string) => { alerts.push(String(m)); };
Win().confirm = () => true;

const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const OpeningStock = (await import('../../src/pages/OpeningStock')).default;
const Wrap = () => React.createElement(MemoryRouter, null, React.createElement(OpeningStock));
const app = await renderApp(Wrap);
const store = app.ctx() as any;

// ── ١) المتجر: مسودة بتكلفة ٦٠٫٠٠٥ مرفوضة، والمستند ما اتغيّرش ──
const doc = store.createOpeningDoc({ date: '2026-12-01', createdBy: 'اختبار' });
const line = { ...emptyOpeningLine('l1'), productId: 'p1', productName: 'مانكوزيب', quantity: 2, unitCost: 60.005, costKnown: true };
const bad = store.updateOpeningDoc(doc.id, { lines: [line] });
assert.strictEqual(bad.ok, false, `حفظ مسودة بتكلفة ٦٠٫٠٠٥ مرفوض — رجع ${JSON.stringify(bad)}`);
assert.ok(/خانتين عشريتين/.test(String(bad.error)), `ورسالة بتقول السبب — «${bad.error}»`);
const afterBad = (savedData().openingStockDocs || []).find((d: any) => d.id === doc.id);
assert.strictEqual((afterBad?.lines || []).length, 0, 'والمستند ما اتغيّرش (صفر سطور)');

const good = store.updateOpeningDoc(doc.id, { lines: [{ ...line, unitCost: 60.5 }] });
assert.strictEqual(good.ok, true, `وتكلفة ٦٠٫٥ بتتحفظ عادي — ${JSON.stringify(good)}`);
assert.strictEqual(Number((savedData().openingStockDocs || []).find((d: any) => d.id === doc.id).lines[0].unitCost), 60.5, 'وبالقيمة الصح');

// ── ٢) الشاشة: نفس البوابة من زرار «حفظ المسودة» ──
const newBtn = buttonWith(/مستند جديد/);
assert.ok(newBtn, 'زرار «مستند جديد» موجود');
await app.act(async () => { newBtn.dispatchEvent(new (Win().MouseEvent)('click', { bubbles: true })); });
const addLine = buttonWith(/^سطر$/);
assert.ok(addLine, 'زرار إضافة سطر موجود');
await app.act(async () => { addLine.dispatchEvent(new (Win().MouseEvent)('click', { bubbles: true })); });

const nameInput = D().querySelector('input[placeholder="اسم الصنف"]');
const costInput = D().querySelector('input[placeholder="التكلفة"]');
assert.ok(nameInput && costInput, 'سطر المسودة فيه خانة الصنف وخانة التكلفة');
await app.act(async () => { setInput(nameInput, 'مانكوزيب'); });
// «60.005» في الشاشة بتتقرأ كالتباس (٦٠٫٠٠٥ ولا ٦٠٠٠٥؟) والشاشة بتسأل — فبنكتب
// رقم مافيهوش لبس وله ٣ خانات: ١٢٣٤٫٠٠٥
await app.act(async () => { setInput(costInput, '1234.005'); });

const saveBtn = buttonWith(/حفظ المسودة/);
assert.ok(saveBtn, 'زرار «حفظ المسودة» موجود');
const alertsBefore = alerts.length;
await app.act(async () => { saveBtn.dispatchEvent(new (Win().MouseEvent)('click', { bubbles: true })); });

const screenAlerts = alerts.slice(alertsBefore);

assert.ok(screenAlerts.some(a => /خانتين عشريتين/.test(a)), `الشاشة رفضت وقالت السبب — ${screenAlerts.join(' | ').slice(0, 200)}`);
const draftAfter = (savedData().openingStockDocs || []).slice(-1)[0];
const savedCost = draftAfter?.lines?.[0]?.unitCost;
assert.ok(savedCost !== 1234.005, `والتكلفة ١٢٣٤٫٠٠٥ مااتحفظتش من الشاشة — المحفوظ: ${JSON.stringify(savedCost)}`);
await app.unmount();
console.log('PASS E279: تكلفة بثلاث خانات بتترفض على «حفظ المسودة» من المتجر ومن الشاشة، و٦٠٫٥ بتتحفظ');
