/**
 * E336 (r40 / D-14): مدة التجربة بتتحفظ على مسار SQLite — مش بتضيع عند الحفظ.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-db-trial-'));
const electronPath = require.resolve('electron');
(require as any).cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: { app: { getPath: () => tmp } } };
const dbMod = require('../../electron/db.cjs');

const now = '2026-12-14T00:00:00.000Z';
const data: any = {
  customers: [], representatives: [], products: [], invoices: [], collections: [], payments: [],
  representativeReturns: [], stockReceipts: [], stockMovements: [], auditLogs: [],
  openingStockDocs: [], inventoryLayers: [], returns: [],
  settings: { name: 'المحل', currency: 'ج.م' }, license: null,
  trialPeriodDays: 30, trialStart: now, savedAt: now
};
const saved = dbMod.saveAllData(data);
assert.ok(!saved || saved.success !== false, 'الحفظ نجح: ' + JSON.stringify(saved));
const back = dbMod.loadAllData();
assert.strictEqual(back.trialPeriodDays, 30, `مدة التجربة لازم ترجع 30 — رجعت ${back.trialPeriodDays}`);
assert.strictEqual(back.trialStart, now, 'وبداية التجربة زي ما هي');
console.log('PASS E336: مدة التجربة بتتحفظ وترجع من قاعدة سطح المكتب');
