/**
 * E93: الاستيراد مايقولش «تم الاستيراد بنجاح» لملف مااتطبّقش.
 *
 * اللي كان بيحصل: المعاينة كانت بتتأكد إن الحقول الرئيسية قوائم وبس. فملف فيه
 * فاتورة بلا بنود، أو فاتورة إجماليها "abc"، كان بيتقال عنه صالح ويتستورد؛
 * وبعدها الكشف بيرمي استثناء والرصيد بيطلع NaN — والاستيراد بيعلن النجاح.
 *
 * الحارس ده بيمشي القناتين الحقيقيتين: معاينة/استيراد الواجهة
 * (src/db/storage.ts) وقاعدة البيانات نفسها (electron/db.cjs)، وبيتحقق من
 * إن الملف السيئ مابيتكتبش، وإن الملف السليم بأرقام مكتوبة كنص بيتحوّل لأرقام.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { setupDom, savedData, STORAGE_KEY } from './lib/harness';
import { previewImportFromJSON, importFromJSON } from '../../src/db/storage';

const requireCjs = createRequire(import.meta.url);
const now = '2026-12-12T00:00:00.000Z';
const base = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [], returns: [], collections: [], stockReceipts: [], payments: [],
  stockMovements: [], inventoryLayers: [], representativeReturns: [], auditLogs: [],
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '1234' },
  license: { activated: false, type: 'trial', machineId: '' }, trialStart: now
};
const invoice = (over: any = {}) => ({
  id: 'i1', number: 'INV-1', customerId: 'c1', customerName: 'عميل',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
  subtotal: 200, discount: 0, total: 200, paid: 200, notes: '', date: '2026-12-01', createdAt: now, updatedAt: now, ...over
});

setupDom({ storage: {} });

// ── 1) المعاينة: الملفات السيئة تترفض برسالة بتقول المشكلة ──
const badCases: Array<[string, any, RegExp]> = [
  ['فاتورة بلا بنود', { ...base, invoices: [invoice({ items: [] })] }, /بلا بنود/],
  ['فاتورة إجماليها نص', { ...base, invoices: [invoice({ total: 'abc' })] }, /الإجمالي.*مش رقم|total.*مش رقم/],
  ['دفعة مبلغها نص', { ...base, payments: [{ id: 'pay1', representativeId: 'r1', representativeName: 'مندوب', amount: 'abc', date: '2026-12-01', notes: '', createdAt: now }] }, /المبلغ.*مش رقم/],
  ['مرتجع بلا بنود', { ...base, returns: [{ id: 'r1', invoiceId: '', customerId: 'c1', customerName: 'عميل', items: [], total: 100, totalCost: 0, date: '2026-12-01', notes: '', createdAt: now }] }, /بلا بنود/],
  ['استلام بلا بنود', { ...base, stockReceipts: [{ id: 's1', representativeId: '', representativeName: 'مورد', items: [], totalValue: 0, paidAmount: 0, date: '2026-12-01', notes: '', createdAt: now }] }, /بلا بنود/],
  ['إعدادات null', { ...base, settings: null }, /الإعدادات/],
  ['صف عميل فاضي', { ...base, customers: [{ ...base.customers[0] }, null] }, /customers\[1\]|سطر رقم 2|عميل بدون/],
  ['عميل بلا اسم', { ...base, customers: [{ ...base.customers[0], name: '' }] }, /بلا اسم/]
];
for (const [label, file, pattern] of badCases) {
  const p = previewImportFromJSON(JSON.stringify(file));
  assert.strictEqual(p.success, false, `المعاينة لازم ترفض: ${label}`);
  assert.match(p.message, pattern, `رسالة الرفض لازم تسمّي المشكلة في «${label}»: ${p.message}`);
}

// ── 2) الاستيراد الفعلي: ملف سيئ مايتكتبش ولا يقول نجاح ──
const readStore = (): any => JSON.parse((globalThis as any).localStorage.getItem(STORAGE_KEY) || 'null');
const before = readStore();
const badImport = await importFromJSON(JSON.stringify({ ...base, invoices: [invoice({ total: 'abc' })] }));
assert.strictEqual(badImport.success, false, 'الاستيراد مايرجعش نجاح لملف فيه إجمالي نص');
assert.match(badImport.message, /مش صالح/, 'ورسالته تقول إن الملف مش صالح: ' + badImport.message);
const afterBad = readStore();
assert.strictEqual(JSON.stringify(afterBad), JSON.stringify(before), 'البيانات الحالية مااتغيّرتش خالص بعد ملف مرفوض');

// ── 3) ملف سليم بأرقام مكتوبة كنص: يتقبل، والأرقام تتخزن أرقام ──
const goodFile = {
  ...base,
  invoices: [invoice({ total: '200', subtotal: '200', paid: '200' })],
  payments: [{ id: 'pay1', representativeId: 'r1', representativeName: 'مندوب', amount: '50', date: '2026-12-01', notes: '', createdAt: now }]
};
const preview = previewImportFromJSON(JSON.stringify(goodFile));
assert.strictEqual(preview.success, true, 'الملف السليم لازم يتقبل: ' + preview.message);
const okImport = await importFromJSON(JSON.stringify(goodFile));
assert.strictEqual(okImport.success, true, 'والاستيراد بينجح: ' + okImport.message);
const saved: any = readStore();
assert.strictEqual(typeof saved.invoices[0].total, 'number', `الإجمالي لازم يتخزن رقم، اتخزن ${typeof saved.invoices[0].total}`);
assert.strictEqual(saved.invoices[0].total, 200);
assert.strictEqual(typeof saved.payments[0].amount, 'number', 'المبلغ لازم يتخزن رقم');

// ── 4) القفل التاني: قاعدة البيانات نفسها ترفض لو حد نادى importJson مباشرة ──
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'e93-db-'));
const shim = requireCjs.resolve('./lib/sqlite-shim.cjs');
const origLoad = (Module as any)._load;
(Module as any)._load = function (req: string) {
  if (req === 'electron') return { app: { getPath: () => tmp } };
  if (req === 'better-sqlite3') return requireCjs(shim);
  return origLoad.apply(this, arguments as any);
};
let db: any;
try {
  db = requireCjs('../../electron/db.cjs');
  db.initDatabase();
} finally {
  (Module as any)._load = origLoad;
}
const dbBefore = db.loadAllData();
const dbBad = db.importJson(JSON.stringify({ ...base, invoices: [invoice({ total: 'abc' })] }));
assert.strictEqual(dbBad.success, false, 'قاعدة البيانات لازم ترفض إجمالي نص حتى لو حد نادى importJson مباشرة');
assert.match(dbBad.message, /مش صالح/, 'ورسالته تقول المشكلة: ' + dbBad.message);
const dbAfter = db.loadAllData();
assert.strictEqual(dbAfter.invoices.length, dbBefore.invoices.length, 'ولا فاتورة اتكتبت');

const dbBadNoItems = db.importJson(JSON.stringify({ ...base, invoices: [invoice({ items: [] })] }));
assert.strictEqual(dbBadNoItems.success, false, 'وقاعدة البيانات كمان ترفض فاتورة بلا بنود');

// وملف سليم بأرقام نصية: القاعدة بتحوّلها لرقم قبل الحفظ
const dbGood = db.importJson(JSON.stringify({ ...base, invoices: [invoice({ total: '200', subtotal: '200', paid: '200' })] }));
assert.strictEqual(dbGood.success, true, 'الملف السليم بينجح في القاعدة: ' + dbGood.message);
assert.strictEqual(db.loadAllData().invoices[0].total, 200, 'والإجمالي اتخزن رقم 200');
db.closeDb();

console.log('PASS E93: الملف السيئ بيترفض برسالة بتسمّي المشكلة (في المعاينة وفي القاعدة) ومايتكتبش، والسليم بأرقام نصية بيتخزن أرقام');
