/**
 * E948 (AGP-102 / P-050 / U-053): باب `updateInvoice` كان بينسخ `updates.paid`
 * فوق الفاتورة بلا `paidNow`، فيحقن «فلوس قديمة» وهمية تُقرأ بعدها كحقيقة في
 * `invoicePaidTotal` والكشف.
 *
 * قرار المشرف (١٥ ديسمبر): رفض `paid` جاي بدون `paidNow` — فحص إدخال، مش تغيير
 * تسعير. والتحكّم الإيجابي: فاتورة عادية بتتعدّل عادي.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-15T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 20, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active',
  openingBalance: 0, createdAt: now, updatedAt: now };
const invoice = { id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }],
  subtotal: 200, discount: 0, total: 200, paid: 0, remaining: 200, notes: '', createdAt: now, updatedAt: now };

async function boot() {
  const seed: any = makeData({ products: [{ ...prod }], customers: [{ ...cust }], invoices: [{ ...invoice }],
    inventoryLayers: [{ id: 'L1', productId: 'p1', quantity: 20, unitCost: 60, receiptId: 'r1', date: '2026-11-01' }] });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts };
}

// ── ١) حقن paid بدون paidNow ⇒ مرفوض والرقم ما بيتغيّرش ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => { ok = store.updateInvoice('inv1', { paid: 150 } as any); });
  const inv: any = (savedData().invoices || []).find((i: any) => i.id === 'inv1');
  assert.strictEqual(ok, false,
    `حقن مدفوع وهمي لازم يترفض — الرسائل: ${alerts.join(' | ').slice(0, 150)}`);
  assert.strictEqual(Number(inv.paid || 0), 0, `والمدفوع لسه ٠ — بقى ${inv.paid}`);
  assert.ok(alerts.some(a => /المدفوع على الفاتورة مايتعدّلش/.test(a)), 'وبرسالة بتشرح إن التحصيل هو الطريق');
  await app.unmount();
}

// ── تحكّم إيجابي: تعديل عادي (ملاحظات) بيمر ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => { ok = store.updateInvoice('inv1', { notes: 'ملاحظة' } as any); });
  const inv: any = (savedData().invoices || []).find((i: any) => i.id === 'inv1');
  assert.strictEqual(ok, true, `تعديل عادي لازم ينجح — الرسائل: ${alerts.join(' | ').slice(0, 150)}`);
  assert.strictEqual(String(inv.notes), 'ملاحظة', 'والملاحظة اتسجلت');
  assert.strictEqual(Number(inv.paid || 0), 0, 'والمدفوع زي ما هو');
  await app.unmount();
}

// ── تحكّم إيجابي ٢: تحصيل حقيقي (paidNow) بيعدي وبيزود المدفوع ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => { ok = store.updateInvoice('inv1', { notes: 'مع تحصيل' } as any, { paidNow: 50 }); });
  const d = savedData();
  const inv: any = (d.invoices || []).find((i: any) => i.id === 'inv1');
  assert.strictEqual(ok, true, `التحصيل مع التعديل لازم ينجح — ${alerts.join(' | ').slice(0, 150)}`);
  assert.ok((d.collections || []).length >= 1, 'واتسجل تحصيل حقيقي');
  assert.ok(Number(inv.paid || 0) >= 50 || Number(inv.remaining) <= 150,
    `والمدفوع/المتبقي اتحركوا — paid ${inv.paid} · remaining ${inv.remaining}`);
  await app.unmount();
}

console.log('PASS E948: مفيش حقن مدفوع من شاشة التعديل، والتحصيل الحقيقي والتعديل العادي بيمروا');
