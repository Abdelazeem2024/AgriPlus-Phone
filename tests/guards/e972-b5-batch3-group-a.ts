/**
 * E972 (دفعة 3 — مجموعة A / B5): U-031 U-033 U-034 U-036 U-055 U-056
 * U-058 U-072 U-101(وجه الموقوف).
 * إعادة إنتاج الوجوه الباقية بعد الدفعة الثانية على المتجر الحقيقي:
 * إعادة تسمية اليتيم بالاسم (عميل/مندوب أول مدة/صنف)، نقل تاريخ فاتورة
 * بلا تغيير بنود، مساعد يجمع اليتيم، موقوف في كل باب، تواريخ خام،
 * «مسدد الآن» بخانات زائدة وفرق قرش في السطر، رقم فاتورة لا يُحقن
 * وعدّاده يُكتب، ومكافأة/خصم مندوب ككيان مالي غير نقدي.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');
const { repBalance } = await import('../../src/lib/repBalance');
const { understandAndExecute } = await import('../../src/lib/aiEngine');

const now = '2026-12-01T00:00:00.000Z';
const cust = (id: string, name: string, extra: any = {}) => ({ id, name, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now, ...extra });
const rep = (id: string, name: string, extra: any = {}) => ({ id, name, phone: '', company: '', region: '', notes: '', active: true, createdAt: now, updatedAt: now, ...extra });
const prod = (id: string, name: string, extra: any = {}) => ({ id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'pesticide', notes: '', active: true, createdAt: now, updatedAt: now, ...extra });
const inv = (id: string, customerId: string, customerName: string, date: string, total = 100, extra: any = {}) => ({
  id, number: 'INV-' + id, customerId, customerName, date, discount: 0, subtotal: total, total, paid: 0, remaining: total, notes: '',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: total, total, costAtSale: 60, knownQty: 1, knownCostTotal: 60 }],
  createdAt: now, updatedAt: now, ...extra
});

async function boot(seed: any) {
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = []; const confirms: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return !/في المستقبل/.test(String(m)); };
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts, confirms };
}

// ── ١) U-031/U-072: إعادة التسمية تلحق اليتيم بالاسم في كل المستندات ──
{
  const openingDoc: any = {
    id: 'op1', number: 'OPN-1', date: '2026-11-01', status: 'approved', entryMode: 'manual', notes: '', createdAt: now,
    lines: [{ id: 'ol1', productId: 'ghost-p', productName: 'صنف', unit: 'عبوة', quantity: 5, unitCost: 60, costKnown: true, supplierCompany: '', representativeId: '', representativeName: 'مندوب', batchNumber: '', expiryDate: '', notes: '', sourceGroup: '' }],
    adjustments: [{ id: 'adj1', kind: 'extra_lot', date: '2026-11-02', createdAt: now, createdBy: '', notes: '', beforeValue: 0, afterValue: 0, beforeUnknownLines: 0, afterUnknownLines: 0, stocktake: [],
      lines: [{ id: 'ol2', productId: 'p1', productName: 'صنف', unit: 'عبوة', quantity: 1, unitCost: 60, costKnown: true, supplierCompany: '', representativeId: 'ghost-r', representativeName: 'مندوب', batchNumber: '', expiryDate: '', notes: '', sourceGroup: '' }] }]
  };
  const seed = makeData({
    customers: [cust('c1', 'أحمد')], representatives: [rep('r1', 'مندوب')], products: [prod('p1', 'صنف')],
    invoices: [inv('i-orphan', 'ghost-c', 'أحمد', '2026-11-05')],
    collections: [{ id: 'col-orphan', customerId: 'ghost-c', customerName: 'أحمد', amount: 10, date: '2026-11-06', notes: '', createdAt: now }],
    returns: [{ id: 'ret-orphan', invoiceId: 'i-orphan', customerId: 'ghost-c', customerName: 'أحمد', items: [], total: 0, totalCost: 0, refundAmount: 0, date: '2026-11-07', notes: '', createdAt: now }],
    openingStockDocs: [openingDoc]
  });
  const { app, store } = await boot(seed);
  await app.act(async () => { store.updateCustomer('c1', { name: ' أحمد جديد ' }); });
  await app.act(async () => { store.updateRepresentative('r1', { name: 'مندوب جديد' }); });
  await app.act(async () => { store.updateProduct('p1', { name: 'صنف جديد' }); });
  const d = savedData();
  assert.strictEqual(d.customers[0].name, 'أحمد جديد', 'اسم العميل اتخزن مقصوصًا');
  assert.strictEqual(d.invoices[0].customerName, 'أحمد جديد', 'فاتورة يتيمة بالاسم لحقت إعادة التسمية');
  assert.strictEqual(d.collections[0].customerName, 'أحمد جديد', 'تحصيل يتيم بالاسم لحق');
  assert.strictEqual(d.returns[0].customerName, 'أحمد جديد', 'مرتجع يتيم بالاسم لحق');
  assert.strictEqual(d.openingStockDocs[0].lines[0].representativeName, 'مندوب جديد', 'سطر أول مدة باسم مندوب فقط (بلا معرّف) لحق');
  assert.strictEqual(d.openingStockDocs[0].adjustments[0].lines[0].representativeName, 'مندوب جديد', 'سطر تسوية أول مدة يتيم لحق');
  assert.strictEqual(d.openingStockDocs[0].lines[0].productName, 'صنف جديد', 'سطر أول مدة يتيم الصنف بالاسم لحق');
  assert.strictEqual(d.invoices[0].items[0].productName, 'صنف جديد', 'بند فاتورة الصنف لحق');
  await app.unmount();
}

// ── ٢) U-034: المساعد يجمع اليتيم بالاسم ويعرض الاسم الحالي وصافي المشتريات ──
{
  const data: any = makeData({
    customers: [cust('c1', 'أحمد جديد')], products: [prod('p1', 'صنف')],
    invoices: [inv('i1', 'c1', 'أحمد جديد', '2026-11-05', 100), inv('i2', 'ghost-c', 'أحمد جديد', '2026-11-06', 50)],
    returns: [{ id: 'r1', invoiceId: 'i2', customerId: 'ghost-c', customerName: 'أحمد جديد', items: [], total: 20, totalCost: 0, refundAmount: 0, date: '2026-11-07', notes: '', createdAt: now }]
  });
  const top: any = understandAndExecute('أكثر العملاء شراءً', data);
  assert.strictEqual(top.table.rows.length, 1, `أكثر العملاء: صف واحد مجمّع لا صفين — ${JSON.stringify(top.table.rows)}`);
  assert.ok(JSON.stringify(top.table.rows).includes('١٣٠'), `والصافي ١٥٠−٢٠=١٣٠ ظاهر — ${JSON.stringify(top.table.rows)}`);
  const sales: any = understandAndExecute('المبيعات كل الفترات', data);
  assert.ok(sales.table.rows.every((r: any[]) => String(r[1]).includes('أحمد جديد')), 'صفوف فواتير المساعد بالاسم الحالي');
}

// ── ٣) U-036/U-101 موقوف + U-055 تواريخ + U-056 خانات + U-058 رقم ──
{
  const seed = makeData({
    customers: [cust('c1', 'نشط'), cust('c2', 'موقوف', { status: 'inactive', active: false })],
    representatives: [rep('r1', 'مندوب نشط'), rep('r2', 'مندوب موقوف', { active: false })],
    products: [prod('p1', 'صنف'), prod('p2', 'صنف موقوف', { active: false })],
    invoices: [inv('i1', 'c1', 'نشط', '2026-11-10', 100)],
    stockReceipts: [{ id: 'rc1', representativeId: 'r1', representativeName: 'مندوب نشط', date: '2026-11-01', items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }], totalValue: 600, paidAmount: 100, notes: '', createdAt: now }],
    payments: [{ id: 'pay-legacy', representativeId: 'r1', representativeName: 'مندوب نشط', amount: 100, date: '2026-11-01', notes: 'سداد مع فاتورة استلام rc1', createdAt: now }],
    inventoryLayers: [{ id: 'L1', productId: 'p1', quantity: 50, unitCost: 60, receiptId: 'rc1', date: '2026-11-01' }]
  });
  const { app, store, alerts, confirms } = await boot(seed);
  let ok: any;
  await app.act(async () => { ok = store.addCollection({ customerId: 'c2', customerName: 'موقوف', amount: 10, date: '2026-11-11', notes: '' }); });
  assert.strictEqual(ok, false, 'تحصيل لعميل موقوف مرفوض في المتجر');
  await app.act(async () => { ok = store.addReturn({ invoiceId: '', customerId: 'c2', customerName: 'موقوف', items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }], total: 100, refundAmount: 0, date: '2026-11-11', notes: '' }); });
  assert.strictEqual(ok, false, 'مرتجع لعميل موقوف مرفوض في المتجر');
  await app.act(async () => { ok = store.addStockReceipt({ representativeId: 'r2', representativeName: 'مندوب موقوف', date: '2026-11-11', items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitCost: 60 }], paidAmount: 0, notes: '' }); });
  assert.strictEqual(ok, false, 'استلام من مندوب موقوف مرفوض');
  await app.act(async () => { ok = store.addPayment({ representativeId: 'r2', representativeName: 'مندوب موقوف', amount: 10, date: '2026-11-11', notes: '' }); });
  assert.strictEqual(ok, false, 'دفعة لمندوب موقوف مرفوضة');
  await app.act(async () => { ok = store.addInvoice({ customerId: 'c1', customerName: 'نشط', date: '2026-11-12', discount: 0, notes: '', items: [{ productId: 'p2', productName: 'صنف موقوف', quantity: 1, unitPrice: 100, total: 100 }] }, 0); });
  assert.strictEqual(ok, false, 'فاتورة بصنف موقوف مرفوضة في المتجر');

  // تاريخ خام: سلاش يتطبّع في الحركة، وقبل الفاتورة يترفض بالسلاش
  await app.act(async () => { ok = store.addReturn({ invoiceId: 'i1', customerId: 'c1', customerName: 'نشط', items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }], total: 100, refundAmount: 0, date: '09/11/2026', notes: '' }); });
  assert.strictEqual(ok, false, `مرتجع 09/11 قبل فاتورة 2026-11-10 مرفوض — ${alerts.slice(-2).join(' | ')}`);
  await app.act(async () => { ok = store.addCollection({ customerId: 'c1', customerName: 'نشط', invoiceId: 'i1', amount: 10, date: '09/11/2026', notes: '' }); });
  assert.strictEqual(ok, false, 'تحصيل قبل فاتورته مرفوض ولو بالسلاش');
  await app.act(async () => { ok = store.addPayment({ representativeId: 'r1', representativeName: 'مندوب نشط', amount: 10, date: '2026-13-01', notes: '' }); });
  assert.strictEqual(ok, false, 'دفعة مندوب بتاريخ فاسد مرفوضة (Ga)');
  await app.act(async () => { ok = store.addPayment({ representativeId: 'r1', representativeName: 'مندوب نشط', amount: 10, date: '12/11/2026', notes: '' }); });
  assert.strictEqual(ok, true, 'دفعة مندوب بتاريخ سلاش صالح مقبولة');
  assert.strictEqual(savedData().payments.at(-1).date, '2026-11-12', 'وتاريخها اتخزن ISO مطبّعًا');

  // مكافأة مندوب: كيان مالي غير نقدي ينقص المستحق ولا يتلخبط مع الكاش
  await app.act(async () => { ok = store.addPayment({ representativeId: 'r1', representativeName: 'مندوب نشط', amount: 50, date: '2026-11-13', notes: 'مكافأة', kind: 'bonus' }); });
  assert.strictEqual(ok, true, 'مكافأة مندوب اتسجلت');
  const bal: any = repBalance(savedData(), 'r1');
  assert.strictEqual(bal.balance, 600 - 100 - 10 - 50, `المكافأة نقصت المستحق للمندوب — الرصيد ${bal.balance}`);
  assert.strictEqual(bal.cashPaid, 110, `الكاش وحده ١١٠ — طلع ${bal.cashPaid}`);
  assert.strictEqual(bal.bonusTotal, 50, 'والمكافأة منفصلة ٥٠');

  // U-056: فرق قرش في إجمالي السطر و«مسدد الآن» بثلاث خانات
  await app.act(async () => { ok = store.addInvoice({ customerId: 'c1', customerName: 'نشط', date: '2026-11-14', discount: 0, notes: '', items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 99.99 }] }, 0); });
  assert.strictEqual(ok, false, 'إجمالي سطر بفرق 0.01 مرفوض عند الإضافة');
  await app.act(async () => { ok = store.updateInvoice('i1', { notes: 'x' }, { paidNow: 10.005 }); });
  assert.strictEqual(ok, false, '«مسدد الآن» 10.005 مرفوض في التعديل');

  // U-058 + U-033: حقن id/number لا يمر، ونقل التاريخ وحده يحرّك الحركات
  const beforeMoves = (savedData().stockMovements || []).length;
  await app.act(async () => {
    ok = store.updateInvoice('i1', { id: 'hacked', number: 'INV-HACK', date: '2026-11-20', items: inv('i1', 'c1', 'نشط', '2026-11-10', 100).items } as any);
  });
  assert.strictEqual(ok, true, `تعديل تاريخ الفاتورة نجح — ${alerts.slice(-2).join(' | ')}`);
  const d1 = savedData();
  const moved = d1.invoices.find((i: any) => i.id === 'i1');
  assert.ok(moved, 'معرّف الفاتورة مااتحقنش');
  assert.strictEqual(moved.number, 'INV-i1', 'رقم الفاتورة ثابت مااتحقنش');
  assert.strictEqual(moved.date, '2026-11-20', 'والتاريخ اتنقل');
  const newMoves = (d1.stockMovements || []).slice(beforeMoves);
  assert.ok(newMoves.some((m: any) => m.type === 'in' && m.date === '2026-11-10'), `حركة إلغاء بالقديم — ${JSON.stringify(newMoves)}`);
  assert.ok(newMoves.some((m: any) => m.type === 'out' && m.date === '2026-11-20'), 'وحركة خروج بالجديد');

  // عدّاد الرقم يُكتب مع الإنشاء ولا يُعاد استخدامه بعد الحذف
  await app.act(async () => { ok = store.addInvoice({ customerId: 'c1', customerName: 'نشط', date: '15/11/2026', discount: 0, notes: '', items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }] }, 0); });
  assert.strictEqual(ok, true, `فاتورة بتاريخ سلاش اتسجلت — ${alerts.slice(-2).join(' | ')}`);
  const d2 = savedData();
  const created = d2.invoices.at(-1);
  assert.strictEqual(created.date, '2026-11-15', 'تاريخ الفاتورة مطبّع');
  assert.ok((d2.stockMovements || []).some((m: any) => m.reference === created.id && m.date === '2026-11-15'), 'وحركة البيع بتاريخ مطبّع لا خام');
  assert.ok(Number(d2.settings?.invoiceSeq?.['261115']) >= 1, `عدّاد invoiceSeq اتكتب — ${JSON.stringify(d2.settings?.invoiceSeq)}`);

  // تعديل تاريخ استلام يحرّك دفعته القديمة (ملاحظة حرفية بلا receiptId)
  await app.act(async () => {
    ok = store.updateStockReceipt('rc1', { representativeId: 'r1', representativeName: 'مندوب نشط', date: '2026-11-03', items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }], notes: '' } as any);
  });
  assert.strictEqual(ok, true, `تعديل تاريخ الاستلام نجح — ${alerts.slice(-2).join(' | ')}`);
  const legacy = savedData().payments.find((p: any) => p.id === 'pay-legacy');
  assert.strictEqual(legacy.date, '2026-11-03', `الدفعة المربوطة لحقت تاريخ الاستلام — ${legacy.date}`);

  // فاتورة مستقبلية: تعديل وصفي بنفس التاريخ لا يعيد تأكيد المستقبل
  const seedFuture = savedData();
  const futureDay = (() => { const d = new Date(); d.setDate(d.getDate() + 30); return d.toISOString().slice(0, 10); })(); // نسبي: الثابت صار ماضياً من 2027-01-01
  seedFuture.invoices.push(inv('i-future', 'c1', 'نشط', futureDay, 100));
  await app.unmount();
  const boot2 = await boot(seedFuture);
  let ok2: any;
  await boot2.app.act(async () => { ok2 = boot2.store.updateInvoice('i-future', { date: futureDay, notes: 'وصفي', items: inv('i-future', 'c1', 'نشط', futureDay, 100).items }); });
  assert.strictEqual(ok2, true, `تعديل فاتورة مستقبلية بنفس تاريخها بلا إعادة تأكيد — confirms=${JSON.stringify(boot2.confirms)}`);
  assert.ok(!boot2.confirms.some(c => /في المستقبل/.test(c)), 'ومفيش تأكيد مستقبل اتطلب');
  await boot2.app.unmount();
  void confirms;
}

console.log('PASS E972: مجموعة A — تسمية/تاريخ/مساعد/موقوف/تواريخ خام/خانات/رقم فاتورة/مكافأة مندوب');
