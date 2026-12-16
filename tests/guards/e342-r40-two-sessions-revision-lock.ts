/**
 * E342 (r40 / D-11): جلستين على نفس التخزين — الكتابة اللي أساسها قديم بتترفض
 * حتى لو الكتابتين في نفس المللي ثانية (رقم إصدار، مش ساعة).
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

const now = '2026-12-14T10:00:00.000Z';
const seed = (name: string, revision: number) => JSON.stringify({
  savedAt: now, revision,
  customers: [{ id: 'c-' + name, name, createdAt: now, updatedAt: now }],
  products: [], invoices: [], returns: [], collections: [], representativeReturns: []
});

store.set('agri-plus-data', seed('أ', 1));
const storage = await import('../../src/db/storage');
storage.restoreMemoryCache(null);
const loaded = storage.loadData();
assert.strictEqual(storage.getSessionBaselineRevision(), 1, 'أساس الإصدار = 1 بعد التحميل');

store.set('agri-plus-data', seed('ب', 2));

const mine: any = { ...loaded, customers: [...loaded.customers, { id: 'c-ج', name: 'ج', createdAt: now, updatedAt: now }] };
const saved = storage.saveData(mine);
assert.strictEqual(saved, false, 'الحفظ فوق إصدار أحدث بيترفض حتى لو نفس المللي ثانية');
const disk = JSON.parse(store.get('agri-plus-data')!);
assert.ok(JSON.stringify(disk).includes('ب'), 'وشغل الجلسة التانية لسه على القرص');

storage.restoreMemoryCache(null);
const fresh = storage.loadData();
const ok = storage.saveData({ ...fresh, customers: [...fresh.customers, { id: 'c-د', name: 'د', createdAt: now, updatedAt: now }] } as any);
assert.strictEqual(ok, true, 'الحفظ على الأحدث بيمشي');
const after = JSON.parse(store.get('agri-plus-data')!);
assert.ok(Number(after.revision) >= 3, `الإصدار بيزيد بعد الحفظ — طلع ${after.revision}`);
console.log('PASS E342: جلستين — الكتابة على أساس قديم بتترفض برقم الإصدار');
