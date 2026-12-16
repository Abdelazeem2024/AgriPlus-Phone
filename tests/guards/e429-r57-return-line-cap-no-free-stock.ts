/**
 * E429 (AGP-194 · H-2 · P-021): «مرتجع فوق سطر مستنفد يخلق مخزون مجاني بإجمالي صفر».
 *
 * فاتورة بسطرين لنفس الصنف (2×25 و2×20). الحارس بيرجّع السطر التاني **كامل**
 * وبعدين يحاول يرجّع منه كمية زيادة: لازم يترفض، ومجموع قيمة المرتجع مايكونش صفر
 * على كمية موجبة، والمخزون مايزيدش بأكتر من اللي رجع فعلاً.
 *
 * المقاس على r56: الرفض بيحصل برسالة «القيمة أكبر من المتاح للإرجاع» ⇒ البند
 * سليم على المسار ده (حماية انحدار) — الحارس بيقفل الباب على الرجوع.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const cust = { id: 'c1', name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now };
const prod = { id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة', purchasePrice: 10, salePrice: 25, minStock: 0, currentStock: 4, category: 'fertilizer', notes: '', createdAt: now, updatedAt: now };
const invoice = { id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-01', createdAt: now, updatedAt: now, status: 'active', discount: 0, subtotal: 90, total: 90, paid: 90, remaining: 0,
  items: [
    { id: 'l0', productId: 'p1', productName: 'يوريا', unit: 'شيكارة', quantity: 2, unitPrice: 25, total: 50 },
    { id: 'l1', productId: 'p1', productName: 'يوريا', unit: 'شيكارة', quantity: 2, unitPrice: 20, total: 40 }
  ] };

setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({ customers: [cust], products: [prod], invoices: [invoice] })) } });
const W = () => (globalThis as any);
const alerts: string[] = [];
W().window.alert = (m: string) => { alerts.push(String(m)); };
W().window.confirm = () => true;

const app = await renderApp();

// ── ١) السطر التاني كامل ──
let full: any;
await app.act(async () => {
  full = app.ctx().addReturn({ customerId: 'c1', invoiceId: 'inv1', date: '2026-12-05', refundAmount: 0,
    items: [{ productId: 'p1', productName: 'يوريا', unit: 'شيكارة', quantity: 2, unitPrice: 20, total: 40, lineIndex: 1 }] } as any);
  await new Promise(r => setTimeout(r, 40));
});
assert.strictEqual(full, true, 'مرتجع السطر التاني كامل بينجح: ' + (alerts.slice(-1)[0] || ''));
const stockAfterFull = ((savedData() || {}).products || []).find((p: any) => p.id === 'p1').currentStock;

// ── ٢) كمية زيادة من نفس السطر المستنفد: مرفوضة ──
let extra: any;
await app.act(async () => {
  extra = app.ctx().addReturn({ customerId: 'c1', invoiceId: 'inv1', date: '2026-12-06', refundAmount: 0,
    items: [{ productId: 'p1', productName: 'يوريا', unit: 'شيكارة', quantity: 1, unitPrice: 20, total: 20, lineIndex: 1 }] } as any);
  await new Promise(r => setTimeout(r, 40));
});
assert.strictEqual(extra, false, 'مرتجع فوق سطر مستنفد لازم يترفض — قبل كده كان بيخلق مخزون مجاني بإجمالي صفر');
const saved: any = savedData() || {};
const stockNow = (saved.products || []).find((p: any) => p.id === 'p1').currentStock;
assert.strictEqual(stockNow, stockAfterFull, 'والمخزون ما اتحركش بعد الرفض');
assert.strictEqual((saved.returns || []).length, 1, 'ومفيش مرتجع تاني اتسجّل');

// ── ٣) مفيش مرتجع بكمية موجبة وقيمته صفر ──
for (const r of saved.returns || []) {
  const qty = (r.items || []).reduce((s: number, i: any) => s + Number(i.quantity || 0), 0);
  assert.ok(!(qty > 0 && Number(r.total || 0) <= 0), 'مرتجع بكمية ' + qty + ' وقيمة صفر — ده مخزون مجاني: ' + JSON.stringify(r.total));
}

await app.unmount();
console.log('PASS e429: سطر مستنفد مايقبلش كمية زيادة، ومفيش مرتجع بقيمة صفر على كمية موجبة');
