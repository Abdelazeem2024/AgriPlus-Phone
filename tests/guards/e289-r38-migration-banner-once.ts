/**
 * E289 (R38 / A-07 الترحيل على القرص): بانر الترحيل يطلع **مرة واحدة**.
 *
 * العيب المقاس (مشرف الهاتف): الترحيل بيحصل في الذاكرة (`storage.ts`) و
 * `cancelledAt` ماكانش بيتكتب على القرص، فالإشعار «اتعرّف على N مرتجع ملغي
 * قديم» كان بيطلع **كل تشغيل**، والصف القديم يفضل بلا علم على القرص للأبد.
 *
 * الإصلاح: أول تحميل فيه ترحيل بيكتب النسخة المترحّلة على القرص مرة واحدة.
 * الحارس بيقيس على مسار التحميل نفسه (من غير أي حفظ من واجهة):
 *  (١) الترحيل اتطبق في الذاكرة، (٢) **القرص** بقى فيه `cancelledAt`،
 *  (٣) تحميل تاني من نفس القرص مافيهوش ترحيل ⇒ مفيش بانر.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  returns: [{ id: 'r1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    total: 100, totalCost: 60, date: '2026-12-02', notes: '[ملغي 2026-12-02] صنف تالف', createdAt: now }]
});

setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(seeded) } });

// ── ١) التحميل لوحده (بلا أي حفظ من واجهة) ──
const first = storeMod.loadData();
assert.strictEqual(first.returns[0].cancelledAt, '2026-12-02T00:00:00.000Z', 'الترحيل اتطبق في الذاكرة');
assert.strictEqual(Number(storeMod.getLastCancelledReturnMigrationReport()?.cancelled), 1, 'والعدّاد بيقول ١ مرتجع اترحّل');

// ── ٢) القرص بقى فيه الترحيل — ده اللي كان ناقص ──
const onDisk = JSON.parse((globalThis as any).localStorage.getItem(STORAGE_KEY) || '{}');
assert.strictEqual(onDisk.returns?.[0]?.cancelledAt, '2026-12-02T00:00:00.000Z',
  `القرص بقى فيه cancelledAt — كان بيحصل في الذاكرة بس (طلع ${JSON.stringify(onDisk.returns?.[0]?.cancelledAt)})`);
assert.strictEqual(onDisk.returns?.[0]?.notes, 'صنف تالف', 'والوسم اتشال من ملاحظة القرص');

// ── ٣) تحميل تاني من نفس القرص: مفيش ترحيل ⇒ مفيش بانر ──
storeMod.restoreMemoryCache(null as any);
const second = storeMod.loadData();
assert.strictEqual(Number(storeMod.getLastCancelledReturnMigrationReport()?.cancelled || 0), 0,
  'التشغيل التاني مافيهوش ترحيل (العلم موجود على القرص)');
assert.strictEqual(second.returns[0].cancelledAt, '2026-12-02T00:00:00.000Z', 'والعلم مقروء من القرص');

// ── ٤) الشاشة: البانر يظهر في أول تشغيل بس ──
{
  setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(seeded) } });
  storeMod.restoreMemoryCache(null as any);
  const app = await renderApp();
  const notice = (app.ctx() as any).dateMigrationNotice;
  assert.ok(notice && /مرتجع ملغي قديم/.test(String(notice)), `أول تشغيل: البانر ظاهر — ${String(notice).slice(0, 100)}`);
  await app.unmount();

  storeMod.restoreMemoryCache(null as any);
  const again = await renderApp();
  assert.strictEqual((again.ctx() as any).dateMigrationNotice, null,
    `التشغيل اللي بعده: مفيش بانر — طلع ${String((again.ctx() as any).dateMigrationNotice).slice(0, 140)}`);
  await again.unmount();
}
console.log('PASS E289: الترحيل بيتكتب على القرص مرة واحدة، والبانر بيطلع في أول تشغيل بس');
