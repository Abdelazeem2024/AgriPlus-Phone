/**
 * E393 (r52 / AGP-101ج): سقف المسترد التراكمي.
 * المقاس على r51: فاتورة ٢٠٠ محصَّل منها ١٠٠ ⇒ مرتجعين ١٠٠+١٠٠ بمسترد ١٠٠ لكل
 * واحد اتقبلوا ⇒ ٢٠٠ كاش خارج مقابل ١٠٠ محصَّل.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200, paid: 100, remaining: 100, notes: '', createdAt: now, updatedAt: now }],
  // U-053: الحقل paid=100 مع تحصيل ١٠٠ بلا توثيق مرآة = دفعتان مستقلتان
  // (٢٠٠ مدفوع فعلًا). عشان السقف يتقاس على محصَّل ١٠٠، التحصيل موثّق مرآة.
  collections: [{ id: 'col1', customerId: 'c1', customerName: 'عميل', invoiceId: 'inv1', amount: 100, date: '2026-12-02', createdAt: now, source: 'paidNow', notes: 'مسدد الآن — مع الفاتورة' }]
})) } });
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();
let retSeq = 0;
const ret = async (quantity: number, refundAmount: number) => {
  alerts.length = 0;
  let ok: any = 'not-called';
  await app.act(async () => {
    ok = ctx.addReturn({ invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-05',
      items: [{ productId: 'p1', productName: 'صنف', quantity, unitPrice: 100, total: 100 * quantity, lineIndex: 0 }],
      subtotal: 100 * quantity, total: 100 * quantity, refundAmount, notes: '' } as any,
      { requestId: 'e393-ret-' + (++retSeq) });
    await new Promise(r => setTimeout(r, 30));
  });
  return { ok, alerts: [...alerts] };
};

// المحصَّل ١٠٠ — أول مرتجع بمسترد ١٠٠ بيمشي
let r = await ret(1, 100);
assert.strictEqual(r.ok, true, `أول مرتجع بمسترد ١٠٠ على محصَّل ١٠٠ لازم ينجح — طلع ${JSON.stringify(r.ok)} / ${r.alerts.join(' | ')}`);
// تاني مرتجع بمسترد ١٠٠ مالوش كاش متاح
r = await ret(1, 100);
assert.strictEqual(r.ok, false, `تاني مرتجع بمسترد ١٠٠ مرفوض (مفيش كاش متاح) — طلع ${JSON.stringify(r.ok)}`);
assert.ok(r.alerts.some(a => /المتاح|المحصَّل/.test(a)), 'والرسالة بتقول المتاح: ' + r.alerts.join(' | '));
assert.strictEqual((savedData()?.returns || []).length, 1, 'ومفيش مرتجع تاني اتحفظ');
// نفس المرتجع بمسترد صفر بيمشي — الزيادة تتسجّل رصيد للعميل
r = await ret(1, 0);
assert.strictEqual(r.ok, true, `مرتجع بمسترد صفر لازم ينجح — طلع ${JSON.stringify(r.ok)} / ${r.alerts.join(' | ')}`);
const totalRefund = (savedData()?.returns || []).reduce((s: number, x: any) => s + (Number(x.refundAmount) || 0), 0);
assert.strictEqual(totalRefund, 100, `إجمالي الكاش الخارج ١٠٠ = المحصَّل — طلع ${totalRefund}`);
console.log('PASS e393: الكاش المسترد مايتعدّاش المحصَّل فعلاً على الفاتورة');
