/**
 * E95: رقم الفاتورة بياخد تاريخ الفاتورة نفسها، مش تاريخ النهاردة.
 *
 * اللي كان بيحصل: فاتورة بتاريخ 20 نوفمبر بتتسجل يوم 12 ديسمبر كانت بتاخد
 * رقم INV-261212-0001 — رقم بيقول تاريخ غلط، وبيغلط أي مطابقة بالأرقام أو
 * بحث بالفترة. الرقم بيتولد من تاريخ الجهاز (وكمان بـ UTC) مش من المستند.
 *
 * الحارس ده بينادي مولّد الرقم الحقيقي بتاريخ مستند قديم، وبعدين بيسجّل فاتورة
 * فعلية بتاريخ قديم ويتحقق من الرقم اللي اتخزن.
 */
import assert from 'node:assert';
import { generateInvoiceNumber } from '../../src/lib/utils';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

// 1) المولّد نفسه: التاريخ جاي من المستند
assert.strictEqual(generateInvoiceNumber([], '2026-11-20'), 'INV-261120-0001', 'فاتورة 20 نوفمبر بتاخد 261120');
assert.strictEqual(generateInvoiceNumber(['INV-261120-0001'], '2026-11-20'), 'INV-261120-0002', 'والتسلسل بيكمل في نفس اليوم');
assert.strictEqual(generateInvoiceNumber([], '2020-03-04'), 'INV-200304-0001', 'وتاريخ تاني بياخد رقمه هو، مش تاريخ النهاردة');

// 2) المسار الحقيقي: فاتورة بتاريخ قديم
const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }],
    subtotal: 20, discount: 0, total: 20, notes: '', date: '2026-11-20'
  });
});
const inv = savedData().invoices[0];
assert.ok(inv, 'الفاتورة اتسجلت');
assert.ok(String(inv.number).startsWith('INV-261120-'), `رقم الفاتورة بتاريخها 20 نوفمبر، طلع ${inv.number}`);
assert.strictEqual(inv.date, '2026-11-20', 'وتاريخها زي ما هي');

await app.unmount();
console.log(`PASS E95: رقم الفاتورة بتاريخ الفاتورة نفسها (${inv.number})، مش تاريخ النهاردة`);
