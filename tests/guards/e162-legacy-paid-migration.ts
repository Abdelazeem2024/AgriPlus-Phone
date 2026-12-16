/**
 * E162: فاتورة قديمة (`paid` بلا تحصيلات) — الأساس القديم بيترحّل مرة واحدة.
 *
 * العيب اللي اتقاس (مراجعة مستقلة على 05d5be36): فاتورة إجمالي ٣٠٠ و`paid=100`
 * بلا تحصيلات مرتبطة:
 *   · تعديل +٥٠ ⇒ ١٥٠/١٥٠ صح.
 *   · إعادة فتحها ⇒ بتعرض المتبقي **٢٥٠** (المجموع بقى ٥٠ بس، فنسي الـ١٠٠).
 *   · تعديل +٥٠ تاني ⇒ ١٠٠/٢٠٠ بدل ٢٠٠/١٠٠.
 * بعد الإصلاح: أول تحصيل جديد بيرحّل الأساس القديم كتحصيل واحد (نصّه «ترحيل»)،
 * فالمجموع بيبقى ١٠٠ + ٥٠ + ٥٠ = ٢٠٠ والمتبقي ١٠٠ — من غير عدّ مزدوج.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const W = () => (globalThis as any);
const customer = { id: 'c1', name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: '2026-12-13', updatedAt: '2026-12-13' } as any;
const legacyInvoice = {
  id: 'inv1', number: 'INV-OLD-0001', customerId: 'c1', customerName: 'أحمد',
  representativeId: '', representativeName: '',
  items: [{ productId: 'p1', productName: 'سماد', quantity: 10, unitPrice: 30, total: 300, costAtSale: 20 }],
  subtotal: 300, discount: 0, total: 300, paid: 100, remaining: 200,
  date: '2026-12-13', paymentMethod: 'cash', notes: '', createdAt: '2026-12-13', updatedAt: '2026-12-13'
} as any;

function seed() {
  setupDom({});
  W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({ customers: [customer], invoices: [legacyInvoice], collections: [] })));
  W().window.confirm = () => true;
  const alerts: string[] = [];
  W().window.alert = (m: string) => alerts.push(String(m));
  return alerts;
}

const ip: any = await import('../../src/lib/invoicePayments');
const state = () => {
  const saved: any = savedData() || {};
  const inv = (saved.invoices || []).find((i: any) => i.id === 'inv1');
  const cols = (saved.collections || []).filter((c: any) => c.invoiceId === 'inv1');
  return { inv, cols, paid: ip.invoicePaidTotal(inv, saved.collections), remaining: ip.invoiceRemaining(inv, saved.collections) };
};

// ── ٢) في عملية فرعية: ذاكرة تحميل التطبيق بتعيش طول العملية، فبذرة تانية
// في نفس العملية ما بتمثّلش تشغيلًا جديدًا (كانت بتقرا حالة السيناريو الأول).
if (process.argv[2] === '--reject-only') {
  const alerts2 = seed();
  const app2 = await renderApp();
  const ctx2: any = app2.ctx();
  // حسم التنازع (عيب ٤): من متجر فعلي في عملية نظيفة — 250 فوق متبقٍّ 200
  // لازم يترفض صراحةً (false + تنبيه) بلا أي تغيير، مش يتقصّ لـ200 بصمت.
  let ok2: any;
  await app2.act(async () => { ok2 = ctx2.updateInvoice('inv1', { notes: 'دفعة أكبر' }, { paidNow: 250 }); await new Promise(r => setTimeout(r, 40)); });
  assert.strictEqual(ok2, false, 'updateInvoice رجّع رفضًا صريحًا (false)، طلع ' + ok2);
  const s3 = state();
  assert.strictEqual(s3.inv.notes, '', 'الفاتورة ما اتغيّرتش أصلًا (الملاحظة فضلت فاضية)، طلعت «' + s3.inv.notes + '»');
  assert.strictEqual(s3.paid, 100, 'المدفوع فضل ١٠٠ (المتاح ٢٠٠)، طلع ' + s3.paid);
  // الترحيل عند التحميل عمل صف الأساس القديم ١٠٠ بس — مفيش تحصيل ٢٥٠ اتحفظ
  assert.strictEqual(s3.cols.reduce((sum: number, c: any) => sum + Number(c.amount), 0), 100,
    'مجموع التحصيلات فضل ١٠٠ بعد الرفض: ' + JSON.stringify(s3.cols.map((c: any) => c.amount)));
  assert.ok(alerts2.some(a => /أكبر من المتبقي/.test(a)), 'المستخدم اتبلّغ بالرفض: ' + JSON.stringify(alerts2.slice(0, 2)));
  await app2.unmount();
  console.log('CHILD-OK');
  process.exit(0);
}

// ── ١) تعديلين متتابعين من الشاشة (كل واحد بيفتح الفاتورة من جديد) ──────
const alerts = seed();
let app = await renderApp();
let ctx: any = app.ctx();

await app.act(async () => { ctx.updateInvoice('inv1', { notes: 'أول تعديل' }, { paidNow: 50 }); await new Promise(r => setTimeout(r, 40)); });
let s1 = state();
assert.strictEqual(s1.paid, 150, 'بعد +٥٠: المدفوع ١٥٠، طلع ' + s1.paid);
assert.strictEqual(s1.remaining, 150, 'بعد +٥٠: المتبقي ١٥٠، طلع ' + s1.remaining);
await app.unmount();

// «فتح الفاتورة من جديد» = إعادة تشغيل التطبيق على نفس البيانات المحفوظة
app = await renderApp();
ctx = app.ctx();
const reopened = state();
assert.strictEqual(reopened.remaining, 150, 'بعد إعادة الفتح: المتبقي ١٥٠ (كان ٢٥٠)، طلع ' + reopened.remaining);

await app.act(async () => { ctx.updateInvoice('inv1', { notes: 'تاني تعديل' }, { paidNow: 50 }); await new Promise(r => setTimeout(r, 40)); });
const s2 = state();
assert.strictEqual(s2.paid, 200, 'بعد +٥٠ تاني: المدفوع ٢٠٠، طلع ' + s2.paid);
assert.strictEqual(s2.remaining, 100, 'بعد +٥٠ تاني: المتبقي ١٠٠، طلع ' + s2.remaining);
assert.strictEqual(s2.cols.length, 3, 'تحصيلات: ترحيل ١٠٠ + ٥٠ + ٥٠ = ٣، طلع ' + s2.cols.length);
assert.strictEqual(s2.cols.reduce((sum: number, c: any) => sum + Number(c.amount), 0), 200,
  'مجموع التحصيلات ٢٠٠ — متسق مع كشف الحساب');
await app.unmount();

// ── ٢) فاتورة قديمة + ٢٥٠ في التعديل الأول ⇒ مرفوض (عملية فرعية نظيفة) ──
{
  const self = fileURLToPath(import.meta.url);
  // tsx من node_modules المحلي صراحةً — الاعتماد على PATH كان بيخلي
  // التشغيل المباشر يفشل بـstatus=null بلا مخرج (شكل «عيب» وهو بيئة).
  const rootDir = path.resolve(path.dirname(self), '../..');
  const localTsx = path.join(rootDir, 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx');
  const child = spawnSync(fs.existsSync(localTsx) ? localTsx : 'tsx', [self, '--reject-only'], {
    encoding: 'utf8', cwd: path.resolve(path.dirname(self), '../..'),
    env: { ...process.env, TSX_TSCONFIG_PATH: path.resolve(path.dirname(self), '../../tsconfig.app.json') },
    timeout: 90000
  });
  assert.strictEqual(child.status, 0,
    'سيناريو الرفض في العملية الفرعية: ' + (child.stderr || '') + (child.stdout || ''));
}

console.log('PASS E162: قديمة ٣٠٠/paid=100 ⇒ +٥٠ = ١٥٠/١٥٠ · إعادة فتح = ١٥٠ متبقي · +٥٠ تاني = ٢٠٠/١٠٠ بثلاث تحصيلات مجموعها ٢٠٠ · +٢٥٠ مرفوض بلا تحصيل');
