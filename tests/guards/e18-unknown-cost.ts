/**
 * E18: التكلفة غير المسجَّلة تظهر «غير معروفة» لا صفراً، والربح لا يُعرض
 * كأنه رقم مؤكد.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{
    id: 'p1', name: 'صنف بلا تكلفة', tradeName: '', activeIngredient: '', concentration: '', company: '',
    unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 10,
    category: 'insecticide', notes: '', createdAt: now, updatedAt: now
  }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
let ok = false;
await app.act(async () => {
  ok = app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف بلا تكلفة', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200, notes: '', date: '2026-12-12'
  });
});
assert.strictEqual(ok, true);
const inv = savedData().invoices[0];
assert.strictEqual(inv.items[0].costAtSale, null, 'التكلفة المجهولة يجب أن تُخزَّن null لا صفراً');

const { understandAndExecute } = await import('../../src/lib/aiEngine');
// U-15: تعيين + فتح قبل سؤال المساعد عن الربح
await app.act(async () => { app.ctx().updateSettings({ profitPassword: 'pbkdf2$seed' }); });
(await import('../../src/lib/profitGate')).unlockProfit();
const answer = understandAndExecute('صافي الربح كل الفترات', savedData());
assert.ok(String(answer.summary).includes('غير معروف'), 'المساعد يجب أن يقول إن الربح غير معروف');
// R31 (قرار المالك ١٤ ديسمبر): النص بقى «غير معروف (مفيش جزء معروف — ناقص N وحدة)».
// النية زي ما هي (مفيش رقم مخترع)، والصيغة اتوسّعت عشان تقول الوحدات المجهولة.
const unknownStat = String(answer.stats?.find(s => s.label === 'صافي الربح')?.value || '');
assert.ok(/^غير معروف(?!\s*[\d٠-٩])/.test(unknownStat), `الربح «غير معروف» ومفيش رقم ملزوق بعدها (مش «غير معروف ١٠٠٠») — طلع «${unknownStat}»`);
assert.ok(/ناقص 2 وحدة/.test(unknownStat), `وبيقول ناقص وحدتين — طلع «${unknownStat}»`);
console.log('PASS E18: التكلفة المجهولة null والربح «غير معروف»');
await app.unmount();
