/**
 * E156: «مسدد الآن» على فاتورة حقيقية (فيها تحصيل مرتبط) — مفيش دفع أكتر من المتبقي.
 *
 * العيب اللي اتقاس (مراجعة مستقلة ١٣ ديسمبر): الفاتورة اللي بتتعمل من شاشة البيع
 * بتسجّل الدفعة في **جدول التحصيلات** مش في حقل `invoice.paid`. الشاشة والمتجر
 * كانوا بيقروا الحقل، ففاتورة ٣٠٠ عليها تحصيل ١٠٠ كانت بتظهر «متبقي ٣٠٠» وتقبل
 * ٢٥٠ كمان ⇒ المسدَّد ٣٥٠ على فاتورة ٣٠٠.
 *
 * السيناريو هنا بالظبط: فاتورة ٣٠٠ مدفوعة ١٠٠ (تحصيل مرتبط من `addInvoice`) ⇒
 *   · إدخال ٢٥٠ ⇒ **مرفوض** (المتاح ٢٠٠) ومفيش تحصيل جديد ومفيش تغيير في الفاتورة
 *   · إدخال ٥٠ ⇒ تحصيل جديد، والمسدَّد ١٥٠ والمتبقي ١٥٠
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const customer = { id: 'c1', name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: '2026-12-13', updatedAt: '2026-12-13' } as any;
const product = { id: 'p1', name: 'سماد', currentStock: 100, purchasePrice: 20, salePrice: 30, unit: 'شيكارة', minStock: 0, category: '', barcode: '', createdAt: '2026-12-13' } as any;
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({ customers: [customer], products: [product] })));
W().window.confirm = () => true;
const alerts: string[] = [];
W().window.alert = (m: string) => alerts.push(String(m));

const app = await renderApp();
const ctx: any = app.ctx();

// ── فاتورة حقيقية بدفعة ١٠٠ (زي شاشة البيع: التحصيل بيتسجّل في جدول التحصيلات) ──
await app.act(async () => {
  ctx.addInvoice({
    customerId: 'c1', customerName: 'أحمد', representativeId: '', representativeName: '',
    items: [{ productId: 'p1', productName: 'سماد', quantity: 10, unitPrice: 30, total: 300 }],
    subtotal: 300, discount: 0, total: 300, paid: 100, remaining: 200,
    date: '2026-12-13', paymentMethod: 'cash', notes: ''
  } as any, 100);
  await new Promise(r => setTimeout(r, 50));
});
let saved: any = savedData() || {};
const inv0 = (saved.invoices || [])[0];
const linked0 = (saved.collections || []).filter((c: any) => c.invoiceId === inv0.id);
assert.strictEqual(linked0.length, 1, 'الفاتورة عندها تحصيل مرتبط واحد (شكل الحفظ الحقيقي)، العدد: ' + linked0.length);
assert.strictEqual(linked0[0].amount, 100, 'التحصيل ١٠٠');

const ip: any = await import('../../src/lib/invoicePayments');
assert.strictEqual(ip.invoicePaidTotal(inv0, saved.collections), 100, 'المسدَّد الحقيقي ١٠٠');
assert.strictEqual(ip.invoiceRemaining(inv0, saved.collections), 200, 'المتبقي الحقيقي ٢٠٠');

// ── ١) إدخال ٢٥٠ (أكبر من المتبقي ٢٠٠) ⇒ مرفوض ──────────────────────────
alerts.length = 0;
await app.act(async () => {
  ctx.updateInvoice(inv0.id, { notes: 'محاولة دفع زيادة' }, { paidNow: 250 });
  await new Promise(r => setTimeout(r, 50));
});
saved = savedData() || {};
let linked = (saved.collections || []).filter((c: any) => c.invoiceId === inv0.id);
assert.strictEqual(linked.length, 1, 'مفيش تحصيل جديد اتحفظ، العدد: ' + linked.length);
assert.strictEqual(linked.reduce((s: number, c: any) => s + Number(c.amount), 0), 100, 'إجمالي التحصيل فضل ١٠٠');
assert.ok(alerts.some(a => /أكبر من المتبقي/.test(a)), 'المستخدم اتبلّغ إن المبلغ أكبر من المتبقي: ' + JSON.stringify(alerts.slice(0, 2)));
const invAfter = (saved.invoices || []).find((i: any) => i.id === inv0.id);
assert.strictEqual(invAfter.notes, '', 'الفاتورة ما اتغيّرتش خالص في المحاولة المرفوضة');

// ── ٢) إدخال ٥٠ ⇒ المسدَّد ١٥٠ والمتبقي ١٥٠ ────────────────────────────
await app.act(async () => {
  ctx.updateInvoice(inv0.id, { notes: 'دفعة صحيحة' }, { paidNow: 50 });
  await new Promise(r => setTimeout(r, 50));
});
saved = savedData() || {};
linked = (saved.collections || []).filter((c: any) => c.invoiceId === inv0.id);
assert.strictEqual(linked.length, 2, 'تحصيلين مرتبطين، العدد: ' + linked.length);
const inv2 = (saved.invoices || []).find((i: any) => i.id === inv0.id);
assert.strictEqual(ip.invoicePaidTotal(inv2, saved.collections), 150, 'المسدَّد الحقيقي ١٥٠');
assert.strictEqual(ip.invoiceRemaining(inv2, saved.collections), 150, 'المتبقي الحقيقي ١٥٠');
// قرار المشرف (١٥ ديسمبر، AGP-102): `paid` مش مرآة — بيفضل ٠، والحقيقة في
// التحصيلات + `remaining`. (القاعدة القديمة: paid = ١٥٠.)
assert.strictEqual(Number(inv2.paid || 0), 0, 'حقل paid بيفضل ٠ (مش مرآة)، طلع ' + inv2.paid);
assert.strictEqual(Number(inv2.remaining), 150, 'والمتبقي ١٥٠ هو اللي بيتحرك، طلع ' + inv2.remaining);
assert.strictEqual(Number(inv2.remaining), 150, 'حقل remaining متزامن (١٥٠)');

// ── ٣) الشاشة بتقرا المصدر الواحد ──────────────────────────────────────
const fs = await import('node:fs');
const screen = fs.readFileSync('src/pages/EditInvoice.tsx', 'utf8');
assert.ok(/invoicePaidTotal\(invoice, data\.collections\)/.test(screen),
  'شاشة التعديل بتحسب المسدَّد من التحصيلات المرتبطة مش من الحقل');

await app.unmount();
console.log('PASS E156: فاتورة ٣٠٠ + تحصيل ١٠٠ ⇒ دفع ٢٥٠ مرفوض (مفيش تحصيل جديد والفاتورة ما اتغيّرتش) · دفع ٥٠ ⇒ مدفوع ١٥٠/متبقي ١٥٠');
