/**
 * E153: «مسدد الآن» في تعديل الفاتورة — تحصيل في نفس حفظة التعديل، والرصيد الدائن.
 *
 * تكافؤ مع نسخة الكمبيوتر (باتش ١٤): الخانة موجودة هناك، والمالك طلب نفس التعديلات.
 * المطلوب: التحصيل يتحفظ مع التعديل في حفظة واحدة (مش نداءين)، والرصيد الدائن يظهر
 * لما فيه زيادة فعلية بس.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const customer = { id: 'c1', name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: '2026-12-13', updatedAt: '2026-12-13' } as any;
const invoice = {
  id: 'inv1', number: 'INV-20261213-0001', customerId: 'c1', customerName: 'أحمد',
  representativeId: '', representativeName: '',
  items: [{ productId: 'p1', productName: 'سماد', quantity: 10, unitPrice: 30, total: 300, costAtSale: 20 }],
  subtotal: 300, discount: 0, total: 300, paid: 100, remaining: 200,
  date: '2026-12-13', paymentMethod: 'cash', notes: '', createdAt: '2026-12-13', updatedAt: '2026-12-13'
} as any;
// تحصيل مرتبط فعلي (شكل الحفظ الحقيقي) بدل حقل paid لوحده — عشان الحارس يقيس
// المسار اللي بيشتغل في الواقع، مش افتراض مش موجود.
const seedCollection = { id: 'col1', invoiceId: 'inv1', customerId: 'c1', customerName: 'أحمد', amount: 100, date: '2026-12-13', method: 'cash', notes: 'دفعة مع الفاتورة', createdAt: '2026-12-13' } as any;
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({ customers: [customer], invoices: [invoice], collections: [seedCollection] })));
W().window.confirm = () => true;
W().window.alert = () => {};

const app = await renderApp();
const ctx: any = app.ctx();

// ── ١) تحصيل ٥٠ مع تعديل الفاتورة ⇒ حفظة واحدة: تحصيل + مدفوع محدَّث ─────
await app.act(async () => {
  ctx.updateInvoice('inv1', { notes: 'تعديل بسيط' }, { paidNow: 50 });
  await new Promise(r => setTimeout(r, 50));
});
let saved: any = savedData() || {};
let inv = (saved.invoices || []).find((i: any) => i.id === 'inv1');
const cols = (saved.collections || []).filter((c: any) => c.invoiceId === 'inv1');
assert.strictEqual(cols.length, 2, 'تحصيلان مرتبطان بالفاتورة (الأصلي ١٠٠ + الجديد ٥٠)، العدد: ' + cols.length);
assert.strictEqual(cols[1].amount, 50, 'المبلغ الجديد ٥٠، طلع ' + cols[1].amount);
// قرار المشرف (١٥ ديسمبر، AGP-102): الحقل `paid` بقى ٠ دايمًا (مش مرآة)،
// والحقيقة في صفوف التحصيلات + `remaining`. القاعدة القديمة كانت «paid = ١٥٠».
assert.strictEqual(Number(inv.paid || 0), 0, 'الحقل paid مش مرآة — بيفضل ٠، طلع ' + inv.paid);
assert.strictEqual(Number(inv.remaining), 150, 'والمتبقي ٣٠٠−١٥٠ = ١٥٠، طلع ' + inv.remaining);
assert.strictEqual(inv.remaining, 150, 'المتبقي ١٥٠، طلع ' + inv.remaining);
assert.strictEqual(inv.notes, 'تعديل بسيط', 'التعديل نفسه اتحفظ في نفس الحفظة');

// ── ٢) تحصيل أكبر من المتبقي ⇒ مرفوض (مش مقصوص بصمت) ───────────────────
let rejected: any;
await app.act(async () => {
  rejected = ctx.updateInvoice('inv1', { notes: 'دفعة أكبر' }, { paidNow: 500 });
  await new Promise(r => setTimeout(r, 50));
});
assert.strictEqual(rejected, false, 'طلب ٥٠٠ على متبقي ١٥٠ لازم يترفض (مش مقصوص بصمت)');
saved = savedData() || {};
inv = (saved.invoices || []).find((i: any) => i.id === 'inv1');
const colsAfter = (saved.collections || []).filter((c: any) => c.invoiceId === 'inv1');
assert.strictEqual(colsAfter.length, 2, 'مفيش تحصيل جديد اتحفظ بعد الرفض، العدد: ' + colsAfter.length);
assert.strictEqual(Number(inv.paid || 0), 0, 'والحقل paid فضل ٠، طلع ' + inv.paid);
assert.strictEqual(Number(inv.remaining), 150, 'والمتبقي فضل ١٥٠ بعد الدفعة المرفوضة، طلع ' + inv.remaining);
assert.strictEqual(inv.remaining, 150, 'المتبقي فضل ١٥٠، طلع ' + inv.remaining);

// ── ٣) الشاشة فيها الخانة والرصيد الدائن ────────────────────────────────
const fs = await import('node:fs');
const src = fs.readFileSync('src/pages/EditInvoice.tsx', 'utf8');
assert.ok(/مسدد الآن/.test(src), 'خانة «مسدد الآن» موجودة في الشاشة');
assert.ok(/paidNow: paid/.test(src), 'الشاشة بتمرّر المبلغ في نفس نداء التعديل');
assert.ok(/رصيد دائن للعميل/.test(src), 'سطر الرصيد الدائن موجود');
assert.ok(/creditBalance > 0/.test(src), 'الرصيد الدائن بيظهر لما فيه زيادة فعلية بس');

await app.unmount();
console.log('PASS E153: مسدد ٥٠ مع تعديل ⇒ تحصيلان (١٠٠+٥٠) ومدفوع ١٥٠/متبقي ١٥٠ · طلب ٥٠٠ ⇒ مرفوض والفاتورة ما اتغيّرتش · والخانة والرصيد الدائن في الشاشة');
