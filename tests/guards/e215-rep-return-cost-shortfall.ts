/** E215: مرتجع مندوب بكمية بلا طبقة تكلفة — بلا قيمة يدوية لا حفظ (1.7.46)، وبها القيمة معروفة+يدوية والنقص متسجّل ومعلَن. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 3, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  // B-03 (المراجع): مرتجع المندوب محدود باللي استلمه — الاستلام ٣ وحدات،
  // لكن الطبقات فيها ١ بس بتكلفة معروفة ⇒ موضوع الحارس (نقص التكلفة) زي ما هو.
  stockReceipts: [{
    id: 'sr1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitCost: 60 }],
    totalValue: 180, paidAmount: 0, createdAt: now
  }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 1, unitCost: 60, date: '2026-12-01', receiptId: 'sr1' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
let noManual: any;
await app.act(async () => {
  noManual = store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-03', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 0, totalValue: 0 }] } as any);
});
assert.strictEqual(noManual, false, 'بلا قيمة يدوية للوحدتين المجهولتين لا حفظ');
await app.act(async () => {
  store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-03', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 0, manualUnitValue: 50 }] } as any);
});
const d = savedData();
const ret: any = (d.representativeReturns || [])[0];
assert.ok(ret, 'المرتجع اتحفظ');
assert.strictEqual(Number(ret.costShortfallQty || 0), 2, `الكمية الناقصة 2 — طلعت ${ret.costShortfallQty}`);
assert.strictEqual(Number(ret.items[0].costUnknownQty || 0), 2, `النقص متسجّل على البند — طلع ${ret.items[0].costUnknownQty}`);
assert.strictEqual(Number(ret.totalValue), 160, `القيمة 60 معروفة + 100 يدوية — طلعت ${ret.totalValue}`);
assert.strictEqual(Number(ret.items[0].knownCostTotal), 60, 'التكلفة المعروفة 60 بس بلا اختراع');
const audit = (d.auditLogs || []).find((a: any) => a.action === 'cost_shortfall' && a.entity === 'representativeReturn');
assert.ok(audit, 'سطر سجل تدقيق للنقص');
assert.ok(/2/.test(String(audit.details || '')), 'السطر بيذكر الكمية: ' + audit.details);
console.log('PASS E215: مرتجع 3 بطبقة 1@60 ويدوي 50 ⇒ القيمة 160 والنقص 2 متسجّل على البند وفي سجل التدقيق');
