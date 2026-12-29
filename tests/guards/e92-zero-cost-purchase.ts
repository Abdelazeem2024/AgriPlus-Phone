/**
 * E92: بند استلام سعره صفر (أو فاضي) مش تكلفة صفر حقيقية.
 *
 * اللي كان بيحصل: بضاعة بتوصل 10 وحدات وسعر الشراء متسايب على صفر، فبتتكوّن
 * طبقة تكلفتها 0. البيع بعدها بياخد من الطبقة دي بـ costAtSale = 0، ومحرك
 * التكلفة بيشوف 0 فيقول «معروف» — فيطلع ربح كامل قيمة البيع وحالته معروفة.
 * والفرق بين «مش عارف» و«غلط واثق» كان حقل واحد متسايب على القيمة الافتراضية.
 *
 * الحارس ده بيمشي المسار الحقيقي: استلام بضاعة بالسعر الافتراضي، ثم بيع منها،
 * ويشوف اللي اتخزن في الفاتورة. وفيه حالة ضبط: استلام بسعر مسجَّل لازم يفضل
 * معروف بنفس السعر — عشان الإصلاح مايبقاش بيحوّل كل حاجة لمجهولة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const product = (id: string, name: string, purchasePrice: number) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice, salePrice: 100, minStock: 0, currentStock: 0,
  category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now
});

const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [product('p-zero', 'صنف سعره متسايب صفر', 0), product('p-known', 'صنف سعره مسجَّل', 0)]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

// 1) استلام 10 من الصنفين: الأول بسعر صفر (الافتراضي)، والتاني بسعر 30 مسجَّل
await app.act(async () => {
  app.ctx().addStockReceipt({
    representativeId: '', representativeName: 'مورد', date: '2026-12-01', notes: '',
    items: [
      { productId: 'p-zero', productName: 'صنف سعره متسايب صفر', quantity: 10, unitCost: 0 },
      { productId: 'p-known', productName: 'صنف سعره مسجَّل', quantity: 10, unitCost: 30 }
    ]
  } as any);
});
const receipt = savedData().stockReceipts[0];
assert.ok(receipt, 'الاستلام اتسجّل');
assert.strictEqual(receipt.totalValue, 300, 'إجمالي الاستلام = 0×10 + 30×10 = 300، من غير أي رقم مخترع');

// 2) بيع وحدتين من كل صنف
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [
      { productId: 'p-zero', productName: 'صنف سعره متسايب صفر', quantity: 2, unitPrice: 100, total: 200 },
      { productId: 'p-known', productName: 'صنف سعره مسجَّل', quantity: 2, unitPrice: 100, total: 200 }
    ],
    subtotal: 400, discount: 0, total: 400, notes: '', date: '2026-12-12'
  });
});
const inv = savedData().invoices[0];
assert.ok(inv, 'الفاتورة اتسجّلت');
const zeroLine = inv.items.find((i: any) => i.productId === 'p-zero') as any;
const knownLine = inv.items.find((i: any) => i.productId === 'p-known') as any;

// ده العيب نفسه: قبل الإصلاح كان costAtSale = 0 و costShortfallQty = undefined
assert.strictEqual(zeroLine.costAtSale, null,
  `بند اتغذّى من استلام سعره صفر لازم تكلفته تبقى غير معروفة، طلعت ${JSON.stringify(zeroLine.costAtSale)}`);
assert.strictEqual(zeroLine.costShortfallQty, 2, 'والكمية اللي تكلفتها مش مسجَّلة بتتقال (2)');

// حالة الضبط: السعر المسجَّل مايتلمسش
assert.strictEqual(knownLine.costAtSale, 30, `السعر المسجَّل 30 لازم يفضل 30، طلع ${JSON.stringify(knownLine.costAtSale)}`);
assert.ok(!knownLine.costShortfallQty, 'ومفيش نقص تكلفة في البند اللي سعره مسجَّل');

// 3) الربح على مستوى الشاشة: البند المجهول بيخلي الربح غير معروف، مش 400
const { understandAndExecute } = await import('../../src/lib/aiEngine');
// U-15: تعيين + فتح قبل سؤال المساعد عن الربح
await app.act(async () => { app.ctx().updateSettings({ profitPassword: 'pbkdf2$seed' }); });
(await import('../../src/lib/profitGate')).unlockProfit();
const answer = understandAndExecute('صافي الربح كل الفترات', savedData());
// R31 (قرار المالك ١٤ ديسمبر): «غير معروف (المعروف X — ناقص N وحدة)» بدل الكلمة لوحدها.
// النية زي ما هي: الرقم مايتقدمش كأنه كامل.
const zeroStat = String(answer.stats?.find(s => s.label === 'صافي الربح')?.value || '');
assert.ok(/^غير معروف(?!\s*[\d٠-٩])/.test(zeroStat),
  `الربح لازم يبقى غير معروف بلا رقم ملزوق بعدها طول ما فيه بند بلا تكلفة — طلع «${zeroStat}»`);
assert.ok(/ناقص 2 وحدة/.test(zeroStat), `وبيقول الوحدتين المجهولتين — طلع «${zeroStat}»`);

// 4) الاستلام سعره صفر مايتصلّحش لوحده ولا بيتخترع رقم
assert.strictEqual(savedData().stockReceipts[0].items[0].unitCost, 0, 'سعر الاستلام زي ما هو، مش مخترع');

await app.unmount();
console.log('PASS E92: الاستلام بسعر صفر بيدي تكلفة غير معروفة على البيع، والسعر المسجَّل مايتغيّرش');
