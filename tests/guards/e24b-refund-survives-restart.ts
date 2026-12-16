/**
 * E24 (التخزين): المبلغ المسترد لازم يعيش دورة حفظ كاملة على قاعدة SQLite
 * حقيقية — حفظ، إغلاق، إعادة فتح في عملية منفصلة — والرصيد يفضل 40.
 * الحارس القديم كان على localStorage فماكانش شايف إن العمود مش موجود أصلاً.
 */
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDb, emptyData } from './lib/dbload';
import { buildCustomerStatement } from '../../src/lib/statement';

const now = '2026-12-12T00:00:00.000Z';
const data = emptyData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 20, total: 100, costAtSale: 10 }],
    subtotal: 100, discount: 0, total: 100, notes: '', date: '2026-12-01', createdAt: now, updatedAt: now }],
  returns: [{ id: 'ret1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 20, total: 100, costAtSale: 10 }],
    total: 100, totalCost: 50, refundAmount: 40, date: '2026-12-02', notes: '', createdAt: now }],
  collections: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [], payments: [], stockMovements: [], auditLogs: []
});

const { db, tmp } = loadDb();
assert.strictEqual(db.saveAllData(data).success, true, 'الحفظ نجح');
db.closeDb();

// إعادة الفتح في عملية جديدة: نفس الملف، نفس الكود الحقيقي
const here = path.dirname(fileURLToPath(import.meta.url));
const child = spawnSync('tsx', [path.join(here, 'lib/reopen-child.ts')], {
  env: { ...process.env, AGRI_USERDATA: tmp }, encoding: 'utf8'
});
assert.strictEqual(child.status, 0, 'عملية إعادة الفتح فشلت: ' + child.stderr);
const marker = (child.stdout || '').indexOf('###DATA###');
assert.ok(marker >= 0, 'مفيش بيانات راجعة من العملية التانية');
const loaded = JSON.parse(child.stdout.slice(marker + '###DATA###'.length));

const ret = loaded.returns.find((r: any) => r.id === 'ret1');
assert.ok(ret, 'المرتجع رجع من القاعدة');
assert.strictEqual(ret.refundAmount, 40, 'المبلغ المسترد عاش بعد إعادة التشغيل');

const statement = buildCustomerStatement(loaded.customers[0], loaded, 'summary');
assert.ok(statement.rows.some(r => r.desc.includes('استرداد نقدي') && r.debit === 40), 'سطر الاسترداد موجود في الكشف بعد إعادة الفتح');
assert.strictEqual(statement.balance, 40, 'الرصيد بعد إعادة التشغيل = 40 (100 - 100 + 40)');
console.log('PASS E24: الاسترداد بيعيش دورة حفظ كاملة والرصيد 40 بعد إعادة التشغيل');
