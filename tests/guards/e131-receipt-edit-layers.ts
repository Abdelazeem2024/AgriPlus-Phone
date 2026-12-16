/**
 * E131: تعديل استلام بضاعة — الرصيد السالب مسموح، وطبقات التكلفة بتتظبط مع الكمية.
 *
 * عيبان مقيسان في شجرة الهاتف قبل الإصلاح:
 *  ١) تعديل الاستلام كان بيرفض أي تعديل لصنف رصيده أقل من كمية الاستلام القديم،
 *     يعني محل باع زيادة (رصيد سالب) ما كانش يقدر يصلّح كمية أو تكلفة استلام قديم.
 *  ٢) التعديل كان بيصلّح الكمية والحركة **وبيسيب طبقة التكلفة القديمة** في الجدول،
 *     فتقييم المخزون يفضل على الكمية القديمة بصامت — وده فلوس.
 *
 * الحارس ده بيقيس الأرقام قبل وبعد من المسار الحقيقي (addStockReceipt /
 * updateStockReceipt / addInvoice)، مش من الشاشة:
 *  - استلام ١٠ بـ١٠٠ ⇒ تقييم ١٠٠٠. تعديل إلى ٦ بـ١٢٠ ⇒ التقييم ٧٢٠ والطبقة ٦ بـ١٢٠.
 *  - بيع ٤ من الستة، ثم تعديل إلى ٨ ⇒ المخزون ٤ والطبقة ٤ بـ١٢٠ والتقييم ٤٨٠.
 *  - استلام ٥ ثم بيع ٧ (رصيد ‎-٢)، تعديل إلى ٤ ⇒ بيسأل وبيكمّل، والرصيد ‎-٣.
 *  - والضابط: تعديل بينزّل رصيداً غير سالب تحت الصفر لسه مرفوض، والمخزون مايتغيّرش.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { valueLayers } from '../../src/lib/stockValue';

const now = '2026-12-12T00:00:00.000Z';
const mk = (id: string, name: string): any => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 0, salePrice: 200, minStock: 0, currentStock: 0, category: 'insecticide',
  notes: '', createdAt: now, updatedAt: now
});
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [mk('p1', 'صنف ١'), mk('p2', 'صنف ٢'), mk('p3', 'صنف ٣'), mk('p4', 'صنف ٤'), mk('p5', 'صنف ٥')]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const W = () => (globalThis as any).window;
const confirms: string[] = [];
const alerts: string[] = [];
let answer = true;
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = (m: string) => { confirms.push(String(m)); return answer; };

const app = await renderApp();
const ctx = () => app.ctx();
const product = (id: string) => savedData().products.find((p: any) => p.id === id);
const layersOf = (receiptId: string) =>
  (savedData().inventoryLayers || []).filter((l: any) => l.receiptId === receiptId);
const valuation = () => valueLayers(savedData().inventoryLayers).value;

// ── ١) استلام ١٠ بـ١٠٠ ⇒ تعديل إلى ٦ بـ١٢٠ ────────────────────────────────
await app.act(async () => {
  ctx().addStockReceipt({
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p1', productName: 'صنف ١', quantity: 10, unitCost: 100 }]
  } as any);
});
const r1 = savedData().stockReceipts[0];
assert.ok(r1, 'الاستلام اتسجل');
assert.strictEqual(product('p1').currentStock, 10, 'المخزون بعد الاستلام ١٠');
assert.strictEqual(valuation(), 1000, 'تقييم المخزون بعد الاستلام ١٠٠٠، طلع ' + valuation());

await app.act(async () => {
  ctx().updateStockReceipt(r1.id, {
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p1', productName: 'صنف ١', quantity: 6, unitCost: 120 }]
  } as any);
});
assert.strictEqual(product('p1').currentStock, 6, 'المخزون بعد التعديل ٦');
const lay1 = layersOf(r1.id);
assert.strictEqual(lay1.length, 1, 'طبقة واحدة للاستلام بعد التعديل، العدد: ' + lay1.length);
assert.strictEqual(lay1[0].quantity, 6, 'الطبقة بقت ٦ مش ١٠');
assert.strictEqual(lay1[0].unitCost, 120, 'والطبقة بالتكلفة الجديدة ١٢٠');
assert.strictEqual(valuation(), 720, 'تقييم المخزون ٧٢٠ بعد التعديل، طلع ' + valuation());

// ── ٢) بيع ٤، ثم تعديل إلى ٨: المستهلك يفضل بتكلفته والباقي بالجديدة ─────────
await app.act(async () => {
  ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل', date: '2026-12-11', notes: '',
    items: [{ productId: 'p1', productName: 'صنف ١', quantity: 4, unitPrice: 200, total: 800 }],
    subtotal: 800, discount: 0, total: 800
  } as any);
});
assert.strictEqual(product('p1').currentStock, 2, 'المخزون بعد بيع ٤ = ٢');
await app.act(async () => {
  ctx().updateStockReceipt(r1.id, {
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p1', productName: 'صنف ١', quantity: 8, unitCost: 120 }]
  } as any);
});
assert.strictEqual(product('p1').currentStock, 4, 'المخزون بعد التعديل إلى ٨ = ٤');
const lay2 = layersOf(r1.id);
assert.strictEqual(lay2.length, 1, 'طبقة واحدة بعد التعديل التاني');
assert.strictEqual(lay2[0].quantity, 4, 'الطبقة ٤ (٨ − ٤ اللي اتباعوا)، طلعت ' + lay2[0].quantity);
assert.strictEqual(valuation(), 480, 'التقييم ٤٨٠ (٤ × ١٢٠)، طلع ' + valuation());

// ── ٣) رصيد سالب أصلاً: التعديل بيسأل وبيكمّل ──────────────────────────────
await app.act(async () => {
  ctx().addStockReceipt({
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p2', productName: 'صنف ٢', quantity: 5, unitCost: 100 }]
  } as any);
});
const r2 = savedData().stockReceipts.find((r: any) => r.items[0].productId === 'p2');
await app.act(async () => {
  ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل', date: '2026-12-11', notes: '',
    items: [{ productId: 'p2', productName: 'صنف ٢', quantity: 7, unitPrice: 200, total: 1400 }],
    subtotal: 1400, discount: 0, total: 1400
  } as any);
});
assert.strictEqual(product('p2').currentStock, -2, 'بيع ٧ من ٥ = رصيد ‎-٢ (مسموح)');
confirms.length = 0;
answer = true;
let ok = false;
await app.act(async () => {
  ok = ctx().updateStockReceipt(r2.id, {
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p2', productName: 'صنف ٢', quantity: 4, unitCost: 100 }]
  } as any);
});
assert.ok(ok, 'التعديل عدّى على رصيد سالب أصلاً');
assert.ok(confirms.some((c) => c.includes('سالب بالفعل')), 'التعديل سأل وسمّى الرصيد السالب: ' + JSON.stringify(confirms));
assert.strictEqual(product('p2').currentStock, -3, 'الرصيد بقى ‎-٣، طلع ' + product('p2').currentStock);

// ── ٤) الضابط: تعديل بينزّل رصيداً غير سالب تحت الصفر لسه مرفوض ─────────────
await app.act(async () => {
  ctx().addStockReceipt({
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p3', productName: 'صنف ٣', quantity: 2, unitCost: 100 }]
  } as any);
});
const r3 = savedData().stockReceipts.find((r: any) => r.items[0].productId === 'p3');
await app.act(async () => {
  ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل', date: '2026-12-11', notes: '',
    items: [{ productId: 'p3', productName: 'صنف ٣', quantity: 1, unitPrice: 200, total: 200 }],
    subtotal: 200, discount: 0, total: 200
  } as any);
});
assert.strictEqual(product('p3').currentStock, 1, 'المخزون ١ قبل المحاولة');
alerts.length = 0;
answer = true;
let rejected = true;
await app.act(async () => {
  rejected = !ctx().updateStockReceipt(r3.id, {
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p3', productName: 'صنف ٣', quantity: 0, unitCost: 100 }]
  } as any);
});
assert.ok(rejected, 'التعديل اللي بينزّل رصيداً غير سالب تحت الصفر اترفض');
assert.ok(alerts.some((a) => a.includes('سيصبح سالباً')), 'والرسالة قالت إنه هيبقى سالب: ' + JSON.stringify(alerts));
assert.strictEqual(product('p3').currentStock, 1, 'والمخزون ما اتغيّرش');

// ── ٥) الدفعة المالية المرتبطة بالاستلام بتتبع المبلغ المسدد ────────────────
await app.act(async () => {
  ctx().addStockReceipt({
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p4', productName: 'صنف ٤', quantity: 3, unitCost: 100 }],
    paidAmount: 100
  } as any);
});
const r4 = savedData().stockReceipts.find((r: any) => r.items[0].productId === 'p4');
const payOf = () => (savedData().payments || []).filter((p: any) => p.receiptId === r4.id);
assert.strictEqual(payOf().length, 1, 'الاستلام عمل دفعة واحدة');
assert.strictEqual(Number(payOf()[0].amount), 100, 'الدفعة ١٠٠');
await app.act(async () => {
  ctx().updateStockReceipt(r4.id, {
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p4', productName: 'صنف ٤', quantity: 3, unitCost: 100 }],
    paidAmount: 40
  } as any);
});
assert.strictEqual(Number(payOf()[0].amount), 40, 'المسدد بقى ٤٠ فالدفعة بقت ٤٠، طلعت ' + Number(payOf()[0].amount));
assert.strictEqual(payOf().length, 1, 'ودفعة واحدة، مش اتنين');

// ── ٦) طبقات وهمية: رصيد ٠ وطبقات ٥ ⇒ التسوية بتطابقهم ──────────────────
// بضاعة أول المدة بتعمل الطبقة (٥×١٠٠) عشان المستند يبقى قابل للاعتماد
let doc2: any;
await app.act(async () => {
  doc2 = ctx().createOpeningDoc({
    date: '2026-12-11', createdBy: 'اختبار', notes: '',
    lines: [{ id: 'l5', productId: 'p5', productName: 'صنف ٥', unit: 'عبوة', quantity: 5, unitCost: 100, costKnown: true, supplierCompany: '', representativeId: '', representativeName: '', batchNumber: '' }]
  } as any);
});
await app.act(async () => {
  const res = ctx().approveOpeningDoc(doc2.id);
  assert.ok(res.ok, 'اعتماد مستند التسوية نجح: ' + JSON.stringify(res.errors));
});
assert.strictEqual(product('p5').currentStock, 5, 'مخزون الصنف ٥ = ٥');
assert.strictEqual(valuation(), 480 + 100 + 300 + 500, 'التقييم قبل التسوية = ١٣٨٠، طلع ' + valuation());
// نزّل الرصيد لصفر من مسار تعديل الصنف.
// قبل ١٣ ديسمبر كان المسار ده بيسيب الطبقات زي ما هي ⇒ ٥ وحدات بقيمة ٥٠٠ وهمية.
// بعد الإصلاح بقى يظبط الطبقات مع الرصيد (FIFO) ويسجّل التسوية في التدقيق،
// فالحالة الوهمية ما بقتش ممكنة من هنا. اللي بيفضل: بيانات قديمة وصلت بالطبقات
// أكبر من الرصيد — ودي لسه بتتشال في تسوية الجرد.
await app.act(async () => {
  ctx().updateProduct('p5', { currentStock: 0 } as any);
});
assert.strictEqual(product('p5').currentStock, 0, 'الرصيد صفر');
assert.strictEqual(valuation(), 480 + 100 + 300, 'تعديل الصنف شال الطبقات الزيادة (٥٠٠) فوراً، التقييم بقى ' + valuation());
const auditTrim = (savedData().auditLogs || []).filter((l: any) => /تسوية رصيد/.test(String(l.details || ''))).pop();
assert.ok(auditTrim, 'تسوية الرصيد متسجّلة في التدقيق: ' + JSON.stringify(auditTrim && auditTrim.details));
let res6: any;
await app.act(async () => { res6 = ctx().addOpeningStocktake(doc2.id, [{ productId: 'p5', newQty: 0 }], { date: '2026-12-12' }); });
assert.ok(res6.ok, 'التسوية نجحت: ' + JSON.stringify(res6.errors));
assert.strictEqual(valuation(), 480 + 100 + 300, 'التقييم ثابت ٨٨٠ بعد التسوية (مفيش طبقات وهمية ترجع)');

await app.unmount();
console.log('PASS E131: تعديل الاستلام بيظبط الطبقات (١٠٠٠←٧٢٠←٤٨٠) والدفعة المالية، والرصيد السالب بيسأل ويكمّل، والنزول من غير سالب لسالب مرفوض، والطبقات الوهمية بتتشال في التسوية');
