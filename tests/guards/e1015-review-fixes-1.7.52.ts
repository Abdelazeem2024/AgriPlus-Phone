/** E1015 (مراجعة مستقلة 1.7.52): تسويات أول المدة وحركة adjust في إعادة
 * بناء المخزون، حذف مندوب برصيد افتتاحي، طبقة صفرية، تاريخ افتتاحي فاسد. */
import assert from 'node:assert';
import { setupDom, makeData } from './lib/harness';
process.env.NODE_ENV = 'test';
setupDom({});
const storage: any = await import('../../src/db/storage');
const { validateImportData } = await import('../../src/db/importValidation');
const now = '2026-01-01T10:00:00.000Z';
const prod = (id: string, extra: any = {}) => ({ id, name: id, unit: 'عبوة', purchasePrice: 10, salePrice: 20, createdAt: now, ...extra });
let checks = 0;
const eq = (a: any, b: number, label: string) => { checks++; assert.ok(Math.abs(Number(a) - b) < 0.0005, `${label}: ${a} != ${b}`); };
const ok = (v: any, label: string) => { checks++; assert.ok(v, label); };

// 1) أول مدة 10@50 + دفعة إضافية 5@60 + جرد -3 = 12
const d1 = storage.normalizeData(makeData({
  products: [prod('p1')],
  representatives: [{ id: 'rep-01', name: 'شركة', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  openingStockDocs: [{
    id: 'doc1', number: 'OP-1', date: '2026-01-01', status: 'approved', createdAt: now,
    lines: [{ id: 'l1', productId: 'p1', productName: 'p1', unit: 'عبوة', quantity: 10, unitCost: 50, costKnown: true, representativeId: 'rep-01' }],
    adjustments: [
      { id: 'adj1', kind: 'extra_lot', date: '2026-01-05', lines: [{ id: 'l2', productId: 'p1', productName: 'p1', unit: 'عبوة', quantity: 5, unitCost: 60, costKnown: true, representativeId: 'rep-01' }] },
      { id: 'adj2', kind: 'stocktake', date: '2026-01-10', stocktake: [{ productId: 'p1', productName: 'p1', oldQty: 15, newQty: 12, diff: -3, unitCost: 50 }] }
    ]
  }],
  inventoryLayers: []
}));
eq(d1.products[0].currentStock, 12, 'opening adjustments stock 12');
eq(d1.inventoryLayers.reduce((s: number, l: any) => s + l.quantity, 0), 12, 'layers qty 12');
eq(d1.inventoryLayers.reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0), 7 * 50 + 5 * 60, 'layers value 650');

// 2) استلام 10 - بيع 3 - تسوية adjust إخراج 2 = 5
const d2 = storage.normalizeData(makeData({
  products: [prod('p1')],
  representatives: [{ id: 'rep-01', name: 'شركة', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  stockReceipts: [{ id: 'r1', representativeId: 'rep-01', date: '2026-01-02', createdAt: now, totalValue: 500, paidAmount: 0, items: [{ productId: 'p1', quantity: 10, unitCost: 50 }] }],
  invoices: [{ id: 'i1', number: 'I1', customerId: 'c1', date: '2026-01-03', createdAt: now, items: [{ productId: 'p1', quantity: 3, unitPrice: 80, total: 240, costAtSale: 50 }], subtotal: 240, discount: 0, total: 240 }],
  stockMovements: [{ id: 'm1', productId: 'p1', productName: 'p1', type: 'adjust', direction: 'out', quantity: 2, reference: 'adjust-p1', date: '2026-01-04', createdAt: now, notes: 'تسوية' }],
  inventoryLayers: []
}));
eq(d2.products[0].currentStock, 5, 'adjust movement stock 5');

// 3) طبقة صفرية لا تمنع إعادة البناء
const d3 = storage.normalizeData(makeData({
  products: [prod('p1')],
  representatives: [{ id: 'rep-01', name: 'شركة', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  stockReceipts: [{ id: 'r1', representativeId: 'rep-01', date: '2026-01-02', createdAt: now, totalValue: 500, paidAmount: 0, items: [{ productId: 'p1', quantity: 10, unitCost: 50 }] }],
  inventoryLayers: [{ id: 'z1', productId: 'p1', quantity: 0, unitCost: 50, receiptId: 'r1', date: '2026-01-02' }]
}));
eq(d3.products[0].currentStock, 10, 'zero layer does not block rebuild');

// 4) تاريخ رصيد افتتاحي فاسد مرفوض بالاسم (مندوب وعميل)
const bad = validateImportData(makeData({
  representatives: [{ id: 'rep-01', name: 'شركة', openingBalance: 1500, openingBalanceDate: '2026-13-40', createdAt: now }],
  customers: [{ id: 'c1', name: 'عميل', openingBalance: 10, openingBalanceDate: 'مش تاريخ', createdAt: now }]
}));
ok(bad.some((p: any) => p.path.includes('representatives') && p.path.includes('openingBalanceDate')), 'rep bad opening date named');
ok(bad.some((p: any) => p.path.includes('customers') && p.path.includes('openingBalanceDate')), 'customer bad opening date named');

// 5) حذف مندوب برصيد افتتاحي وحده ممنوع — فحص مصدري للمانع + النموذج يعرض الحقل
import fs from 'node:fs';
const ctx = fs.readFileSync(new URL('../../src/store/AppContext.tsx', import.meta.url), 'utf8');
ok(ctx.includes('له رصيد افتتاحي'), 'deleteRepresentative openingBalance blocker');
const reps = fs.readFileSync(new URL('../../src/pages/Representatives.tsx', import.meta.url), 'utf8');
ok(reps.includes('openingBalance') && reps.includes('رصيد افتتاحي'), 'representative form openingBalance field');

console.log(`PASS E1015: تسويات أول مدة 12/650 · adjust ‏5 · طبقة صفرية · تاريخ فاسد مسمى · حذف مندوب ممنوع (${checks} فحصًا)`);
