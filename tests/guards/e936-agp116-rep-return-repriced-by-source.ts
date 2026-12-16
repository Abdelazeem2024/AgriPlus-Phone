/**
 * E936 (AGP-116 / P-065 / U-068): تعديل الاستلام بيعيد تسعير مرتجع المندوب
 * **بالسعر مش بالمصدر**.
 *
 * المقاس (نص البند): استلامان بنفس التكلفة ٦٠ — B (١ ديسمبر) وA (٢ ديسمبر) —
 * ومرتجع مندوب ١٠ استهلك طبقات **B** (الأقدم). تعديل A لـ٨٠ كان بيعيد تسعير
 * المرتجع كله ١٠@٨٠ = ٨٠٠، والصح ٦٠٠: المرتجع مستهلكش ولا وحدة من A.
 *
 * على r59d: الشرط الحالي «سعر البند = متوسط تكلفة الاستلام القديم» بيتحقق
 * (٦٠ = ٦٠) فالبند بيتسعّر ٨٠ ⇒ ٨٠٠ بدل ٦٠٠.
 * الصح: الاستلام اللي مفيش منه ولا وحدة مستهلكة ميعيدش تسعير أي مرتجع.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 20, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const rep = { id: 'rp1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };
const receiptB = { id: 'rcpt-B', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }], total: 600, totalValue: 600,
  paidAmount: 0, overpaidGap: 0, notes: '', createdAt: now, updatedAt: now };
const receiptA = { ...receiptB, id: 'rcpt-A', date: '2026-12-02' };
const layerB = { id: 'LB', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 'rcpt-B', date: '2026-12-01' };
const layerA = { id: 'LA', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 'rcpt-A', date: '2026-12-02' };

const seed = makeData({ products: [{ ...prod }], representatives: [{ ...rep }],
  stockReceipts: [{ ...receiptB }, { ...receiptA }],
  inventoryLayers: [{ ...layerB }, { ...layerA }] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = () => true;

const app = await renderApp();
const store = app.ctx() as any;

// مرتجع مندوب ١٠@٦٠ — بيستهلك طبقات B (الأقدم) مش A
await app.act(async () => {
  store.addRepresentativeReturn({
    representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-03',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 60 }],
    totalValue: 600, notes: ''
  } as any);
});
{
  const d = savedData();
  const ret: any = (d.representativeReturns || [])[0];
  assert.ok(ret, `المرتجع اتسجل — الرسائل: ${alerts.join(' | ').slice(0, 150)}`);
  const leftB = (d.inventoryLayers || []).filter((l: any) => l.receiptId === 'rcpt-B')
    .reduce((s: number, l: any) => s + Number(l.quantity || 0), 0);
  assert.strictEqual(leftB, 0, `المرتجع استهلك طبقات B بالكامل — باقي ${leftB}`);
  const leftA = (d.inventoryLayers || []).filter((l: any) => l.receiptId === 'rcpt-A')
    .reduce((s: number, l: any) => s + Number(l.quantity || 0), 0);
  assert.strictEqual(leftA, 10, `وطبقات A زي ما هي ١٠ — بقت ${leftA}`);
}

// تعديل الاستلام A من ٦٠ لـ٨٠ — A مفيش منها ولا وحدة مستهلكة
await app.act(async () => {
  store.updateStockReceipt('rcpt-A', {
    representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-02',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 80 }],
    total: 800, paidAmount: 0, overpaidGap: 0, notes: '', updatedAt: now
  } as any);
});

const d = savedData();
const ret: any = (d.representativeReturns || [])[0];
assert.strictEqual(Number(ret.items[0].unitPrice), 60,
  `مرتجع المندوب يفضل ٦٠ (مستهلكش من A) — بقى ${ret.items[0].unitPrice}`);
assert.strictEqual(Number(ret.totalValue), 600,
  `وقيمة المرتجع ٦٠٠ — بقت ${ret.totalValue}`);

console.log('PASS E936: تعديل الاستلام بيعيد تسعير مرتجع المندوب بقدر ما استُهلك منه فعلًا، مش بالسعر');
await app.unmount();
