/**
 * B1 (M-024/M-025/M-038/M-048/M-052): قلب الحفظ على الهاتف.
 * - أول جلسة بعد ترقية بلا savedAt: حفظتين ناجحتين، لا قفل جلسة.
 * - كاتبان في نفس المللي ثانية: الثاني يترفض بالتوكن، الأول ما يندهسش.
 * - مرآة محلية فاشلة على الهاتف: القاعدة هي النجاح، الذاكرة ما ترجعش
 *   للقديم، والحفظة اللي بعدها ما تمسحش التغيير من القاعدة.
 * - ويب بلا قاعدة: فشل المرآة = فشل حفظ، وكائن المتصل/الكاش ما يتلمسوش.
 * SQL الحقيقي بيتنفذ على node:sqlite — الشرط الذري نفسه بيتمتحن.
 */
import assert from 'node:assert';
import { setupDom, makeData, forceNativeForTest, STORAGE_KEY } from './lib/harness';

setupDom({});
await forceNativeForTest(true);
const { DatabaseSync } = await import('node:sqlite');
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE app_data (id INTEGER PRIMARY KEY CHECK (id = 1),
  json_blob TEXT NOT NULL, updated_at TEXT, write_token TEXT);`);
const conn = {
  // Band B/U-08: الاستعلام الحقيقي بيتنفذ زي ما هو (أقسام + صف قديم)
  query: async (sql: string) => {
    return { values: db.prepare(sql).all() };
  },
  run: async (sql: string, params: any[]) => {
    const info = db.prepare(sql).run(...params);
    return { changes: { changes: info.changes } };
  },
  execute: async (sql: string) => { db.exec(sql); }
};
const cap: any = await import('../../src/db/capacitorDb');
cap.capacitorDbIo.getConnection = async () => conn;
const storage: any = await import('../../src/db/storage');
// Band B/U-08: القرص الحالي = الأقسام (meta نقطة الالتزام)؛ الصف القديم ترحيل
const row = () => {
  try {
    const sections = db.prepare('SELECT section, json_blob, updated_at, write_token FROM app_sections').all() as any[];
    const meta = sections.find(r => r.section === '__meta__');
    if (meta) {
      const data: any = { ...(JSON.parse(meta.json_blob).rest || {}) };
      for (const r of sections) if (r.section !== '__meta__') data[r.section] = JSON.parse(r.json_blob);
      return { json_blob: JSON.stringify(data), updated_at: meta.updated_at, write_token: meta.write_token };
    }
  } catch { /* جدول الأقسام لسه ما اتعملش */ }
  return db.prepare('SELECT json_blob, updated_at, write_token FROM app_data WHERE id = 1').get() as any;
};
const cust = (id: string, name: string) => ({ id, name, phone: '', address: '', balance: 0, openingBalance: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01' });

// ── M-025: blob قديم بلا savedAt/updated_at ──────────────────────────
const legacy = makeData({ customers: [cust('c1', 'أحمد')] });
delete legacy.savedAt;
db.prepare('INSERT INTO app_data (id, json_blob, updated_at, write_token) VALUES (1, ?, NULL, NULL)')
  .run(JSON.stringify(legacy));
const loaded = await cap.loadFromCapacitor();
assert.ok(loaded && loaded.includes('c1'), 'القديم اتحمّل');
assert.strictEqual(cap.getSessionBaseline(), 0, 'أساس قديم بلا ختم = صفر معروف');
// كتابة ترحيل/فائز بنفس الحمولة بلا savedAt
await cap.saveToCapacitor(JSON.stringify(legacy));
assert.ok(row().updated_at, 'أول حفظة ختمت updated_at');
assert.ok(JSON.parse(row().json_blob).savedAt, 'والحمولة نفسها اتختمت savedAt');
assert.ok(cap.getSessionBaseline() > 0, 'والأساس اتحدّث (كان يفضل صفر فيقفل الجلسة)');
// الحفظة التانية في نفس الجلسة
const second = { ...JSON.parse(row().json_blob), customers: [cust('c1', 'أحمد'), cust('c2', 'سامي')],
  savedAt: new Date(Date.now() + 1000).toISOString(), writeToken: cap.newWriteToken() };
await cap.saveToCapacitor(JSON.stringify(second));
assert.strictEqual(JSON.parse(row().json_blob).customers.length, 2, 'حفظة تانية ناجحة في أول جلسة بعد الترقية');

// ── M-038: كاتبان بنفس المللي ثانية ─────────────────────────────────
const baseToken = row().write_token;
const baseSavedAt = Date.parse(JSON.parse(row().json_blob).savedAt);
const sameMs = new Date(baseSavedAt + 5000).toISOString();
cap.setSessionBaseline(baseSavedAt, baseToken);
const writerA = { ...JSON.parse(row().json_blob), customers: [cust('cA', 'كاتب أ')], savedAt: sameMs, writeToken: 'token-A' };
await cap.saveToCapacitor(JSON.stringify(writerA));
assert.strictEqual(JSON.parse(row().json_blob).customers[0].id, 'cA', 'الكاتب الأول اتحفظ');
// الكاتب الثاني: نفس الأساس، نفس savedAt بالمللي، توكن مختلف
cap.setSessionBaseline(baseSavedAt, baseToken);
const writerB = { ...writerA, customers: [cust('cB', 'كاتب ب')], writeToken: 'token-B' };
let refused = false;
try { await cap.saveToCapacitor(JSON.stringify(writerB)); } catch (e: any) {
  refused = /أحدث/.test(String(e?.message || ''));
}
assert.ok(refused, 'الكاتب الثاني في نفس المللي اترفض صراحة');
assert.strictEqual(JSON.parse(row().json_blob).customers[0].id, 'cA', 'شغل الأول ما اندهسش');
// إعادة كتابة نفس حمولة الأول (flush) نجاح بلا دهس
cap.setSessionBaseline(baseSavedAt, baseToken);
await cap.saveToCapacitor(JSON.stringify(writerA));
assert.strictEqual(JSON.parse(row().json_blob).customers[0].id, 'cA', 'إعادة كتابة نفس التوكن نجاح');

// ── M-024/M-048: مرآة فاشلة على الهاتف، القاعدة هي الأصل ────────────
const ls = (globalThis as any).localStorage;
const mirrorSeed = makeData({ customers: [cust('c1', 'أحمد')],
  savedAt: new Date(Date.now() - 60000).toISOString(), revision: 3, writeToken: 'mirror-base' });
ls.setItem(STORAGE_KEY, JSON.stringify(mirrorSeed));
storage.loadData();
cap.setSessionBaseline(Date.parse(mirrorSeed.savedAt), 'mirror-base');
// القاعدة على نفس الأساس (صف قديم — الأقسام بتتمسح عشان الأساس يبقى منه)
try { db.exec('DELETE FROM app_sections'); } catch { /* ignore */ }
db.prepare('UPDATE app_data SET json_blob = ?, updated_at = ?, write_token = ? WHERE id = 1')
  .run(JSON.stringify(mirrorSeed), mirrorSeed.savedAt, 'mirror-base');
const proto = Object.getPrototypeOf(ls);
const realSetItem = proto.setItem;
proto.setItem = function (k: string, v: string) {
  if (k === STORAGE_KEY) throw new Error('QuotaExceededError');
  return realSetItem.call(this, k, v);
};
const incoming = { ...storage.loadData(), customers: [cust('c1', 'أحمد'), cust('c2', 'سامي')] };
const savedNative = storage.saveData(incoming);
assert.strictEqual(savedNative, true, 'مرآة فاشلة على الهاتف ≠ فشل حفظ (القاعدة هي النجاح)');
assert.strictEqual(storage.loadData().customers.length, 2, 'الذاكرة ما رجعتش للقطة القديمة');
assert.ok(await storage.awaitPendingPhoneWrite(), 'كتابة القاعدة اتأكدت');
assert.strictEqual(JSON.parse(row().json_blob).customers.length, 2, 'التغيير وصل القاعدة');
proto.setItem = realSetItem;
// الحفظة اللي بعدها تبني على الجديد وما تمسحوش
const next = { ...storage.loadData(), customers: [...storage.loadData().customers, cust('c3', 'منى')] };
assert.strictEqual(storage.saveData(next), true, 'حفظة بعد فشل المرآة ناجحة');
assert.ok(await storage.awaitPendingPhoneWrite(), 'وتأكيدها وصل');
assert.strictEqual(JSON.parse(row().json_blob).customers.length, 3, 'القاعدة فيها التلاتة — مفيش دهس للقديم');
const mirrorMeta = JSON.parse(ls.getItem(STORAGE_KEY));
assert.strictEqual(mirrorMeta.__agriMirrorMeta, 1, 'Band B: مرآة الهاتف بيانات وصفية بس');
assert.strictEqual(mirrorMeta.counts.customers, 3, 'والمرآة رجعت متزامنة بالأعداد');
assert.ok(ls.getItem(STORAGE_KEY).length <= 1024 * 1024, 'المرآة ≤ 1MB');

// ── M-052/M-048 ويب: فشل = لا لمس للمتصل ولا الكاش ─────────────────
await forceNativeForTest(false);
const before = storage.loadData();
const caller: any = { ...before, customers: [...before.customers, cust('c4', 'هاني')],
  savedAt: before.savedAt, revision: before.revision, writeToken: before.writeToken };
proto.setItem = function (k: string, v: string) {
  if (k === STORAGE_KEY) throw new Error('QuotaExceededError');
  return realSetItem.call(this, k, v);
};
assert.strictEqual(storage.saveData(caller), false, 'ويب بلا قاعدة: فشل المرآة فشل حفظ صريح');
proto.setItem = realSetItem;
assert.strictEqual(caller.savedAt, before.savedAt, 'كائن المتصل ما اتختمش قبل نجاح الكتابة');
assert.strictEqual(caller.revision, before.revision, 'ولا revision اتقدّم');
assert.strictEqual(storage.loadData().customers.length, 3, 'الكاش ما اتحرّكش على كتابة فاشلة');
assert.strictEqual(storage.saveData(caller), true, 'بعد رجوع المساحة الحفظ بينجح');
assert.strictEqual(storage.loadData().customers.length, 4, 'والتغيير اتحفظ فعلاً');

console.log('PASS e988 B1: ترقية بلا savedAt حفظتين · نفس المللي يترفض بالتوكن · مرآة فاشلة على الهاتف ما ترجّعش ولا تدهس · ويب فاشل ما يلمسش المتصل/الكاش');
