/**
 * E330 (R38b / D-09): جلستين على نفس التخزين — آخر كاتب مايمسحش شغل التاني.
 * السيناريو: جلسة ب فتحت البيانات، جلسة أ حفظت بعدها، جلسة ب بتحفظ ⇒ الحفظ
 * بيترفض برسالة «اقفل وافتح تاني»، واللي على القرص بيفضل شغل أ.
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

const KEY = 'agri-plus-data';
const T0 = '2026-12-01T10:00:00.000Z';
const T1 = '2026-12-01T10:01:00.000Z';
const seed = (savedAt: string, customerName: string) => JSON.stringify({
  savedAt,
  customers: [{ id: 'c-' + customerName, name: customerName, createdAt: savedAt, updatedAt: savedAt }],
  invoices: [], products: [], returns: [], collections: [], representativeReturns: []
});

store.set(KEY, seed(T0, 'عميل-أول'));
const storage = await import('../../src/db/storage');
storage.restoreMemoryCache(null);
const loaded = storage.loadData();
assert.strictEqual(loaded.customers.length, 1, 'جلسة ب فتحت البيانات وفيها عميل واحد');

// جلسة أ (نسخة تانية من البرنامج) بتحفظ عميل جديد بعد ما ب فتحت
store.set(KEY, seed(T1, 'عميل-جلسة-أ'));

// جلسة ب بتحفظ نسختها القديمة ⇒ لازم تترفض
const mine: any = { ...loaded, customers: [...loaded.customers, { id: 'c-ب', name: 'عميل-ب', createdAt: T1, updatedAt: T1 }] };
const saved = storage.saveData(mine);
assert.strictEqual(saved, false, 'حفظ جلسة ب فوق نسخة أحدث بيترفض');
const diskAfter = JSON.parse(store.get(KEY)!);
assert.ok(JSON.stringify(diskAfter).includes('عميل-جلسة-أ'), 'شغل جلسة أ لسه على القرص');
assert.ok(!JSON.stringify(diskAfter).includes('عميل-ب'), 'شغل جلسة ب ماتكتبش فوقه');

// نفس الجلسة بعد إعادة التحميل: الحفظ العادي بيمشي
storage.restoreMemoryCache(null);
const fresh = storage.loadData();
const ok = storage.saveData({ ...fresh, customers: [...fresh.customers, { id: 'c-ج', name: 'عميل-ج', createdAt: T1, updatedAt: T1 }] } as any);
assert.strictEqual(ok, true, 'الجلسة اللي على الأحدث بتحفظ عادي');
console.log('PASS E330: جلستين على نفس التخزين — الحفظ فوق نسخة أحدث بيترفض برسالة');
