/**
 * E405 (r52 / AGP-115): ظبط الطبقات بياكل الطبقة المجهولة بصامت.
 * المقاس على r51: طبقات ٥@٦٠ + ٣@مجهولة على رصيد ٥، واستلام روتيني ١@٧٠ ⇒
 * الطبقة المجهولة اتقصّت لصفر، `hasUnknown` بقى false، والتقييم ٣٧٠ لـ٦ وحدات
 * **بصفر رسائل**.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 5, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', region: '', commissionRate: 0, active: true, createdAt: now, updatedAt: now }],
  inventoryLayers: [
    { id: 'l1', productId: 'p1', quantity: 5, unitCost: 60, date: '2026-11-01', createdAt: now },
    { id: 'l2', productId: 'p1', quantity: 3, unitCost: 0, date: '2026-11-02', createdAt: now }
  ]
})) } });
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
const confirms: string[] = [];
W().confirm = (m: string) => { confirms.push(String(m)); return true; };
const app = await renderApp();
const ctx: any = app.ctx();

alerts.length = 0;
await app.act(async () => {
  ctx.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitCost: 70 }] } as any);
  await new Promise(r => setTimeout(r, 40));
});
assert.strictEqual(Number((savedData()?.products || [])[0].currentStock), 6, 'الرصيد ٦');
const unknownLeft = (savedData()?.inventoryLayers || []).filter((l: any) => Number(l.unitCost) <= 0 && Number(l.quantity) > 0).length;
// B4/U-093: التنبيه قبل الحفظ (confirm يقدر يتراجع) لا alert بعده.
assert.ok(confirms.some(a => /غير معروفة/.test(a)),
  `الظبط لازم يقول قبل الحفظ إن وحدات بتكلفة غير معروفة هتتشال — التأكيدات: ${JSON.stringify(confirms)} (طبقات مجهولة باقية: ${unknownLeft})`);
const audit = (savedData()?.auditLogs || []).filter((l: any) => /طبقات/.test(String(l.notes || l.details || ''))).length;
assert.ok(audit >= 1, 'وفيه سطر تدقيق للظبط');
console.log('PASS e405: ظبط الطبقات بيقول قبل الحفظ الوحدات المجهولة اللي هتتشال');
