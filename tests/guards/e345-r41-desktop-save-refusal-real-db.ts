/**
 * E345 (r41 / D-18): مسار سطح المكتب بيرفض الحفظ فعلاً — على SQLite حقيقي.
 * العيب على r40 (مقاس بمراجع مستقل على قاعدة حقيقية): جلسة أساسها أقدم من
 * القرص ⇒ الطرفية طلعت «رفض الحفظ»، **بس** `saveAllData` رجّعت `{success:true}`
 * والقرص اتكتب بالنسخة القديمة. السبب: `error: SAVE_REFUSED_MESSAGE` والثابت ده
 * معرَّف في `src/lib/saveBaseline.ts` بس، فالتعبير بيرمي ReferenceError **قبل**
 * الـreturn، و`catch {}` الفاضي بياكله، والكود بيكمّل ويكتب.
 *
 * الحارس القديم (e302) كان بيتأكد من المسار ده بـregex على نص الملف — فالنص
 * موجود والتنفيذ مكسور. ده بينفّذ `saveAllData` على قاعدة حقيقية، وبيتحقق من
 * تلات حاجات: `success:false` · الرسالة موجودة · **البيانات على القرص ما اتغيّرتش**.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-save-refuse-'));
const electronPath = require.resolve('electron');
(require as any).cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: { app: { getPath: () => tmp } } };

const dbMod = require('../../electron/db.cjs');
const Database = require('better-sqlite3');

const T0 = '2026-12-14T00:00:00.000Z';   // أساس الجلسة القديمة
const T1 = '2026-12-14T01:00:00.000Z';   // اللي على القرص (أحدث)

const cust = (id: string, name: string) => ({ id, name, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: T0, updatedAt: T0 });
const payload = (customers: any[], savedAt: string) => ({
  customers, representatives: [], products: [], invoices: [], collections: [], payments: [],
  representativeReturns: [], stockReceipts: [], stockMovements: [], auditLogs: [],
  openingStockDocs: [], inventoryLayers: [], returns: [],
  settings: {}, license: null, savedAt
}) as any;

// ── ١) الحفظ الأول: نسخة الجلسة الحالية بتتكتب فعلاً ──
const first = dbMod.saveAllData(payload([cust('c1', 'عميل القرص')], T1), { baselineSavedAt: Date.parse(T1) });
assert.ok(!first || first.success !== false, `الحفظ الأول نجح — ${JSON.stringify(first)}`);

const disk = () => {
  const d = new Database(dbMod.getDbPath());
  try {
    const rows = d.prepare('SELECT id, name FROM customers ORDER BY rowid').all() as any[];
    const savedAt = d.prepare("SELECT value FROM meta WHERE key = 'saved_at'").get() as any;
    return { rows, savedAt: savedAt?.value };
  } finally { d.close(); }
};
const before = disk();
assert.strictEqual(before.rows.length, 1, 'صف واحد على القرص بعد الحفظ الأول');
assert.strictEqual(before.rows[0].name, 'عميل القرص', 'واسمه من النسخة الأولى');
assert.strictEqual(before.savedAt, T1, 'ووقت الحفظ على القرص = وقت النسخة الأولى');

// ── ٢) حفظ من جلسة أساسها أقدم من القرص ⇒ لازم يترفض وما يكتبش ──
const stale = dbMod.saveAllData(payload([cust('c2', 'نسخة قديمة')], T0), { baselineSavedAt: Date.parse(T0) });
assert.ok(stale, 'الدالة رجّعت نتيجة (مش undefined)');
assert.strictEqual(stale.success, false, `الحفظ المرفوض لازم يرجّع success:false — رجّع ${JSON.stringify(stale)}`);
assert.ok(typeof stale.error === 'string' && /أحدث من النسخة/.test(stale.error),
  `ومعاه رسالة الرفض — طلعت ${JSON.stringify(stale.error)}`);

const after = disk();
assert.strictEqual(after.rows.length, 1, `القرص ما اتغيّرش في العدد — طلع ${after.rows.length} صف`);
assert.strictEqual(after.rows[0].id, 'c1', `واللي على القرص لسه العميل الأول — طلع ${after.rows[0].id}`);
assert.strictEqual(after.rows[0].name, 'عميل القرص', `والاسم ما اتمسحش — طلع ${after.rows[0].name}`);
assert.strictEqual(after.savedAt, T1, `ووقت الحفظ على القرص ما اتغيّرش — طلع ${after.savedAt}`);

// ── ٣) جلسة أساسها هو نفس اللي على القرص ⇒ بتكتب عادي (الرفض مش على كل حاجة) ──
const sameSession = dbMod.saveAllData(payload([cust('c1', 'تعديل في نفس الجلسة')], T1), { baselineSavedAt: Date.parse(T1) });
assert.ok(!sameSession || sameSession.success !== false, `نفس الجلسة بتكتب — ${JSON.stringify(sameSession)}`);
assert.strictEqual(disk().rows[0].name, 'تعديل في نفس الجلسة', 'والتعديل وصل القرص');

console.log('PASS E345: حفظ سطح المكتب بيرفض النسخة القديمة فعلاً على SQLite حقيقي — success:false، رسالة، والقرص ما اتغيّرش');
