/**
 * E148: بيع أكتر من المخزون بسطرين لنفس الصنف بسعرين — الفحص على إجمالي الصنف.
 *
 * ادّعاء المراجع: «الفحص لكل سطر لوحده، فاتورة ٢٧٠ اتحفظت والمخزون ١٠ ← -٢».
 * القياس هنا على المتجر نفسه:
 *  · التحذير بيتحسب على **إجمالي كمية الصنف** (٦+٦=١٢ مقابل ١٠) وبينص على المتاح
 *    والمطلوب والفرق.
 *  · لو المستخدم قال «لأ» ⇒ الفاتورة **مترفضة** والمخزون **مايتغيّرش** (١٠).
 *  · لو قال «أيوه» ⇒ الفاتورة تتحفظ والمخزون ينزل سالب (ده قرار المالك ١١ ديسمبر:
 *    البيع أكتر من المخزون مسموح بتحذير، مش رفض صامت).
 * يعني مفيش مسار بيعدّي من غير سؤال، والـ«-٢» مش بيحصل إلا بموافقة صريحة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const product = { id: 'p1', name: 'سماد يوريا', currentStock: 10, purchasePrice: 15, salePrice: 20, unit: 'شيكارة', minStock: 0, category: '', barcode: '', createdAt: new Date().toISOString() } as any;

const inv = {
  customerId: '', customerName: 'عميل نقدي', representativeId: '', representativeName: '',
  items: [
    { productId: 'p1', productName: 'سماد يوريا', quantity: 6, unitPrice: 20, total: 120 },
    { productId: 'p1', productName: 'سماد يوريا', quantity: 6, unitPrice: 25, total: 150 }
  ],
  subtotal: 270, discount: 0, total: 270, paid: 270, remaining: 0,
  date: '2026-12-13', paymentMethod: 'cash', notes: ''
} as any;

async function run(answer: boolean) {
  setupDom({});
  W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({ products: [product] })));
  const prompts: string[] = [];
  // appConfirm بينده window.confirm بتاع الـDOM (مش globalThis)
  W().window.confirm = (m: string) => { prompts.push(String(m)); return answer; };
  W().window.alert = () => {};
  const app = await renderApp();
  const ctx: any = app.ctx();
  let ok: any;
  await app.act(async () => { ok = ctx.addInvoice(inv); await new Promise(r => setTimeout(r, 40)); });
  const saved: any = savedData() || {};
  const p = (saved.products || []).find((x: any) => x.id === 'p1');
  await app.unmount();
  return { ok, prompts, stock: p ? p.currentStock : null, invoices: (saved.invoices || []).length };
}

// ── ١) المستخدم رفض ⇒ مفيش فاتورة ومفيش تغيير في المخزون ────────────────
const refused = await run(false);
assert.strictEqual(refused.prompts.length, 1, 'التحذير اتعرض مرة واحدة (مفيش مسار بيعدّي بلا سؤال)');
const msg = refused.prompts[0].replace(/\s+/g, ' ');
assert.ok(/المتاح 10/.test(msg) && /المطلوب 12/.test(msg),
  'التحذير على إجمالي الصنف (١٠ مقابل ١٢) مش على السطر، النص: ' + msg.slice(0, 140));
assert.strictEqual(refused.invoices, 0, 'رفض ⇒ مفيش فاتورة');
assert.strictEqual(refused.stock, 10, 'رفض ⇒ المخزون فضل ١٠، طلع ' + refused.stock);

// ── ٢) المستخدم وافق ⇒ تتحفظ والمخزون ينزل سالب (قرار المالك) ───────────
const accepted = await run(true);
assert.strictEqual(accepted.invoices, 1, 'موافقة ⇒ فاتورة واحدة');
assert.strictEqual(accepted.stock, -2, 'موافقة ⇒ المخزون -٢ (١٢ مباع من ١٠)، طلع ' + accepted.stock);

console.log('PASS E148: سطرين لنفس الصنف (٦+٦) ومخزون ١٠ ⇒ التحذير يقول «المتاح 10، المطلوب 12»؛ رفض ⇒ مخزون 10 بلا فاتورة؛ موافقة ⇒ فاتورة ومخزون -2');
