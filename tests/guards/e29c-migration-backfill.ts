/**
 * E29: ترقية 4 بتعبّي receipt_id للدفعات القديمة بالنص المطبَّع، وبتطبع
 * عدد اللي اتربط واللي فضل غامض — على قاعدة موجودة في عملية جديدة.
 */
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDb, emptyData } from './lib/dbload';

const require = createRequire(import.meta.url);
const Database = require('./lib/sqlite-shim.cjs');

const now = '2026-12-12T00:00:00.000Z';
const receipt = {
  id: 'rcpt-abcdef12-9999', representativeId: 'rep1', representativeName: 'مندوب',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 10, total: 10 }],
  totalValue: 10, paidAmount: 10, date: '2026-12-01', notes: '', createdAt: now
};
const pay = (id: string, notes: string) => ({
  id, representativeId: 'rep1', representativeName: 'مندوب', amount: 10,
  date: '2026-12-01', notes, createdAt: now
});
const data = emptyData({
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', balance: 0, notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  stockReceipts: [receipt],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 10, receiptId: receipt.id, date: '2026-01-01' }],
  payments: [
    pay('pay1', 'سداد مع فاتورة استلام rcpt-abc'),
    pay('pay2', 'سداد مع فاتورة استلام rcpt-abc  '),
    pay('pay3', 'سداد نقدي')
  ]
});

const { db, tmp } = loadDb();
assert.strictEqual(db.saveAllData(data).success, true);
const dbPath = db.getDbPath();
db.closeDb();

// نرجّع قاعدة قديمة لحالة «قبل الترقية 4» عشان الترقية تشتغل عليها فعلاً
const raw = new Database(dbPath);
raw.exec("DELETE FROM schema_migrations WHERE version >= 4");
raw.close();

// الترقية بتشتغل في عملية جديدة على القاعدة الموجودة على القرص
const here = path.dirname(fileURLToPath(import.meta.url));
const child = spawnSync('tsx', [path.join(here, 'lib/migrate-child.ts')], {
  env: { ...process.env, AGRI_USERDATA: tmp }, encoding: 'utf8'
});
assert.strictEqual(child.status, 0, 'عملية الترقية فشلت: ' + child.stderr);
const logs = [child.stdout, child.stderr].filter(Boolean);
db.initDatabase(); // فتح القاعدة بعد الترقية بدون ترقية جديدة

const loaded = db.loadAllData();
const byId: Record<string, any> = {};
for (const p of loaded.payments) byId[p.id] = p;
assert.strictEqual(byId.pay1.receiptId, receipt.id, 'التعبئة ربطت الدفعة القديمة');
assert.strictEqual(byId.pay2.receiptId, receipt.id, 'التعبئة طبّعت المسافات');
assert.ok(!byId.pay3.receiptId, 'السداد الحر مااتربطش');
const line = logs.map(l => (l || '').split('\n').find(x => x.includes('[migration 4]'))).find(Boolean);
assert.ok(line && /linked: 2/.test(line), 'الترقية بتطبع عدد اللي اتربط: ' + line);
db.closeDb();
console.log('PASS E29: ترقية 4 تعبّي الدفعات القديمة وتطبع الأعداد');
