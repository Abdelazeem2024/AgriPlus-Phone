/**
 * E273 (R37 / C-15 من باب الموظف): تحذير «بيع بأقل من التكلفة» لازم يظهر **من شاشة
 * إنشاء الفاتورة**، مش من المتجر بس.
 *
 * ليه اتحوّل: حارس المتجر (`e270`) كان أخضر، والمراجع قاس من الشاشة: بيع وحدة بـ١٠
 * وتكلفتها ٦٠ ⇒ اتحفظ بصفر تنبيهات. الفرق: في الشاشة التكلفة كانت **مجهولة**
 * (مفيش طبقة، وفيه سعر شراء مسجَّل ٦٠) فشرط `costAtSale != null` ماكانش بيتحقق.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
// كاش المتجر في الذاكرة بيفضل بين السيناريوهات — بنصفّره عشان كل واحد يبدأ من بذره
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const D = () => (globalThis as any).document;
const Win = () => (globalThis as any).window;
const setVal = (el: any, v: string) => {
  Object.getOwnPropertyDescriptor(Win().HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new (Win().Event)('input', { bubbles: true }));
};
const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const NewInvoice = (await import('../../src/pages/NewInvoice')).default;
const Wrap = () => React.createElement(MemoryRouter, null, React.createElement(NewInvoice));

async function runSale(opts: { withLayer: boolean; unitPrice: number; confirmAnswer: boolean }) {
  const seeded = makeData({
    customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
    products: [{ id: 'p1', name: 'مانكوزيب', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
      purchasePrice: 60, salePrice: opts.unitPrice, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
    inventoryLayers: opts.withLayer ? [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 'r1', date: '2026-11-01' }] : []
  });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seeded)));
  const confirms: string[] = [];
  const alerts: string[] = [];
  Win().alert = (m: string) => { alerts.push(String(m)); };
  // أول تأكيد («مفيش مبلغ مسدد») بنقوله آه؛ القرار بتاعنا بيتحكم في تحذير الخسارة بس
  Win().confirm = (m: string) => {
    confirms.push(String(m));
    if (/لم تدخل مبلغ/.test(String(m))) return true;
    return opts.confirmAnswer;
  };
  const app = await renderApp(Wrap);
  // العميل
  const cust = D().querySelector('input[placeholder="ابحث باسم العميل أو رقم الهاتف..."]');
  await app.act(async () => { setVal(cust, 'عميل'); });
  const opt = [...D().querySelectorAll('button')].find((b: any) => (b.textContent || '').trim().startsWith('عميل'));
  assert.ok(opt, 'العميل ظهر');
  await app.act(async () => { opt.dispatchEvent(new (Win().MouseEvent)('mousedown', { bubbles: true })); });
  // الصنف
  const search = D().querySelector('input[placeholder="اكتب أول حرف من اسم الصنف..."]');
  await app.act(async () => { setVal(search, 'مانكوزيب'); });
  const pOpt = [...D().querySelectorAll('button')].find((b: any) => /مخزون/.test(b.textContent || ''));
  assert.ok(pOpt, 'الصنف ظهر');
  await app.act(async () => { pOpt.dispatchEvent(new (Win().MouseEvent)('mousedown', { bubbles: true })); });
  const addBtn = [...D().querySelectorAll('button')].find((b: any) => /إضافة/.test(b.textContent || ''));
  await app.act(async () => { addBtn.dispatchEvent(new (Win().MouseEvent)('click', { bubbles: true })); });
  // خانة «مسدد الآن»: الشاشة بتسأل لو فاضية — بنكتب صفر صريح
  const paid = D().querySelector('input[placeholder="المبلغ المسدد من العميل الآن"]');
  if (paid) await app.act(async () => { setVal(paid, '0'); });
  const save = [...D().querySelectorAll('button')].find((b: any) => /حفظ فاتورة البيع/.test(b.textContent || ''));
  await app.act(async () => { save.dispatchEvent(new (Win().MouseEvent)('click', { bubbles: true })); });
  await app.act(async () => { await new Promise(r => setTimeout(r, 60)); });
  const saved = (savedData().invoices || []).length;
  await app.unmount();
  return { confirms, alerts, saved };
}

// ١) تكلفة معروفة (طبقة ٦٠) والبيع ١٠ ⇒ تحذير من الشاشة، و«إلغاء» مايحفظش
{
  const r = await runSale({ withLayer: true, unitPrice: 10, confirmAnswer: false });
  assert.ok(r.confirms.some(c => /أقل من التكلفة/.test(c)), `تحذير الخسارة ظهر من الشاشة — التنبيهات: ${r.confirms.join(' | ').slice(0, 150)}`);
  assert.strictEqual(r.saved, 0, 'و«إلغاء» مايحفظش الفاتورة');
}
// ٢) تكلفة مجهولة (مفيش طبقة) وسعر شراء مسجَّل ٦٠ والبيع ١٠ ⇒ تحذير كمان
{
  const r = await runSale({ withLayer: false, unitPrice: 10, confirmAnswer: false });
  assert.ok(r.confirms.some(c => /أقل من التكلفة|غير معروفة/.test(c)), `تحذير التكلفة المجهولة ظهر من الشاشة — التنبيهات: ${r.confirms.join(' | ').slice(0, 150)}`);
  assert.strictEqual(r.saved, 0, 'ومااتحفظتش');
}
// ٣) بيع مربح (١٠٠ مقابل تكلفة ٦٠) ⇒ مفيش تحذير خسارة
{
  const r = await runSale({ withLayer: true, unitPrice: 100, confirmAnswer: true });
  assert.ok(!r.confirms.some(c => /أقل من التكلفة/.test(c)), `بيع مربح بلا تحذير خسارة — التنبيهات: ${r.confirms.join(' | ').slice(0, 120)}`);
  assert.strictEqual(r.saved, 1, 'والفاتورة اتحفظت');
}
console.log('PASS E273: تحذير «أقل من التكلفة» بيظهر من شاشة الفاتورة (تكلفة معروفة ومجهولة)، وإلغاؤه بيمنع الحفظ');
