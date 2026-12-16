/**
 * E57 (سطح المكتب): النسخة التلقائية تُقرأ بعد كتابتها، والتصدير التالف يفشل.
 */
import assert from 'node:assert';
import Module from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-backup-'));
const orig = (Module as any)._load;
(Module as any)._load = function (request: string) {
  if (request === 'electron') return { app: { getPath: () => tmp } };
  return orig.apply(this, arguments as any);
};
let backup;
try { backup = require('../../electron/backup.cjs'); } finally { (Module as any)._load = orig; }

const dir = path.join(tmp, 'backups');
fs.mkdirSync(dir, { recursive: true });
backup.saveConfig({ backupPath: dir, enabled: true, lastBackupDate: '', lastBackupStatus: '', retentionDays: 14 });
const valid = JSON.stringify({ customers: [{ id: 'c1' }], products: [], invoices: [{ id: 'i1' }] });
const ok = backup.maybeRunAutoBackup(() => valid);
assert.strictEqual(ok.ran, true, 'نسخة سليمة لازم تنجح');
assert.ok(String(backup.loadConfig().lastBackupStatus).includes('تم التحقق'), 'الحالة لازم تقول إنها اتقرأت');

backup.saveConfig({ backupPath: dir, enabled: true, lastBackupDate: '', lastBackupStatus: '', retentionDays: 14 });
const bad = backup.maybeRunAutoBackup(() => '{"customers":[');
assert.strictEqual(bad.ran, false, 'تصدير تالف لازم يفشل');
assert.ok(String(backup.loadConfig().lastBackupStatus).includes('فشل التحقق'), 'الحالة لازم تقول إن التحقق فشل');
console.log('PASS E57: نسخة سطح المكتب تُتحقق بعد الكتابة');
