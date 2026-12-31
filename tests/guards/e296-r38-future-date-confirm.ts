/**
 * E296 (R38 / C-16): التاريخ المستقبلي — تحذير و«متابعة»، والبعيد مرفوض.
 *
 * العيب المقاس (المراجع): مستند بضاعة أول المدة بتاريخ **٢٠٣٠** طلع `ok:true`
 * وطبقة المخزون دخلت بتاريخ ٢٠٣٠، ومن غير حركة سابقة كان بيطلع **صفر تحذيرات**.
 * وقرار المالك: التاريخ المستقبلي **تحذير أحمر + «متابعة»**، والفاضي يترفض.
 *
 * التطبيق: أي تاريخ بيعدّي على `requireDate` (فاتورة · تحصيل · مرتجع ·
 * استلام) بيتأكد إنه مش في المستقبل، والتاريخ بره المدى (٢٠٣٠) مرفوض خالص؛
 * ونفس المدى على مستندات أول المدة عند الاعتماد.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 100, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now };

const seed = makeData({ products: [prod], customers: [cust] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
const confirms: string[] = [];
const alerts: string[] = [];
let answer = false;
(globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return answer; };
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
const app = await renderApp();
const store = app.ctx() as any;

const invoice = (date: string) => ({
  customerId: 'c1', customerName: 'عميل', date,
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
  subtotal: 100, discount: 0, total: 100, notes: ''
});

// ── ١) تاريخ قريب في المستقبل ⇒ تحذير، و«إلغاء» مايحفظش ──
// نسبي دائماً (الثابت كان يقلب أحمر بعد مروره) + بعيد خارج المدى نسبياً كمان
const future = (() => { const d = new Date(); d.setDate(d.getDate() + 60); return d.toISOString().slice(0, 10); })();
const far = `${new Date().getFullYear() + 3}-01-01`;
let ok: any;
await app.act(async () => { ok = store.addInvoice(invoice(future) as any, 0); });
assert.strictEqual(ok, false, '«إلغاء» على تحذير المستقبل مايحفظش');
assert.ok(confirms.some(c => /في المستقبل/.test(c)), `التحذير ظهر — ${confirms.join(' | ').slice(0, 160)}`);
assert.strictEqual((savedData().invoices || []).length, 0, 'ومافيش فاتورة اتسجلت');

// ── ٢) نفس التاريخ مع «متابعة» ⇒ بتتحفظ ──
answer = true;
await app.act(async () => { ok = store.addInvoice(invoice(future) as any, 0); });
assert.strictEqual(ok, true, '«متابعة» بتحفظ');
assert.strictEqual((savedData().invoices || []).length, 1, 'والفاتورة اتسجلت بتاريخها');

// ── ٣) تاريخ ٢٠٣٠ ⇒ مرفوض خالص (مفيش تحذير وخلاص) ──
answer = true;
confirms.length = 0;
alerts.length = 0;
await app.act(async () => { ok = store.addInvoice(invoice(far) as any, 0); });
assert.strictEqual(ok, false, '٢٠٣٠ مرفوض');
assert.ok(alerts.some(a => /خارج المدى المقبول/.test(a)), `ورسالة بالمدى — ${alerts.join(' | ').slice(0, 160)}`);
assert.strictEqual((savedData().invoices || []).length, 1, 'ومااتسجلش سطر زيادة');

// ── ٤) مستند أول المدة بتاريخ ٢٠٣٠ ⇒ الاعتماد مرفوض برسالته ──
{
  let docId = '';
  await app.act(async () => { docId = store.createOpeningDoc({ date: far, createdBy: 'اختبار' }).id; });
  await app.act(async () => {
    store.updateOpeningDoc(docId, {
      lines: [{ id: 'l1', productId: 'p1', productName: 'صنف', unit: 'عبوة', quantity: 5, unitCost: 60,
        costKnown: true, supplierCompany: '', representativeId: '', representativeName: '',
        batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي' }]
    });
  });
  const res = store.approveOpeningDoc(docId);
  assert.strictEqual(res.ok, false, 'اعتماد مستند بتاريخ ٢٠٣٠ مرفوض');
  assert.ok(res.errors.some((e: string) => /خارج المدى المقبول/.test(e)),
    `ورسالة بتقول المدى — ${JSON.stringify(res.errors).slice(0, 200)}`);
  const layers = (savedData().inventoryLayers || []).filter((l: any) => l.date === far);
  assert.strictEqual(layers.length, 0, 'ومافيش طبقة دخلت بتاريخ ٢٠٣٠');
}
await app.unmount();
console.log('PASS E296: التاريخ المستقبلي بيحذّر ويستأذن، و٢٠٣٠ مرفوض في الفواتير ومستندات أول المدة');
