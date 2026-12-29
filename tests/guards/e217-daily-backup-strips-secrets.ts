/** E217: النسخة اليومية شاملة — نفس قاعدة التصدير اليدوي (شمول المالك ١٦ ديسمبر ٢٠٢٦). */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { stripSecretsForExport } from '../../src/db/storage';
const src = readFileSync(new URL('../../src/store/AppContext.tsx', import.meta.url), 'utf8');
assert.ok(/autoBackupMobileIfNeeded\(\s*JSON\.stringify\(await buildCompleteBackupAsync\(/.test(src),
  'النسخة اليومية لازم تمرّ على buildCompleteBackupAsync');
const data: any = {
  customers: [], products: [], invoices: [], collections: [], returns: [], payments: [],
  stockReceipts: [], representativeReturns: [], stockMovements: [], inventoryLayers: [], openingStockDocs: [],
  settings: { profitPassword: 'hash123', mobileAutoBackupEnabled: true },
  license: { activated: true, licenseCode: 'AGRI2.abc.def', machineId: 'DEV-1' }
};
const clean: any = stripSecretsForExport(data);
assert.strictEqual(clean.settings.profitPassword, 'hash123', 'تجزئة كلمة السر في النسخة الشاملة');
assert.strictEqual(clean.license.licenseCode, 'AGRI2.abc.def', 'كود التفعيل في النسخة الشاملة');
assert.strictEqual(clean.license.machineId, 'DEV-1', 'معرّف الجهاز في النسخة الشاملة');
assert.strictEqual(clean.settings.mobileAutoBackupEnabled, true, 'باقي الإعدادات زي ما هي');
console.log('PASS E217: النسخة اليومية شاملة زي التصدير اليدوي (كلمة السر وكود التفعيل ومعرّف الجهاز)');
