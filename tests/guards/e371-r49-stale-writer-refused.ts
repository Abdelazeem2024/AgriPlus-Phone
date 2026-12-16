/**
 * E371 (r49 / D-12): الكاتب اللي معاه نسخة **أقدم** من اللي على القرص ما يكتبش.
 *
 * المقاس على r48: أساس (عميل c1) ⇒ كاتب «أ» ضاف c2 وحفظ (true) ⇒ كاتب «ب»
 * بنسخة **قبل أ** ضاف c3 وحفظ (true) ⇒ القرص بقى c1+c3 و**c2 ضاع** بلا تحذير.
 * النتيجة: مزامنة/تابين/تليفون وكمبيوتر بيمسحوا شغل بعض بصامت.
 */
import assert from 'node:assert';

const store = new Map<string, string>();
const g = globalThis as any;
g.localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() { return store.size; },
  clear: () => store.clear()
};

const storage: any = await import('../../src/db/storage');
const now = '2026-12-14T00:00:00.000Z';
const customer = (id: string, name: string) => ({ id, name, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now });
const base = () => ({
  customers: [customer('c1', 'عميل ١')], representatives: [], products: [], invoices: [], collections: [],
  returns: [], stockReceipts: [], stockMovements: [], auditLogs: [], openingStockDocs: [],
  inventoryLayers: [], representativeReturns: [], payments: [], settings: {}, license: null
}) as any;

// ١) أساس
storage.restoreMemoryCache(null);
const first = storage.loadData();
first.customers = [customer('c1', 'عميل ١')];
assert.strictEqual(storage.saveData(first, { allowEmpty: true }), true, 'الحفظ الأساسي نجح');

// ٢) كاتب «أ» شايل النسخة الحالية وبيضيف c2
const snapshotA = JSON.parse(JSON.stringify(first));
const writerA = storage.loadData();
writerA.customers = [...writerA.customers, customer('c2', 'عميل ٢')];
assert.strictEqual(storage.saveData(writerA, { allowEmpty: true }), true, 'كاتب أ حفظ c2');

// ٣) كاتب «ب» شايل نسخة **قبل** أ وبيضيف c3 ⇒ لازم يترفض
const writerB = JSON.parse(JSON.stringify(snapshotA));
writerB.customers = [...writerB.customers, customer('c3', 'عميل ٣')];
const bSaved = storage.saveData(writerB, { allowEmpty: true });
assert.strictEqual(bSaved, false,
  `الكتابة بنسخة أقدم مرفوضة (مش true كذّاب) — رجّع ${bSaved}`);

// ٤) القرص لسه فيه c2 (مفيش ضياع) والقرص مفيهوش c3
const disk: any = JSON.parse(store.get('agri-plus-data') || '{}');
const diskIds = (disk.customers || []).map((c: any) => c.id).sort();
assert.deepStrictEqual(diskIds, ['c1', 'c2'],
  `القرص فيه c1 وc2 والكتابة القديمة ما مسحتش c2 — طلع ${diskIds.join('، ')}`);

// ٥) مسار البرنامج الحي: persist بيحمل أحدث إصدار (getCurrentRevision) —
// لقطة قديمة **مختومة** بأحدث إصدار بتتكتب، عشان حفظ الجلسة نفسها ما يتقفلش
const stamped = JSON.parse(JSON.stringify(snapshotA));
stamped.customers = [...stamped.customers, customer('c5', 'عميل ٥')];
stamped.revision = storage.getCurrentRevision();
assert.ok(stamped.revision >= 2, `الإصدار الحي ٢ أو أكتر — طلع ${stamped.revision}`);
assert.strictEqual(storage.saveData(stamped, { allowEmpty: true }), true,
  'الكتابة من البرنامج (بأحدث إصدار) مسموحة — مفيش قفل على الجلسة الحية');

// ٦) الكاتب اللي بيعيد التحميل بيكتب عادي (مش قفل دائم)
storage.restoreMemoryCache(null);
const fresh = storage.loadData();
fresh.customers = [...fresh.customers, customer('c4', 'عميل ٤')];
assert.strictEqual(storage.saveData(fresh, { allowEmpty: true }), true, 'بعد إعادة التحميل الحفظ شغال');

console.log('PASS E371: كاتب بنسخة أقدم ⇒ رفض صريح (false) والقرص ما فقدش شغل حد · الكتابة من البرنامج بأحدث إصدار مسموحة · وإعادة التحميل بترجّع الحفظ');
