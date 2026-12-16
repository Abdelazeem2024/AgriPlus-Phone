/**
 * E295 (R38): سقف الفلوس والكميات ومدى التواريخ.
 *
 * العيب المقاس (المراجع على الهاتف): سعر **١٠^١٢** اتقبل واتحفظ، وتاريخ
 * **١٩٠٠-٠١-٠١** و**٢١٠٠-١٢-٣١** اتقبلوا واتحفظوا بلا أي تحقق. الكمية
 * السالبة والنص مكان الرقم والبيع أكتر من المخزون كانوا شغالين صح.
 *
 * السقوف: فلوس لحد مليار للقيمة الواحدة · كمية لحد مليون في السطر ·
 * تاريخ من 2000-01-01 لآخر السنة الجاية.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { MAX_MONEY, MAX_QUANTITY, dateInRange, dateMax, moneyOverLimit } from '../../src/lib/limits';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 100, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now };
const rep = { id: 'rp1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };

const seed = makeData({ products: [prod], customers: [cust], representatives: [rep] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
const alerts: string[] = [];
(globalThis as any).window.confirm = () => true;
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
const app = await renderApp();
const store = app.ctx() as any;

const invoice = (over: any = {}) => ({
  customerId: 'c1', customerName: 'عميل', date: '2026-12-14',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
  subtotal: 100, discount: 0, total: 100, notes: '', ...over
});

// ── ١) سعر ١٠^١٢ ⇒ مرفوض ──
alerts.length = 0;
let ok: any;
await app.act(async () => {
  ok = store.addInvoice(invoice({ items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 1e12, total: 1e12 }], subtotal: 1e12, total: 1e12 }) as any, 0);
});
assert.strictEqual(ok, false, 'فاتورة بسعر ١٠^١٢ مرفوضة');
assert.strictEqual((savedData().invoices || []).length, 0, 'ومااتحفظتش');
assert.ok(alerts.some(a => /أكبر من الحد المسموح/.test(a)), `ورسالة بتقول السبب — ${alerts.join(' | ').slice(0, 160)}`);

// ── ٢) كمية أكبر من مليون ⇒ مرفوضة ──
alerts.length = 0;
await app.act(async () => {
  ok = store.addInvoice(invoice({ items: [{ productId: 'p1', productName: 'صنف', quantity: 2_000_000, unitPrice: 1, total: 2_000_000 }], subtotal: 2_000_000, total: 2_000_000 }) as any, 0);
});
assert.strictEqual(ok, false, 'كمية ٢ مليون مرفوضة');
assert.ok(alerts.some(a => /الكمية .* أكبر من الحد/.test(a)), `ورسالتها — ${alerts.join(' | ').slice(0, 160)}`);

// ── ٣) تاريخ ١٩٠٠ ⇒ مرفوض · ٢١٠٠ ⇒ مرفوض ──
for (const badDate of ['1900-01-01', '2100-12-31']) {
  alerts.length = 0;
  await app.act(async () => { ok = store.addInvoice(invoice({ date: badDate }) as any, 0); });
  assert.strictEqual(ok, false, `فاتورة بتاريخ ${badDate} مرفوضة`);
  assert.ok(alerts.some(a => /خارج المدى المقبول/.test(a)), `ورسالة بمدى التاريخ — ${alerts.join(' | ').slice(0, 160)}`);
}

// ── ٤) تحصيل ودفعة وسعر استلام فوق السقف ⇒ مرفوضين ──
alerts.length = 0;
await app.act(async () => { ok = store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 1e12, date: '2026-12-14', notes: '' }); });
assert.strictEqual(ok, false, 'تحصيل ١٠^١٢ مرفوض');
await app.act(async () => { ok = store.addPayment({ representativeId: 'rp1', representativeName: 'مندوب', amount: 1e12, date: '2026-12-14', notes: '' } as any); });
assert.strictEqual(ok, false, 'دفعة ١٠^١٢ مرفوضة');
await app.act(async () => {
  ok = store.addStockReceipt({ representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-14',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitCost: 1e12 }], paidAmount: 0, notes: '' });
});
assert.strictEqual(ok, false, 'استلام بتكلفة ١٠^١٢ مرفوض');

// ── ٥) الأرقام العادية لسه بتعدّي ──
alerts.length = 0;
await app.act(async () => { ok = store.addInvoice(invoice() as any, 0); });
assert.strictEqual(ok, true, 'فاتورة عادية ١×١٠٠ بتعدّي');
assert.strictEqual((savedData().invoices || []).length, 1, 'واتحفظت');

// ── ٦) حدود الدالة نفسها ──
assert.strictEqual(moneyOverLimit(MAX_MONEY), false, 'المليار بالظبط مسموح');
assert.strictEqual(moneyOverLimit(MAX_MONEY + 1), true, 'وفوقه مرفوض');
assert.strictEqual(dateInRange('2000-01-01'), true, 'أول المدى مسموح');
assert.strictEqual(dateInRange('1999-12-31'), false, 'قبله مرفوض');
assert.strictEqual(dateInRange(dateMax()), true, 'آخر المدى مسموح');
assert.strictEqual(MAX_QUANTITY, 1_000_000, 'سقف الكمية مليون');
await app.unmount();
console.log('PASS E295: سقف المليار للفلوس ومليون للكمية ومدى 2000→السنة الجاية بيتطبقوا على الفاتورة والتحصيل والدفعة والاستلام');
