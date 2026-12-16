/**
 * E359 (r46): تصحيح تكلفة الاستلام بعد بيع ومرتجع — الهاتف بيسعّر كل المستندات.
 * المحاكي على الكمبيوتر لقى: سطر البيع اتحدّث لـ120 والمرتجع فضل 100 ⇒ الربح −20
 * والطبقة الراجعة للرف اتقيّمت بتكلفتها القديمة (580 بدل 600).
 * الحارس بيقيس نفس التسلسل على مسار الهاتف: استلام 5@100 ⇒ بيع 1@200 ⇒ مرتجع 1
 * بلا كاش ⇒ تصحيح التكلفة لـ120.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { valueLayers } from '../../src/lib/stockValue';
const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 0, salePrice: 200, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const W = () => (globalThis as any).window;
W().alert = () => {}; W().confirm = () => true;
const app = await renderApp();
const ctx = () => app.ctx();
await app.act(async () => {
  ctx().addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 100 }], paidAmount: 0 } as any);
});
await app.act(async () => {
  ctx().addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-02', notes: '', discount: 0, paidNow: 0,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 200, total: 200 }] } as any);
});
const inv = savedData().invoices[0] as any;
await app.act(async () => {
  ctx().addReturn({ invoiceId: inv.id, customerId: 'c1', customerName: 'عميل', date: '2026-12-03', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 200 }], refundAmount: 0, refundMethod: 'none' } as any);
});
const rid = (savedData().stockReceipts[0] as any).id;
await app.act(async () => {
  ctx().updateStockReceipt(rid, { date: '2026-12-01', items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 120 }] } as any);
});
const d = savedData() as any;
assert.strictEqual(Number(d.invoices[0]?.items?.[0]?.costAtSale), 120, 'سطر البيع اتسعّر بالتكلفة الجديدة 120');
assert.strictEqual(Number(d.returns?.[0]?.items?.[0]?.costAtSale), 120, 'والمرتجع كمان 120 (مش 100)');
const layers = (d.inventoryLayers || []).map((l: any) => `${Number(l.quantity)}@${Number(l.unitCost)}`).sort();
assert.deepStrictEqual(layers, ['1@120', '4@120'], `الطبقات 4×120 + 1×120 — طلعت ${layers.join(' · ')}`);
assert.strictEqual(valueLayers(d.inventoryLayers).value, 600, `وتقييم المخزون 600 — طلع ${valueLayers(d.inventoryLayers).value}`);
const inv2 = d.invoices[0];
const ret2 = d.returns[0];
// الربح بنموذج المحل: ربح البيع − ربح المرتجع (بقيمة البيع وقت المرتجع، مش الكاش المسترد)
const saleMargin = Number(inv2.items[0].unitPrice) * Number(inv2.items[0].quantity) - Number(inv2.items[0].costAtSale) * Number(inv2.items[0].quantity);
const returnMargin = Number(ret2.items[0].unitPrice) * Number(ret2.items[0].quantity) - Number(ret2.items[0].costAtSale) * Number(ret2.items[0].quantity);
const profit = saleMargin - returnMargin;
assert.strictEqual(Math.round(profit * 100) / 100, 0, `الربح صافي 0 — طلع ${profit}`);
console.log('PASS E359: تصحيح التكلفة بيسعّر الفاتورة والمرتجع والطبقات — الربح 0 والتقييم 600');
