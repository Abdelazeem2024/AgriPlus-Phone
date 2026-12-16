/**
 * E337 (r40 / D-05): استيراد ملف ناقص قسم ميمسحش القسم عندنا.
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

const now = '2026-12-14T00:00:00.000Z';
const seeded: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, status: 'active', createdAt: now, updatedAt: now }],
  representatives: [], products: [], invoices: [], collections: [], returns: [],
  stockReceipts: [], payments: [], stockMovements: [], openingStockDocs: [], inventoryLayers: [],
  representativeReturns: [{ id: 'rr1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', items: [], totalValue: 100, notes: '', createdAt: now }],
  auditLogs: [{ id: 'a1', action: 'create', entity: 'customer', entityId: 'c1', details: 'عميل', timestamp: now }],
  settings: {}, license: null, trialStart: now, trialPeriodDays: 30, savedAt: now
};
store.set('agri-plus-data', JSON.stringify(seeded));

const storage = await import('../../src/db/storage');
storage.restoreMemoryCache(null);
storage.loadData();

const partial = {
  customers: [{ id: 'c2', name: 'عميل جديد', phone: '', address: '', notes: '', openingBalance: 0, status: 'active', createdAt: now, updatedAt: now }],
  products: [], invoices: []
};
// E109: الملف الناقص بيطلب إقرار صريح الأول — والرسالة بتسمّي الأقسام
const first = await storage.importFromJSON(JSON.stringify(partial));
assert.strictEqual(first.success, false, 'الملف الناقص مايتنفذش من غير إقرار');
assert.ok(/مرتجعات المندوبين|سجل التعديلات/.test(first.message || ''), 'والرسالة بتسمّي الأقسام: ' + first.message);
// وبعد الإقرار: الأقسام الغايبة بتفضل، مش بتتمسح
const res = await storage.importFromJSON(JSON.stringify(partial), { acknowledgeMissing: true });
assert.strictEqual(res.success, true, 'الاستيراد نجح بعد الإقرار: ' + res.message);
const after: any = storage.loadData();
assert.strictEqual((after.representativeReturns || []).length, 1, `مرتجع المندوبين لازم يفضل (١) — طلع ${(after.representativeReturns || []).length}`);
assert.ok((after.auditLogs || []).length >= 1, `سجل التدقيق لازم يفضل — طلع ${(after.auditLogs || []).length}`);
assert.strictEqual((after.customers || []).length, 1, 'العملاء اتستبدلوا بالملف');
assert.ok(/أقسام مش موجودة في الملف/.test(res.message || ''), 'والرسالة بتسمّي الأقسام اللي سابت: ' + res.message);
console.log('PASS E337: استيراد ملف ناقص مايمسحش الأقسام الغايبة، والرسالة بتعدّدها');
