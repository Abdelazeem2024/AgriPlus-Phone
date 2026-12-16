/**
 * E333 (r40 / D-02): مسار SQLite بقى له بصمة سلامة زي مسار localStorage.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-db-int-'));
const electronPath = require.resolve('electron');
(require as any).cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: { app: { getPath: () => tmp } } };

const dbMod = require('../../electron/db.cjs');
const now = '2026-12-14T00:00:00.000Z';
const data: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [], products: [], invoices: [], collections: [], payments: [],
  representativeReturns: [], stockReceipts: [], stockMovements: [], auditLogs: [],
  openingStockDocs: [], inventoryLayers: [], returns: [],
  settings: {}, license: null, savedAt: now
};

const saved = dbMod.saveAllData(data);
assert.ok(!saved || saved.success !== false, 'الحفظ نجح: ' + JSON.stringify(saved));

const afterSave = dbMod.loadAllData();
assert.strictEqual(afterSave.integrity, 'ok', `بعد الحفظ البصمة سليمة — طلعت ${afterSave.integrity}`);

let tampered = false;
try {
  const database = dbMod.initDatabase();
  database.prepare("UPDATE customers SET name = 'متلاعب' WHERE id = 'c1'").run();
  tampered = true;
} catch (e: any) { console.log('DBG initDatabase failed:', String(e && e.message).slice(0, 120)); }
if (!tampered) {
  const Database = require('better-sqlite3');
  const db = new Database(path.join(tmp, 'agri-plus.db'));
  db.prepare("UPDATE customers SET name = 'متلاعب' WHERE id = 'c1'").run();
  db.close();
}
const afterTamper = dbMod.loadAllData();
assert.strictEqual(afterTamper.integrity, 'tampered', `التعديل الخارجي لازم يتكشف — طلع ${afterTamper.integrity}`);
console.log('PASS E333: مسار SQLite بقى له بصمة — الحفظ سليم، والتعديل الخارجي مكشوف');
