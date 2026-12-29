/** E207: شاشة مرتجع المندوب تعرض نفس اللي المتجر بيحفظه (تكلفة الطبقات، مش آخر سعر شراء). */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { previewLayerCost } from '../../src/lib/layerCost';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 70, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
// استلامان بسعرين: 5@60 ثم 5@70 — آخر سعر شراء = 70، وتكلفة 6 وحدات = 5×60+1×70 = 370
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }] });
});
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-02', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 70 }] });
});
const layersBefore = JSON.parse(JSON.stringify(savedData().inventoryLayers || []));
const preview = previewLayerCost(layersBefore, [{ productId: 'p1', quantity: 6 }]);
assert.strictEqual(preview.total, 370, `معاينة الشاشة = 370 — طلعت ${preview.total}`);
assert.strictEqual(preview.unitPrice.get('p1'), 61.67, `سعر الوحدة المعروض مقرَّب 61.67 — طلع ${preview.unitPrice.get('p1')}`);
await app.act(async () => {
  store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-03', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 6, unitPrice: 70, totalValue: 420 }] } as any);
});
const saved = savedData().representativeReturns[0];
assert.strictEqual(saved.totalValue, 370, `المحفوظ 370 — طلع ${saved.totalValue}`);
assert.strictEqual(preview.total, saved.totalValue, `الشاشة (${preview.total}) = المحفوظ (${saved.totalValue})`);
const screen = readFileSync(new URL('../../src/pages/RepresentativeReturns.tsx', import.meta.url), 'utf8');
assert.ok(/from '\.\.\/lib\/layerCost'/.test(screen), 'الشاشة بتاخد التكلفة من دالة الطبقات المشتركة');
assert.ok(/previewLayerCost\(previewLayers/.test(screen) && /data\.inventoryLayers/.test(screen), 'الشاشة بتحسب المعاينة من الطبقات (1.7.48: previewLayers = طبقات البيانات + طبقات المرتجع المعدَّل المستعادة)');
assert.ok(!/const totalValue = items\.reduce/.test(screen), 'ممنوع حساب المعروض من سعر الشراء');
assert.ok(/displayTotal\(i, idx\)/.test(screen), 'B2: سطر الصنف بيعرض قيمة البند من الطبقات كما ستُحفظ');
assert.strictEqual(preview.itemTotals[0], 370, 'B2: قيمة البند المعروضة 370 لا 61.67×6');
console.log('PASS E207: شاشة مرتجع المندوب 370 = المحفوظ 370 (مش 420)، وقيمة البند 370');
