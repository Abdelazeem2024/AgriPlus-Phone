/**
 * E1037: حسم الحراس الحمراء (قاعدة اليقين أو التأكد) — منع رجوع الفئات:
 * ١) استلام فوق فائض طبقات حقيقي: تأكيد مسمّي، والإلغاء = لا حفظ،
 *    والقبول يسيب الفائض معلنًا (ما يتبتلعش).
 * ٢) طبقة شبحية (مصدرها محذوف): تتقص بتأكيد، ما تعيشش كفائض.
 * ٣) دفعتان متساويتان مقصودتان بمفتاحي نموذج مختلفين: تتسجلا (قرار المالك).
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-31T00:00:00.000Z';
const W = () => (globalThis as any).window;
let confirmAnswer = true;
const confirms: string[] = [];

async function boot(layers: any[], stock: number) {
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
    products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
      purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: stock, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
    representatives: [{ id: 'rep1', name: 'مندوب', phone: '', region: '', commissionRate: 0, active: true, createdAt: now, updatedAt: now }],
    customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
    inventoryLayers: layers
  })) } });
  const storage: any = await import('../../src/db/storage');
  storage.restoreMemoryCache?.(null);
  confirms.length = 0;
  W().alert = () => {};
  W().confirm = (m: string) => { confirms.push(String(m)); return confirmAnswer; };
  const app = await renderApp();
  return app;
}
const layerQty = (d: any) => (d.inventoryLayers || [])
  .filter((l: any) => l.productId === 'p1' && Number(l.quantity) > 0)
  .reduce((s: number, l: any) => s + Number(l.quantity), 0);
const receipt = { representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-31', notes: '',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitCost: 70 }] } as any;

// ١) فائض حقيقي ٣ مجهولة فوق رصيد ٥: إلغاء = لا استلام؛ قبول = فائض باقٍ معلن
{
  const app = await boot([
    { id: 'l1', productId: 'p1', quantity: 5, unitCost: 60, date: '2026-11-01', createdAt: now },
    { id: 'l2', productId: 'p1', quantity: 3, unitCost: 0, date: '2026-11-02', createdAt: now }
  ], 5);
  const ctx: any = app.ctx();
  confirmAnswer = false;
  let ok: any;
  await app.act(async () => { ok = ctx.addStockReceipt(receipt); });
  assert.strictEqual(ok, false, 'إلغاء تأكيد الفائض = لا حفظ');
  assert.strictEqual((savedData().stockReceipts || []).length, 0, 'ولا استلام اتحفظ');
  assert.ok(confirms.some(c => /فائض طبقات/.test(c) && /غير معروفة/.test(c)),
    'التأكيد بيسمّي الفائض المجهول: ' + confirms.join(' | '));
  confirmAnswer = true;
  await app.act(async () => { ok = ctx.addStockReceipt(receipt); });
  assert.strictEqual(ok, true, 'القبول بيحفظ الاستلام');
  assert.strictEqual(savedData().products[0].currentStock, 6, 'الرصيد ٦');
  assert.strictEqual(layerQty(savedData()), 9, 'الفائض الحقيقي باقٍ معلنًا (٩ طبقات) ما اتبتلعش');
  await app.unmount();
}

// ٢) شبحية ٥@٦٠ مصدرها محذوف + حقيقية مجهولة ٥: الشبحية تتقص وحدها
{
  const app = await boot([
    { id: 'l-real', productId: 'p1', quantity: 5, unitCost: 0, receiptId: 'stock-opening', date: '2026-11-01', createdAt: now },
    { id: 'l-phantom', productId: 'p1', quantity: 5, unitCost: 60, receiptId: 'rcpt-gone', date: '2026-11-05', createdAt: now }
  ], 5);
  const ctx: any = app.ctx();
  confirmAnswer = true;
  let ok: any;
  await app.act(async () => { ok = ctx.addStockReceipt(receipt); });
  assert.strictEqual(ok, true, 'استلام فوق شبحية اتحفظ بعد التأكيد');
  const d = savedData();
  assert.strictEqual(layerQty(d), 6, 'الطبقات = الرصيد ٦ بعد قص الشبحية');
  assert.ok(!(d.inventoryLayers || []).some((l: any) => l.id === 'l-phantom' && Number(l.quantity) > 0),
    'الشبحية راحت');
  assert.ok(confirms.some(c => /الشبحية/.test(c)), 'والتأكيد سمّى الشبحية');
  await app.unmount();
}

// ٣) دفعتان متساويتان بمفتاحين مختلفين تتسجلا؛ نفس المفتاح يتحجب
{
  const app = await boot([
    { id: 'l1', productId: 'p1', quantity: 10, unitCost: 60, date: '2026-11-01', createdAt: now }
  ], 10);
  const ctx: any = app.ctx();
  confirmAnswer = true;
  const inv = { customerId: 'c1', customerName: 'عميل', date: '2026-12-31',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100, notes: '' };
  let a: any, b: any, c: any;
  await app.act(async () => { a = ctx.addInvoice(inv, 0, { requestId: 'e1037-form-1' }); });
  await app.act(async () => { b = ctx.addInvoice(inv, 0, { requestId: 'e1037-form-2' }); });
  await app.act(async () => { c = ctx.addInvoice(inv, 0, { requestId: 'e1037-form-1' }); });
  assert.strictEqual(a, true, 'فاتورة أولى');
  assert.strictEqual(b, true, 'متساوية مقصودة بمفتاح جديد تتسجل فورًا');
  assert.strictEqual(c, false, 'نفس مفتاح النموذج يتحجب');
  assert.strictEqual(savedData().invoices.length, 2, 'فاتورتان بس في المحفوظ');
  await app.unmount();
}

// ٤) صيغ TS غير القابلة للمحو (parameter property/enum) ما تدخلش src:
// اختبارات b1 بتشتغل بـstrip-only بتاعة Node في CI وبتقع عليها.
{
  const fs = await import('node:fs');
  const path = await import('node:path');
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true })
    .flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name))
      : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []);
  const bad = walk('src').filter(f =>
    /constructor\((private|public|protected|readonly)\b/.test(fs.readFileSync(f, 'utf8'))
    || /^\s*(export\s+)?enum\s+\w+/m.test(fs.readFileSync(f, 'utf8')));
  assert.deepStrictEqual(bad, [], 'صيغ غير قابلة للمحو في src: ' + bad.join(','));
}

console.log('PASS E1037: فائض حقيقي بتأكيد وإلغاء بلا حفظ · شبحية تتقص · متساويتان بمفتاحين تتسجلا ونفس المفتاح يتحجب');
