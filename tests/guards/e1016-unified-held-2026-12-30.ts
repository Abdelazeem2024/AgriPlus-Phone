/** E1016 شيت الهاتف الموحد المحتجز 2026-12-30: محاكاة بأرقام لكل إصلاح */
import assert from 'node:assert';
import fs from 'node:fs';
import { setupDom, makeData } from './lib/harness';
process.env.NODE_ENV = 'test'; setupDom({});
const storage: any = await import('../../src/db/storage');
const iv: any = await import('../../src/db/importValidation');
const sv: any = await import('../../src/lib/stockValue');
const os: any = await import('../../src/lib/openingStock');
const pf: any = await import('../../src/lib/profit');
const lc: any = await import('../../src/lib/layerCost');
const ex: any = await import('../../src/lib/expenses');
const st: any = await import('../../src/lib/statement');
const now = '2026-01-01T10:00:00.000Z';
const prod = (id: string, x: any = {}) => ({ id, name: id, unit: 'عبوة', purchasePrice: 10, salePrice: 20, createdAt: now, ...x });
let n = 0; const ok = (v: any, l: string) => { n++; assert.ok(v, l); };
const eq = (a: any, b: number, l: string) => { n++; assert.ok(Math.abs(Number(a) - b) < 0.0005, `${l}: ${a} != ${b}`); };

// PDF-1 مسودة فارغة لا تمنع، معتمد فارغ مرفوض، سطر ناقص مسمى
eq(iv.validateImportData(makeData({ openingStockDocs: [{ id: 'o1', number: 'OP-1', date: '2026-01-01', status: 'draft', createdAt: now, lines: [] }] })).length, 0, 'empty draft ok');
eq(iv.validateImportData(makeData({ openingStockDocs: [{ id: 'o1', number: 'OP-1', date: '2026-01-01', status: 'draft', createdAt: now, lines: [{ id: 'l1', productId: '', productName: '', quantity: 0, unitCost: 0 }] }] })).length, 0, 'blank draft line ok');
ok(iv.validateImportData(makeData({ openingStockDocs: [{ id: 'o1', number: 'OP-1', date: '2026-01-01', status: 'approved', createdAt: now, lines: [] }] })).length > 0, 'approved empty rejected');
ok(iv.validateImportData(makeData({ products: [prod('p1')], openingStockDocs: [{ id: 'o1', number: 'OP-1', date: '2026-01-01', status: 'draft', createdAt: now, lines: [{ id: 'l1', productId: 'p1', quantity: 0, unitCost: 50 }] }] })).some((p: any) => p.path.includes('lines[0]')), 'partial draft line named');

// PH-02/PDF-2/3/9 قيمة ناقصة معلنة + تحذيرات قبل الحفظ
const v9 = sv.valuationSummary([prod('p1', { currentStock: 5 })], []);
eq(v9.value, 0, 'no-layer value 0'); eq(v9.unknownQty, 5, 'no-layer unknownQty 5 not 0'); ok(v9.hasUnknown, 'hasUnknown');
const v3 = sv.valuationSummary([prod('p1', { currentStock: 0 })], [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 60, date: '2026-01-01' }]);
eq(v3.value, 0, 'surplus not valued'); eq(v3.surplusQty, 10, 'surplus named 10');
const warn = storage.importDataWarnings(makeData({
  products: [prod('a', { currentStock: 5 }), prod('b', { currentStock: -2 }), prod('c', {})],
  inventoryLayers: [{ id: 'l1', productId: 'b', quantity: 3, unitCost: 10, date: '2026-01-01' }],
  invoices: [{ id: 'i1', date: '2099-01-01' }]
}));
ok(warn.length >= 4 && warn.join(' ').includes('بعد النهارده'), 'import warnings: ' + warn.join(' | '));

// PH-03 كمية "1,000" تبقى رقم 1000، و0x10 مرفوض
const dQty = makeData({ products: [prod('p1', { currentStock: 2000 })], customers: [{ id: 'c1', name: 'عميل', createdAt: now }],
  invoices: [{ id: 'i1', number: '1', customerId: 'c1', date: '2026-01-01', createdAt: now, items: [{ productId: 'p1', quantity: '1,000', unitPrice: 1, total: 1000 }], subtotal: 1000, discount: 0, total: 1000 }] });
