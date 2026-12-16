/**
 * E950 (AGP-091 / P-039 / U-042) — جزء الهاتف: رقم إصدار مخطط + ترحيل مرة واحدة
 * مختوم + فشل كتابة مسموع.
 *
 * المقاس على r59d: مفيش `schemaVersion` في أي مكان، والترحيلات الشكلية بتعمل كل
 * تحميل بلا علامة اكتمال، وفشل كتابتها صامت (`catch { /* مساحة *\/ }`).
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
console.log('E950 · AGP-091 · رقم إصدار مخطط الهاتف');
const storeMod: any = await import('../../src/db/storage');
const { SCHEMA_VERSION } = storeMod;

assert.strictEqual(typeof SCHEMA_VERSION, 'number', 'فيه رقم إصدار مخطط للهاتف');

const now = '2026-12-15T00:00:00.000Z';
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active',
  openingBalance: 0, createdAt: now, updatedAt: now };
// بيانات قديمة: بلا schemaVersion، وفيها paid قديم مش ممثَّل في التحصيلات
const legacy: any = makeData({ customers: [{ ...cust }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 1000, total: 1000, costAtSale: 600 }],
    subtotal: 1000, discount: 0, total: 1000, paid: 300, remaining: 700, notes: '', createdAt: now, updatedAt: now }],
  collections: [] });
delete legacy.schemaVersion;

setupDom({ storage: { 'agri-plus-data': JSON.stringify(legacy) } });
storeMod.restoreMemoryCache(null);
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = () => true;

const app = await renderApp();

// ── ١) الترحيل اتعمل مرة واتختم برقم إصدار ──
let d = savedData();
assert.strictEqual(Number((d as any).schemaVersion), SCHEMA_VERSION,
  `البيانات بقت مختومة برقم الإصدار ${SCHEMA_VERSION} — طلعت ${(d as any).schemaVersion}`);
const legacyCols = (d.collections || []).filter((c: any) => String(c.id).startsWith('legacy-paid-'));
assert.strictEqual(legacyCols.length, 1, `المدفوع القديم اتحوّل لصف تحصيل واحد — طلع ${legacyCols.length}`);
assert.strictEqual(Number((d.invoices || [])[0].paid || 0), 0, 'والحقل paid اتصفّر بعد الترحيل');

// ── ٢) العلامة اتثبتت على القرص (مش كل تحميل) ──
const rawAfter = JSON.parse(globalThis.localStorage.getItem('agri-plus-data') as string);
assert.strictEqual(Number(rawAfter.schemaVersion), SCHEMA_VERSION,
  `الختم محفوظ على القرص — طلع ${rawAfter.schemaVersion}`);

// ── ٣) تحميل تاني: مفيش صف ترحيل مكرر ──
await app.unmount();
storeMod.restoreMemoryCache(null);
const app2 = await renderApp();
const d2 = savedData();
const legacyCols2 = (d2.collections || []).filter((c: any) => String(c.id).startsWith('legacy-paid-'));
assert.strictEqual(legacyCols2.length, 1,
  `الترحيل مااتكررش في التحميل التاني — بقى ${legacyCols2.length} صف`);
await app2.unmount();

// ── ٤) فشل كتابة الترحيل مش صامت (فحص مصدر: رسالة للمستخدم) ──
const src = readFileSync(new URL('../../src/db/storage.ts', import.meta.url), 'utf8');
assert.ok(/ما قدرناش نحفظه على الجهاز/.test(src), 'فيه رسالة للمستخدم لما كتابة الترحيل تفشل');
assert.ok(!/catch \{ \/\* مساحة \*\/ \}\s*\n\s*\}\s*\n\s*noteSessionBaseline/.test(src),
  'ومفيش ابتلاع صامت لفشل كتابة الترحيل');

console.log('PASS E950: رقم إصدار مخطط للهاتف، ترحيل مرة واحدة مختوم، وفشل الكتابة مسموع');
