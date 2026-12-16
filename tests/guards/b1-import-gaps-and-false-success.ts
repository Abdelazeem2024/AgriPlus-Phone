/**
 * E970 (B1 · U-007/U-010/U-020): ثغرات تحقق الاستيراد المتبقية + نجاح وهمي.
 *
 * ١) validateImportData: كميات/إجماليات بنود سالبة، بنود مرتجع مندوب بلا
 *    فحص، totalValue/paidAmount استلام سالبة، أول مدة سالبة/يتيمة،
 *    customers.representativeId يتيم، حركات بلا كمية/نوع/تاريخ، مطابقة
 *    إجمالي ببنوده بتسامح قرش، حد حجم، وremap بالاسم قبل التحقق.
 * ٢) فشل حفظ حقيقي (قرص أحدث من الجلسة، زي e425): مرتجع عميل وتوزيع
 *    تحصيل وحذف فاتورة/استلام/مرتجع مندوب وحذف الكل لازم يرجعوا false
 *    ومايعلنوش نجاح.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';
import { validateImportData, MAX_IMPORT_FILE_BYTES } from '../../src/db/importValidation';

const now = '2026-12-15T00:00:00.000Z';
const base = (): any => ({
  customers: [{ id: 'c1', name: 'أحمد', openingBalance: 0 }],
  representatives: [{ id: 'r1', name: 'مندوب' }],
  products: [{ id: 'p1', name: 'يوريا', purchasePrice: 60, salePrice: 100, currentStock: 10, minStock: 0 }],
  invoices: [{ id: 'i1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-01',
    subtotal: 200, discount: 0, total: 200, paid: 0,
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 2, unitPrice: 100, total: 200 }] }],
  collections: [], payments: [],
  returns: [{ id: 'ret1', invoiceId: 'i1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-02',
    total: 100, totalCost: 60, refundAmount: 0,
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 1, unitPrice: 100, total: 100 }] }],
  stockReceipts: [{ id: 's1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-11-01',
    totalValue: 600, paidAmount: 600,
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 10, unitCost: 60 }] }],
  representativeReturns: [{ id: 'rr1', representativeId: 'r1', representativeName: 'مندوب', receiptId: 's1',
    date: '2026-11-05', totalValue: 60, totalCost: 60,
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 1, unitPrice: 60 }] }],
  stockMovements: [{ id: 'm1', productId: 'p1', type: 'in', quantity: 10, reference: 's1', date: '2026-11-01' }],
  inventoryLayers: [{ id: 'L1', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 's1', date: '2026-11-01' }],
  openingStockDocs: [{ id: 'o1', number: 'OPN-1', date: '2026-10-01', status: 'approved', approvedValue: 300,
    lines: [{ id: 'ol1', productId: 'p1', quantity: 5, unitCost: 60, representativeId: 'r1' }] }],
  auditLogs: [],
  settings: { name: 'محل', phone: '0100', address: '', currency: 'ج.م' }
});

assert.deepStrictEqual(validateImportData(base()), [], 'الملف السليم مالوش مشاكل');
const bad: Array<[string, (d: any) => void]> = [
  ['كمية بند فاتورة سالبة', d => { d.invoices[0].items[0].quantity = -2; }],
  ['إجمالي بند مرتجع سالب', d => { d.returns[0].items[0].total = -100; }],
  ['بند مرتجع صنف يتيم', d => { d.returns[0].items[0].productId = 'nope'; }],
  ['كمية بند استلام سالبة', d => { d.stockReceipts[0].items[0].quantity = -10; }],
  ['مرتجع مندوب كمية/سعر سالب وصنف يتيم', d => {
    d.representativeReturns[0].items[0].quantity = -1;
    d.representativeReturns[0].items[0].unitPrice = -60;
    d.representativeReturns[0].items[0].productId = 'nope';
  }],
  ['استلام totalValue/paidAmount سالبة', d => {
    d.stockReceipts[0].totalValue = -600; d.stockReceipts[0].paidAmount = -600;
  }],
  ['أول مدة قيمة/تكلفة سالبة ويتيم', d => {
    d.openingStockDocs[0].approvedValue = -300;
    d.openingStockDocs[0].lines[0].unitCost = -60;
    d.openingStockDocs[0].lines[0].productId = 'nope';
  }],
  ['عميل مربوط بمندوب يتيم', d => { d.customers[0].representativeId = 'nope'; }],
  ['حركة بلا كمية ونوعها فاسد وبلا تاريخ', d => {
    delete d.stockMovements[0].quantity;
    d.stockMovements[0].type = 'banana';
    delete d.stockMovements[0].date;
  }],
  ['إجمالي فاتورة لا يطابق بنوده', d => { d.invoices[0].total = 999; d.invoices[0].subtotal = 999; }],
  ['إجمالي استلام لا يطابق بنوده', d => { d.stockReceipts[0].totalValue = 999; }]
];
for (const [name, mut] of bad) {
  const d = base(); mut(d);
  assert.ok(validateImportData(d).length > 0, `${name}: لازم يترفض`);
}
// تسامح قرش + remap بالاسم قبل التحقق + حد الحجم
{
  const d = base(); d.invoices[0].total = 200.01; d.invoices[0].subtotal = 200.01;
  assert.deepStrictEqual(validateImportData(d), [], 'فرق قرش واحد يعدّي');
  const r = base(); r.invoices[0].customerId = 'old-id';
  assert.deepStrictEqual(validateImportData(r), [], 'معرّف شارد والاسم يطابق واحداً: remap قبل التحقق');
  assert.strictEqual(r.invoices[0].customerId, 'old-id', 'التحقق ما بيعدّلش الأصل');
  const big = base(); big.customers[0].notes = 'x'.repeat(MAX_IMPORT_FILE_BYTES + 10);
  assert.ok(validateImportData(big).some(p => /كبير/.test(p.message)), 'ملف فوق حد الحجم يترفض');
}

// ── نجاح وهمي عند فشل الحفظ ──
const cust = { id: 'c1', name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now };
const rep = { id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now };
const prod = { id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'fertilizer', notes: '', createdAt: now, updatedAt: now };
const invoice = { id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-01', createdAt: now, updatedAt: now, status: 'active', discount: 0, subtotal: 1000, total: 1000, paid: 0, remaining: 1000,
  items: [{ id: 'l1', productId: 'p1', productName: 'يوريا', unit: 'شيكارة', quantity: 10, unitPrice: 100, total: 1000 }] };
const receipt = { id: 's1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-11-01', createdAt: now, notes: '', totalValue: 600, paidAmount: 0,
  items: [{ productId: 'p1', productName: 'يوريا', quantity: 10, unitCost: 60 }] };
const repReturn = { id: 'rr1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-11-05', createdAt: now, notes: '', totalValue: 60,
  items: [{ productId: 'p1', productName: 'يوريا', quantity: 1, unitPrice: 60 }] };

setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  customers: [cust], representatives: [rep], products: [prod], invoices: [invoice],
  stockReceipts: [receipt], representativeReturns: [repReturn],
  settings: { name: 'محل', phone: '', address: '', currency: 'ج.م', profitPassword: '9977' }
})) } });
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = () => true;

const app = await renderApp();
const store = () => app.ctx();
// قرص أحدث من الجلسة ⇒ كل حفظ بيفشل فعلياً (نفس مقياس e425)
const disk: any = JSON.parse((globalThis as any).localStorage.getItem('agri-plus-data'));
disk.revision = Number(disk.revision || 0) + 5;
(globalThis as any).localStorage.setItem('agri-plus-data', JSON.stringify(disk));

const results: Record<string, any> = {};
await app.act(async () => {
  results.distribution = store().addCollection({ customerId: 'c1', customerName: 'أحمد', amount: 100, date: '2026-12-05' } as any);
});
await app.act(async () => {
  results.customerReturn = store().addReturn({
    invoiceId: 'inv1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-06', notes: '',
    total: 100, refundAmount: 0,
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 1, unitPrice: 100, total: 100 }]
  } as any);
});
await app.act(async () => { results.deleteReceipt = store().deleteStockReceipt('s1'); });
await app.act(async () => { results.deleteRepReturn = store().deleteRepresentativeReturn('rr1'); });
await app.act(async () => { results.deleteInvoice = store().deleteInvoice('inv1'); });
await app.act(async () => { results.wipe = await store().clearAllData('9977', 'حذف'); });

for (const [name, value] of Object.entries(results)) {
  assert.strictEqual(value, false, `${name}: فشل الحفظ لازم يرجّع false، طلع ${value}`);
}
assert.ok(!alerts.includes('تم حذف جميع البيانات'),
  'حذف الكل مايعلنش نجاحاً عند فشل persist — التنبيهات: ' + alerts.join(' | '));

await app.unmount();
console.log('PASS e970: ثغرات الاستيراد مقفولة، وفشل الحفظ بيتقال false بلا إعلان نجاح');