eq(iv.validateImportData(dQty).length, 0, 'comma qty valid');
eq(iv.normalizeImportAmounts(JSON.parse(JSON.stringify(dQty))).invoices[0].items[0].quantity, 1000, 'comma qty -> 1000 number');
ok(iv.validateImportData(makeData({ invoices: [{ id: 'i1', number: '1', customerId: 'c1', date: '2026-01-01', items: [{ productId: 'p1', quantity: '0x10', unitPrice: 1, total: 16 }], total: 16 }] })).length > 0, 'hex qty rejected');
// PH-05 لا Infinity في الرسالة
const inf = iv.validateImportData(makeData({ products: [prod('p1')], customers: [{ id: 'c1', name: 'ع', createdAt: now }],
  invoices: [{ id: 'i1', number: '1', customerId: 'c1', date: '2026-01-01', items: [{ productId: 'p1', quantity: 1e400, unitPrice: 1, total: 1 }], total: 1 }] }));
ok(inf.length > 0 && !JSON.stringify(inf).includes('Infinity'), 'no Infinity word: ' + JSON.stringify(inf));
// PH-18 __proto__ مرفوض
const proto = JSON.parse('{"__proto__":{"x":1}}'); Object.assign(proto, makeData({}));
ok(iv.validateImportData(proto).some((p: any) => p.path === '__proto__'), 'proto rejected');
// PH-24 إجمالي مرتجع 99 مقابل 110 مرفوض مسمى (أصلًا في الشجرة)
ok(iv.validateImportData(makeData({ products: [prod('p1')], customers: [{ id: 'c1', name: 'ع', createdAt: now }],
  returns: [{ id: 'r1', customerId: 'c1', date: '2026-01-01', createdAt: now, items: [{ productId: 'p1', quantity: 1, unitPrice: 110, total: 110 }], total: 99 }] }))
  .some((p: any) => p.message.includes('99')), 'return total mismatch named');

// PH-04 CSV injection + رقم سالب سليم
const csv = os.openingDocCsv({ number: 'OP', date: '2026-01-01', status: 'approved',
  lines: [{ productName: '=2+2', unit: 'عبوة', quantity: -5, unitCost: 10, supplierCompany: '@x', representativeName: '+y', notes: '-z' }], adjustments: [] });
ok(csv.includes("'=2+2") && csv.includes("'@x") && csv.includes("'+y") && csv.includes("'-z") && csv.includes(',-5,'), 'csv neutralized: ' + csv);

// PDF-8 سقف إلغاء المجهول: بيع مجهول 1 + مرتجع مجهول 2 ⇒ يفضل مجهول 1
const inv = [{ id: 'i1', number: '1', customerId: 'c1', date: '2026-01-01', total: 200, items: [
  { productId: 'p1', quantity: 1, unitPrice: 100, total: 100, costAtSale: 40 },
  { productId: 'p2', quantity: 1, unitPrice: 100, total: 100, costAtSale: null }] }];
const retExcess = [{ id: 'r1', invoiceId: 'i1', customerId: 'c1', date: '2026-01-02', total: 200, items: [
  { productId: 'p2', quantity: 2, unitPrice: 100, total: 200, costAtSale: null }] }];
const pExcess = pf.computeProfit(inv, retExcess, [prod('p1'), prod('p2')]);
eq(pExcess.unknownQty, 1, 'excess unknown remains 1'); ok(!pExcess.known, 'not known');
const retExact = [{ id: 'r1', invoiceId: 'i1', customerId: 'c1', date: '2026-01-02', total: 100, items: [
  { productId: 'p2', quantity: 1, unitPrice: 100, total: 100, costAtSale: null }] }];
const pExact = pf.computeProfit(inv, retExact, [prod('p1'), prod('p2')]);
eq(pExact.knownProfit, 60, 'exact cancel knownProfit 60'); ok(pExact.known, 'exact cancel known');

