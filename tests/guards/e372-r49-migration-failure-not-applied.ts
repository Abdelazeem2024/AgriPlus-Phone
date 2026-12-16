/**
 * E372 (r49 / D-16): الهجرة اللي خطوتها بتفشل ما تتسجّلش مطبقة، والإصدار مايتقدّمش.
 *
 * المقاس على r48: القاعدة اشتغلت مرة، اتشال جدول، واتصفّر `schema_migrations`،
 * وشغّل البرنامج تاني ⇒ خطوات فشلت (وطبع الفشل) **ورغم كده** الإصدار وصل ٦.
 * الخطر: هجرة بتعدّل بيانات (زي ربط الدفعات) تفشل وتتسجّل «تمّت» ⇒ البيانات
 * تفضل مش مترابطة للأبد، والمحل مش يعرف.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-migrations-'));
const electronPath = require.resolve('electron');
(require as any).cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: { app: { getPath: () => tmp } } };

const dbMod = require('../../electron/db.cjs');
const Database = require('better-sqlite3');

// r48: مفيش أي آلية لتسجيل فشل هجرة — الإصدار بيتقدّم رغم فشل الخطوات.
// الفحص ده الأول عشان الكسر المقاس يبان كرسالة مسمّاة مش كـTypeError.
assert.ok(typeof dbMod.runMigrationsWith === 'function' && typeof dbMod.allMigrations === 'function'
  && typeof dbMod.getMigrationFailure === 'function',
  'البناء ده مالوش آلية فشل هجرة (r48): مفيش تسجيل فشل ولا وقفة للإصدار');

// قاعدة حقيقية + الهجرات الحقيقية
const payload: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: '2026-12-14T00:00:00.000Z', updatedAt: '2026-12-14T00:00:00.000Z' }],
  representatives: [], products: [], invoices: [], collections: [], payments: [],
  representativeReturns: [], stockReceipts: [], stockMovements: [], auditLogs: [],
  openingStockDocs: [], inventoryLayers: [], returns: [], settings: {}, license: null, savedAt: '2026-12-14T00:00:00.000Z'
};
assert.ok(!dbMod.saveAllData(payload)?.success === false, 'القاعدة اتعملت');

const dbPath = dbMod.getDbPath();
const versionOf = () => {
  const d = new Database(dbPath);
  try { return Number(d.prepare('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations').get().v) || 0; }
  finally { d.close(); }
};
const before = versionOf();
assert.ok(before > 0, `القاعدة بدأت بهجرات مطبقة — الإصدار ${before}`);

// هجرة بتفشل: بتحاول تعدّل جدول مش موجود (نفس شكل فشل البوّاب)
{
  const d = new Database(dbPath);
  try {
    const migrations = dbMod.allMigrations().filter((m: any) => m.version <= before);
    migrations.push({
      version: 99,
      name: 'data_fix_that_fails',
      up: (database: any) => {
        database.exec("UPDATE payments SET representative_id = 'x' WHERE representative_id IS NULL");
        database.exec('ALTER TABLE table_that_does_not_exist ADD COLUMN boom TEXT');
      }
    });
    dbMod.runMigrationsWith(d, migrations);
  } finally { d.close(); }
}

const after = versionOf();
assert.strictEqual(after, before,
  `الإصدار ما اتقدّمش بعد هجرة فاشلة — كان ${before} وبقى ${after} (r48: بيوصل لآخر إصدار)`);

{
  const d = new Database(dbPath);
  try {
    const applied = d.prepare('SELECT COUNT(*) AS c FROM schema_migrations WHERE version = 99').get().c;
    assert.strictEqual(Number(applied), 0, 'والهجرة الفاشلة مش مسجّلة مطبقة');
    const failed = d.prepare('SELECT version, message FROM migration_failures WHERE version = 99').get();
    assert.ok(failed, 'وفيه سجل فشل مسمّى بيتقرا للمحل');
    assert.ok(/table_that_does_not_exist|no such table/i.test(String(failed.message)),
      `وسجل الفشل بيقول السبب — ${failed && failed.message}`);
  } finally { d.close(); }
}

// والحالة السليمة: هجرة ناجحة بتتسجّل والإصدار بيتقدّم
{
  const d = new Database(dbPath);
  try {
    const migrations = dbMod.allMigrations().filter((m: any) => m.version <= before);
    migrations.push({ version: 98, name: 'ok_migration', up: (database: any) => { database.exec('CREATE TABLE IF NOT EXISTS ok_table (id TEXT)'); } });
    dbMod.runMigrationsWith(d, migrations);
  } finally { d.close(); }
}
assert.strictEqual(versionOf(), 98, 'الهجرة الناجحة بتتسجّل والإصدار بيتقدّم');

console.log('PASS E372: هجرة بتفشل ⇒ الإصدار مايتقدّمش ومش مسجّلة مطبقة · وفيه سجل فشل بالسبب للمحل · والناجحة بتتسجّل');
