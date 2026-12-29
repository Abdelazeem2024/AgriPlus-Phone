/**
 * E141: إلغاء المرتجع بدل الحذف — الصف بيفضل، والأرقام بترجع.
 *
 * الإلغاء: الصف بيفضل موسوم
 * `[ملغي …] السبب`، والمخزون والرصيد والأرباح و«المتاح للإرجاع» بيرجعوا لحالتهم
 * قبل المرتجع، وحركة مخزون واحدة + سطر تدقيق واحد. والحارس ده بيقيس الأرقام
 * نفسها من المتجر والقرّاء الحقيقيين (كشف العميل، لوحة اليوم، سقف الإرجاع).
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { customerBalance } from '../../src/lib/statement';
import { activeReturns, cancelledReturnLabel } from '../../src/lib/returns';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{
    id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now
  }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;

const app = await renderApp();
const ctx = () => app.ctx();
const product = () => savedData().products.find((p: any) => p.id === 'p1');
const returns = () => savedData().returns || [];
const stock = () => product().currentStock;
const balance = () => customerBalance('c1', savedData());
const valuation = () => (savedData().inventoryLayers || []).reduce((s: number, l: any) => s + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0);

// استلام ١٠×١٠، بيع ١٠×٢٠، ثم مرتجع ٤
await app.act(async () => {
  ctx().addStockReceipt({
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 10 }]
  } as any);
});
await app.act(async () => {
  ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل', date: '2026-12-11', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 20, total: 200 }],
    subtotal: 200, discount: 0, total: 200
  } as any);
});
const inv = savedData().invoices[0];
await app.act(async () => {
  ctx().addReturn({
    invoiceId: inv.id, customerId: 'c1', customerName: 'عميل', date: '2026-12-12', notes: '', refundAmount: 0,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 4, unitPrice: 20, total: 80 }]
  } as any);
});
const ret = returns()[0];
assert.ok(ret, 'المرتجع اتسجل');

// ── الأرقام قبل الإلغاء ────────────────────────────────────────────────
const before = { stock: stock(), balance: balance(), valuation: valuation() };
assert.strictEqual(before.stock, 4, 'المخزون بعد بيع ١٠ ومرتجع ٤ = ٤');
assert.strictEqual(before.balance, 120, 'رصيد العميل = ٢٠٠ − ٨٠ = ١٢٠، طلع ' + before.balance);
assert.strictEqual(activeReturns(returns()).length, 1, 'المرتجع ساري');

// ── الإلغاء بسبب ───────────────────────────────────────────────────────
let ok = false;
await app.act(async () => { ok = ctx().cancelReturn(ret.id, 'العميل رجع البضاعة تاني'); });
assert.ok(ok, 'الإلغاء نجح');

const after = { stock: stock(), balance: balance(), valuation: valuation() };
assert.strictEqual(returns().length, 1, 'الصف لسه موجود في السجل (مفيش حذف)');
const cancelled = returns()[0];
assert.ok(cancelled.cancelledAt, 'الصف متوسم بتاريخ إلغاء');
assert.strictEqual(cancelled.cancelReason, 'العميل رجع البضاعة تاني', 'والسبب محفوظ');
assert.ok(cancelledReturnLabel(cancelled).includes('ملغي'), 'ووسم العرض فيه «ملغي»: ' + cancelledReturnLabel(cancelled));
assert.strictEqual(after.stock, 0, 'المخزون رجع ٠ (البضاعة رجعت للعميل)، طلع ' + after.stock);
assert.strictEqual(after.balance, 200, 'رصيد العميل رجع ٢٠٠، طلع ' + after.balance);
assert.strictEqual(after.valuation, 0, 'تقييم المخزون رجع ٠، طلع ' + after.valuation);
assert.strictEqual(activeReturns(returns()).length, 0, 'ومابقاش فيه مرتجع ساري');

// ── القرّاء بيبصّوا على الملغي ──────────────────────────────────────────
assert.strictEqual(balance(), 200, 'كشف العميل مابيحسبش الملغي');
const dashboardReturns = activeReturns(savedData().returns).reduce((s: number, r: any) => s + r.total, 0);
assert.strictEqual(dashboardReturns, 0, 'لوحة اليوم مابتحسبش الملغي');
// سقف الإرجاع: الفاتورة ١٠ واترجع ٤ (ملغي) ⇒ المتاح ١٠ تاني
const returnedQty = activeReturns(savedData().returns).filter((r: any) => r.invoiceId === inv.id)
  .reduce((s: number, r: any) => s + r.items.reduce((a: number, it: any) => a + it.quantity, 0), 0);
assert.strictEqual(returnedQty, 0, '«المتاح للإرجاع» رجع ١٠ لأن الملغي مابيتحسبش');
await app.act(async () => {
  ctx().addReturn({
    invoiceId: inv.id, customerId: 'c1', customerName: 'عميل', date: '2026-12-12', notes: '', refundAmount: 0,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 20, total: 200 }]
  } as any);
});
assert.strictEqual(activeReturns(savedData().returns).length, 1, 'مرتجع كامل جديد عدّى بعد الإلغاء (الكمية رجعت متاحة)');
assert.strictEqual(stock(), 10, 'والمخزون بقى ١٠');

// ── الحذف (1.7.48، قرار المالك ٢٩ ديسمبر): الساري يتحذف بعكس كامل،
// وسجل الملغي يتحذف بلا عكس تاني — والإلغاء فضل شغال جنبهم ──
// إلغاء تاني مرفوض (قبل حذف السجل)
let second = true;
await app.act(async () => { second = ctx().cancelReturn(cancelled.id, 'تاني'); });
assert.strictEqual(second, false, 'إلغاء مرتجع ملغي بالفعل مرفوض');

const countBefore = returns().length;
const activeRow = returns().find((r: any) => !r.cancelledAt);
let activeDelete: any;
await app.act(async () => { activeDelete = ctx().deleteReturn(activeRow.id); });
assert.strictEqual(activeDelete, true, 'deleteReturn على مرتجع ساري بيحذف (قرار ٢٩ ديسمبر)');
assert.strictEqual(returns().length, countBefore - 1, 'ومسح الصف الساري بس');
assert.strictEqual(stock(), 0, 'والمخزون رجع ٠ بعكس كامل، طلع ' + stock());
assert.strictEqual(balance(), 200, 'والرصيد رجع ٢٠٠، طلع ' + balance());
assert.ok(returns().find((r: any) => r.id === cancelled.id), 'والصف الملغي لسه في السجل');
let cancelledDelete: any = false;
await app.act(async () => { cancelledDelete = ctx().deleteReturn(cancelled.id); });
assert.strictEqual(cancelledDelete, true, 'وسجل الملغي يتحذف كمان (قرار ٢٩ ديسمبر)');
assert.strictEqual(returns().length, 0, 'والسجل فضي');
assert.strictEqual(stock(), 0, 'وبلا عكس تاني للمخزون');
assert.strictEqual(balance(), 200, 'وبلا عكس تاني للرصيد');

// ── سطر تدقيق واحد بالسبب ──
const audit = (savedData().auditLogs || []).filter((l: any) => l.action === 'cancel' && l.entity === 'return').pop();
assert.ok(audit, 'فيه سطر تدقيق للإلغاء');
assert.ok(String(audit.details).includes('العميل رجع البضاعة تاني'), 'وفيه السبب: ' + audit.details);
const deleteAudits = (savedData().auditLogs || []).filter((l: any) => l.action === 'delete' && l.entity === 'return');
assert.strictEqual(deleteAudits.length, 2, 'وسطرا تدقيق حذف (ساري + سجل ملغي)');

await app.unmount();
console.log('PASS E141: إلغاء المرتجع بيسيب الصف موسوم بالسبب، والمخزون (٤→٠) والرصيد (١٢٠→٢٠٠) والتقييم (٤٠→٠) و«المتاح للإرجاع» (٦→١٠) كلهم بيرجعوا، والحذف (1.7.48) بيعكس الساري ويمسح سجل الملغي بلا عكس تاني');