// PDF-4 مرتجع مندوب من طبقة استلامه: محل 10@60 أقدم + مندوب 10@65، إرجاع 2 = 130
const layers = [
  { id: 'shop', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 'shop-rec', date: '2026-01-01' },
  { id: 'rep', productId: 'p1', quantity: 10, unitCost: 65, receiptId: 'rep-rec', date: '2026-01-02' }];
eq(lc.previewLayerCost(layers, [{ productId: 'p1', quantity: 2 }], '2026-01-03').total, 120, 'shop FIFO 120 (before)');
eq(lc.previewLayerCost(layers, [{ productId: 'p1', quantity: 2 }], '2026-01-03', { preferReceiptIds: new Set(['rep-rec']) }).total, 130, 'rep layer 130');

// PDF-16 مصروف 9 مليار مرفوض، 9000 مقبول
ok(!ex.validateExpense({ category: 'إيجار', amount: 9000000000, date: '2026-01-01' }).ok, '9e9 expense rejected');
ok(ex.validateExpense({ category: 'إيجار', amount: 9000, date: '2026-01-01' }).ok, '9000 expense ok');

// PDF-7 أرصدة بمرور واحد = كشف كل عميل (افتتاحي+فاتورة-تحصيل-مرتجع+مسترد-تسوية)
const balData = makeData({
  customers: [{ id: 'c1', name: 'أ', openingBalance: 100, createdAt: now }, { id: 'c2', name: 'ب', openingBalance: -50, createdAt: now }],
  invoices: [{ id: 'i1', number: '1', customerId: 'c1', date: '2026-01-01', total: 1000, paid: 0, items: [] },
             { id: 'i2', number: '2', customerId: 'c2', date: '2026-01-01', total: 300, paid: 0, items: [] }],
  collections: [{ id: 'col1', customerId: 'c1', amount: 400, date: '2026-01-02' }],
  returns: [{ id: 'r1', customerId: 'c1', date: '2026-01-03', total: 200, refundAmount: 50, items: [] }],
  customerSettlements: [{ id: 's1', customerId: 'c1', amount: 70, date: '2026-01-04' }]
});
const bals = st.customerBalances(balData);
eq(bals.get('c1'), 480, 'c1 balance 100+1000-400-200+50-70=480');
eq(bals.get('c2'), 250, 'c2 balance -50+300=250');
eq(bals.get('c1'), st.customerBalance('c1', balData), 'balances == statement c1');

// مصدري: قفل ترخيص في persist + أندرويد + تنبيه نسخ مرة/يوم + جرد مجهول
const ctx = fs.readFileSync(new URL('../../src/store/AppContext.tsx', import.meta.url), 'utf8');
ok(ctx.includes('قفل الترخيص في طبقة البيانات'), 'license lock in persist');
ok(ctx.includes('agri-auto-backup-alert-date'), 'auto backup alert once/day');
const upd = fs.readFileSync(new URL('../../android/app/src/main/java/com/agriplus/app/UpdateInstallerPlugin.java', import.meta.url), 'utf8');
ok(upd.includes('الرجوع لإصدار أقدم مرفوض'), 'downgrade rejected');
const ks = fs.readFileSync(new URL('../../android/app/src/main/java/com/agriplus/app/DeviceKeystorePlugin.java', import.meta.url), 'utf8');
ok(ks.includes('agri-seal:v1:'), 'keystore sign restricted');
const trial = fs.readFileSync(new URL('../../src/lib/trialAnchor.ts', import.meta.url), 'utf8');
ok(trial.includes('FUTURE_CAP_MS') && trial.includes('trial-anchor-cache'), 'trial cap + sealed cache');

console.log(`PASS E1016 unified held (${n} فحصًا): مسودة فارغة · تحذيرات مخزون · كمية 1000 · لا Infinity · proto · CSV · سقف مجهول · مرتجع مندوب 130 · مصروف 9e9 · أرصدة مرور واحد`);
