/**
 * Band B: محاكاة كبيرة مقاسة (Claude method) — 50 ألف و100 ألف فاتورة.
 * تشغيل: npx tsx tests/bandb-large-simulation.ts
 * حدود صريحة: Node على خادم، لا هاتف ضعيف ولا WebView ولا Keystore
 * ولا منتقي ملفات؛ تخزين نسخة الأمان محاكى في ذاكرة. الأرقام حدود
 * عليا للسرعة لا وعد جهاز.
 */
import { setupDom, makeData, forceNativeForTest } from './guards/lib/harness';

process.env.NODE_ENV = 'test';
setupDom({});
const storage: any = await import('../src/db/storage');
const passwordLib: any = await import('../src/lib/password');
const statement: any = await import('../src/lib/statement');

const PASSWORD = 'سر-المحل-12345';
const profitHash = await passwordLib.hashPassword(PASSWORD);
const now = new Date().toISOString();
// نسخة الأمان في ذاكرة: حصة jsdom مش مقياس جهاز
await forceNativeForTest(true);
const { DatabaseSync } = await import('node:sqlite');
const simDb = new DatabaseSync(':memory:');
simDb.exec(`CREATE TABLE app_data (id INTEGER PRIMARY KEY CHECK (id = 1),
  json_blob TEXT NOT NULL, updated_at TEXT, write_token TEXT);`);
const capSim: any = await import('../src/db/capacitorDb');
capSim.capacitorDbIo.getConnection = async () => ({
  query: async (sql: string) => ({ values: simDb.prepare(sql).all() }),
  run: async (sql: string, params: any[]) => ({ changes: { changes: simDb.prepare(sql).run(...params).changes } }),
  execute: async (sql: string) => { simDb.exec(sql); }
});
const mem = new Map<string, string>();
storage.safetyBackupIo.setItem = (k: string, v: string) => { mem.set(k, v); };
storage.safetyBackupIo.getItem = (k: string) => mem.get(k) ?? null;
storage.safetyBackupIo.removeItem = (k: string) => { mem.delete(k); };

function build(n: number) {
  const customers = Array.from({ length: 500 }, (_, i) => ({
    id: `c${i}`, name: `عميل ${i}`, phone: '0100', address: '', openingBalance: i % 7,
    createdAt: now, updatedAt: now
  }));
  const products = Array.from({ length: 200 }, (_, i) => ({
    id: `p${i}`, name: `صنف ${i}`, unit: 'عبوة', purchasePrice: 50 + (i % 40),
    salePrice: 80 + (i % 60), currentStock: 100, createdAt: now, updatedAt: now
  }));
  const invoices: any[] = [];
  const collections: any[] = [];
  let totalSales = 0;
  let totalCollected = 0;
  for (let i = 0; i < n; i++) {
    const total = 100 + (i % 900);
    totalSales += total;
    invoices.push({
      id: `i${i}`, number: `INV-26${String(1 + (i % 12)).padStart(2, '0')}01-${String(i % 10000).padStart(4, '0')}-${i}`,
      customerId: `c${i % 500}`, customerName: `عميل ${i % 500}`,
      items: [
        { productId: `p${i % 200}`, productName: `صنف ${i % 200}`, quantity: 1, unitPrice: total / 2, total: total / 2, costAtSale: 40 },
        { productId: `p${(i + 1) % 200}`, productName: `صنف ${(i + 1) % 200}`, quantity: 2, unitPrice: total / 4, total: total / 2, costAtSale: 30 }
      ],
      subtotal: total, discount: 0, total, date: '2026-06-01', createdAt: now, updatedAt: now
    });
    if (i % 2 === 0) {
      const amount = Math.floor(total / 2);
      totalCollected += amount;
      collections.push({
        id: `col${i}`, invoiceId: `i${i}`, customerId: `c${i % 500}`,
        customerName: `عميل ${i % 500}`, amount, date: '2026-06-02', createdAt: now
      });
    }
  }
  const data = makeData({ customers, products, invoices, collections });
  data.settings = { name: 'محل كبير', phone: '', address: '', currency: 'ج.م', profitPassword: profitHash };
  data.license = { activated: true, type: 'permanent', machineId: 'M1', licenseCode: 'CODE-1' };
  return { data, totalSales, totalCollected };
}

const mb = (b: number) => `${(b / 1024 / 1024).toFixed(2)}MB`;
const ms = (t: number) => `${Math.round(t)}ms`;

