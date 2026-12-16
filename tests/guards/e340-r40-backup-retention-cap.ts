/**
 * E340 (r40 / D-09): النسخ اليومية بتتقلم — مفيش تراكم بلا سقف.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-ret-'));
const electronPath = require.resolve('electron');
(require as any).cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: { app: { getPath: () => tmp } } };
const bk = require('../../electron/backup.cjs');

const now = '2026-12-14T00:00:00.000Z';
const payload = JSON.stringify({ customers: [], products: [], invoices: [], settings: {}, license: null, savedAt: now });
for (let i = 0; i < 15; i++) {
  const cfg = bk.loadConfig();
  cfg.backupPath = tmp; cfg.enabled = true; cfg.lastBackupDate = ''; cfg.retentionDays = 3650; bk.saveConfig(cfg);
  bk.maybeRunAutoBackup(() => payload);
}
const files = fs.readdirSync(tmp).filter(f => /^agriplus-auto-backup-.*\.json$/.test(f));
assert.ok(files.length <= 10, `أقصى ١٠ نسخ محفوظة — طلع ${files.length}`);
assert.ok(files.length >= 1, 'وفيه نسخة على الأقل: ' + files.length);
console.log('PASS E340: النسخ اليومية بتتقلم على ١٠ كحد أقصى بعد ١٥ عملية (' + files.length + ' نسخة)');
