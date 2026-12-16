/**
 * E355 (r45 / D-08): لما نسخة الإنقاذ تتعمل، المحل لازم يعرف.
 * العيب المقاس على r44: البيانات التالفة بتتحفظ كنسخة إنقاذ، بس
 * `getLastLoadWarning()` بيرجّع null ومفيش أي رسالة — فالبيانات اتستبدلت
 * والمستخدم مش عارف، ولا هيدوّر على السبب ولا هيعرف إن فيه نسخة.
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
storage.dismissIntegrityNotice();
storage.loadData();

const keys = storage.listCorruptRescueKeys();
assert.strictEqual(keys.length, 1, `نسخة إنقاذ واحدة — طلع ${keys.length}`);
const notice = storage.getIntegrityNotice();
assert.ok(notice && notice.length > 20, `فيه لافتة بتظهر للمستخدم — طلعت ${notice}`);
assert.ok(/نسخة إنقاذ/.test(notice!), `اللافتة بتقول إن فيه نسخة إنقاذ — ${notice}`);
assert.ok(notice!.includes(keys[0]), `وبتسمّيها باسمها (${keys[0]}) — ${notice}`);
assert.ok(/تالفة/.test(notice!), 'وبتقول إن البيانات كانت تالفة');
assert.ok(/نسخة احتياطية|راجع/.test(notice!), 'وبتقول يعمل إيه بعد كده');

storage.dismissIntegrityNotice();
assert.strictEqual(storage.getIntegrityNotice(), null, 'المستخدم يقدر يقفلها');

store.set('agri-plus-data', JSON.stringify({ invoices: [], customers: [] }));
storage.restoreMemoryCache(null);
storage.loadData();
assert.strictEqual(storage.getIntegrityNotice(), null, 'التحميل السليم بلا لافتة');

console.log('PASS E355: نسخة الإنقاذ بتيجي مع لافتة بتسمّيها وتقول للمحل يراجع بياناته');
