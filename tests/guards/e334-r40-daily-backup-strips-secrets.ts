/**
 * E334 (r40 / D-10): النسخة اليومية على سطح المكتب شاملة (EXP-01 قرار المالك) — كل حرف وكود التفعيل.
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
const bk = require('../../electron/backup.cjs');

const cfg = bk.loadConfig();
cfg.backupPath = tmp; cfg.enabled = true; cfg.lastBackupDate = ''; bk.saveConfig(cfg);

const now = '2026-12-14T00:00:00.000Z';
const data = {
  settings: { profitPassword: 'pbkdf2$1$aa$bb', appLockPinHash: 'abc123', biometricLockEnabled: true },
  license: { machineId: 'MACHINE-1', licenseCode: 'PERM-1', activated: true, type: 'permanent' },
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [], invoices: []
};
const res = bk.maybeRunAutoBackup(() => JSON.stringify(data));
assert.ok(res && res.ran !== false, 'النسخة اليومية اتعملت: ' + JSON.stringify(res));

const files = fs.readdirSync(tmp).filter(f => /^agriplus-auto-backup-.*\.json$/.test(f));
assert.ok(files.length === 1, 'ملف نسخة واحد: ' + JSON.stringify(files));
const raw = fs.readFileSync(path.join(tmp, files[0]), 'utf8');
assert.ok(/profitPassword/.test(raw), 'EXP-01: هاش كلمة الأرباح في النسخة الشاملة (قرار المالك)');
assert.ok(/appLockPinHash/.test(raw), 'وهاش قفل الجهاز موجود');
assert.ok(/PERM-1/.test(raw), 'وكود التفعيل موجود');
assert.ok(/MACHINE-1/.test(raw), 'ومعرّف الجهاز موجود');
assert.ok(/"customers"/.test(raw), 'بس البيانات نفسها موجودة');
const { verifyBackupJson } = await import('../../src/lib/backupVerify');
const check = verifyBackupJson(raw);
assert.strictEqual(check.ok, true, 'النسخة الشاملة تُقرأ وتُسترجع: ' + check.message);
assert.strictEqual((check.counts || {}).customers, 1, 'وفيها العميل اللي كان في البيانات');
console.log('PASS: النسخة اليومية شاملة (EXP-01 قرار المالك) وذرّية');
