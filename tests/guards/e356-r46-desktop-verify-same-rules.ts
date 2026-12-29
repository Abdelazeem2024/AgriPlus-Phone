/**
 * E356 (r46 / D-17): فحص نسخة سطح المكتب = فحص الهاتف بالحرف.
 * العيب على r45: `electron/backupVerify.cjs` كان بيفحص وجود ٣ قوايم بس، فنسخة
 * فيها بند فاتورة على صنف مش موجود (الهاتف بيرفضها) كان سطح المكتب بيقول عنها
 * «النسخة تُقرأ». الحارس بيقيس السلوك + إن الملف المولَّد مطابق للمصدر بالبايت.
 */
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { validateImportData } from '../../src/db/importValidation';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');

{
  let ok = true;
  try { execFileSync('node', [path.join(root, 'tools/build-import-rules.mjs'), '--check'], { cwd: root, stdio: 'pipe' }); }
  catch (e: any) { ok = false; }
  assert.ok(ok, 'shared/importRules.cjs مطابق لـsrc/db/importValidation.ts (شغّل tools/build-import-rules.mjs)');
}

{
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.scripts['build:import-rules']?.includes('tools/build-import-rules.mjs'), 'سكربت توليد قواعد الاستيراد موجود');
  assert.ok(pkg.scripts.build?.startsWith('npm run build:import-rules'), 'البناء بيولّد قواعد الاستيراد قبل أي خطوة');
  assert.ok(pkg.scripts['test:guards']?.startsWith('npm run build:import-rules'), 'الحراس بيولّدوا قواعد الاستيراد قبل الفحص');
}

const now = '2026-12-14T00:00:00.000Z';
const bad = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100, paid: 0, createdAt: now, updatedAt: now }]
};
const phoneProblems = validateImportData(bad as any);
assert.ok(phoneProblems.length > 0, 'الهاتف بيرفض الملف (بند على صنف مش موجود)');

const desktop = require('../../electron/backupVerify.cjs');
const res = desktop.verifyBackupJson(JSON.stringify(bad));
assert.strictEqual(res.ok, false, `وسطح المكتب بيرفضه كمان — طلع ${JSON.stringify(res).slice(0, 160)}`);
assert.ok(/مش موجود في قائمة الأصناف/.test(res.message), `ونفس الرسالة — ${res.message}`);

const good = {
  ...bad,
  products: [{ id: 'p1', name: 'صنف', unit: 'عبوة', category: 'insecticide', barcode: '', minStock: 0, currentStock: 1, purchasePrice: 60, salePrice: 100, createdAt: now, updatedAt: now }]
};
assert.strictEqual(validateImportData(good as any).length, 0, 'الهاتف بيقبل السليمة');
const okRes = desktop.verifyBackupJson(JSON.stringify(good));
assert.strictEqual(okRes.ok, true, `وسطح المكتب بيقبلها — ${okRes.message}`);

console.log('PASS E356: فحص سطح المكتب = فحص الهاتف بالحرف، والملف المولَّد مطابق للمصدر');
