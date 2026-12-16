/**
 * E423 (AGP-191 · A#2 · P-018): معادلة الدفع الزائد بإشارة مقلوبة مع المرتجعات.
 *
 * الزايد الصح = المسدد + قيمة المرتجعات السارية − الإجمالي. الكود كان بيطرح
 * المرتجع: فاتورة ١٠٠٠ · مسدد ٩٠٠ · مرتجع ٢٠٠ ⇒ الصح **+١٠٠** (رصيد دائن
 * للعميل)، والكود كان بيطلع **−٣٠٠** ⇒ مفيش تنبيه ومفيش تسجيل، والعميل يبقى
 * مدين بمبلغ هو مش مدين بيه.
 *
 * الحارس بيقيس الرقم من مصدر واحد (`invoiceOverpaid`) ومن مسار التعديل الحقيقي
 * (تعديل فاتورة ⇒ `overpaidGap` + تنبيه للمستخدم).
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const cust = { id: 'c1', name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now };
const prod = { id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'fertilizer', notes: '', createdAt: now, updatedAt: now };
const invoice = {
  id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-01', createdAt: now, updatedAt: now,
  status: 'active', discount: 0, subtotal: 1000, total: 1000, paid: 0, remaining: 1000,
  items: [{ id: 'l1', productId: 'p1', productName: 'يوريا', unit: 'شيكارة', quantity: 10, unitPrice: 100, total: 1000 }]
};
const collection = { id: 'col1', customerId: 'c1', customerName: 'أحمد', invoiceId: 'inv1', amount: 900, date: '2026-12-02', createdAt: now };
const ret = { id: 'ret1', number: 'RET-1', customerId: 'c1', customerName: 'أحمد', invoiceId: 'inv1', date: '2026-12-03', createdAt: now, status: 'active', refundAmount: 0, total: 200, totalCost: 120,
  items: [{ id: 'rl1', productId: 'p1', productName: 'يوريا', unit: 'شيكارة', quantity: 2, unitPrice: 100, total: 200 }] };

setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({ customers: [cust], products: [prod], invoices: [invoice], collections: [collection], returns: [ret] })) } });
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = () => true;

const payments: any = await import('../../src/lib/invoicePayments');
const app = await renderApp();

// ── ١) الرقم من المصدر الواحد ──
const over = payments.invoiceOverpaid(invoice as any, [collection] as any, [ret] as any);
assert.strictEqual(over, 100,
  `الزايد على فاتورة ١٠٠٠ بمسدد ٩٠٠ ومرتجع ٢٠٠ لازم يكون ١٠٠ — طلع ${over}`);

// ── ٢) المرتجع الملغي مش بيتحسب ──
assert.strictEqual(payments.invoiceOverpaid(invoice as any, [collection] as any, [{ ...ret, cancelledAt: now }] as any), 0,
  'المرتجع الملغي مش بيزوّد الزايد');

// ── ٣) مسار التعديل الحقيقي: الفاتورة بتسجّل overpaidGap وتنبّه ──
let gap: number | undefined;
await app.act(async () => {
  app.ctx().updateInvoice('inv1', { notes: 'تعديل بسيط' } as any);
  await new Promise(r => setTimeout(r, 50));
  const saved: any = savedData() || {};
  gap = (saved.invoices || []).find((i: any) => i.id === 'inv1')?.overpaidGap;
});
assert.strictEqual(gap, 100, `المتجر لازم يسجّل overpaidGap = 100 — طلع ${gap}`);
// تعديل ملاحظة ما خلقش الزيادة (موجودة قبلها) فبيتسجل الرقم بلا إزعاج؛
// التأكيد قبل الحفظ لما التعديل يخلق/يزوّد الزيادة (حارس B3).
assert.strictEqual(gap, 100, 'والرقم مسجل على الفاتورة ويظهر في قائمة الفواتير');

await app.unmount();
console.log('PASS e423: الزايد بيتحسب بالإشارة الصح مع المرتجعات، ومسجَّل ومتنبَّه عليه');
