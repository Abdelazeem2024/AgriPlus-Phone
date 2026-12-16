/** E225 (PH-07): التكلفة الفاضية = 0 في الإنشاء والتعديل — القيمة ما تتغيّرش بمجرد تعديل. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const src = readFileSync(new URL('../../src/store/AppContext.tsx', import.meta.url), 'utf8');
const upd = src.slice(src.indexOf('const updateStockReceipt'));
assert.ok(!/unitCost != null\s*\n?\s*\? \(item as any\)\.unitCost\s*\n?\s*: \(product \? product\.purchasePrice : 0\)/.test(upd.slice(0, 2000)),
  'التعديل ما بياخدش سعر الشراء كافتراضي');
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5 }] } as any);
});
const r0 = savedData().stockReceipts[0];
assert.strictEqual(Number(r0.items[0].unitCost), 0, `الإنشاء بتكلفة 0 — طلع ${r0.items[0].unitCost}`);
const valueBefore = (savedData().inventoryLayers || []).reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0);
await app.act(async () => {
  store.updateStockReceipt(r0.id, { representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: 'ملاحظة',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5 }] } as any);
});
const valueAfter = (savedData().inventoryLayers || []).reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0);
assert.strictEqual(valueAfter, valueBefore, `قيمة المخزون ما اتغيّرتش (${valueBefore} ← ${valueAfter})`);
console.log('PASS E225: التكلفة الفاضية 0 في الإنشاء والتعديل — القيمة ثابتة 0');
