/**
 * E151: تسوية رصيد صنف من شاشة الأصناف بتظبط طبقات التكلفة معاه.
 *
 * العيب اللي اتقاس: صنف مخزونه ٥ وطبقاته ٥×١٠ (قيمة ٥٠)، اتسوّى رصيده لصفر من
 * شاشة الأصناف ⇒ المخزون صفر والطبقات فضلت ٥ وحدات بقيمة **٥٠ وهمية**، فتقارير
 * قيمة المخزون بتكدب.
 * بعد الإصلاح: النقص بيتخصم من الطبقات FIFO، والزيادة بتتضاف بطبقة **بتكلفة غير
 * معروفة (صفر)** — التسوية مش عملية شراء فمفيش تكلفة حقيقية تتسجّل، وسعر الشاشة
 * مش دليل على تكلفة الدفعة الجديدة. (R31: كان بيرمي سعر الشراء في الطبقة ⇒ تكلفة
 * مخترعة بتظهر «معروفة» في الأرباح. اتغيّر لصفر واتسمّى في تقرير r31.)
 * والتسوية بتتسجّل في التدقيق.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const product = { id: 'p1', name: 'سماد يوريا', currentStock: 5, purchasePrice: 10, salePrice: 20, unit: 'شيكارة', minStock: 0, category: '', barcode: '', createdAt: '2026-12-13' } as any;
const layers = [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 10, createdAt: '2026-12-13' }] as any;
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({ products: [product], inventoryLayers: layers })));
W().window.confirm = () => true;
W().window.alert = () => {};

const app = await renderApp();
const ctx: any = app.ctx();
const sv: any = await import('../../src/lib/stockValue');

const layersOf = (saved: any) => (saved.inventoryLayers || []).filter((l: any) => l.productId === 'p1');

// ── ١) تسوية لصفر: القيمة لازم تبقى صفر مش ٥٠ ───────────────────────────
await app.act(async () => { ctx.updateProduct('p1', { currentStock: 0 }); await new Promise(r => setTimeout(r, 40)); });
let saved: any = savedData() || {};
let val = sv.valueLayers(layersOf(saved));
assert.strictEqual(layersOf(saved).length, 0, 'مفيش طبقات متبقية بعد التسوية لصفر، العدد: ' + layersOf(saved).length);
assert.strictEqual(val.value, 0, 'قيمة المخزون صفر (كانت ٥٠ وهمية)، طلعت ' + val.value);
assert.ok((saved.auditLogs || []).some((l: any) => /تسوية رصيد/.test(String(l.notes || l.details || l.description || ''))),
  'التسوية متسجّلة في التدقيق');

// ── ٢) تسوية من صفر لـ٣: طبقة جديدة بتكلفة غير معروفة (صفر) ────────────
await app.act(async () => { ctx.updateProduct('p1', { currentStock: 3 }); await new Promise(r => setTimeout(r, 40)); });
saved = savedData() || {};
const after = layersOf(saved);
assert.strictEqual(after.length, 1, 'طبقة واحدة للزيادة');
assert.strictEqual(after[0].quantity, 3, 'كمية الطبقة ٣');
assert.strictEqual(after[0].unitCost, 0, 'تكلفة الطبقة غير معروفة (٠) مش سعر الشاشة ١٠');
assert.strictEqual(sv.valueLayers(after).value, 0, 'وقيمة المخزون ٠ (الكمية ٣ موجودة لكن قيمتها مش معروفة)');
assert.strictEqual(sv.valueLayers(after).unknownQty, 3, 'والكمية المجهولة ٣');

await app.unmount();
console.log('PASS E151: تسوية ٥→٠ شالت الطبقات (قيمة ٠ بدل ٥٠ وهمية) · تسوية ٠→٣ عملت طبقة ٣@٠ (تكلفة غير معروفة مش سعر الشاشة) · والتسوية في التدقيق');
