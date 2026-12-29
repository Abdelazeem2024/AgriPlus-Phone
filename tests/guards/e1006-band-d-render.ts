/**
 * Band D render simulation: مسودة ترجع، رجوع بتأكيد، إعدادات منتهية
 * مقيدة، بحث عام يوصل للسجل، أزرار PDF مخزون وطباعة فاتورة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';

process.env.NODE_ENV = 'test';
const D = () => (globalThis as any).document;
const W = () => (globalThis as any).window;

const data = makeData({
  customers: [{ id: 'c1', name: 'أحمد العميل', phone: '0100', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: '2026-01-01', updatedAt: '' }],
  representatives: [{ id: 'r1', name: 'مندوب الشركة', phone: '0111', company: 'شركة', region: '', notes: '', status: 'active', createdAt: '', updatedAt: '' }],
  products: Array.from({ length: 6 }, (_, i) => ({
    id: 'p' + i, name: 'صنف ' + i, tradeName: '', activeIngredient: '', concentration: '',
    company: '', unit: 'عبوة', purchasePrice: 50, salePrice: 100 + i, minStock: 1,
    currentStock: 100, category: 'insecticide', notes: '', createdAt: '', updatedAt: ''
  })),
  invoices: [{
    id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد العميل',
    items: [{ productId: 'p0', productName: 'صنف 0', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200, paid: 0, remaining: 200,
    date: '2026-12-01', notes: '', createdAt: '2026-12-01', updatedAt: ''
  }],
  trialStart: new Date(Date.now() - 40 * 86400000).toISOString(),
  trialPeriodDays: 30
});
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(data) } });

// مسودة ٦ سطور قبل فتح الشاشة (زي قفل/خلفية ٤٠ ثانية)
const draftLib: any = await import('../../src/lib/invoiceDraft');
await draftLib.saveInvoiceDraft({
  v: 1, requestId: 'req-render-1', savedAt: '', customerId: 'c1',
  customerName: 'أحمد العميل', customerSearch: 'أحمد العميل', date: '2026-12-29',
  discount: 0, paidNow: 0, paidDate: '2026-12-29', notes: '',
  items: Array.from({ length: 6 }, (_, i) => ({
    productId: 'p' + i, productName: 'صنف ' + i, quantity: 1,
    unitPrice: 100 + i, total: 100 + i
  })),
  productSearch: '', selectedProductId: '', qty: 1, unitPrice: 0
});

const React = await import('react');
const router: any = await import('react-router-dom');
let location = '';
function Probe() {
  location = router.useLocation().pathname + router.useLocation().search;
  return null;
}
const wrap = (el: any) => React.createElement(router.MemoryRouter, { initialEntries: ['/'] },
  React.createElement(Probe), el);

// ── إعدادات منتهية: تفعيل/تصدير/استرجاع بس ──
const Settings = (await import('../../src/pages/Settings')).default;
let app = await renderApp(() => wrap(React.createElement(Settings)));
await app.act(async () => { await new Promise(r => setTimeout(r, 30)); });
let text = D().body.textContent || '';
assert.ok(D().querySelector('[data-testid="settings-license-restricted"]'), 'U-16: لافتة تقييد');
assert.ok(text.includes('الترخيص') && text.includes('النسخ الاحتياطي'), 'U-16: تفعيل وتصدير ظاهرين');
assert.ok(!text.includes('حذف جميع البيانات'), 'U-16: لا مسح بعد الانتهاء');
assert.ok(!D().querySelector('[data-testid="check-for-updates"]'), 'U-16/U-21: لا تحديث بعد الانتهاء');
assert.ok(!text.includes('بيانات المحل'), 'U-16: لا تعديل بيانات محل');
await app.unmount();

// ── مسودة ترجع + رجوع بتأكيد ──
const NewInvoice = (await import('../../src/pages/NewInvoice')).default;
app = await renderApp(() => wrap(React.createElement(NewInvoice)));
await app.act(async () => { await new Promise(r => setTimeout(r, 60)); });
assert.ok(D().querySelector('[data-testid="invoice-draft-banner"]'), 'U-10: بانر مسودة');
text = D().body.textContent || '';
for (let i = 0; i < 6; i++) assert.ok(text.includes('صنف ' + i), 'U-10: سطر ' + i + ' رجع');
W().confirm = () => false;
await app.act(async () => {
  D().querySelector('[data-testid="invoice-cancel"]').click();
});
assert.ok(D().querySelector('[data-testid="invoice-draft-banner"]'), 'U-11: رفض التأكيد = بقاء');
assert.ok(await draftLib.loadInvoiceDraft(), 'U-11: مسودة باقية بعد الرفض');
W().confirm = () => true;
await app.act(async () => {
  D().querySelector('[data-testid="invoice-cancel"]').click();
});
assert.strictEqual(location, '/invoices', 'U-11: تأكيد = خروج');
assert.strictEqual(await draftLib.loadInvoiceDraft(), null, 'U-11: إلغاء مؤكد يمسح المسودة');
await app.unmount();

// ── بحث عام يوصل لكشف العميل ──
const GlobalSearch = (await import('../../src/components/GlobalSearch')).default;
app = await renderApp(() => wrap(React.createElement(GlobalSearch)));
const input = D().querySelector('input');
await app.act(async () => {
  const setter = Object.getOwnPropertyDescriptor(W().HTMLInputElement.prototype, 'value').set;
  setter.call(input, 'أحمد');
  input.dispatchEvent(new (W().Event)('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 30));
});
const result = [...D().querySelectorAll('div')]
  .filter((el: any) => el.textContent?.includes('أحمد العميل'))
  .sort((a: any, b: any) => a.textContent.length - b.textContent.length)[0];
assert.ok(result, 'U-17: نتيجة بحث ظاهرة');
await app.act(async () => {
  let el: any = result;
  while (el && location === '/') {
    el.dispatchEvent(new (W().MouseEvent)('mousedown', { bubbles: true }));
    el = el.parentElement;
  }
  await new Promise(r => setTimeout(r, 10));
});
assert.strictEqual(location, '/customers/c1/statement', 'U-17: فتح سجل العميل نفسه');
await app.unmount();

// ── PDF مخزون + طباعة فاتورة ──
const Reports = (await import('../../src/pages/Reports')).default;
app = await renderApp(() => wrap(React.createElement(Reports)));
assert.ok(D().querySelector('[data-testid="stock-pdf-export"]'), 'U-34: زر PDF مخزون');
await app.unmount();
const Invoices = (await import('../../src/pages/Invoices')).default;
app = await renderApp(() => wrap(React.createElement(Invoices)));
assert.ok(D().querySelector('[data-testid="invoice-print-inv1"]'), 'U-41: زر طباعة/مشاركة فاتورة');
await app.unmount();

console.log('e1006 band-d render: all assertions passed');
