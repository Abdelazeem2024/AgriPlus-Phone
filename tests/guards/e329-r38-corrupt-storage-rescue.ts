/**
 * E329 (R38b / localStorage): بيانات محفوظة تالفة ⇒ البرنامج بيبدأ فاضي **وبيحفظ
 * نسخة خام** من الملف التالف قبل أي حفظة.
 * العيب على r38: `loadData` كان بيمسك خطأ JSON ويبلعه، وأول حفظة بتمسح النسخة
 * التالفة للأبد ⇒ كل بيانات المحل بتضيع بلا أثر ولا إنقاذ.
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

const corrupt = '{"invoices":[{"id":"i1","total":170}], "customers":[{"id":"c1"';
store.set('agri-plus-data', corrupt);

const storage = await import('../../src/db/storage');
storage.restoreMemoryCache(null);
const data = storage.loadData();

assert.ok(data, 'البرنامج بيرجع بيانات افتراضية بدل ما يقع');
assert.strictEqual((data.invoices || []).length, 0, 'المحفوظ التالف مش بيتقرأ كأنه سليم');
assert.strictEqual(store.get('agri-plus-data'), corrupt, 'النسخة التالفة الأصلية مامسوحتش وقت التحميل');

const rescueKeys = storage.listCorruptRescueKeys();
assert.strictEqual(rescueKeys.length, 1, `فيه نسخة إنقاذ واحدة — طلع ${rescueKeys.length}`);
assert.strictEqual(store.get(rescueKeys[0]), corrupt, 'نسخة الإنقاذ فيها نفس النص التالف بالحرف');
assert.strictEqual(storage.getCorruptRescueKey(), rescueKeys[0], 'الشاشة تعرف مفتاح آخر نسخة إنقاذ');

store.set('agri-plus-data', JSON.stringify({ invoices: [], customers: [] }));
storage.restoreMemoryCache(null);
storage.loadData();
assert.strictEqual(storage.listCorruptRescueKeys().length, 1, 'التحميل السليم ما بيعملش نسخة إنقاذ');
console.log('PASS E329: البيانات التالفة بتتحفظ نسخة خام قبل أي مسح، والبرنامج بيفتح');
