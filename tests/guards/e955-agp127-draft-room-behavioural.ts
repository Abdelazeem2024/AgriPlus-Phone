/**
 * E955 (AGP-127): دليل **سلوكي** على العيب — «المتاح للإرجاع» في نموذج المرتجع
 * كان بيكبر أكتر من الحقيقي لما يكون فيه مرتجع محفوظ على نفس السطر.
 *
 * المقاس على r59d: سطر فاتورة ٥، وفيه مرتجع محفوظ ساري ٣ على نفس السطر.
 * المستخدم يطلب إضافة ٥ ⇒ الشاشة القديمة المتاح عندها = ٥ (بتخصم بنود النموذج
 * بس) فبتضيف ٥ من غير أي تنبيه، والمتاح الحقيقي ٢. الشاشة المصحّحة بتضيف ٢
 * وبتقول للمستخدم إن المتاح ٢.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
setupDom({
  storage: {
    'agri-plus-data': JSON.stringify(makeData({
      customers: [{ id: 'c1', name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active',
        openingBalance: 0, createdAt: now, updatedAt: now }],
      products: [{ id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '',
        unit: 'شيكارة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'fertilizer',
        notes: '', createdAt: now, updatedAt: now }],
      invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-01',
        items: [{ productId: 'p1', productName: 'يوريا', quantity: 5, unitPrice: 100, total: 500 }],
        subtotal: 500, discount: 0, total: 500, paid: 500, remaining: 0, notes: '', createdAt: now, updatedAt: now }],
      returns: [{ id: 'ret1', invoiceId: 'inv1', customerId: 'c1', customerName: 'أحمد',
        items: [{ productId: 'p1', productName: 'يوريا', quantity: 3, unitPrice: 100, total: 300, lineIndex: 0 }],
        total: 300, totalCost: 180, refundAmount: 300, date: '2026-12-05', notes: '', createdAt: now, updatedAt: now }]
    }))
  }
});

const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const Page: any = (await import('../../src/pages/CustomerReturns')).default;
const Wrapper = () => React.createElement(MemoryRouter, null, React.createElement(Page, null));
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: any) => { alerts.push(String(m)); };
W().confirm = () => true;

const app = await renderApp(Wrapper);
const doc: any = (globalThis as any).document;
const Str = (v: any) => String(v || '');

const setNative = async (el: any, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value')!.set!;
  await app.act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new (globalThis as any).Event('input', { bubbles: true }));
    el.dispatchEvent(new (globalThis as any).Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 30));
  });
};

// ── نفتح «تسجيل مرتجع» ──
const openBtn = Array.from(doc.querySelectorAll('button')).find((b: any) => /تسجيل مرتجع/.test(Str(b.textContent))) as any;
assert.ok(openBtn, 'زر «تسجيل مرتجع» موجود');
await app.act(async () => { openBtn.click(); await new Promise(r => setTimeout(r, 40)); });

// ── العميل والفاتورة ──
const selects = Array.from(doc.querySelectorAll('select')) as any[];
const custSel = selects.find((el: any) => Array.from(el.options || []).some((o: any) => Str((o as any).value) === 'c1'));
assert.ok(custSel, 'اختيار العميل موجود');
await setNative(custSel, 'c1');
const invSel = Array.from(doc.querySelectorAll('select')).find((el: any) =>
  Array.from((el as any).options || []).some((o: any) => Str((o as any).value) === 'inv1')) as any;
assert.ok(invSel, 'اختيار الفاتورة موجود');
await setNative(invSel, 'inv1');

// ── الصنف ──
const search = Array.from(doc.querySelectorAll('input')).find((el: any) => /ابحث عن صنف/.test(Str(el.placeholder))) as any;
assert.ok(search, 'خانة بحث الصنف موجودة');
await setNative(search, 'يوريا');
const pick = Array.from(doc.querySelectorAll('button, li, div[role="option"]'))
  .filter((el: any) => /يوريا/.test(Str(el.textContent)) && !/×/.test(Str(el.textContent)) && !/إضافة/.test(Str(el.textContent)))
  .pop() as any;
assert.ok(pick, 'الصنف ظهر في القايمة');
await app.act(async () => {
  pick.dispatchEvent(new (globalThis as any).MouseEvent('mousedown', { bubbles: true }));
  pick.dispatchEvent(new (globalThis as any).MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 40));
});

// ── الكمية ٥ ثم «إضافة» ──
const qtyInput = Array.from(doc.querySelectorAll('input[data-num-input="1"]')).find((el: any) => /الكمية/.test(Str(el.placeholder))) as any;
assert.ok(qtyInput, 'خانة الكمية موجودة');
await setNative(qtyInput, '5');
const addBtn = Array.from(doc.querySelectorAll('button')).find((b: any) => Str(b.textContent).trim() === 'إضافة') as any;
assert.ok(addBtn, 'زر «إضافة» موجود');
alerts.length = 0;
await app.act(async () => { addBtn.click(); await new Promise(r => setTimeout(r, 60)); });

if (process.env.DBG) {
  console.log('DBG alerts', JSON.stringify(alerts));
  console.log('DBG lists', JSON.stringify(Array.from(doc.querySelectorAll('ul li')).map((l:any)=>Str(l.textContent)).slice(0,10)));
  console.log('DBG inputs', JSON.stringify(Array.from(doc.querySelectorAll('input')).map((e:any)=>({ph:e.placeholder,v:e.value}))));
}
// ── ١) المتاح الحقيقي = ٥ − ٣ = ٢، والتنبيه لازم يقول ٢ ──
const trim = alerts.find(a => /متاحة للإرجاع/.test(a));
assert.ok(trim, `لازم يطلع تنبيه بالمتاح الحقيقي (٢) — التنبيهات: ${JSON.stringify(alerts)}`);
assert.ok(/٢|2/.test(trim!), `التنبيه لازم يقول المتاح ٢ — قال: ${trim}`);

// ── ٢) النموذج مايزيدش عن ٢ ──
const listTexts = Array.from(doc.querySelectorAll('ul li')).map((li: any) => Str(li.textContent)).filter(t => /يوريا/.test(t));
const rowText = listTexts.join(' | ');
assert.ok(/٢|2/.test(rowText), `سطر النموذج لازم يكون ٢ — السطور: ${rowText}`);
assert.ok(!/(^|[^\d])5([^\d]|$)/.test(rowText.replace(/100|500|300/g, '')), `سطر النموذج مايكونش ٥ — السطور: ${rowText}`);

await app.unmount();
console.log('PASS E955: «المتاح» في نموذج المرتجع بيخصم المرتجع المحفوظ — طلب ٥ على سطر فيه ٣ مرتجع ⇒ أضاف ٢ وقال ٢');
