/**
 * E365 (r48 / E-08): البوابة اللي بتقفل الحفظ لازم يكون ليها **طريق رجوع** —
 * والطريق اللي البرنامج بيقوله للمحل هو الاستيراد، فلازم يشتغل.
 *
 * العيب المقاس على r47 (المشرف، SQLite حقيقي): تعديل صف من برّه ⇒ tampered ⇒
 * الحفظ مرفوض (صح) ⇒ **الاستيراد من جوّه البرنامج رجّع `success:false` بنفس
 * رسالة «الحفظ متوقف»** ⇒ البصمة فضلت tampered والحفظ فضل مرفوض، وإعادة
 * التشغيل ما فكّتش القفل. يعني المحل بيتقفل نهائي، وده أسوأ من العيب الأصلي.
 *
 * الحارس ده بيقيس الدورة كاملة من الباب الحقيقي (`importJson` مش `saveAllData`
 * بالعلم)، وعلى مسارين: SQLite ومسار التخزين المحلي.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-r48-recovery-'));
const electronPath = require.resolve('electron');
(require as any).cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: { app: { getPath: () => tmp } } };

const dbMod = require('../../electron/db.cjs');
const Database = require('better-sqlite3');
const now = '2026-12-14T00:00:00.000Z';

const payload = (names: string[]) => ({
  customers: names.map((name, i) => ({ id: 'c' + (i + 1), name, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now })),
  representatives: [], products: [], invoices: [], collections: [], payments: [],
  representativeReturns: [], stockReceipts: [], stockMovements: [], auditLogs: [],
  openingStockDocs: [], inventoryLayers: [], returns: [], settings: {},
  // license كائن زي ملف تصدير حقيقي — null بيترفض في تحقق الاستيراد
  // (E96) والحارس ده ما اتقاسش قبل كده لغياب binding، فالعيب كان مستخبي
  license: { activated: false, type: 'trial', machineId: '' }, savedAt: now
}) as any;

const diskNames = () => {
  const d = new Database(dbMod.getDbPath());
  try { return (d.prepare('SELECT name FROM customers ORDER BY rowid').all() as any[]).map(r => r.name); }
  finally { d.close(); }
};
const tamper = () => {
  const d = new Database(dbMod.getDbPath());
  try { d.prepare("UPDATE customers SET name = 'اسم متلاعب' WHERE id = 'c1'").run(); }
  finally { d.close(); }
};

// ── ١) قاعدة سليمة، وبعدها تعديل من برّه ─────────────────────────────
assert.ok(!dbMod.saveAllData(payload(['عميل أصلي']))?.success === false, 'الحفظ الأول نجح');
assert.deepStrictEqual(diskNames(), ['عميل أصلي'], 'القرص فيه الاسم الأصلي');

tamper();
assert.strictEqual(dbMod.loadAllData().integrity, 'tampered', 'التحميل بيكشف التعديل');

const before = diskNames();
const blocked = dbMod.saveAllData(payload(['اسم متاح']));
assert.strictEqual(blocked.success, false, `الحفظ على قاعدة معدَّلة مرفوض — ${JSON.stringify(blocked)}`);
assert.ok(/الحفظ متوقف/.test(String(blocked.error)), 'والرسالة بتقول يعمل إيه');
assert.deepStrictEqual(diskNames(), before, 'والقرص ما اتغيّرش');

// ── ٢) طريق الرجوع اللي البرنامج بيقوله: الاستيراد من جوّه البرنامج ──
const imported = dbMod.importJson(JSON.stringify(payload(['نسخة مستوردة'])));
assert.strictEqual(imported.success, true,
  `الاستيراد بيفك القفل — رجّع ${JSON.stringify(imported)} (r47: success:false بنفس رسالة «الحفظ متوقف»)`);
assert.deepStrictEqual(diskNames(), ['نسخة مستوردة'], 'والقاعدة بقت النسخة المستوردة');
assert.strictEqual(dbMod.loadAllData().integrity, 'ok',
  `والبصمة رجعت سليمة بعد الاستيراد — طلع ${dbMod.loadAllData().integrity}`);

// ── ٣) الحفظ رجع يشتغل عادي بعد الاستيراد ────────────────────────────
const afterImport = dbMod.saveAllData(payload(['نسخة مستوردة', 'عميل جديد']));
assert.ok(!afterImport || afterImport.success !== false,
  `الحفظ شغال بعد الاستيراد — ${JSON.stringify(afterImport)}`);
assert.deepStrictEqual(diskNames(), ['نسخة مستوردة', 'عميل جديد'], 'والصف الجديد اتكتب');

// ── ٤) القفل مايرجعش بإعادة التشغيل، وإعادة التشغيل ما بتقفلش المحل ──
dbMod.closeDb();
assert.strictEqual(dbMod.loadAllData().integrity, 'ok', 'إعادة التشغيل بعد الاستيراد: البصمة سليمة');
const afterRestart = dbMod.saveAllData(payload(['نسخة مستوردة', 'عميل جديد', 'عميل تالت']));
assert.ok(!afterRestart || afterRestart.success !== false,
  `وبعد إعادة التشغيل الحفظ شغال — ${JSON.stringify(afterRestart)}`);

// ── ٥) وسكة القفل برضه مقفولة: التعديل الجديد بيتكشف من جديد ────────
tamper();
assert.strictEqual(dbMod.loadAllData().integrity, 'tampered', 'التعديل الجديد بيتكشف (البوابة لسه شغالة)');
assert.strictEqual(dbMod.saveAllData(payload(['اسم تاني']))?.success, false, 'والحفظ مرفوض تاني');
const secondImport = dbMod.importJson(JSON.stringify(payload(['نسخة تانية'])));
assert.strictEqual(secondImport.success, true, `والاستيراد بيفك القفل تاني — ${JSON.stringify(secondImport)}`);
assert.strictEqual(dbMod.loadAllData().integrity, 'ok', 'والبصمة سليمة');
dbMod.closeDb();

// ── ٦) نفس الدورة على المسار المحلي (الهاتف) — ما اتكسرش ─────────────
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
const sealed: any = storage.loadData();
const saved0 = storage.saveData(sealed, { allowEmpty: true });
assert.ok(saved0 !== false, 'الحفظ المحلي الأول نجح');
{
  const raw = JSON.parse(store.get('agri-plus-data')!);
  raw.customers = [{ ...raw.customers[0], name: 'اسم متلاعب' }];
  store.set('agri-plus-data', JSON.stringify(raw));
}
storage.restoreMemoryCache(null);
const localLoaded: any = storage.loadData();
storage.restoreMemoryCache(null);
const localBlocked = storage.saveData(localLoaded);
assert.strictEqual(localBlocked, false, 'المسار المحلي: الحفظ على بيانات معدَّلة مرفوض');
const localImport = await storage.importFromJSON(JSON.stringify(payload(['نسخة محلية'])));
assert.strictEqual(localImport.success, true, `المسار المحلي: الاستيراد بيفك القفل — ${JSON.stringify(localImport)}`);
storage.restoreMemoryCache(null);
const localAfter: any = storage.loadData();
const localSave = storage.saveData(localAfter, { allowEmpty: true });
assert.ok(localSave !== false, 'والمسار المحلي بيرجع يحفظ بعد الاستيراد');

console.log('PASS E365: تعديل خارجي ⇒ رفض والقرص ما اتغيّرش ⇒ الاستيراد بيفك القفل ⇒ الحفظ رجع ⇒ البصمة ok ⇒ وإعادة التشغيل ما بتقفلش المحل (SQLite + المسار المحلي)');
