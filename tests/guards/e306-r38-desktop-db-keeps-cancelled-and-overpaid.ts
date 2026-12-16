/**
 * E306 (R38b / D-01 حرج): قاعدة سطح المكتب كانت بتفقد إلغاء المرتجع والكاش غير
 * المسترد والدفعة الزيادة عند كل إعادة تشغيل (أعمدة مش في المخطط).
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-db-'));
const electronPath = require.resolve('electron');
(require as any).cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: { app: { getPath: () => tmp } } };

const dbMod = require('../../electron/db.cjs');
const now = '2026-12-14T00:00:00.000Z';
const data: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 0, minStock: 0, category: '', barcode: '', createdAt: now, updatedAt: now }],
  invoices: [], collections: [], payments: [], representativeReturns: [], stockMovements: [], auditLogs: [], openingStockDocs: [],
  inventoryLayers: [],
  returns: [{
    id: 'ret1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', items: [], total: 200, totalCost: 0,
    refundAmount: 200, date: '2026-12-05', notes: '', createdAt: now,
    cancelledAt: '2026-12-06T00:00:00.000Z', cancelReason: 'العميل رجّع البضاعة', cashRefundOutstanding: 200
  }],
  stockReceipts: [{
    id: 'sr1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-02', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }],
    totalValue: 300, paidAmount: 400, createdAt: now, overpaidGap: 100, costUnknownQty: 2
  }],
  settings: {}, license: null, trialStart: now, savedAt: now
};

const saved = dbMod.saveAllData(data);
assert.ok(!saved || saved.success !== false, `الحفظ نجح — ${JSON.stringify(saved)}`);
dbMod.closeDb();

const after: any = dbMod.loadAllData();
dbMod.closeDb();

const ret: any = (after.returns || [])[0];
assert.ok(ret, 'المرتجع رجع من القاعدة');
assert.ok(ret.cancelledAt, `إلغاء المرتجع فضل بعد إعادة التشغيل — cancelledAt = ${ret.cancelledAt}`);
assert.strictEqual(String(ret.cancelledAt).slice(0, 10), '2026-12-06', 'بتاريخ الإلغاء');
assert.ok(/رجّع البضاعة/.test(String(ret.cancelReason || '')), `وسبب الإلغاء — ${ret.cancelReason}`);
assert.strictEqual(Number(ret.cashRefundOutstanding), 200, `والكاش غير المسترد ٢٠٠ — طلع ${ret.cashRefundOutstanding}`);

const rec: any = (after.stockReceipts || [])[0];
assert.ok(rec, 'الاستلام رجع من القاعدة');
assert.strictEqual(Number(rec.overpaidGap), 100, `الدفعة الزيادة ١٠٠ فضلت — طلع ${rec.overpaidGap}`);
assert.strictEqual(Number(rec.costUnknownQty), 2, `والكمية مجهولة التكلفة ٢ فضلت — طلع ${rec.costUnknownQty}`);

console.log('PASS E306: قاعدة سطح المكتب بتحفظ إلغاء المرتجع والكاش غير المسترد والدفعة الزيادة بعد إعادة التشغيل');
