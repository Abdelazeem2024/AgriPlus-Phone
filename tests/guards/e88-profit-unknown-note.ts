/**
 * E88: شرح «غير معروفة» على شاشة الأرباح.
 *
 * القرار: الفاتورة اللي اتسجلت قبل التحديث ومفيهاش تكلفة وقت البيع تفضل
 * «غير معروفة» (مش صفر — الصفر بيدّعي ربح ما اتحققش)، ومعاها شرح مكتوب على
 * الشاشة نفسها عشان المالك ما يفتكرش إن البرنامج باظ. الشرح بيظهر بس لما
 * يكون فيه بنود بتكلفة مجهولة في الفترة.
 */
import assert from 'node:assert';

// الحارس ده بيسيب مؤقتات شغالة جوه البرنامج، فلو الفحص فشل العملية كانت بتفضل
// معلّقة لحد الـtimeout في CI. دلوقتي الفشل بيخرج بكود غير صفري فوراً.
process.on('uncaughtException', (e) => { console.error(e); process.exit(1); });
process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); });
import { fileURLToPath } from 'node:url';
import { setupDom, renderApp, savedData } from './lib/harness';
import Profits from '../../src/pages/Profits';
import { computeProfit } from '../../src/lib/profit';


const now = '2026-12-12T00:00:00.000Z';
const inv = (id: string, total: number, cost: number, day: string) => ({
  id, number: 'INV-' + id, customerId: 'c1', customerName: 'عميل',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: total, total, costAtSale: cost }],
  subtotal: total, discount: 0, total, paid: total, notes: '', date: day, createdAt: now, updatedAt: now
});
const base: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 100, salePrice: 20, minStock: 0, currentStock: 100, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [inv('i1', 200, 50, '2026-12-01'), inv('i2', 100, 40, '2026-12-02'), inv('i3', 100, 40, '2026-12-03')],
  returns: [{ id: 'r1', invoiceId: 'i1', customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 60, total: 60, costAtSale: 10 }],
    total: 60, totalCost: 10, date: '2026-12-04', notes: '', createdAt: now }],
  collections: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [], payments: [],
  stockMovements: [], auditLogs: [],
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '9977', profitRecoveryHash: 'pbkdf2$seed' },
  license: { activated: false, type: 'trial', machineId: '' }, trialStart: now
};

async function openProfits(data: any) {
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(data) } });
  const app = await renderApp(Profits);
  const doc = (globalThis as any).document;
  const input = doc.querySelector('input[type="password"]') as any;
  assert.ok(input, 'شاشة الأرباح طلبت كلمة السر');
  assert.ok(!doc.querySelector('[data-testid="profit-reconcile"]'),
    'U-15: مقفولة الأول — لا مصالحة ولا شرح قبل إدخال الكلمة');
  const setter = Object.getOwnPropertyDescriptor((globalThis as any).window.HTMLInputElement.prototype, 'value')!.set!;
  await app.act(async () => {
    setter.call(input, '9977');
    input.dispatchEvent(new (globalThis as any).window.Event('input', { bubbles: true }));
  });
  const form = input.closest('form') as any;
  await app.act(async () => {
    form.dispatchEvent(new (globalThis as any).window.Event('submit', { bubbles: true, cancelable: true }));
  });
  // التحقق من كلمة المرور بقى async (PBKDF2). بدل مدة ثابتة (اللي كانت بتطلع
  // حمراء كاذبة تحت حمل متوازي)، بنستنى لحد ما سطر المصالحة يظهر فعلاً على
  // الشاشة، بسقف زمني واسع.
  let line: any = null;
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    await app.act(async () => { await new Promise(r => setTimeout(r, 25)); });
    line = doc.querySelector('[data-testid="profit-reconcile"]');
    if (line && (line.textContent || '').trim()) break;
  }
  return { app, line };
}


const CASE = process.argv[2] || '';
if (!CASE) {
  // كل حالة في عملية لوحدها: رسم الشاشة مرتين في نفس العملية بيعدّي الذاكرة المتاحة
  const { spawnSync } = await import('node:child_process');
  const me = fileURLToPath(import.meta.url);
  for (const mode of ['unknown', 'known']) {
    const r = spawnSync('tsx', [me, mode], { encoding: 'utf8', env: process.env });
    if (r.status !== 0) {
      console.log(r.stdout || '');
      console.error(r.stderr || '');
      process.exit(1);
    }
    const line = (r.stdout || '').trim().split('\n').pop();
    console.log(line);
  }
  console.log('PASS E88: شرح «غير معروفة» بيظهر مع التكلفة المجهولة وبس');
  process.exit(0);
}

if (CASE === 'unknown') {
  const unknown: any = JSON.parse(JSON.stringify(base));
  // فاتورة اتسجلت قبل التحديث: مفيش costAtSale أصلاً
  unknown.invoices = unknown.invoices.map((i: any) => ({ ...i, items: i.items.map((it: any) => { const c = { ...it }; delete c.costAtSale; return c; }) }));
  const { app, line } = await openProfits(unknown);
  assert.ok(line, 'بعد الفتح سطر المصالحة ظاهر (الفتح نجح فعلًا)');
  const doc = (globalThis as any).document;
  const note = doc.querySelector('[data-testid="profit-unknown-note"]');
  assert.ok(note, 'شرح «غير معروفة» ظاهر لما فيه بنود بتكلفة مجهولة');
  const text = (note.textContent || '');
  assert.ok(/قبل التحديث/.test(text), 'الشرح بيقول إن الفواتير من قبل التحديث: ' + text.slice(0, 80));
  assert.ok(/غير معروفة/.test(text), 'وبيوضح إن الربح غير معروف مش صفر');
  console.log('CASE unknown: الشرح ظاهر');
  process.exit(0);
}

if (CASE === 'known') {
  const { app, line } = await openProfits(base);
  assert.ok(line, 'بعد الفتح سطر المصالحة ظاهر — غياب الشرح مش بسبب القفل');
  const doc = (globalThis as any).document;
  const note = doc.querySelector('[data-testid="profit-unknown-note"]');
  assert.strictEqual(note, null, 'مفيش شرح لما كل التكاليف معروفة');
  console.log('CASE known: مفيش شرح');
  process.exit(0);
}
