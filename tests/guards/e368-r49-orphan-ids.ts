/**
 * E368 (r49 / X-01): معرّف شارد (فاتورة/مرتجع/دفعة بتشاور على عميل أو مندوب
 * مش موجود في القائمة) ممنوع يطلع رقم كأنه حقيقة.
 *
 * العيب المقاس على r48: عميل `c1` رصيده الافتتاحي ٠ · فاتورة ٣٠٠ بـcustomerId
 * شارد `cX` باسم العميل · مرتجع ٢٠٠ على `c1` ⇒ الكشف طلع **دائن ٢٠٠** (والصح
 * مديون ١٠٠) والفاتورة مش ظاهرة خالص ومديونية لوحة التحكم **صفر** وبلا تحذير.
 * السبب: الفلترة بالمعرّف بس، والاستيراد بياخد المعرّف كما هو.
 */
import assert from 'node:assert';
import { buildCustomerStatement, customerBalance } from '../../src/lib/statement';
import { repBalance } from '../../src/lib/repBalance';
// على البناء القديم الدالة مش موجودة — الحارس لازم يقيس الأرقام الأول مش يقع على الاستيراد
const storageMod: any = await import('../../src/db/storage');
const remapOrphanIds: (d: any) => { fixedCustomers: number; fixedReps: number } =
  storageMod.remapOrphanIds || (() => ({ fixedCustomers: 0, fixedReps: 0 }));
import { makeData } from './lib/harness';
const nowIso = '2026-12-14T00:00:00.000Z';
const cust = (id: string, name: string, balance = 0) => ({ id, name, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: balance, createdAt: nowIso, updatedAt: nowIso });
const prod = (id: string, name: string, purchase: number, sale: number, stock = 0) => ({ id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: purchase, salePrice: sale, minStock: 0, currentStock: stock, category: 'insecticide', notes: '', createdAt: nowIso, updatedAt: nowIso });

const now = '2026-12-14T00:00:00.000Z';
const inv = (id: string, customerId: string, customerName: string, total: number, date: string) => ({
  id, number: id, customerId, customerName, date,
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: total, total, costAtSale: 10 }],
  subtotal: total, discount: 0, total, paid: 0, remaining: total, notes: '', createdAt: date, updatedAt: date
});

// ── ١) العميل: فاتورة ٣٠٠ شارد + مرتجع ٢٠٠ ⇒ مديون ١٠٠ وموسوم ─────────
{
  const data: any = makeData({ customers: [cust('c1', 'عميل أ', 0)], products: [prod('p1', 'صنف', 10, 100, 50)] });
  data.invoices = [inv('INV-1', 'cX', 'عميل أ', 300, '2026-12-02')];
  data.returns = [{ id: 'r1', invoiceId: '', customerId: 'c1', customerName: 'عميل أ', date: '2026-12-03',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200, costAtSale: 10 }],
    total: 200, totalCost: 20, refundAmount: 0, notes: '', createdAt: '2026-12-03' }];

  const st: any = buildCustomerStatement(data.customers[0], data, 'summary');
  assert.strictEqual(customerBalance('c1', data), 100,
    `رصيد العميل لازم ١٠٠ (٣٠٠ فاتورة − ٢٠٠ مرتجع) — طلع ${customerBalance('c1', data)}`);
  const orphanRows = (st.rows || []).filter((r: any) => r.orphanId);
  assert.strictEqual(orphanRows.length, 1, `سطر واحد موسوم «معرّف غير موجود» — طلع ${orphanRows.length}`);
  assert.strictEqual(Number(orphanRows[0].debit), 300, 'والصف الشارد نفسه محسوب (٣٠٠)');
  const dashDebt = (data.customers || []).reduce((s: number, c: any) => s + Math.max(0, customerBalance(c.id, data)), 0);
  assert.strictEqual(dashDebt, 100, `مديونية لوحة التحكم ١٠٠ — طلع ${dashDebt}`);
}

// ── ٢) اسمين متطابقين ⇒ ممنوع التخمين ─────────────────────────────────
{
  const data: any = makeData({ customers: [cust('c1', 'عميل مكرر', 0), cust('c2', 'عميل مكرر', 0)], products: [prod('p1', 'صنف', 10, 100, 50)] });
  data.invoices = [inv('INV-2', 'cZ', 'عميل مكرر', 500, '2026-12-04')];
  assert.strictEqual(customerBalance('c1', data), 0, 'اسم بيطابق عميلين ⇒ مايتحسبش للأول');
  assert.strictEqual(customerBalance('c2', data), 0, 'ولا للتاني');
  const fixed = remapOrphanIds(JSON.parse(JSON.stringify(data)));
  assert.strictEqual(fixed.fixedCustomers, 0, `الاستيراد ما يخمّنش مع اسم مكرر — صلّح ${fixed.fixedCustomers}`);
}

// ── ٣) المندوب: استلام ١٠٠٠ ودفعة ٤٠٠ بمعرّف شارد واسم مطابق ──────────
{
  const data: any = makeData({
    customers: [], products: [prod('p1', 'صنف', 10, 100, 50)],
    representatives: [{ id: 'r1', name: 'مندوب أ', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }]
  });
  data.stockReceipts = [{ id: 's1', representativeId: 'r1', representativeName: 'مندوب أ', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 100 }], totalValue: 1000, paidAmount: 400, createdAt: '2026-12-01' }];
  data.payments = [{ id: 'p1', representativeId: 'rX', representativeName: 'مندوب أ', amount: 400, date: '2026-12-02', createdAt: '2026-12-02' }];
  const bal = repBalance(data, 'r1');
  assert.strictEqual(Math.round(bal.balance), 600,
    `رصيد المندوب لازم ٦٠٠ (١٠٠٠ − ٤٠٠ اللي دفعها) — طلع ${Math.round(bal.balance)}`);
}

// ── ٤) الاستيراد: بيانات سليمة ما تتغيّرش · شارد باسم فريد يتصلّح ──────
{
  const healthy: any = makeData({ customers: [cust('c1', 'عميل أ', 0)], products: [prod('p1', 'صنف', 10, 100, 5)] });
  healthy.invoices = [inv('INV-3', 'c1', 'عميل أ', 300, '2026-12-05')];
  const fixedHealthy = remapOrphanIds(JSON.parse(JSON.stringify(healthy)));
  assert.deepStrictEqual(fixedHealthy, { fixedCustomers: 0, fixedReps: 0 },
    `البيانات السليمة ما اتلمستش — ${JSON.stringify(fixedHealthy)}`);

  const orphan: any = makeData({ customers: [cust('c1', 'عميل أ', 0)], products: [prod('p1', 'صنف', 10, 100, 5)] });
  orphan.invoices = [inv('INV-4', 'cX', 'عميل أ', 300, '2026-12-06')];
  const fixedOrphan = remapOrphanIds(orphan);
  assert.strictEqual(fixedOrphan.fixedCustomers, 1, `الشارد باسم فريد اتصلّح — ${JSON.stringify(fixedOrphan)}`);
  assert.strictEqual(orphan.invoices[0].customerId, 'c1', 'والمعرّف بقى معرّف العميل الصح');
}

console.log('PASS E368: معرّف شارد ⇒ يتحسب وموسوم (مش صفر ولا إشارة معكوسة) · اسم مكرر ⇒ ممنوع التخمين · المندوب نفس القاعدة · والاستيراد ما بيكسرش السليم');
