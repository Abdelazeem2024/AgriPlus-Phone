/**
 * E158: «دفعة إضافية» شرعية بعد حفظة مكررة — مش بتضيع بصمت.
 *
 * العيب اللي اتقاس (مراجعة مستقلة، SHA 32c3654b) بالأزرار الحقيقية:
 *  · ضغط «إضافة الدفعة» مرتين ⇒ سجل واحد ورصيد ١٤ (صح).
 *  · بعدها فتح النموذج من جديد، ملأ البيانات، وضغط حفظ **مرة** ⇒ المفروض سجلين
 *    ورصيد ١٨. الفعلي: سجل واحد ورصيد ١٤ بلا رسالة، والنموذج بيتقفل كأنه اتحفظ.
 * السبب: التوكن بيفضل من الحفظة القديمة، فالحفظة الجديدة بتتحسب تكرار وتترمي.
 * بعد الإصلاح: فتح النموذج (دفعة أو تسوية) بيجدّد التوكن، فالحفظة الشرعية بتعدّي،
 * والضغط المكرر على نفس الحفظة لسه ممنوع.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const product = { id: 'p1', name: 'سماد يوريا', currentStock: 10, purchasePrice: 10, salePrice: 20, unit: 'شيكارة', minStock: 0, category: '', barcode: '', createdAt: '2026-12-13' } as any;
const layers = [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 10, date: '2026-12-01' }] as any;
const product2 = { id: 'p2', name: 'بذور', currentStock: 0, purchasePrice: 5, salePrice: 8, unit: 'كيس', minStock: 0, category: '', barcode: '', createdAt: '2026-12-13' } as any;
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({ products: [product, product2], inventoryLayers: layers })));
W().window.confirm = () => true;
W().window.alert = () => {};

const app = await renderApp();
const ctx: any = app.ctx();

let doc: any;
await app.act(async () => {
  doc = ctx.createOpeningDoc({ date: '2026-12-13', createdBy: 'المالك', requestId: 'd1' });
  ctx.updateOpeningDoc(doc.id, { lines: [{ id: 'l', productId: 'p2', productName: 'بذور', unit: 'كيس', quantity: 1, unitCost: 5, costKnown: true }] } as any);
  ctx.approveOpeningDoc(doc.id);
  await new Promise(r => setTimeout(r, 40));
});
const stock = () => ((savedData() || {}).products || []).find((p: any) => p.id === 'p1').currentStock;
const extraCount = () => (((savedData() || {}).openingStockDocs || []).find((d: any) => d.id === doc.id).adjustments || []).filter((a: any) => a.kind === 'extra_lot').length;

const lines4 = [{ id: 'e1', productId: 'p1', productName: 'سماد يوريا', unit: 'شيكارة', quantity: 4, unitCost: 10, costKnown: true }];

// ── ١) ضغطتان متتاليتان بنفس التوكن (دوسة مزدوجة) ⇒ دفعة واحدة ─────────
await app.act(async () => {
  const tok = 'T-A';
  ctx.addOpeningExtraLot(doc.id, lines4, { requestId: tok });
  ctx.addOpeningExtraLot(doc.id, lines4, { requestId: tok });
  await new Promise(r => setTimeout(r, 40));
});
assert.strictEqual(extraCount(), 1, 'الدوسة المزدوجة ⇒ دفعة واحدة، العدد: ' + extraCount());
assert.strictEqual(stock(), 14, 'الرصيد ١٤، طلع ' + stock());

// ── ٢) حفظة شرعية جديدة بتوكن جديد (فتح النموذج من جديد) ⇒ بتعدّي ──────
await app.act(async () => {
  ctx.addOpeningExtraLot(doc.id, lines4, { requestId: 'T-B' });
  await new Promise(r => setTimeout(r, 40));
});
assert.strictEqual(extraCount(), 2, 'الدفعة الشرعية التانية اتحفظت ⇒ سجلين، العدد: ' + extraCount());
assert.strictEqual(stock(), 18, 'الرصيد ١٨، طلع ' + stock());

// ── ٣) الشاشة بتجدّد التوكن عند فتح النموذج (دفعة وتسوية) ───────────────
const fs = await import('node:fs');
const screen = fs.readFileSync('src/pages/OpeningStock.tsx', 'utf8');
assert.ok(/renewPressToken\(\); setShowExtra/.test(screen), 'فتح نموذج الدفعة بيجدّد التوكن');
assert.ok(/renewPressToken\(\); setShowStocktake/.test(screen), 'فتح نموذج التسوية بيجدّد التوكن');

await app.unmount();
console.log('PASS E158: دوسة مزدوجة ⇒ دفعة واحدة ورصيد ١٤ · حفظة شرعية بتوكن جديد ⇒ سجلين ورصيد ١٨ · والشاشة بتجدّد التوكن عند فتح النموذج');
