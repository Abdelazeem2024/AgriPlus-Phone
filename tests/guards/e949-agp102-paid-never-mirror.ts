/**
 * E949 (AGP-102 / P-050 / U-053) — قرار المشرف (١٥ ديسمبر): `paid` مايتخزّنش
 * رقمًا مضلّلًا. المقاس على r59d: تصدير بعد إعادة تشغيل ⇒ `paid:0, remaining:700`،
 * وبعد تحصيل ١٠٠ ⇒ `paid:400, remaining:600` — نفس الحقل بمعنيين حسب التوقيت.
 *
 * الأربع حالات المطلوبة: قبل إعادة التشغيل · بعدها · بعد تحصيل ١٠٠ · بعد حذف التحصيل.
 * في الأربعة: `paid` = ٠، و`remaining` هو اللي بيتحرك.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
import { stripSecretsForExport } from '../../src/db/storage';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-15T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 600, salePrice: 1000, minStock: 0, currentStock: 20, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active',
  openingBalance: 0, createdAt: now, updatedAt: now };
const invoice = { id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 1000, total: 1000, costAtSale: 600 }],
  subtotal: 1000, discount: 0, total: 1000, paid: 0, remaining: 1000, notes: '', createdAt: now, updatedAt: now };

const seed: any = makeData({ products: [{ ...prod }], customers: [{ ...cust }], invoices: [{ ...invoice }],
  inventoryLayers: [{ id: 'L1', productId: 'p1', quantity: 20, unitCost: 600, receiptId: 'r1', date: '2026-11-01' }] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = () => true;

let app = await renderApp();
let store = app.ctx() as any;

const invOf = (d: any) => (d.invoices || []).find((i: any) => i.id === 'inv1');
const paidOf = (d: any) => Number((invOf(d) || {}).paid || 0);
const remOf = (d: any) => Number((invOf(d) || {}).remaining || 0);
const exportOf = (d: any) => (stripSecretsForExport(JSON.parse(JSON.stringify(d))).invoices || []).find((i: any) => i.id === 'inv1');

// ── ١) تحصيل ٣٠٠: paid = ٠ والمتبقي ٧٠٠ ──
await app.act(async () => {
  store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 300, date: '2026-12-02', notes: '' } as any);
});
let d = savedData();
assert.strictEqual(paidOf(d), 0, `١) paid لازم ٠ — طلع ${paidOf(d)}`);
assert.strictEqual(remOf(d), 700, `١) المتبقي ٧٠٠ — طلع ${remOf(d)}`);
let ex: any = exportOf(d);
assert.ok(ex && (ex.paid === 0 || ex.paid == null), `١) التصدير: paid غائب أو ٠ — طلع ${ex?.paid}`);

// ── ٢) بعد إعادة تشغيل: نفس الأرقام ──
await app.unmount();
storeMod.restoreMemoryCache(null);
app = await renderApp();
store = app.ctx() as any;
d = savedData();
assert.strictEqual(paidOf(d), 0, `٢) بعد إعادة التشغيل paid ٠ — طلع ${paidOf(d)}`);
assert.strictEqual(remOf(d), 700, `٢) والمتبقي ٧٠٠ — طلع ${remOf(d)}`);

// ── ٣) تحصيل ١٠٠ كمان: paid لسه ٠ والمتبقي ٦٠٠ ──
await app.act(async () => {
  store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 100, date: '2026-12-03', notes: '' } as any);
});
d = savedData();
assert.strictEqual(paidOf(d), 0, `٣) paid لسه ٠ — طلع ${paidOf(d)}`);
assert.strictEqual(remOf(d), 600, `٣) والمتبقي ٦٠٠ — طلع ${remOf(d)}`);

// ── ٤) حذف التحصيل الأخير: paid لسه ٠ والمتبقي رجع ٧٠٠ ──
const lastCol = (d.collections || [])[(d.collections || []).length - 1];
await app.act(async () => { store.deleteCollection(lastCol.id); });
d = savedData();
assert.strictEqual(paidOf(d), 0, `٤) paid ٠ بعد الحذف — طلع ${paidOf(d)}`);
assert.strictEqual(remOf(d), 700, `٤) والمتبقي رجع ٧٠٠ — طلع ${remOf(d)}`);

// ── تحكّم إيجابي: مجموع التحصيلات = ١٠٠٠ − المتبقي ──
const colSum = (d.collections || []).reduce((s: number, c: any) => s + (Number(c.amount) || 0), 0);
assert.strictEqual(colSum, 1000 - remOf(d), `مجموع التحصيلات (${colSum}) = ١٠٠٠ − المتبقي (${remOf(d)})`);
assert.strictEqual(colSum, 300, `والمجموع ٣٠٠ — طلع ${colSum}`);

console.log('PASS E949: paid ثابت على ٠ في الحالات الأربعة، والمتبقي هو اللي بيتحرك، ومجموع التحصيلات = الحقيقة');
await app.unmount();
