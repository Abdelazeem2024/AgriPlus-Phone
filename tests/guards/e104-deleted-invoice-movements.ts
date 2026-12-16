/**
 * E104: حركات المخزون بتروح مع الفاتورة المحذوفة.
 *
 * اللي كان بيحصل: حذف فاتورة بيرجّع المخزون والمبيعات والربح، لكن دفتر حركات
 * المخزون كان بيفضل فيه حركتا الفاتورة (خروج) **وزيادة** قيدين عكسيين —
 * فتقرير الحركات يفضل أعلى من الواقع بحركتين لكل فاتورة محذوفة.
 *
 * الحارس ده بيسجّل فاتورة بندين، ويحذفها من المسار الحقيقي (deleteInvoice)،
 * ويقارن عدد الحركات قبل وبعد ومنسوبها للفاتورة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { movementsForExport } from '../../src/lib/movements';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [
    { id: 'p1', name: 'صنف 1', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 20, category: 'insecticide', notes: '', createdAt: now, updatedAt: now },
    { id: 'p2', name: 'صنف 2', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 20, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }
  ]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [
      { productId: 'p1', productName: 'صنف 1', quantity: 2, unitPrice: 20, total: 40 },
      { productId: 'p2', productName: 'صنف 2', quantity: 3, unitPrice: 20, total: 60 }
    ],
    subtotal: 100, discount: 0, total: 100, notes: '', date: '2026-12-10'
  });
});
const inv = savedData().invoices[0];
assert.ok(inv, 'الفاتورة اتسجلت');
const movementsAfterSale = savedData().stockMovements.length;
assert.strictEqual(movementsAfterSale, 2, 'الفاتورة عملت حركتين خروج، العدد: ' + movementsAfterSale);
const refsForInvoice = (list: any[]) => list.filter(m => String(m.reference).startsWith(String(inv.number)));

await app.act(async () => {
  app.ctx().deleteInvoice(inv.id);
});
const after = savedData();
assert.strictEqual(after.invoices.length, 0, 'الفاتورة اتمسحت');
// الدفتر بيحفظ التاريخ (الحركة الأصلية + قيد عكسي)، لكن التقرير مايعدّهاش
assert.strictEqual(after.stockMovements.length, 4,
  'الدفتر فيه الحركتين الأصليتين وقيدين عكسيين (تاريخ محفوظ): ' +
  JSON.stringify(after.stockMovements.map((m: any) => m.reference + ':' + m.type)));
const report = movementsForExport(after.stockMovements);
// B4/U-035: أزواج REV ظاهرة في التصدير (تدقيق) وصافيها صفر، لا مخفية.
assert.strictEqual(report.exported, 4, 'وتقرير الحركات بيظهر الأصلية والعكسية: ' + report.summary);
assert.strictEqual(report.total, 4, 'وعدّاده أربعة ظاهرة');
assert.strictEqual(report.cancelled, 4, 'وبيقول إن فيه 4 حركات ملغاة بأزواجها');
assert.ok(report.rows.every((r: any) => Math.abs(Number(r[4])) <= 3), 'والرصيد الجاري ما يتضخمش');
assert.strictEqual(report.rows.filter((r: any) => r[1] === 'صنف 1')[0][4], 0, 'وصافي صنف 1 صفر في الدفتر (الأحدث أولًا)');
assert.match(report.summary, /ملغاة/, 'والملخص بيوضّح كده: ' + report.summary);
assert.strictEqual(after.products.find((p: any) => p.id === 'p1')!.currentStock, 20, 'والمخزون رجع زي الأول (20)');
assert.strictEqual(after.products.find((p: any) => p.id === 'p2')!.currentStock, 20, 'والتاني كذلك (20)');

// حالة الضبط: فاتورة تانية لسه موجودة، حركاتها مابتتمسحش
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف 1', quantity: 1, unitPrice: 20, total: 20 }],
    subtotal: 20, discount: 0, total: 20, notes: '', date: '2026-12-11'
  });
});
const liveReport = movementsForExport(savedData().stockMovements);
assert.strictEqual(liveReport.exported, 5, 'الفاتورة الجديدة حركتها ظاهرة مع الأزواج الملغاة');
assert.strictEqual(liveReport.total, 5, 'والعدّاد خمسة');
assert.match(liveReport.summary, /4 حركة ملغاة/, 'والملخص بيفضل بيقول إن الأربعة الملغاة ظاهرة وصافيها صفر: ' + liveReport.summary);
await app.unmount();
console.log('PASS E104: تقرير الحركات بيظهر زوج الفاتورة المحذوف وصافيه صفر (والدفتر محفوظ)');
