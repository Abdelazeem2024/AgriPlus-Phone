/**
 * E361 (r46b / E-08 على مسار SQLite): قاعدة معدَّلة من برّه ما تتقفلش كحقيقة.
 * العيب المقاس على r46: تعديل صف في القاعدة من برّه ⇒ loadAllData رجّع
 * integrity:'tampered' (كشف صح)، وبعدها saveAllData نجح وكتب فوق البيانات.
 * البوابة كانت على المسار المحلي بس، وdbSave مكانش بيفحص البصمة عند الحفظ.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-sqlite-tamper-'));
const electronPath = require.resolve('electron');
(require as any).cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: { app: { getPath: () => tmp } } };

const dbMod = require('../../electron/db.cjs');
const Database = require('better-sqlite3');
const now = '2026-12-14T00:00:00.000Z';
const payload = (names: string[]) => ({
  customers: names.map((name, i) => ({ id: 'c' + (i + 1), name, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now })),
  representatives: [], products: [], invoices: [], collections: [], payments: [],
  representativeReturns: [], stockReceipts: [], stockMovements: [], auditLogs: [],
  openingStockDocs: [], inventoryLayers: [], returns: [], settings: {}, license: null, savedAt: now
}) as any;

const first = dbMod.saveAllData(payload(['عميل أصلي']));
assert.ok(!first || first.success !== false, `الحفظ الأول نجح — ${JSON.stringify(first)}`);
const diskNames = () => {
  const d = new Database(dbMod.getDbPath());
  try { return (d.prepare('SELECT name FROM customers ORDER BY rowid').all() as any[]).map(r => r.name); }
  finally { d.close(); }
};
assert.deepStrictEqual(diskNames(), ['عميل أصلي'], 'القرص فيه الاسم الأصلي');

{
  const d = new Database(dbMod.getDbPath());
  d.prepare("UPDATE customers SET name = 'اسم متلاعب' WHERE id = 'c1'").run();
  d.close();
}
const loaded = dbMod.loadAllData();
assert.strictEqual(loaded.integrity, 'tampered', `التحميل بيكشف التعديل — طلع ${loaded.integrity}`);

const before = diskNames();
const res = dbMod.saveAllData(payload(['اسم متلاعب', 'اسم تاني']));
assert.strictEqual(res.success, false, `الحفظ على قاعدة معدَّلة مرفوض — ${JSON.stringify(res)}`);
assert.ok(/الحفظ متوقف/.test(String(res.error)), `والرسالة بتقول يعمل إيه — ${res.error}`);
assert.deepStrictEqual(diskNames(), before, 'والقرص ما اتغيّرش (ولا صف جديد اتكتب)');

const restored = dbMod.saveAllData(payload(['نسخة سليمة']), { allowTamperedWrite: true });
assert.ok(!restored || restored.success !== false, `الاسترجاع بيرجّع الحفظ — ${JSON.stringify(restored)}`);
assert.deepStrictEqual(diskNames(), ['نسخة سليمة'], 'والقاعدة بقت النسخة السليمة');
const after = dbMod.saveAllData(payload(['نسخة سليمة', 'عميل جديد']));
assert.ok(!after || after.success !== false, `والحفظ شغال بعد الاسترجاع — ${JSON.stringify(after)}`);

console.log('PASS E361: قاعدة معدَّلة من برّه ⇒ الحفظ مرفوض والقرص ما اتغيّرش، والاسترجاع بيرجّع الحفظ');
