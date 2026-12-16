/**
 * E105: حذف صنف عليه مخزون أو مستندات — رفض + بديل، مش دوسة واحدة.
 *
 * اللي كان بيحصل: أيقونة السلة في شاشة الأصناف كانت بتحذف الصنف فوراً من غير
 * أي تأكيد. صنف عليه 40 علبة مخزون واستلام 50 ومبيعات كان بيختفي، والمخزون
 * يضيع معاه، والاستلام والفاتورة يفضلوا بيشاوروا على صنف مش موجود.
 *
 * الحارس ده بيمشي السيناريو نفسه: صنف بمخزون واستلام وبيع — الحذف بيترفض
 * والرسالة بتقول الأرقام والمستندات؛ الإيقاف بيشتغل وبيخرجه من قائمة فاتورة
 * جديدة؛ وصنف نضيف بيتحذف بعد تأكيد.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const prod = (id: string, name: string, stock: number) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 50, salePrice: 80, minStock: 0, currentStock: stock, category: 'insecticide',
  notes: '', createdAt: now, updatedAt: now
});
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [prod('p1', 'نورا 50', 40), prod('p2', 'صنف نضيف', 0)],
  stockReceipts: [{ id: 's1', representativeId: '', representativeName: 'مورد', items: [{ productId: 'p1', productName: 'نورا 50', quantity: 50, unitCost: 50 }], totalValue: 2500, paidAmount: 0, date: '2026-12-01', notes: '', createdAt: now }],
  invoices: [{ id: 'i1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', items: [{ productId: 'p1', productName: 'نورا 50', quantity: 10, unitPrice: 80, total: 800 }], subtotal: 800, discount: 0, total: 800, notes: '', date: '2026-12-05', createdAt: now, updatedAt: now }],
  stockMovements: [{ id: 'm1', createdAt: now, productId: 'p1', productName: 'نورا 50', type: 'in', quantity: 50, reference: 's1', date: '2026-12-01', notes: '' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });

const alerts: string[] = [];
const confirms: string[] = [];
(globalThis as any).window.alert = (m: string) => alerts.push(String(m));
(globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return true; };

const app = await renderApp();

// 1) صنف عليه مخزون ومستندات: الحذف بيترفض، والرسالة بتقول الأرقام
let result: any;
await app.act(async () => { result = app.ctx().deleteProduct('p1'); });
assert.strictEqual(result, false, 'حذف صنف عليه مخزون ومستندات مرفوض');
assert.ok(savedData().products.some((p: any) => p.id === 'p1'), 'والصنف لسه موجود');
const msg = alerts.join('\n');
assert.match(msg, /مش ممكن حذف/, 'وفيه رسالة بتقول إن الحذف مش ممكن: ' + msg);
assert.match(msg, /40/, 'وبتقول كمية المخزون (40): ' + msg);
assert.match(msg, /فاتورة بيع/, 'وبتسمّي فاتورة البيع: ' + msg);
assert.match(msg, /فاتورة شراء/, 'وفاتورة الشراء: ' + msg);
assert.match(msg, /حركة مخزون/, 'وحركات المخزون: ' + msg);
assert.match(msg, /أوقف الصنف|الإيقاف|أوقف/, 'وبتقترح البديل: إيقاف الصنف');
assert.strictEqual(confirms.length, 0, 'ومافيش أي تأكيد اتعرض — الحذف اترفض قبل كده');

// 2) الإيقاف: الصنف بيفضل، بيتشال من قائمة فاتورة جديدة، ومخزونه مايتغيّرش
await app.act(async () => { app.ctx().setProductActive('p1', false); });
const paused = savedData().products.find((p: any) => p.id === 'p1');
assert.strictEqual(paused.active, false, 'الصنف اتوقف');
assert.strictEqual(paused.currentStock, 40, 'ومخزونه زي ما هو (40)');
assert.ok(savedData().invoices.some((i: any) => i.items.some((it: any) => it.productId === 'p1')),
  'وتاريخه في الفاتورة القديمة زي ما هو');
const { default: filterActive } = await import('../../src/lib/productList');
assert.deepStrictEqual(filterActive(savedData().products).map((p: any) => p.id), ['p2'],
  'وقائمة فاتورة جديدة فيها الأصناف الشغّالة بس');

// 3) صنف نضيف: بيتحذف بعد تأكيد
alerts.length = 0; confirms.length = 0;
let cleanResult: any;
await app.act(async () => { cleanResult = app.ctx().deleteProduct('p2'); });
assert.strictEqual(cleanResult, true, 'الصنف النضيف بيتحذف');
assert.strictEqual(confirms.length, 1, 'بعد تأكيد واحد');
assert.match(confirms[0], /حذف الصنف/, 'التأكيد بيسمّي الصنف: ' + confirms[0]);
assert.ok(!savedData().products.some((p: any) => p.id === 'p2'), 'واتشال فعلاً');

await app.unmount();
console.log('PASS E105: حذف صنف عليه مخزون/مستندات مرفوض برسالة فيها الأرقام، والإيقاف بديل شغّال، والنضيف بيتحذف بعد تأكيد');
