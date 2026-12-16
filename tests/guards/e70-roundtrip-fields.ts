/**
 * قاعدة المراجع: أي حقل جديد على كيان متخزَّن في جدول لازم يعدّي دورة حفظ
 * حقيقية (حفظ، إغلاق، إعادة فتح في عملية منفصلة) وإلا الحارس ما يثبتش حاجة.
 * الحارس ده بيعمل الدورة لكل حقل اتضاف من المجموعة الحرجة لحد هنا.
 */
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDb, emptyData } from './lib/dbload';

const now = '2026-12-12T00:00:00.000Z';
const data = emptyData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 5, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', balance: 0, notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 20, total: 40, costAtSale: 11, costShortfallQty: 1 }],
    subtotal: 40, discount: 0, total: 40, notes: '', date: '2026-12-01', createdAt: now, updatedAt: now }],
  collections: [{ id: 'col1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', amount: 10, date: '2026-12-01', notes: 'تحصيل', createdAt: now }],
  returns: [{ id: 'ret1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20, costAtSale: 11 }],
    total: 20, totalCost: 11, refundAmount: 7, date: '2026-12-02', notes: '', createdAt: now }],
  stockReceipts: [{ id: 'sr1', representativeId: 'rep1', representativeName: 'مندوب', items: [], totalValue: 30, paidAmount: 10, date: '2026-12-01', notes: '', createdAt: now }],
  payments: [{ id: 'pay1', receiptId: 'sr1', representativeId: 'rep1', representativeName: 'مندوب', amount: 10, date: '2026-12-01', notes: 'سداد', createdAt: now }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 11, receiptId: 'sr1', date: '2026-12-01' }],
  stockMovements: [{ id: 'm1', productId: 'p1', productName: 'صنف', type: 'in', quantity: 10, reference: 'sr1', date: '2026-12-01', notes: '', createdAt: '2026-12-01T10:00:00.000Z' }],
  auditLogs: []
});
data.settings = { ...(data.settings || {}), logo: 'data:image/png;base64,AAAA' } as any;

const { db, tmp } = loadDb();
assert.strictEqual(db.saveAllData(data).success, true, 'الحفظ نجح');
db.closeDb();

const here = path.dirname(fileURLToPath(import.meta.url));
const child = spawnSync('tsx', [path.join(here, 'lib/reopen-child.ts')], {
  env: { ...process.env, AGRI_USERDATA: tmp }, encoding: 'utf8'
});
assert.strictEqual(child.status, 0, 'إعادة الفتح فشلت: ' + child.stderr);
const i = (child.stdout || '').indexOf('###DATA###');
const loaded = JSON.parse(child.stdout.slice(i + '###DATA###'.length));

assert.strictEqual(loaded.invoices[0].items[0].costAtSale, 11, 'تكلفة البند وقت البيع عاشت');
assert.strictEqual(loaded.invoices[0].items[0].costShortfallQty, 1, 'نقص الطبقات عاش');
assert.strictEqual(loaded.collections[0].invoiceId, 'inv1', 'ربط التحصيل بالفاتورة عاش');
assert.strictEqual(loaded.returns[0].totalCost, 11, 'تكلفة المرتجع عاشت');
assert.strictEqual(loaded.returns[0].refundAmount, 7, 'المبلغ المسترد عاش');
assert.strictEqual(loaded.payments[0].receiptId, 'sr1', 'ربط الدفعة بالاستلام عاش');
assert.strictEqual(loaded.stockMovements[0].createdAt, '2026-12-01T10:00:00.000Z', 'وقت إنشاء الحركة عاش');
assert.strictEqual(loaded.inventoryLayers[0].unitCost, 11, 'تكلفة الطبقة عاشت');
assert.strictEqual(loaded.inventoryLayers[0].receiptId, 'sr1', 'ربط الطبقة بالاستلام عاش');
assert.strictEqual(loaded.customers[0].openingBalance, 5, 'الرصيد الافتتاحي عاش');
assert.strictEqual(loaded.settings.logo, 'data:image/png;base64,AAAA', 'شعار المحل عاش');
console.log('PASS E70: كل حقل جديد بيعدّي دورة حفظ كاملة على قاعدة حقيقية');
