/**
 * E129: كارت «قيمة المخزون» في لوحة التحكم مقاس بالأرقام، مش متأكَّد بالكلام.
 *
 * السيناريو اللي بيحميه الحارس: محل دخل بضاعة أول المدة (10 وحدات بتكلفة 12،
 * و4 وحدات تكلفتها مش معروفة)، وباع 3 وحدات. المفروض:
 *  - القيمة المعروفة = 7 × 12 = 84 (البيع خصم من الطبقة الأولى)
 *  - الـ4 وحدات المجهولة ظاهرة كعدد، ومستبعدة من القيمة
 *  - والكارت على الشاشة بيعرض نفس الرقم، مش رقم تاني
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { valuationSummary } from '../../src/lib/stockValue';
import { hashPassword } from '../../src/lib/password';
import { profitGateLocked, unlockProfit, lockProfit, PROFIT_LOCKED_LABEL } from '../../src/lib/profitGate';
import { formatCurrency } from '../../src/lib/utils';

const now = '2026-12-01T00:00:00.000Z';
const product = (id: string, name: string) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0,
  category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now
});
const line = (over: Record<string, unknown> = {}) => ({
  id: `l-${Math.random().toString(36).slice(2, 8)}`,
  productId: 'p1', productName: 'صنف 1', unit: 'عبوة', quantity: 10,
  unitCost: 12, costKnown: true, supplierCompany: '', representativeId: '',
  representativeName: '', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي',
  ...over
});

// U-15: كلمة أرباح معيّنة والجلسة مقفولة افتراضيًا — الكارت مقنّع الأول،
// وبعد الفتح يعرض الرقم نفسه (الحساب ما اتغيّرش، البوابة بس).
lockProfit();
const seeded = makeData({
  settings: { name: 'شركة المبادر', phone: '', address: '', currency: 'ج.م',
    profitPassword: await hashPassword('كلمة-المحل-9'), profitRecoveryHash: 'pbkdf2$seed' },
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [product('p1', 'صنف 1'), product('p2', 'صنف 2')]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

let docId = '';
await app.act(async () => { docId = app.ctx().createOpeningDoc({ date: '2026-01-01' }).id; });
await app.act(async () => {
  app.ctx().updateOpeningDoc(docId, {
    lines: [
      line({ productId: 'p1', productName: 'صنف 1', quantity: 10, unitCost: 12 }),
      line({ productId: 'p2', productName: 'صنف 2', quantity: 4, unitCost: null, costKnown: false })
    ]
  });
});
await app.act(async () => { assert.strictEqual(app.ctx().approveOpeningDoc(docId).ok, true, 'الاعتماد نجح'); });

// قبل البيع: 120 معروف + 4 وحدات مجهولة
let v = valuationSummary(savedData().products, savedData().inventoryLayers);
assert.strictEqual(v.value, 120, `قبل البيع القيمة 10×12 = 120، طلعت ${v.value}`);
assert.strictEqual(v.unknownQty, 4, 'والكمية المجهولة 4');

// بيع 3 وحدات من الصنف المعروف
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف 1', quantity: 3, unitPrice: 25, total: 75 }],
    subtotal: 75, discount: 0, total: 75, notes: '', date: '2026-02-01'
  });
});

const after = savedData();
v = valuationSummary(after.products, after.inventoryLayers);
assert.strictEqual(v.value, 84, `بعد بيع 3: القيمة = 7×12 = 84، طلعت ${v.value}`);
assert.strictEqual(v.knownQty, 7, 'والكمية المعروفة 7');
assert.strictEqual(v.unknownQty, 4, 'والمجهولة 4 — ما اتحسبتش صفر ولا اختفت');
assert.strictEqual(v.hasUnknown, true, 'والكارت لازم يقول إن فيه جزء مجهول');

// مجموع الكميات على الرف = 11 (7 معروفة + 4 مجهولة)
assert.strictEqual(after.products.find((p: any) => p.id === 'p1').currentStock, 7, 'رصيد صنف 1 = 7');
assert.strictEqual(after.products.find((p: any) => p.id === 'p2').currentStock, 4, 'رصيد صنف 2 = 4');
assert.strictEqual(v.knownQty + v.unknownQty, 11, 'التقييم بيغطي 11 وحدة، مفيش كمية ضايعة');

// والكارت على الشاشة بيعرض نفس الرقم
const { HashRouter } = await import('react-router-dom');
const { default: Dashboard } = await import('../../src/pages/Dashboard');
const React = await import('react');
assert.strictEqual(profitGateLocked(savedData().settings), true, 'U-15: مقفول قبل الفتح رغم تعيين الكلمة');
let app2 = await renderApp(function Wrapper() {
  return React.createElement(HashRouter, null, React.createElement(Dashboard, null));
});
let text = (globalThis as any).document.body.textContent as string;
assert.ok(text.includes(PROFIT_LOCKED_LABEL), 'U-15: قيمة المخزون مقنّعة قبل الفتح');
assert.ok(!text.includes(formatCurrency(84)), 'U-15: رقم 84 مش ظاهر قبل الفتح');
await app2.unmount();
unlockProfit();
assert.strictEqual(profitGateLocked(savedData().settings), false, 'بعد الفتح البوابة مفتوحة');
app2 = await renderApp(function Wrapper() {
  return React.createElement(HashRouter, null, React.createElement(Dashboard, null));
});
text = (globalThis as any).document.body.textContent as string;
assert.ok(text.includes('قيمة المخزون'), 'كارت قيمة المخزون ظاهر في لوحة التحكم');
const shown = formatCurrency(84);
assert.ok(text.includes(shown), `الكارت بيعرض ${shown}، والمكتوب: ${text.slice(0, 400)}`);
assert.ok(text.includes('4 وحدة تكلفتها غير معروفة'), 'وبيقول إن 4 وحدات تكلفتها غير معروفة ومستبعدة');
assert.ok(text.includes('مستبعدة من القيمة'), 'وبيوضّح إنها مستبعدة، مش صفر');

await app2.unmount();
await app.unmount();
console.log('PASS E129: كارت قيمة المخزون = 84 بالحساب (7×12) بعد بيع 3، و4 وحدات مجهولة ظاهرة ومستبعدة — مقاس بالأرقام');
