/**
 * E56: هجرات قاعدة بيانات مرقّمة تعمل مرة واحدة، ورقمها مسجَّل.
 */
import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { loadDb } from './lib/dbload';

const { db } = loadDb();
db.initDatabase();
const file = db.getDbPath();
const read = () => {
  const conn = new DatabaseSync(file);
  try {
    return conn.prepare('SELECT version, name FROM schema_migrations ORDER BY version').all();
  } finally {
    conn.close();
  }
};
const first = read();
assert.ok(first.length >= 2, 'لازم تكون فيه هجرات مسجَّلة');
const versions = first.map((r: any) => r.version);
assert.deepStrictEqual(versions, [...versions].sort((a: number, b: number) => a - b), 'الترقيم لازم يكون مرتباً تصاعدياً');
assert.ok(versions.includes(1) && versions.includes(5), 'الترقيات 1..5 كلها مسجَّلة: ' + versions.join(','));
db.closeDb();
db.initDatabase();
const second = read();
assert.strictEqual(second.length, first.length, 'إعادة الفتح ما تعيدش تشغيل الهجرات');
console.log('PASS E56: هجرات مرقّمة (1، 2، 3، 4) تعمل مرة واحدة');
