/**
 * E1008 (1.7.48، قرار المالك ٢٩ ديسمبر — يلغي قرار ١٣/١٤ ديسمبر):
 * تعديل وحذف مرتجع العميل ومرتجع المندوب بأزرار حقيقية، بأرقام محسوبة:
 *  - عميل: استلام ١٠@٦٠، بيع ٥@١٠٠ مدفوع ٥٠٠، مرتجع ٢ (٢٠٠، مسترد ٢٠٠)
 *    ← تعديله لـ٣ (٣٠٠، مسترد ٣٠٠): مخزون ٧←٨، ربح ١٢٠←٨٠، تقييم ٤٢٠←٤٨٠
 *    ← حذفه بعد التعديل: مخزون ٥، ربح ٢٠٠، تقييم ٣٠٠ (حالة ما قبل المرتجع).
 *  - بضاعة مرتجعة اتباعت جزئيًا: الحذف والتعديل مرفوضان برسالة مسمّاة.
 *  - مندوب: استلام ١٠@٥٠، مرتجع ٤ (٢٠٠) ← تعديله لـ٦ (٣٠٠): مخزون ٦←٤،
 *    رصيد مندوب ٩٠٠←٨٠٠ ← حذفه بعد التعديل: مخزون ١٠، رصيد ١١٠٠.
 *  - ملغي بكاش غير مردود: حذف السجل مرفوض لحد الحسم، وبعد الحسم يتحذف
 *    السجل فقط بلا عكس تاني. وكل تعديل/حذف بسطر تدقيق قبل/بعد.
 *  - تصدير/استيراد بعد التعديل والحذف: الأرقام ثابتة.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
import { customerBalance } from '../../src/lib/statement';
import { repBalance } from '../../src/lib/repBalance';
import { computeProfit } from '../../src/lib/profit';

console.log('E1008 · 1.7.48 · تعديل وحذف مرتجعات العميل والمندوب بأرقام محسوبة');

const now = '2026-12-01T00:00:00.000Z';
const prod = (id: string, name: string, cost: number, price: number) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: cost, salePrice: price, minStock: 0, currentStock: 0, category: 'insecticide',
  notes: '', createdAt: now, updatedAt: now
});
const seed: any = makeData({
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [prod('p1', 'صنف', 60, 100), prod('p2', 'صنف مندوب', 50, 90)]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
const storeMod: any = await import('../../src/db/storage');
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
const W = () => (globalThis as any).window;
const alerts: string[] = [];
const confirms: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = (m: string) => { confirms.push(String(m)); return true; };

const app = await renderApp();
const ctx = () => app.ctx();
const d = () => savedData();
const stock = (pid: string) => d().products.find((p: any) => p.id === pid).currentStock;
const valuation = (pid: string) => (d().inventoryLayers || [])
  .filter((l: any) => l.productId === pid)
  .reduce((s: number, l: any) => s + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0);
const layerQty = (pid: string) => (d().inventoryLayers || [])
  .filter((l: any) => l.productId === pid)
  .reduce((s: number, l: any) => s + (Number(l.quantity) || 0), 0);
const profit = () => computeProfit(d().invoices, d().returns, d().products).netProfit;
const audit = (action: string, entity: string) =>
  (d().auditLogs || []).filter((l: any) => l.action === action && l.entity === entity);
const eq = (a: any, b: any, label: string) =>
  assert.ok(Math.abs(Number(a) - Number(b)) < 0.005, `${label}: طلع ${a} والمتوقع ${b}`);

// ── عميل: استلام ١٠@٦٠، بيع ٥@١٠٠ مدفوع كاملًا، مرتجع ٢ بمسترد ٢٠٠ ──
await app.act(async () => {
  ctx().addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }] });
});
await app.act(async () => {
  ctx().addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-11', notes: '', discount: 0,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }],
    subtotal: 500, total: 500 }, 500);
});
const inv1 = d().invoices[0];
eq(stock('p1'), 5, 'مخزون بعد البيع'); eq(customerBalance('c1', d()), 0, 'رصيد بعد دفع كامل');
eq(profit(), 200, 'ربح ٥×٤٠');

await app.act(async () => {
  ctx().addReturn({ invoiceId: inv1.id, customerId: 'c1', customerName: 'عميل', date: '2026-12-12', notes: '',
    refundAmount: 200, total: 200,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }] });
});
const ret1 = d().returns[0];
assert.ok(ret1, 'المرتجع اتسجل');
eq(stock('p1'), 7, 'مخزون بعد مرتجع ٢'); eq(valuation('p1'), 420, 'تقييم ٧@٦٠');
eq(customerBalance('c1', d()), 0, 'رصيد: ٥٠٠−٥٠٠−٢٠٠+٢٠٠'); eq(profit(), 120, 'ربح ٣×٤٠');

// ── تعديل المرتجع ٢←٣ (٣٠٠، مسترد ٣٠٠): الفرق وحده يتحرك ──
let ok: any;
await app.act(async () => {
  ok = ctx().updateReturn(ret1.id, { invoiceId: inv1.id, customerId: 'c1', customerName: 'عميل',
    date: '2026-12-12', notes: 'تعديل كمية', refundAmount: 300, total: 300,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 100, total: 300 }] });
});
assert.strictEqual(ok, true, 'تعديل مرتجع العميل نجح — تنبيهات: ' + alerts.join(' | '));
assert.strictEqual(d().returns.length, 1, 'مرتجع واحد (استبدال لا إضافة)');
assert.strictEqual(d().returns[0].id, ret1.id, 'نفس المعرّف بعد التعديل');
eq(d().returns[0].total, 300, 'إجمالي بعد التعديل'); eq(d().returns[0].refundAmount, 300, 'مسترد بعد التعديل');
eq(stock('p1'), 8, 'مخزون ٧←٨'); eq(layerQty('p1'), 8, 'طبقات = مخزون'); eq(valuation('p1'), 480, 'تقييم ٨@٦٠');
eq(customerBalance('c1', d()), 0, 'رصيد: ٥٠٠−٥٠٠−٣٠٠+٣٠٠'); eq(profit(), 80, 'ربح ٢×٤٠ بعد التعديل');
{
  const rows = audit('update', 'return');
  assert.strictEqual(rows.length, 1, 'سطر تدقيق تعديل واحد');
  assert.ok(/قبل 200/.test(rows[0].details) && /بعد 300/.test(rows[0].details),
    'التدقيق قبل/بعد: ' + rows[0].details);
}

// تعديل مرفوض (كمية فوق الفاتورة) لا يفقد القديم
alerts.length = 0;
await app.act(async () => {
  ok = ctx().updateReturn(ret1.id, { invoiceId: inv1.id, customerId: 'c1', customerName: 'عميل',
    date: '2026-12-12', notes: '', refundAmount: 0, total: 600,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 6, unitPrice: 100, total: 600 }] });
});
assert.strictEqual(ok, false, 'تعديل فوق سقف الفاتورة مرفوض');
eq(d().returns[0].total, 300, 'القديم فضل ٣٠٠ بعد رفض التعديل');
eq(stock('p1'), 8, 'المخزون ما اتحركش مع الرفض');

// ── حذف بعد التعديل: رجوع لحالة ما قبل المرتجع بالحرف ──
confirms.length = 0;
await app.act(async () => { ok = ctx().deleteReturn(ret1.id); });
assert.strictEqual(ok, true, 'حذف مرتجع العميل نجح');
assert.ok(confirms.some(m => m.includes('عميل') && m.includes('300')),
  'تأكيد الحذف يسمّي العميل والمبلغ: ' + confirms.join(' | '));
assert.strictEqual(d().returns.length, 0, 'الصف اتحذف');
eq(stock('p1'), 5, 'مخزون رجع ٥'); eq(valuation('p1'), 300, 'تقييم رجع ٣٠٠');
eq(customerBalance('c1', d()), 0, 'رصيد رجع ٠'); eq(profit(), 200, 'ربح رجع ٢٠٠');
{
  const rows = audit('delete', 'return');
  assert.strictEqual(rows.length, 1, 'سطر تدقيق حذف واحد');
  eq(rows[0].amount, 300, 'مبلغ تدقيق الحذف');
}

// ── بضاعة مرتجعة اتباعت جزئيًا: حذف/تعديل مرفوضان برسالة مسمّاة ──
await app.act(async () => {
  ctx().addReturn({ invoiceId: inv1.id, customerId: 'c1', customerName: 'عميل', date: '2026-12-13', notes: '',
    refundAmount: 0, total: 200,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }] });
});
const ret2 = d().returns[0];
eq(stock('p1'), 7, 'مخزون بعد مرتجع تاني ٢');
await app.act(async () => {
  ctx().addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-14', notes: '', discount: 0,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 6, unitPrice: 100, total: 600 }],
    subtotal: 600, total: 600 }, 0);
});
eq(stock('p1'), 1, 'مخزون بعد بيع ٦ (جزء من المرتجع اتباع)');
alerts.length = 0;
await app.act(async () => { ok = ctx().deleteReturn(ret2.id); });
assert.strictEqual(ok, false, 'حذف مرتجع اتباع جزء منه مرفوض');
assert.ok(alerts.some(m => /اتباع بعد المرتجع/.test(m)), 'رسالة الحذف مسمّاة: ' + alerts.join(' | '));
assert.strictEqual(d().returns.length, 1, 'الصف فضل بعد رفض الحذف');
eq(stock('p1'), 1, 'المخزون ما اتحركش');
alerts.length = 0;
await app.act(async () => {
  ok = ctx().updateReturn(ret2.id, { invoiceId: inv1.id, customerId: 'c1', customerName: 'عميل',
    date: '2026-12-13', notes: '', refundAmount: 0, total: 100,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }] });
});
assert.strictEqual(ok, false, 'تعديل مرتجع اتباع جزء منه مرفوض');
assert.ok(alerts.some(m => /اتباع بعد المرتجع/.test(m)), 'رسالة التعديل مسمّاة: ' + alerts.join(' | '));
eq(d().returns[0].total, 200, 'المرتجع فضل ٢٠٠');

// ── مندوب: استلام ١٠@٥٠، مرتجع ٤ ← تعديل ٦ ← حذف ──
await app.act(async () => {
  ctx().addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-15', notes: '',
    items: [{ productId: 'p2', productName: 'صنف مندوب', quantity: 10, unitCost: 50 }] });
});
eq(repBalance(d(), 'rep1').balance, 1100, 'رصيد مندوب: استلامات ٦٠٠+٥٠٠');
await app.act(async () => {
  ctx().addRepresentativeReturn({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-16',
    notes: '', totalValue: 200, costUnknownQty: 0,
    items: [{ productId: 'p2', productName: 'صنف مندوب', quantity: 4, unitPrice: 50 }] });
});
const repRet = d().representativeReturns[0];
assert.ok(repRet, 'مرتجع المندوب اتسجل');
eq(stock('p2'), 6, 'مخزون مندوب بعد مرتجع ٤'); eq(repRet.totalValue, 200, 'قيمة مرتجع مندوب ٤@٥٠');
eq(repBalance(d(), 'rep1').balance, 900, 'رصيد مندوب ١١٠٠−٢٠٠'); eq(valuation('p2'), 300, 'تقييم ٦@٥٠');

await app.act(async () => {
  ok = ctx().updateRepresentativeReturn(repRet.id, { representativeId: 'rep1', representativeName: 'مندوب',
    date: '2026-12-16', notes: 'تعديل', totalValue: 300, costUnknownQty: 0,
    items: [{ productId: 'p2', productName: 'صنف مندوب', quantity: 6, unitPrice: 50 }] });
});
assert.strictEqual(ok, true, 'تعديل مرتجع المندوب نجح — تنبيهات: ' + alerts.join(' | '));
assert.strictEqual(d().representativeReturns.length, 1, 'مرتجع مندوب واحد (استبدال)');
assert.strictEqual(d().representativeReturns[0].id, repRet.id, 'نفس المعرّف');
eq(d().representativeReturns[0].totalValue, 300, 'قيمة بعد التعديل ٦@٥٠');
eq(stock('p2'), 4, 'مخزون ٦←٤'); eq(layerQty('p2'), 4, 'طبقات = مخزون'); eq(valuation('p2'), 200, 'تقييم ٤@٥٠');
eq(repBalance(d(), 'rep1').balance, 800, 'رصيد مندوب ١١٠٠−٣٠٠');
{
  const rows = audit('update', 'representativeReturn');
  assert.strictEqual(rows.length, 1, 'سطر تدقيق تعديل مندوب واحد');
  assert.ok(/قبل 200/.test(rows[0].details) && /بعد 300/.test(rows[0].details),
    'تدقيق مندوب قبل/بعد: ' + rows[0].details);
}

confirms.length = 0;
await app.act(async () => { ok = ctx().deleteRepresentativeReturn(repRet.id); });
assert.strictEqual(ok, true, 'حذف مرتجع المندوب بعد التعديل نجح');
assert.ok(confirms.some(m => m.includes('مندوب') && m.includes('300')),
  'تأكيد حذف المندوب يسمّي المندوب والمبلغ: ' + confirms.join(' | '));
assert.strictEqual(d().representativeReturns.length, 0, 'صف المندوب اتحذف');
eq(stock('p2'), 10, 'مخزون مندوب رجع ١٠'); eq(valuation('p2'), 500, 'تقييم رجع ٥٠٠');
eq(repBalance(d(), 'rep1').balance, 1100, 'رصيد مندوب رجع ١١٠٠');

// ── ملغي بكاش غير مردود: حذف السجل مرفوض لحد الحسم، ثم سجل فقط ──
const inv2 = d().invoices.find((i: any) => i.id !== inv1.id);
await app.act(async () => {
  ctx().addReturn({ invoiceId: inv2.id, customerId: 'c1', customerName: 'عميل', date: '2026-12-17', notes: '',
    refundAmount: 100, total: 100,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }] });
});
const ret3 = d().returns.find((r: any) => r.id !== ret2.id);
assert.ok(ret3, 'مرتجع تالت اتسجل');
eq(stock('p1'), 2, 'مخزون ١+١');
await app.act(async () => { ok = ctx().cancelReturn(ret3.id, 'غلط', { cashReturnedAmount: 0 }); });
assert.strictEqual(ok, true, 'إلغاء بمسترد غير مردود');
eq(stock('p1'), 1, 'مخزون رجع ١ بعد الإلغاء');
alerts.length = 0;
await app.act(async () => { ok = ctx().deleteReturn(ret3.id); });
assert.strictEqual(ok, false, 'حذف ملغي عليه كاش مستحق مرفوض');
assert.ok(alerts.some(m => /كاش مسترد غير مردود 100/.test(m)), 'رسالة الكاش مسمّاة: ' + alerts.join(' | '));
assert.ok(d().returns.find((r: any) => r.id === ret3.id), 'الصف فضل');
await app.act(async () => { ok = ctx().resolveCancelledReturnCash(ret3.id, 100); });
assert.strictEqual(ok, true, 'حسم الكاش المردود كاملًا');
const balBefore = customerBalance('c1', d());
await app.act(async () => { ok = ctx().deleteReturn(ret3.id); });
assert.strictEqual(ok, true, 'حذف سجل الملغي بعد الحسم نجح');
assert.ok(!d().returns.find((r: any) => r.id === ret3.id), 'السجل اتحذف');
eq(stock('p1'), 1, 'مفيش عكس تاني للمخزون');
eq(customerBalance('c1', d()), balBefore, 'مفيش عكس تاني للرصيد');

// ── أزرار الشاشتين موجودة ──
const custPage = readFileSync(new URL('../../src/pages/CustomerReturns.tsx', import.meta.url), 'utf8');
assert.ok(/openEdit\(r\)/.test(custPage) && />\s*تعديل\s*</.test(custPage), 'زرار تعديل مرتجع عميل في الشاشة');
assert.ok(/deleteReturn\(r\.id\)/.test(custPage) && />\s*حذف\s*</.test(custPage), 'زرار حذف مرتجع عميل في الشاشة');
assert.ok(/إلغاء المرتجع/.test(custPage), 'زرار الإلغاء فضل موجود');
const repPage = readFileSync(new URL('../../src/pages/RepresentativeReturns.tsx', import.meta.url), 'utf8');
assert.ok(/openEdit\(r\)/.test(repPage) && />\s*تعديل\s*</.test(repPage), 'زرار تعديل مرتجع مندوب في الشاشة');
assert.ok(/deleteRepresentativeReturn\(r\.id\)/.test(repPage), 'زرار حذف مرتجع مندوب في الشاشة');

// ── تصدير/استيراد بعد التعديل والحذف: الأرقام ثابتة ──
{
  const backup = storeMod.buildCompleteBackup(d());
  const json = JSON.stringify(backup);
  const preview = storeMod.previewImportFromJSON(json);
  assert.strictEqual(preview.success, true, 'معاينة استيراد النسخة: ' + preview.message);
  const normalized = storeMod.normalizeData(JSON.parse(json));
  eq(customerBalance('c1', normalized), customerBalance('c1', d()), 'رصيد عميل بعد الاستيراد');
  eq(repBalance(normalized, 'rep1').balance, 1100, 'رصيد مندوب بعد الاستيراد');
  eq(computeProfit(normalized.invoices, normalized.returns, normalized.products).netProfit, profit(),
    'ربح بعد الاستيراد');
  assert.strictEqual(normalized.returns.length, d().returns.length, 'عدد المرتجعات بعد الاستيراد');
}

await app.unmount();
console.log('PASS E1008: تعديل/حذف عميل (٢٠٠←٣٠٠←حذف، مخزون وربح وتقييم بالحرف)، رفض المباع جزئيًا، تعديل/حذف مندوب (٢٠٠←٣٠٠←حذف)، ملغي بكاش، تدقيق قبل/بعد، تصدير/استيراد ثابت');
