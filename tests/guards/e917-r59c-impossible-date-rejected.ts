/**
 * E917 (بند ٦ من قائمة العشرة على r59c): التاريخ المستحيل كان بيعدّي.
 *
 * العيب المقاس (المراجع على r59c): `dateInRange('2026-13-45')` بيرجّع true،
 * لأن الفحص كان مقارنة نصّية بحتة مع حدود المدى. الشهر ١٣ واليوم ٤٥ مش تاريخ
 * في أي تقويم، وأي نص بين 2000-01-01 و2027-12-31 كان بيعدّي — فتاريخ مستحيل
 * بيوصل للتخزين ويفسد ترتيب FIFO والتقارير.
 *
 * الحارس بيقيس الحالتين: الدالة نفسها، ومسار الحفظ الحقيقي (فاتورة بتاريخ
 * مستحيل ما تتحفظش ولازم تطلع رسالة).
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { dateInRange } from '../../src/lib/limits';
const storeMod: any = await import('../../src/db/storage');

// ── ١) الدالة: تواريخ مستحيلة تترفض ──
const impossible = ['2026-13-45', '2026-02-30', '2026-04-31', '2026-00-10', '2026-01-00', '2026-06-31', '2025-02-29'];
for (const bad of impossible) {
  assert.strictEqual(dateInRange(bad, new Date('2026-12-14T00:00:00.000Z')), false,
    `التاريخ ${bad} مستحيل في التقويم ولازم يترفض`);
}
// ── ٢) والتواريخ الحقيقية لسه مقبولة (الإصلاح ما كسرش المدى) ──
const real = ['2026-12-31', '2026-01-01', '2024-02-29', '2026-12-14'];
for (const good of real) {
  assert.strictEqual(dateInRange(good, new Date('2026-12-14T00:00:00.000Z')), true,
    `التاريخ ${good} حقيقي وداخل المدى ولازم يُقبل`);
}
// ── ٣) وخارج المدى لسه مرفوض (1900 · 2100) ──
for (const out of ['1900-01-01', '2100-12-31']) {
  assert.strictEqual(dateInRange(out, new Date('2026-12-14T00:00:00.000Z')), false, `${out} خارج المدى`);
}

// ── ٤) مسار الحفظ الحقيقي: فاتورة بتاريخ 2026-13-45 ما تتحفظش ──
const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 100, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now };
const seed = makeData({ products: [prod], customers: [cust] });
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

alerts.length = 0;
let ok: any;
await app.act(async () => {
  ok = store.addInvoice(invoice({ date: '2026-13-45' }) as any, 0);
});
assert.strictEqual(ok, false, 'فاتورة بتاريخ 2026-13-45 لازم تترفض');
assert.strictEqual((savedData().invoices || []).length, 0, 'ومااتحفظتش ولا فاتورة');
assert.ok(alerts.length > 0, `ولازم تطلع رسالة للمستخدم — ${alerts.join(' | ').slice(0, 160)}`);

// ── ٥) ونفس المسار لسه بيقبل تاريخ حقيقي ──
alerts.length = 0;
await app.act(async () => {
  ok = store.addInvoice(invoice({ date: '2026-12-14' }) as any, 0);
});
assert.strictEqual(ok, true, 'فاتورة بتاريخ حقيقي لازم تتحفظ');
assert.strictEqual((savedData().invoices || []).length, 1, 'واتحفظت فعلاً');

console.log('PASS E917: التاريخ المستحيل مرفوض (2026-13-45 · 02-30 · 04-31 · 06-31) والحقيقي مقبول، ومسار الحفظ بيرفضه برسالة');