for (const n of [50000, 100000]) {
  const { data, totalSales, totalCollected } = build(n);
  let t = performance.now();
  storage.saveData(data, { allowEmpty: true, allowStaleWrite: true });
  const saveMs = performance.now() - t;
  const spotBefore = statement.customerBalance('c7', data);

  t = performance.now();
  const plain = await storage.exportBackupFile('plain', { data });
  const plainMs = performance.now() - t;
  t = performance.now();
  const encrypted = await storage.exportBackupFile('encrypted', { password: PASSWORD, data });
  const encMs = performance.now() - t;
  t = performance.now();
  const plainJson = await storage.exportBackupFile('plain-json', { data });
  const jsonMs = performance.now() - t;

  t = performance.now();
  const preview = await storage.previewImportText(encrypted, PASSWORD);
  const previewMs = performance.now() - t;
  if (!preview.success) throw new Error(`preview failed at ${n}: ${preview.message}`);

  const empty = makeData({});
  empty.settings = { name: '', phone: '', address: '', currency: 'ج.م', profitPassword: '' };
  storage.saveData(empty, { allowEmpty: true, allowStaleWrite: true });
  t = performance.now();
  const res = await storage.importFromData(preview.data,
    { acknowledgeMissing: true, acknowledgeLocks: true });
  const importMs = performance.now() - t;
  if (!res.success) throw new Error(`import failed at ${n}: ${res.message}`);
  const after = storage.loadData();
  const spotAfter = statement.customerBalance('c7', after);
  const salesAfter = after.invoices.reduce((a: number, i: any) => a + i.total, 0);
  const collectedAfter = after.collections.reduce((a: number, c: any) => a + c.amount, 0);
  console.log(
    `N=${n} save=${ms(saveMs)} plain=${mb(plain.length)}/${ms(plainMs)} `
    + `encrypted=${mb(encrypted.length)}/${ms(encMs)} plainJson=${mb(plainJson.length)}/${ms(jsonMs)} `
    + `preview=${ms(previewMs)} importEmpty=${ms(importMs)} `
    + `invoices=${after.invoices.length} collections=${after.collections.length} `
    + `salesMatch=${salesAfter === totalSales} collectedMatch=${collectedAfter === totalCollected} `
    + `spotBalance ${spotBefore}->${spotAfter} heap=${mb(process.memoryUsage().heapUsed)}`);
  if (after.invoices.length !== n || salesAfter !== totalSales
    || collectedAfter !== totalCollected || spotBefore !== spotAfter) {
    throw new Error(`round-trip mismatch at ${n}`);
  }
}

// مرآة وصفية + حفظ تفاضلي عند 50 ألف
{
  const { data } = build(50000);
  await forceNativeForTest(true);
  try {
    storage.saveData(data, { allowEmpty: true, allowStaleWrite: true });
    const mirror = String((globalThis as any).localStorage.getItem('agri-plus-data') || '');
    console.log(`mirrorMetaBytes=${mirror.length} (cap 1MB)`);
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE app_data (id INTEGER PRIMARY KEY CHECK (id = 1),
      json_blob TEXT NOT NULL, updated_at TEXT, write_token TEXT);`);
    const cap: any = await import('../src/db/capacitorDb');
    cap.capacitorDbIo.getConnection = async () => ({
      query: async (sql: string) => ({ values: db.prepare(sql).all() }),
      run: async (sql: string, params: any[]) => ({ changes: { changes: db.prepare(sql).run(...params).changes } }),
      execute: async (sql: string) => { db.exec(sql); }
    });
    const payload = { ...data, savedAt: new Date().toISOString(), writeToken: 'sim-1', revision: 1 };
    let t = performance.now();
    await cap.saveToCapacitor(JSON.stringify(payload), { allowStaleWrite: true });
    const firstMs = performance.now() - t;
    const first = cap.getLastDifferentialSaveStats();
    const changed = JSON.parse(JSON.stringify(payload));
    changed.invoices[0].total += 1;
    changed.savedAt = new Date(Date.now() + 1000).toISOString();
    changed.writeToken = 'sim-2'; changed.revision = 2;
    t = performance.now();
    await cap.saveToCapacitor(JSON.stringify(changed));
    const secondMs = performance.now() - t;
    const second = cap.getLastDifferentialSaveStats();
    console.log(
      `differential first=${mb(first.bytesWritten)}/${ms(firstMs)} sections=${first.changedSections.length} `
      + `oneInvoiceChange=${mb(second.bytesWritten)}/${ms(secondMs)} sections=${second.changedSections.join(',')}`);
  } finally {
    await forceNativeForTest(false);
  }
}
console.log('SIMULATION OK');
