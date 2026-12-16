/**
 * E258 (R31): حذف فاتورة تكلفتها **مجهولة بالكامل** ⇒ الطبقة ترجع بتكلفة غير معروفة (٠).
 *
 * ليه حارس مستقل: `e249` اتحوّل في r31 لسيناريو السطر **المختلط**، والحالة
 * المجهولة بالكامل فضلت بلا حارس — رجّعت الاستعادة تستخدم سعر الشراء
 * (عيب C-02) و`e249`/`e256` فضلوا خضر. الحارس ده بيحرس الحالة الأصلية لوحدها:
 * مفيش جزء معروف خالص، فالطبقة الراجعة لازم تكون ٠، والربح «غير معروف».
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { computeProfit } from '../../src/lib/profit';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 90, salePrice: 100, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  // طبقة واحدة، تكلفتها غير مسجَّلة (٠ = مجهولة)
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 0, receiptId: 'r1', date: '2026-11-01' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
(globalThis as any).window.alert = () => {};
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const store = app.ctx() as any;

await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 4, unitPrice: 100, total: 400 }], subtotal: 400, discount: 0, total: 400 } as any);
});
let d = savedData();
const line: any = d.invoices[0].items[0];
assert.strictEqual(line.costAtSale == null, true, `تكلفة البيع مجهولة (null) مش ٩٠ — طلعت ${line.costAtSale}`);
assert.strictEqual(Number(line.knownCostTotal || 0), 0, 'ومفيش جزء معروف في السطر');

// الأرباح «غير معروف» — مفيش رقم مخترع من سعر الشراء
{
  const p: any = computeProfit(d.invoices, d.returns, d.products);
  assert.strictEqual(p.known, false, 'الأرباح «غير معروف» على بيع بتكلفة مجهولة');
}

// حذف الفاتورة ⇒ طبقة ٤ ترجع بتكلفة غير معروفة
await app.act(async () => { store.deleteInvoice(d.invoices[0].id); });
d = savedData();
const back = (d.inventoryLayers || []).filter((l: any) => String(l.receiptId).startsWith('inv-'));
assert.strictEqual(back.length, 1, `طبقة راجعة واحدة — طلع ${back.length}`);
assert.strictEqual(Number(back[0].quantity), 4, `بكمية ٤ — طلعت ${back[0].quantity}`);
assert.strictEqual(Number(back[0].unitCost), 0,
  `الطبقة الراجعة بتكلفة غير معروفة (٠) مش سعر الشراء ٩٠ — طلعت ${back[0].unitCost}`);
console.log('PASS E258: حذف فاتورة تكلفتها مجهولة بالكامل ⇒ الطبقة ٤@٠ والربح «غير معروف» (مفيش سعر شراء مخترع)');
