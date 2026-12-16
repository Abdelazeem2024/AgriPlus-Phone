/**
 * E357 (r46 / E-08): البيانات المعدَّلة من بره ما تتكتبش كحقيقة جديدة.
 * العيب على r45: فحص السلامة كان **بيكشف** بس — البرنامج يفتح ويحذّر، وأي حفظ
 * بعدها بيختم الأرقام المعدَّلة ويعتمدها. يعني اللي عدّل الملف والبيان مع بعض
 * بيمشي، والتعديل بيتحوّل لرقم رسمي عند أول حفظة.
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
const storage = await import('../../src/db/storage');
const clean: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [], invoices: [], collections: [], returns: [], payments: [],
  representatives: [], stockReceipts: [], representativeReturns: [], stockMovements: [],
  auditLogs: [], openingStockDocs: [], inventoryLayers: [], settings: {}
};

storage.restoreMemoryCache(null);
assert.strictEqual(storage.saveData({ ...clean, savedAt: now } as any), true, 'الحفظ الأول نجح');
storage.restoreMemoryCache(null);
storage.loadData();
assert.strictEqual(storage.isIntegrityUnverified(), false, 'وبدون علامة تعديل');

const raw = JSON.parse(store.get('agri-plus-data')!);
raw.customers[0].name = 'اسم متلاعب';
store.set('agri-plus-data', JSON.stringify(raw));
storage.restoreMemoryCache(null);
storage.loadData();
assert.strictEqual(storage.isIntegrityUnverified(), true, 'التعديل اتكشف والعلامة اشتغلت');

const before = store.get('agri-plus-data');
const saved = storage.saveData({ ...clean, customers: [{ ...clean.customers[0], name: 'اسم متلاعب' }], savedAt: now } as any);
assert.strictEqual(saved, false, 'الحفظ على بيانات معدَّلة مرفوض');
assert.strictEqual(store.get('agri-plus-data'), before, 'والملف المحفوظ ما اتغيّرش (ولا اتختم من جديد)');
assert.ok(/الحفظ متوقف/.test(storage.getIntegrityNotice() || ''), `واللافتة بتقول ليه — ${storage.getIntegrityNotice()}`);

const r = await storage.importFromJSON(JSON.stringify({ ...clean, integrityHash: undefined, savedAt: undefined }), { allowEmpty: true, acknowledgeMissing: true });
assert.strictEqual(r.success, true, `استيراد نسخة سليمة نجح — ${r.message}`);
assert.strictEqual(storage.isIntegrityUnverified(), false, 'والعلامة اتصفّرت');
storage.restoreMemoryCache(null);
assert.strictEqual(storage.saveData({ ...clean, savedAt: now } as any), true, 'والحفظ رجع يشتغل بعد النسخة السليمة');

{
  storage.restoreMemoryCache(null);
  storage.loadData();
  assert.strictEqual(storage.isIntegrityUnverified(), false, 'إعادة التشغيل على بيانات البرنامج نفسه مش تعديل خارجي');
  assert.strictEqual(storage.saveData({ ...clean, savedAt: now } as any), true, 'والحفظ شغال عادي');
}
{
  storage.restoreMemoryCache(null);
  const d2 = storage.loadData();
  assert.strictEqual(storage.isIntegrityUnverified(), false, `تحديث البرنامج مايعملش قفل — ${storage.getIntegrityNotice() || ''}`);
  assert.ok(d2, 'والبيانات مقروءة');
}

console.log('PASS E357: تعديل من بره بيوقف الحفظ لحد استرجاع نسخة سليمة من داخل البرنامج — وبلا إيجابيات كاذبة');
