/**
 * E935 (AGP-115 / P-064 / U-067): قص الطبقات بيحذف المجهولة **أولًا** — يعني
 * بيحذف الحقيقية ويسيب الشبحية.
 *
 * المقاس (نص البند): رصيد ٥ · طبقات ٥@٠ حقيقية (أول مدة، مصدرها موجود) +
 * ٥@٦٠ شبحية (استلام اتحذف فمصدرها مش موجود) · استلام روتيني ١@٧٠ ⇒ الرصيد ٦
 * والطبقات ١١، فالظبط بيقص ٥.
 *
 * على r59d: الترتيب «مجهولة قبل معروفة دائمًا» ⇒ بيتشال الـ٥@٠ الحقيقية، ويفضل
 * ٤@٦٠ شبحية ⇒ التقييم ٢٤٠ «معروف» لبضاعة مجهولة، و٥ وحدات مجهولة اختفت.
 * الصح: الشبحية (مصدرها مش موجود) تتشال الأول ⇒ يتبقى ٥@٠ + ١@٧٠ = قيمة ٧٠
 * و٥ وحدات مجهولة معلنة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const prod = {
  id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 5, category: 'pesticide', notes: '',
  createdAt: now, updatedAt: now
};
const rep = { id: 'rep1', name: 'مندوب', phone: '', region: '', commissionRate: 0, active: true, createdAt: now, updatedAt: now };

setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  products: [{ ...prod }],
  representatives: [{ ...rep }],
  // مفيش استلامات مسجّلة خالص: طبقة الـ٥@٦٠ مصدرها 'rcpt-gone' مش موجود
  stockReceipts: [],
  inventoryLayers: [
    { id: 'l-real', productId: 'p1', quantity: 5, unitCost: 0, receiptId: 'stock-opening', date: '2026-11-01', createdAt: now },
    { id: 'l-phantom', productId: 'p1', quantity: 5, unitCost: 60, receiptId: 'rcpt-gone', date: '2026-11-05', createdAt: now }
  ]
})) } });

const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = () => true;

const app = await renderApp();
const ctx: any = app.ctx();

await app.act(async () => {
  ctx.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitCost: 70 }] } as any);
  await new Promise(r => setTimeout(r, 40));
});

const d = savedData();
const layers = (d.inventoryLayers || []).filter((l: any) => l.productId === 'p1' && Number(l.quantity) > 0.00001);
const qtyOf = (id: string) => layers.filter((l: any) => l.id === id).reduce((s: number, l: any) => s + Number(l.quantity), 0);
const unknownQty = layers.filter((l: any) => !(Number(l.unitCost) > 0)).reduce((s: number, l: any) => s + Number(l.quantity), 0);
const value = layers.reduce((s: number, l: any) => s + Number(l.quantity) * (Number(l.unitCost) || 0), 0);
const total = layers.reduce((s: number, l: any) => s + Number(l.quantity), 0);

assert.strictEqual(Number((d.products || [])[0].currentStock), 6, 'الرصيد ٦ بعد الاستلام');
assert.strictEqual(total, 6, `مجموع الطبقات = الرصيد ٦ — بقى ${total}`);
assert.strictEqual(qtyOf('l-phantom'), 0, `الطبقة الشبحية (مصدرها محذوف) اتشالت — باقي ${qtyOf('l-phantom')}`);
assert.strictEqual(qtyOf('l-real'), 5, `الطبقة الحقيقية المجهولة باقية بكاملها — باقي ${qtyOf('l-real')}`);
assert.strictEqual(unknownQty, 5, `و٥ وحدات مجهولة معلنة — بقى ${unknownQty}`);
assert.strictEqual(value, 70, `وقيمة المخزون ٧٠ (١×٧٠) — بقت ${value}`);

console.log('PASS E935: قص الطبقات بيشيل الشبحية الأول (مصدرها محذوف) وبيسيب الحقيقية المجهولة معلنة');
await app.unmount();
