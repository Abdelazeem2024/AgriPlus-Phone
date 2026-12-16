/**
 * E91: قاعدة بيانات من نسخة 1.6 (قبل طبقات التكلفة وربط السدادات) تفتح على
 * البناء الحالي من غير ما تفقد رقم، وفواتير الشراء القديمة يظهر إجماليها
 * مستنتَجاً من بنودها — لا صفر ولا اختراع.
 *
 * إعادة بناء المخطط القديم من تعريفات الترحيل في electron/db.cjs نفسها:
 * كل الترحيلات إضافية (ADD COLUMN) أو فهارس، فالمخطط القديم = الحالي من غير
 * الأعمدة المضافة ومن غير جدول schema_migrations. مفيش تخمين.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const Module = require('node:module');
const Database = require('./lib/sqlite-shim.cjs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-old-db-'));
const userData = path.join(tmp, 'userData');
const docs = path.join(tmp, 'docs');
const dbDir = path.join(userData, 'data');
fs.mkdirSync(dbDir, { recursive: true });
fs.mkdirSync(docs, { recursive: true });
const dbPath = path.join(dbDir, 'agri-plus.db');

// ── الأعمدة اللي الترحيلات بتضيفها (مصدرها electron/db.cjs) ──
const ADDED = [
  ['stock_receipts', 'total_value'], ['stock_receipts', 'paid_amount'],
  ['representatives', 'company'], ['customers', 'opening_balance'],
  ['returns', 'total_cost'], ['license', 'license_code'],
  ['collections', 'invoice_id'], ['returns', 'refund_amount'],
  ['payments', 'receipt_id'], ['stock_movements', 'created_at'],
];

// ── 1) نبني قاعدة بالمخطط القديم (الحالي من غير الأعمدة المضافة وجدول الترحيلات) ──
function makeOldDb(target: string) {
  const db = new Database(target);
  db.exec(`
    CREATE TABLE customers (id TEXT PRIMARY KEY, name TEXT, phone TEXT, address TEXT, region TEXT, notes TEXT, status TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT, unit TEXT, purchase_price REAL, sale_price REAL, current_stock REAL, min_stock REAL, created_at TEXT, updated_at TEXT);
    CREATE TABLE invoices (id TEXT PRIMARY KEY, number TEXT, customer_id TEXT, customer_name TEXT, subtotal REAL, discount REAL, total REAL, paid REAL, notes TEXT, date TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE invoice_items (id TEXT PRIMARY KEY, invoice_id TEXT, product_id TEXT, product_name TEXT, quantity REAL, unit_price REAL, total REAL, cost_at_sale REAL);
    CREATE TABLE representatives (id TEXT PRIMARY KEY, name TEXT, phone TEXT, notes TEXT, created_at TEXT);
    CREATE TABLE stock_receipts (id TEXT PRIMARY KEY, representative_id TEXT, representative_name TEXT, items_json TEXT, date TEXT, notes TEXT, created_at TEXT);
    CREATE TABLE representative_returns (id TEXT PRIMARY KEY, representative_id TEXT, representative_name TEXT, items_json TEXT, total_value REAL, date TEXT, notes TEXT, created_at TEXT);
    CREATE TABLE returns (id TEXT PRIMARY KEY, invoice_id TEXT, customer_id TEXT, customer_name TEXT, items_json TEXT, total REAL, date TEXT, notes TEXT, created_at TEXT);
    CREATE TABLE collections (id TEXT PRIMARY KEY, customer_id TEXT, amount REAL, date TEXT, notes TEXT, created_at TEXT);
    CREATE TABLE payments (id TEXT PRIMARY KEY, customer_id TEXT, invoice_id TEXT, amount REAL, date TEXT, created_at TEXT, method TEXT, notes TEXT);
    CREATE TABLE stock_movements (id TEXT PRIMARY KEY, product_id TEXT, kind TEXT, quantity REAL, date TEXT, notes TEXT);
    CREATE TABLE audit_logs (id TEXT PRIMARY KEY, action TEXT, details TEXT, timestamp TEXT);
    CREATE TABLE settings (id INTEGER PRIMARY KEY, name TEXT, phone TEXT, address TEXT, logo TEXT, currency TEXT, profit_password TEXT);
    CREATE TABLE license (id INTEGER PRIMARY KEY, activated INTEGER, type TEXT, machine_id TEXT, expires_at TEXT, activated_at TEXT);
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE inventory_layers (id TEXT PRIMARY KEY, product_id TEXT, quantity REAL, unit_cost REAL, created_at TEXT);
  `);

  const now = '2025-06-01T00:00:00.000Z';
  const ins = (sql, rows) => { const st = db.prepare(sql); for (const r of rows) st.run(r); };
  ins('INSERT INTO customers (id,name,phone,created_at,updated_at) VALUES (?,?,?,?,?)',
    Array.from({ length: 40 }, (_, i) => [`c${i}`, `عميل ${i}`, '0100', now, now]));
  ins('INSERT INTO products (id,name,unit,purchase_price,sale_price,current_stock,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
    Array.from({ length: 25 }, (_, i) => [`p${i}`, `صنف ${i}`, 'علبة', 10 + i, 15 + i, 100, now, now]));
  // فواتير بيع قديمة (بدون cost_at_sale — 1.6 ماكانتش بتسجله)
  const inv = []; const items = [];
  let totalSum = 0;
  for (let i = 1; i <= 300; i++) {
    const t = 50 + (i % 7) * 10; totalSum += t;
    inv.push([`i${i}`, `INV-${i}`, `c${i % 40}`, 'عميل', t, 0, t, i % 3 ? t : 0, '', '2025-06-0' + (1 + (i % 9)), now, now]);
    items.push([`it${i}`, `i${i}`, `p${i % 25}`, 'صنف', 2, t / 2, t, null]);
  }
  ins('INSERT INTO invoices (id,number,customer_id,customer_name,subtotal,discount,total,paid,notes,date,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', inv);
  ins('INSERT INTO invoice_items (id,invoice_id,product_id,product_name,quantity,unit_price,total,cost_at_sale) VALUES (?,?,?,?,?,?,?,?)', items);
  ins('INSERT INTO collections (id,customer_id,amount,date,notes,created_at) VALUES (?,?,?,?,?,?)',
    Array.from({ length: 80 }, (_, i) => [`col${i}`, `c${i % 40}`, 25, '2025-06-10', '', now]));
  ins('INSERT INTO payments (id,customer_id,invoice_id,amount,date,created_at,method,notes) VALUES (?,?,?,?,?,?,?,?)',
    Array.from({ length: 60 }, (_, i) => [`pay${i}`, `c${i % 40}`, `i${i + 1}`, 20, '2025-06-06', now, 'نقدي', '']));
  ins('INSERT INTO stock_movements (id,product_id,kind,quantity,date,notes) VALUES (?,?,?,?,?,?)',
    Array.from({ length: 120 }, (_, i) => [`m${i}`, `p${i % 25}`, i % 2 ? 'وارد' : 'صادر', 5, '2025-06-05', '']));
  ins('INSERT INTO stock_receipts (id,representative_id,representative_name,items_json,date,notes,created_at) VALUES (?,?,?,?,?,?,?)', [
    // (أ) فاتورة شراء قديمة بدون إجمالي: لازم يتستنتج من البنود = 300
    ['r1', 'rep1', 'مندوب 1', JSON.stringify([
      // بنود فاتورة الشراء بالشكل اللي البرنامج بيكتبه فعلاً: {quantity, unitCost}
      // — من غير total ولا unitPrice. الشكل القديم في الحارس ده (total/unitPrice)
      // كان بيمرّ والإجمالي بيتستنتج، والبيانات الحقيقية كانت بتطلع صفر.
      { productId: 'p1', productName: 'صنف 1', quantity: 10, unitCost: 20 },
      { productId: 'p2', productName: 'صنف 2', quantity: 5, unitCost: 20 },
    ]), '2025-06-02', '', now],
    // (ب) فاتورة بإجمالي مخزَّن فعلاً: مايتلمسش (777)
    ['r2', 'rep1', 'مندوب 1', JSON.stringify([{ productId: 'p3', quantity: 1, unitPrice: 10, total: 10 }]), '2025-06-03', '', now],
    // (ج) فاتورة بدون بنود وبدون إجمالي: تفضل صفر (مفيش اختراع)
    ['r3', 'rep2', 'مندوب 2', '[]', '2025-06-04', '', now],
  ]);
  db.close();
}

makeOldDb(dbPath);

const before = (() => {
  const db = new Database(dbPath);
  const snap = {
    invoices: db.prepare('SELECT COUNT(*) c FROM invoices').get().c,
    invoiceTotal: db.prepare('SELECT ROUND(SUM(total),2) s FROM invoices').get().s,
    items: db.prepare('SELECT COUNT(*) c FROM invoice_items').get().c,
    payments: db.prepare('SELECT COUNT(*) c FROM payments').get().c,
    paymentsSum: db.prepare('SELECT ROUND(SUM(amount),2) s FROM payments').get().s,
    collections: db.prepare('SELECT COUNT(*) c FROM collections').get().c,
    collectionsSum: db.prepare('SELECT ROUND(SUM(amount),2) s FROM collections').get().s,
    movements: db.prepare('SELECT COUNT(*) c FROM stock_movements').get().c,
    receipts: db.prepare('SELECT COUNT(*) c FROM stock_receipts').get().c,
  };
  db.close();
  return snap;
})();

// ── 2) نفتح القاعدة بالبناء الحالي (نفس مسار الترقية اللي البرنامج بيستخدمه) ──
const origLoad = (Module as any)._load;
(Module as any)._load = function (req: string) {
  if (req === 'electron') return { app: { getPath: (n: string) => n === 'userData' ? userData : docs } };
  if (req === 'better-sqlite3') return Database;
  return origLoad.apply(this, arguments as any);
};
let after: any;
try {
  const dbMod = require(path.join(root, 'electron/db.cjs'));
  dbMod.initDatabase();
  after = dbMod.loadAllData();
} finally {
  (Module as any)._load = origLoad;
}

// ── 3) الأرقام قبل/بعد ──
assert.strictEqual(after.invoices.length, before.invoices, 'عدد الفواتير ما اتغيّرش');
const afterInvoiceTotal = Math.round(after.invoices.reduce((s: number, i: any) => s + Number(i.total || 0), 0) * 100) / 100;
assert.strictEqual(afterInvoiceTotal, before.invoiceTotal, `إجمالي الفواتير محفوظ (${before.invoiceTotal} → ${afterInvoiceTotal})`);
assert.strictEqual(after.payments.length, before.payments, 'عدد السدادات محفوظ');
const afterPay = Math.round(after.payments.reduce((s: number, p: any) => s + Number(p.amount || 0), 0) * 100) / 100;
assert.strictEqual(afterPay, before.paymentsSum, `إجمالي السدادات محفوظ (${before.paymentsSum} → ${afterPay})`);
assert.strictEqual(after.collections.length, before.collections, 'عدد التحصيلات محفوظ');
const afterCol = Math.round(after.collections.reduce((s: number, c: any) => s + Number(c.amount || 0), 0) * 100) / 100;
assert.strictEqual(afterCol, before.collectionsSum, `إجمالي التحصيلات محفوظ (${before.collectionsSum} → ${afterCol})`);
assert.strictEqual(after.stockMovements.length, before.movements, 'حركات المخزون محفوظة');

// ── 4) إجمالي فاتورة الشراء القديمة اتستنتج من بنودها ──
const r1 = after.stockReceipts.find((r: any) => r.id === 'r1');
const r3 = after.stockReceipts.find((r: any) => r.id === 'r3');
assert.ok(r1, 'فاتورة الشراء القديمة موجودة');
assert.strictEqual(r1.totalValue, 300, 'الإجمالي اتستنتج من البنود (200 + 100) = 300، مش صفر');
assert.strictEqual(r3.totalValue, 0, 'فاتورة بدون بنود فضلت صفر (مفيش اختراع)');

fs.rmSync(tmp, { recursive: true, force: true });

// والإجمالي المخزَّن فعلاً مايتلمسش: قاعدة "نصف مرقّاة" (العمود موجود وفيه 777،
// والترحيل لسه ما اشتغلش) — في عملية منفصلة عشان الحارس بيحمّل الوحدة مرة واحدة.
if (process.argv[2] === '--preserve') {
  const t2 = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-preserve-'));
  const ud = path.join(t2, 'userData'); const dd = path.join(t2, 'docs');
  fs.mkdirSync(path.join(ud, 'data'), { recursive: true }); fs.mkdirSync(dd, { recursive: true });
  const p2 = path.join(ud, 'data', 'agri-plus.db');
  makeOldDb(p2);
  const d2 = new Database(p2);
  // قاعدة "نصف مرقّاة": العمود اتضاف والقيمة المخزَّنة 777، والترحيلات 1..5 مسجَّلة
  d2.exec('ALTER TABLE stock_receipts ADD COLUMN total_value REAL DEFAULT 0');
  d2.prepare("UPDATE stock_receipts SET total_value = 777 WHERE id = 'r1'").run();
  d2.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  for (const v of [1, 2, 3, 4, 5]) d2.prepare('INSERT INTO schema_migrations VALUES (?,?,?)').run(v, 'x', '2026-01-01');
  d2.close();
  const o2 = (Module as any)._load;
  (Module as any)._load = function (req: string) {
    if (req === 'electron') return { app: { getPath: (n: string) => n === 'userData' ? ud : dd } };
    if (req === 'better-sqlite3') return Database;
    return o2.apply(this, arguments as any);
  };
  try {
    const m2 = require(path.join(root, 'electron/db.cjs'));
    m2.initDatabase();
    const chk = new Database(p2);
    const kept = chk.prepare("SELECT total_value FROM stock_receipts WHERE id='r1'").get().total_value;
    chk.close();
    assert.strictEqual(kept, 777, 'الإجمالي المخزَّن مايتلمسش');
  } finally { (Module as any)._load = o2; fs.rmSync(t2, { recursive: true, force: true }); }
  console.log('CASE preserve: الإجمالي المخزَّن مايتلمسش');
  process.exit(0);
}

{
  const r = require('node:child_process').spawnSync('tsx', [fileURLToPath(import.meta.url), '--preserve'], { encoding: 'utf8', env: process.env });
  if (r.status !== 0) { console.log(r.stdout || ''); console.error(r.stderr || ''); process.exit(r.status ?? 1); }
  console.log((r.stdout || '').trim().split('\n').pop());
}
console.log(`PASS E91: قاعدة 1.6 اترقّت والأرقام محفوظة (فواتير ${before.invoices}/${before.invoiceTotal} · سدادات ${before.payments}/${before.paymentsSum} · تحصيلات ${before.collections}/${before.collectionsSum})، وإجمالي فاتورة الشراء القديمة اتستنتج 300 من بنودها`);
