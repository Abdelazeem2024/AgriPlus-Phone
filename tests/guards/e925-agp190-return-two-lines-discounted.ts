/**
 * E925 (AGP-190 / P-017 / A-03): سطري نفس الصنف بسعرين على فاتورة بخصم.
 *
 * العيب المقاس (من التقرير): `priceReturnItems` في المتجر كان بيطابق السطر
 * بالصنف + سعر الوحدة، والشاشة بتبعت السعر **بعد الخصم**. فاتورة 25@6 + 20@6
 * بخصم 10% (صافي 243، صافي السطرين 135 و108): الشاشة تعرض 22.50 و18، فمفيش
 * مطابقة، والبندان بيقعوا على أول سطر للصنف وكل واحد «سطر كامل» ⇒ المحفوظ 216
 * بدل 243، والمخزون بيزيد 12، والعميل بيتخصم له 27 أقل من اللي دفعه.
 *
 * الحارس بيقيس الحفظ نفسه: نفس البنود اللي الشاشة بتبعتها (بسعر ما بعد الخصم
 * ومعاها `lineIndex`) ⇒ إجمالي المرتجع 243 مش 216، وكل بند على سطره.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 4, salePrice: 25, minStock: 0, currentStock: 20, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now };
// فاتورة 25@6 + 20@6 = 270، بخصم 27 (10%) ⇒ صافي 243 (135 + 108)
const invoice = { id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01', createdAt: now, updatedAt: now,
  items: [
    { id: 'l1', productId: 'p1', productName: 'صنف', unit: 'عبوة', quantity: 6, unitPrice: 25, total: 150, costAtSale: 4 },
    { id: 'l2', productId: 'p1', productName: 'صنف', unit: 'عبوة', quantity: 6, unitPrice: 20, total: 120, costAtSale: 4 }
  ], subtotal: 270, discount: 27, total: 243, paid: 0, notes: '' };

const seed = makeData({ products: [{ ...prod }], customers: [cust], invoices: [invoice] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const store = app.ctx() as any;

// البنود زي ما الشاشة بتبعتها: السعر بعد الخصم + الفهرس
let ok: any;
await app.act(async () => {
  ok = store.addReturn({
    customerId: 'c1', customerName: 'عميل', invoiceId: 'inv1', date: '2026-12-10',
    items: [
      { productId: 'p1', productName: 'صنف', quantity: 6, unitPrice: 22.5, total: 135, lineIndex: 0 },
      { productId: 'p1', productName: 'صنف', quantity: 6, unitPrice: 18, total: 108, lineIndex: 1 }
    ],
    total: 243, refundAmount: 0, notes: ''
  } as any);
});
assert.strictEqual(ok, true, `المرتجع لازم يتحفظ — الرسائل: ${alerts.join(' | ').slice(0, 160)}`);
const saved: any = (savedData().returns || [])[0];
assert.ok(saved, 'المرتجع اتحفظ فعلًا');
assert.strictEqual(Number(saved.total), 243,
  `إجمالي المرتجع لازم يساوي صافي الفاتورة 243 — بقى ${saved.total}`);
assert.strictEqual((saved.items || []).length, 2, 'وبندين مش بند واحد مدموج');
const idx = (saved.items || []).map((it: any) => it.lineIndex);
assert.deepStrictEqual(idx, [0, 1], `وكل بند على سطره — الفهارس ${JSON.stringify(idx)}`);

console.log('PASS E925: سطري نفس الصنف بسعرين على فاتورة بخصم ⇒ الإجمالي 243 (مش 270) وكل بند على سطره');
await app.unmount();
