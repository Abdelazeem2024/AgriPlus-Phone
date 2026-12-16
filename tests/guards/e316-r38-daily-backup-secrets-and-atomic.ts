/**
 * E316 (R38b / D-10 عالٍ): النسخة اليومية على سطح المكتب — بلا أسرار وبكتابة ذرية.
 * العيب على r38: الـJSON فيه settings.profitPassword وlicense.machineId، والكتابة
 * مباشرة على الملف النهائي بلا tmp+fsync+rename.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-bk-'));
const electronPath = require.resolve('electron');
(require as any).cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: { app: { getPath: () => tmp } } };
const backup = require('../../electron/backup.cjs');

const dir = path.join(tmp, 'backups');
fs.mkdirSync(dir, { recursive: true });
backup.saveConfig({ enabled: true, backupPath: dir, lastBackupDate: '', retentionDays: 30 });

const payload = {
  customers: [{ id: 'c1', name: 'عميل' }], products: [], invoices: [],
  settings: { profitPassword: 'pbkdf2$120000$aa$bb', appLockPinHash: 'pbkdf2$1$cc$dd', name: 'المحل' },
  license: { machineId: 'MACHINE-1', code: 'X' }
};
const r1 = backup.maybeRunAutoBackup(() => JSON.stringify(payload));
assert.ok(r1 && r1.ran !== false, `النسخة اتاخدت — ${JSON.stringify(r1)}`);
const file = path.join(dir, `agriplus-auto-backup-${backup.todayStr()}.json`);
assert.ok(fs.existsSync(file), `ملف النسخة موجود — ${file}`);
const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
assert.ok(parsed.settings?.profitPassword, 'EXP-01: هاش كلمة سر الأرباح في النسخة اليومية الشاملة (قرار المالك)');
assert.ok(parsed.settings?.appLockPinHash, 'وهاش رقم القفل موجود');
assert.ok(parsed.license?.machineId, 'وهوية الجهاز موجودة');
assert.strictEqual(parsed.settings?.name, 'المحل', 'وباقي الإعدادات مكانها');
assert.strictEqual(parsed.customers?.length, 1, 'والبيانات كاملة');
assert.ok(!fs.existsSync(file + '.tmp'), 'مفيش ملف مؤقت سايب وراه');

// ذرية: فشل أثناء التحضير ⇒ الملف النهائي لسه النسخة القديمة السليمة
const before = fs.readFileSync(file, 'utf8');
backup.saveConfig({ enabled: true, backupPath: dir, lastBackupDate: '', retentionDays: 30 });
const r2 = backup.maybeRunAutoBackup(() => { throw new Error('انقطاع في النص'); });
assert.ok(r2 && (r2.ran === false || r2.error), `الفشل اتبلّغ — ${JSON.stringify(r2)}`);
assert.strictEqual(fs.readFileSync(file, 'utf8'), before, 'والملف النهائي ما اتلمسش (لسه النسخة القديمة السليمة)');

console.log('PASS: النسخة اليومية شاملة (EXP-01 قرار المالك) وذرّية');
