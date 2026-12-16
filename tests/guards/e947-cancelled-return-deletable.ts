/**
 * E947 (قرار المالك ١٣ ديسمبر — مطابق لنسخة الكمبيوتر المسلَّمة): المرتجع
 * **مايتحذفش**، لا الساري ولا الملغي. الملغي بيتلغى ويفضل في السجل ومش محسوب في
 * أي رصيد، والصف ما بيتمسحش من الدفاتر أبدًا.
 *
 * كان هنا قرار مشرف (١٥ ديسمبر) بيتيح حذف الملغي نهائيًا بتأكيد — الشجرة
 * نفّذته، والكمبيوتر المسلَّم رفضه. القرار اتصلح لصالح المالك، والحارس ده بقى
 * بيثبّت القاعدة الصح بدل ما يفرض قرار وكيل.
 *
 * المقاس على r59d: `deleteReturn` على ملغي بيرجع فورًا بلا أي حذف، والشاشة بلا
 * زرار حذف ⇒ القاعدة قايمة. الحارس بيحميها من الانحدار (اللي حصل فعلًا).
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

console.log('E947 · قرار المالك · المرتجع الملغي مايتحذفش ويفضل في السجل');

const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-15T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active',
  openingBalance: 0, createdAt: now, updatedAt: now };
const cancelledReturn = { id: 'ret-c1', invoiceId: 'inv-gone', customerId: 'c1', customerName: 'عميل', date: '2026-12-02',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
  total: 100, refundAmount: 0, cancelledAt: '2026-12-03T00:00:00.000Z', notes: '', createdAt: now, updatedAt: now };

const seed: any = makeData({ products: [{ ...prod }], customers: [{ ...cust }], returns: [{ ...cancelledReturn }] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = () => true; // حتى لو المستخدم أكّد، الحذف مرفوض

const app = await renderApp();
const ctx: any = app.ctx();
const returns = () => savedData()?.returns || [];

let result: any = true;
await app.act(async () => { result = ctx.deleteReturn('ret-c1'); });
assert.strictEqual(result, false, 'deleteReturn على مرتجع ملغي بيرجع false — مش true');
assert.strictEqual(returns().length, 1, 'والصف لسه في السجل (ما اتمسحش)');
assert.strictEqual(returns()[0].id, 'ret-c1', 'ونفس الصف موجود بمعرّفه');
assert.ok(alerts.some(a => /ما بيتمسحش/.test(a) && /قرار المالك/.test(a)),
  'والرسالة بتقول «ما بيتمسحش (قرار المالك)» وبتقول البديل — اللي ظهر: ' + alerts.join(' | '));
const deleteAudit = (savedData()?.auditLogs || []).filter((l: any) => l.action === 'delete' && l.entity === 'return');
assert.strictEqual(deleteAudit.length, 0, `ومفيش سطر تدقيق حذف مرتجع — لقيت ${deleteAudit.length}`);

// الشاشة: مفيش زرار حذف للمرتجع (ولا أي نداء لـdeleteReturn من الصفحة)
const page = readFileSync(new URL('../../src/pages/CustomerReturns.tsx', import.meta.url), 'utf8');
assert.ok(!/deleteReturn\s*\(/.test(page),
  'شاشة المرتجعات ما بتناديش deleteReturn — الزرار اتشال (قرار المالك)');
assert.ok(/ملغي — مابيتحسبش/.test(page), 'والصف الملغي لسه بيبان موسوم «ملغي — مابيتحسبش»');

await app.unmount();
console.log('PASS E947: المرتجع الملغي مايتحذفش حتى مع تأكيد — الصف فضل، مفيش سطر حذف، ومفيش زرار في الشاشة');
