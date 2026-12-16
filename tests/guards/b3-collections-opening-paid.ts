/**
 * B3 + U-020 (دفعة ٢ محاسبية): التحصيل/الافتتاحي/المدفوع/الدفعات.
 * أمثلة عددية + مصفوفة عمليات×صفحات (مصدر حساب واحد):
 *  افتتاحي ٥٠٠ + فاتورة ١٠٠٠، تحصيلان ٥٠٠+٥٠٠ ⇒ الكل مسدد، بلا تكرار افتتاحي.
 *  خصم بعد مرتجع: مدفوع ٩٠٠ + مرتجع ٢٠٠، صافي ٩٠٠ ⇒ overpaidGap ١٨٠ بعد إعادة التسعير.
 *  غموض قديم: paid=٣٠٠ + تحصيل ٣٠٠ ⇒ ٦٠٠ (مش مرآة)، وpaidNow مرآة ⇒ ٣٠٠ بس.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { invoicePaidTotal, invoiceRemaining, invoiceOverpaid, migrateLegacyPaidField } from '../../src/lib/invoicePayments';
import { customerBalance, buildCustomerStatement, customerLedger, customerPeriodStatement } from '../../src/lib/statement';
import { openingEffectiveTotals, openingDocCsv } from '../../src/lib/openingStock';
import { computeProfit } from '../../src/lib/profit';
import { repBalance } from '../../src/lib/repBalance';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-15T00:00:00.000Z';
const cust = (id: string, openingBalance = 0, extra: any = {}) => ({ id, name: 'عميل ' + id, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance, createdAt: now, updatedAt: now, ...extra });
const prod = { id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 100, category: 'fertilizer', notes: '', createdAt: now, updatedAt: now };
const inv = (id: string, customerId: string, total: number, extra: any = {}) => ({ id, number: 'INV-' + id, customerId, customerName: 'عميل ' + customerId, date: '2026-12-01', createdAt: now, updatedAt: now, discount: 0, subtotal: total, total, paid: 0, remaining: total, notes: '', items: [{ productId: 'p1', productName: 'يوريا', quantity: total / 100, unitPrice: 100, total, costAtSale: 60 }], ...extra });

async function boot(seedObj: any, confirmAnswer: boolean | ((m: string) => boolean) = true) {
  const seed = makeData(seedObj);
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = []; const confirms: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return typeof confirmAnswer === 'function' ? confirmAnswer(String(m)) : confirmAnswer; };
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts, confirms };
}
const round2 = (n: number) => Math.round(n * 100) / 100;

// ── N41-01/U-021: افتتاحي ٥٠٠ + فاتورة ١٠٠٠ + ٥٠٠+٥٠٠ ──
{
  const { app, store } = await boot({ customers: [cust('c1', 500)], products: [prod], invoices: [inv('i1', 'c1', 1000)] });
  let ok1: any, ok2: any;
  await app.act(async () => { ok1 = store.addCollection({ customerId: 'c1', customerName: 'عميل c1', amount: 500, date: '2026-12-05', notes: '' }); });
  await app.act(async () => { ok2 = store.addCollection({ customerId: 'c1', customerName: 'عميل c1', amount: 500, date: '2026-12-06', notes: '' }); });
  assert.strictEqual(ok1, true, 'التحصيل الأول ينجح');
  assert.strictEqual(ok2, true, 'التحصيل الثاني ينجح (مش بيكرر الافتتاحي)');
  const d = savedData();
  const openingRows = d.collections.filter((c: any) => !c.invoiceId);
  assert.strictEqual(openingRows.length, 1, `صف افتتاحي واحد بس — طلع ${openingRows.length}: ${JSON.stringify(d.collections.map((c: any) => [c.amount, c.invoiceId || 'opening']))}`);
  assert.strictEqual(round2(openingRows.reduce((s: number, c: any) => s + c.amount, 0)), 500, 'مجموع سداد الافتتاحي ٥٠٠');
  assert.strictEqual(round2(d.collections.filter((c: any) => c.invoiceId === 'i1').reduce((s: number, c: any) => s + c.amount, 0)), 500, 'و٥٠٠ على الفاتورة');
  // مصفوفة: كشف/رصيد/متبقي/لوحة(مجموع تحصيلات)/فترة
  assert.strictEqual(round2(customerBalance('c1', d)), 500, `رصيد العميل ١٥٠٠−١٠٠٠=٥٠٠ — طلع ${customerBalance('c1', d)}`);
  assert.strictEqual(invoiceRemaining(d.invoices[0], d.collections, d.returns), 500, 'متبقي الفاتورة ٥٠٠');
  assert.strictEqual(Number(d.invoices[0].remaining), 500, 'والمخزَّن remaining ٥٠٠');
  assert.strictEqual(Number(d.invoices[0].paid || 0), 0, 'وpaid ثابت ٠ (مصدره التحصيلات)');
  const ledger = customerLedger(d.customers[0], d);
  assert.ok(ledger.reconciles && ledger.balance === 500, `دفتر العميل يجمع على الرصيد: ${JSON.stringify(ledger)}`);
  const period = customerPeriodStatement(buildCustomerStatement(d.customers[0], d), { fromDate: '2026-12-05', toDate: '2026-12-31' });
  assert.strictEqual(round2(period.balance), 500, 'وكشف الفترة ينتهي لنفس ٥٠٠');
  assert.strictEqual(round2(d.collections.reduce((s: number, c: any) => s + c.amount, 0)), 1000, 'ومجموع التحصيلات (لوحة/تقارير) ١٠٠٠');
  // تحصيل أخير ٥٠٠ يقفل الكل
  let ok3: any;
  await app.act(async () => { ok3 = store.addCollection({ customerId: 'c1', customerName: 'عميل c1', amount: 500, date: '2026-12-07', notes: '' }); });
  assert.strictEqual(ok3, true, 'التحصيل الأخير يقفل');
  const d2 = savedData();
  assert.strictEqual(round2(customerBalance('c1', d2)), 0, 'الرصيد صفر بعد ١٥٠٠');
  assert.strictEqual(invoiceRemaining(d2.invoices[0], d2.collections, d2.returns), 0, 'والفاتورة مقفولة');
  await app.unmount();
}

// ── U-021: كسور float + تاريخ خام في صفوف التوزيع ──
{
  const { app, store } = await boot({ customers: [cust('c1', 0.1)], products: [prod], invoices: [inv('i1', 'c1', 100, { items: [{ productId: 'p1', productName: 'يوريا', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }] })] });
  await app.act(async () => { store.addCollection({ customerId: 'c1', customerName: 'عميل c1', amount: 0.3, date: '2026/12/05', notes: '' }); });
  const d = savedData();
  for (const c of d.collections) {
    assert.strictEqual(round2(c.amount), c.amount, `مبلغ الصف بخانتين بس — طلع ${c.amount}`);
    assert.strictEqual(c.date, '2026-12-05', `تاريخ الصف تاريخ بس مش خام — طلع ${c.date}`);
  }
  assert.strictEqual(round2(d.collections.reduce((s: number, c: any) => s + c.amount, 0)), 0.3, 'المجموع ٠٫٣٠');
  await app.unmount();
}

// ── U-021: رصيد دائن قائم ⇒ تحذير/تأكيد قبل تحصيل على فواتير ──
{
  const { app, store, confirms } = await boot({
    customers: [cust('c1', 0)], products: [prod], invoices: [inv('i1', 'c1', 1000)],
    collections: [{ id: 'adv', customerId: 'c1', customerName: 'عميل c1', amount: 1200, date: '2026-12-02', notes: 'مقدمة', createdAt: now }]
  }, (m: string) => !/رصيد دائن/.test(m));
  let ok: any;
  await app.act(async () => { ok = store.addCollection({ customerId: 'c1', customerName: 'عميل c1', amount: 100, date: '2026-12-05', notes: '' }); });
  assert.ok(confirms.some(m => /رصيد دائن/.test(m)), `لازم يحذّر من الرصيد الدائن — التأكيدات: ${confirms.join(' | ')}`);
  assert.strictEqual(ok, false, 'ورفض التأكيد يوقف التحصيل');
  await app.unmount();
}

// ── U-019: overpaidGap بعد إعادة تسعير المرتجع + تأكيد قبل الحفظ ──
{
  const invoice = inv('i1', 'c1', 1000);
  const ret = { id: 'r1', invoiceId: 'i1', customerId: 'c1', customerName: 'عميل c1', date: '2026-12-03', total: 200, totalCost: 120, refundAmount: 0, notes: '', createdAt: now, items: [{ productId: 'p1', productName: 'يوريا', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }] };
  const col = { id: 'k1', invoiceId: 'i1', customerId: 'c1', customerName: 'عميل c1', amount: 900, date: '2026-12-02', notes: '', createdAt: now };
  const { app, store, confirms } = await boot({ customers: [cust('c1')], products: [prod], invoices: [invoice], returns: [ret], collections: [col] });
  let ok: any;
  await app.act(async () => { ok = store.updateInvoice('i1', { discount: 100 } as any); });
  assert.strictEqual(ok, true, 'تعديل الخصم ينجح بعد التأكيد');
  assert.ok(confirms.some(m => /رصيد دائن|زيادة/.test(m) && /180/.test(m)), `تأكيد قبل الحفظ برقم ١٨٠ — التأكيدات: ${confirms.join(' | ')}`);
  const d = savedData();
  assert.strictEqual(Number(d.invoices[0].total), 900, 'الصافي ٩٠٠');
  assert.strictEqual(round2(Number(d.returns[0].total)), 180, `المرتجع اتسعّر ١٨٠ — طلع ${d.returns[0].total}`);
  assert.strictEqual(round2(Number(d.invoices[0].overpaidGap || 0)), 180, `overpaidGap = ٩٠٠+١٨٠−٩٠٠=١٨٠ — طلع ${d.invoices[0].overpaidGap}`);
  assert.strictEqual(invoiceOverpaid(d.invoices[0], d.collections, d.returns), 180, 'ودالة المصدر الواحد ١٨٠');
  assert.strictEqual(round2(customerBalance('c1', d)), -180, 'ورصيد العميل دائن ١٨٠ في الكشف');
  const profit = computeProfit(d.invoices, d.returns, d.products);
  assert.strictEqual(round2(profit.sales - profit.returnsTotal), 720, 'والربح/التقارير: مبيعات−مرتجعات ٧٢٠');
  await app.unmount();
  // رفض التأكيد ⇒ مفيش حفظ
  const h2 = await boot({ customers: [cust('c1')], products: [prod], invoices: [JSON.parse(JSON.stringify(invoice))], returns: [JSON.parse(JSON.stringify(ret))], collections: [JSON.parse(JSON.stringify(col))] }, false);
  let ok2: any;
  await h2.app.act(async () => { ok2 = h2.store.updateInvoice('i1', { discount: 100 } as any); });
  assert.strictEqual(ok2, false, 'رفض تأكيد الزيادة يوقف التعديل');
  assert.strictEqual(Number(savedData().invoices[0].total), 1000, 'والفاتورة زي ما هي');
  await h2.app.unmount();
}

// ── U-053: غموض قديم + remaining مع مرتجعات ──
{
  const amb: any = migrateLegacyPaidField({ invoices: [{ id: 'i1', customerId: 'c1', total: 1000, paid: 300, date: '2026-12-01' }], collections: [{ id: 'k1', invoiceId: 'i1', customerId: 'c1', amount: 300, date: '2026-12-02' }] });
  assert.strictEqual(invoicePaidTotal(amb.invoices[0], amb.collections), 600, `paid قديم ٣٠٠ + تحصيل ٣٠٠ = ٦٠٠ مش مرآة — طلع ${invoicePaidTotal(amb.invoices[0], amb.collections)}`);
  const mirror: any = migrateLegacyPaidField({ invoices: [{ id: 'i2', customerId: 'c1', total: 1000, paid: 300, date: '2026-12-01' }], collections: [{ id: 'k2', invoiceId: 'i2', customerId: 'c1', amount: 300, date: '2026-12-02', source: 'paidNow', notes: 'مسدد الآن — مع تعديل الفاتورة' }] });
  assert.strictEqual(invoicePaidTotal(mirror.invoices[0], mirror.collections), 300, 'مرآة مسدد الآن الموثقة = ٣٠٠ بس');
  // remaining المخزَّن بعد تحصيل على فاتورة فيها مرتجع
  const ret = { id: 'r1', invoiceId: 'i1', customerId: 'c1', customerName: 'عميل c1', date: '2026-12-03', total: 200, totalCost: 120, refundAmount: 0, notes: '', createdAt: now, items: [{ productId: 'p1', productName: 'يوريا', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }] };
  const { app, store } = await boot({ customers: [cust('c1')], products: [prod], invoices: [inv('i1', 'c1', 1000)], returns: [ret] });
  await app.act(async () => { store.addCollection({ customerId: 'c1', customerName: 'عميل c1', amount: 300, date: '2026-12-05', notes: '', invoiceId: 'i1' } as any); });
  const d = savedData();
  assert.strictEqual(Number(d.invoices[0].remaining), 500, `remaining = ١٠٠٠−٢٠٠ مرتجع−٣٠٠ تحصيل = ٥٠٠ — طلع ${d.invoices[0].remaining}`);
  assert.strictEqual(Number(d.invoices[0].paid || 0), 0, 'وpaid ٠');
  await app.unmount();
}

// ── U-057: افتتاحي عميل — تدقيق قبل/فرق/اتجاه، تاريخ، قفل بعد مستند ──
{
  const { app, store, alerts } = await boot({ customers: [cust('c1', 100, { openingBalanceDate: '2026-11-01' })], products: [prod], invoices: [inv('i1', 'c1', 1000)] });
  let ok: any;
  await app.act(async () => { ok = store.updateCustomer('c1', { openingBalance: 500 } as any); });
  assert.strictEqual(ok, false, 'تغيير الافتتاحي بعد فاتورة مقفول');
  assert.ok(alerts.some(a => /مقفول|مستند/.test(a)), `برسالة قفل — ${alerts.join(' | ')}`);
  assert.strictEqual(Number(savedData().customers[0].openingBalance), 100, 'والرقم ما اتغيّرش');
  const st = buildCustomerStatement(savedData().customers[0], savedData());
  const openingRow = st.rows.find(r => r.kind === 'opening');
  assert.strictEqual(openingRow?.date, '2026-11-01', `صف الافتتاحي في الكشف بتاريخه — طلع ${openingRow?.date}`);
  await app.unmount();

  const h = await boot({ customers: [cust('c1', 500, { openingBalanceDate: '2026-11-01' })], products: [prod] });
  let ok2: any;
  await h.app.act(async () => { ok2 = h.store.updateCustomer('c1', { openingBalance: 300 } as any); });
  assert.strictEqual(ok2, true, 'قبل أي مستند التعديل مسموح بتأكيد');
  const line = (savedData().auditLogs || []).find((a: any) => a.entity === 'customer');
  assert.ok(line, 'سطر تدقيق موجود');
  assert.strictEqual(Number(line.amount), 200, `مبلغ التدقيق = الفرق ٢٠٠ مش الجديد ٣٠٠ — طلع ${line.amount}`);
  assert.strictEqual(line.direction, 'out', 'ونقص الافتتاحي اتجاهه خارج (مش in دائمًا)');
  assert.ok(/500/.test(line.details) && /300/.test(line.details), `والتفاصيل فيها قبل/بعد — ${line.details}`);
  assert.strictEqual(line.effectDate, '2026-11-01', 'وتاريخ الأثر تاريخ الافتتاحي');
  await h.app.unmount();
}

// ── U-071/U-075: دفعة بلا تخمين صامت + مزامنة حذف قديم + تدقيق حذف ──
{
  const rep = { id: 'rp1', name: 'مندوب', phone: '', company: '', region: '', notes: '', active: true, createdAt: now, updatedAt: now };
  const receipt = { id: 'rcpt-1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-10', items: [{ productId: 'p1', productName: 'يوريا', quantity: 5, unitCost: 60 }], totalValue: 300, paidAmount: 300, notes: '', createdAt: now };
  const freePay = { id: 'pay1', representativeId: 'rp1', representativeName: 'مندوب', amount: 300, date: '2026-12-11', notes: '', createdAt: now };
  // رفض تأكيد الربط ⇒ paidAmount ما يتحركش والدفعة تتعدل حرة
  const h = await boot({ products: [prod], representatives: [rep], stockReceipts: [receipt], payments: [freePay] }, (m: string) => !/ربط/.test(m));
  await h.app.act(async () => { h.store.updatePayment('pay1', { representativeId: 'rp1', representativeName: 'مندوب', amount: 200, date: '2026-12-11', notes: '' } as any); });
  let d = savedData();
  assert.ok(h.confirms.some(m => /ربط/.test(m)), `لازم يسأل قبل الربط بالتخمين — ${h.confirms.join(' | ')}`);
  assert.strictEqual(Number(d.stockReceipts[0].paidAmount), 300, 'ورفض الربط يسيب paidAmount ٣٠٠');
  assert.ok(!d.payments[0].receiptId, 'والدفعة فضلت حرة');
  await h.app.unmount();
  // موافقة ⇒ ربط ومزامنة، ثم حذف قديم بلا receiptId بعد فك الربط يدويًا في البذرة
  const h2 = await boot({ products: [prod], representatives: [rep], stockReceipts: [JSON.parse(JSON.stringify(receipt))], payments: [JSON.parse(JSON.stringify(freePay))] });
  await h2.app.act(async () => { h2.store.deletePayment('pay1', { silent: true }); });
  d = savedData();
  assert.strictEqual(Number(d.stockReceipts[0].paidAmount), 0, `حذف دفعة قديمة مؤكدة الربط يزامن paidAmount لصفر — طلع ${d.stockReceipts[0].paidAmount}`);
  const delLine = (d.auditLogs || []).find((a: any) => a.action === 'delete' && a.entity === 'payment');
  assert.ok(delLine && Number(delLine.amount) === 300 && /مندوب/.test(String(delLine.party || '')) && delLine.direction === 'out' && delLine.effectDate === '2026-12-11',
    `تدقيق حذف الدفعة فيه مبلغ/طرف/اتجاه/تاريخ — ${JSON.stringify(delLine)}`);
  assert.strictEqual(repBalance(d, 'rp1').balance, 300, 'ورصيد المندوب بعد حذف الدفعة = استلام ٣٠٠ − مدفوع ٠');
  await h2.app.unmount();
}

// ── U-032: ملخص افتتاحي CSV يجمع + مجهول ينقص بالجرد ──
{
  const line = (over: any = {}) => ({ id: 'l1', productId: 'p1', productName: 'صنف', unit: 'عبوة', quantity: 7, unitCost: 60, costKnown: true, supplierCompany: '', representativeId: '', representativeName: '', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي', ...over });
  const doc: any = { id: 'op1', number: 'OPN-1', date: '2026-12-01', status: 'approved', entryMode: 'manual', createdAt: now,
    lines: [line(), line({ id: 'l2', productId: 'p2', productName: 'مجهول', quantity: 4, unitCost: null, costKnown: false })],
    adjustments: [
      { id: 'a1', kind: 'extra_lot', date: '2026-12-05', createdAt: now, createdBy: '', notes: '', lines: [line({ id: 'l3', quantity: 2, unitCost: 70 })], stocktake: [], beforeValue: 0, afterValue: 0, beforeUnknownLines: 0, afterUnknownLines: 0 },
      { id: 'a2', kind: 'stocktake', date: '2026-12-06', createdAt: now, createdBy: '', notes: '', lines: [], stocktake: [
        { productId: 'p1', productName: 'صنف', oldQty: 9, newQty: 10, diff: 1, unitCost: 60 },
        { productId: 'p2', productName: 'مجهول', oldQty: 4, newQty: 1, diff: -3, unitCost: null, costUnknown: true }
      ], beforeValue: 0, afterValue: 0, beforeUnknownLines: 0, afterUnknownLines: 0 }
    ] };
  const t = openingEffectiveTotals(doc);
  assert.strictEqual(t.quantity, 11, `الكمية الصافية ٧+٤+٢+١−٣=١١ — طلعت ${t.quantity}`);
  assert.strictEqual(t.knownValue, 620, `القيمة المعروفة ٤٢٠+١٤٠+٦٠=٦٢٠ — طلعت ${t.knownValue}`);
  assert.strictEqual(t.unknownQty, 1, `المجهول نقص بالجرد ٤−٣=١ — طلع ${t.unknownQty}`);
  const csv = openingDocCsv(doc);
  const rows = csv.trim().split('\n').slice(1);
  const totalRow = rows[rows.length - 1].split(',');
  const dataRows = rows.slice(0, -1).map(r => r.split(','));
  const qtySum = dataRows.reduce((s, r) => s + (Number(r[5]) || 0), 0);
  const valSum = dataRows.reduce((s, r) => s + (Number(r[8]) || 0), 0);
  assert.strictEqual(qtySum, Number(totalRow[5]), `سطور CSV تجمع على إجمالي الكمية (${qtySum} vs ${totalRow[5]})`);
  assert.strictEqual(valSum, Number(totalRow[8]), `وسطور CSV تجمع على إجمالي القيمة (${valSum} vs ${totalRow[8]})`);
}

// ── U-020: فشل حفظ تعديل فاتورة/عميل ⇒ false وبلا تدقيق نجاح ──
{
  const { app, store } = await boot({ customers: [cust('c1', 100)], products: [prod], invoices: [inv('i1', 'c1', 1000)] });
  const disk: any = JSON.parse((globalThis as any).localStorage.getItem('agri-plus-data'));
  disk.revision = Number(disk.revision || 0) + 5;
  (globalThis as any).localStorage.setItem('agri-plus-data', JSON.stringify(disk));
  const auditBefore = (disk.auditLogs || []).length;
  let r1: any, r2: any;
  await app.act(async () => { r1 = store.updateInvoice('i1', { discount: 100 } as any); });
  await app.act(async () => { r2 = store.updateCustomer('c1', { phone: '0100' } as any); });
  assert.strictEqual(r1, false, 'تعديل فاتورة فشل حفظه يرجع false');
  assert.strictEqual(r2, false, 'وتعديل عميل فشل حفظه يرجع false');
  const diskAfter: any = JSON.parse((globalThis as any).localStorage.getItem('agri-plus-data'));
  assert.strictEqual((diskAfter.auditLogs || []).length, auditBefore, 'ومفيش تدقيق نجاح اتكتب على القرص');
  await app.unmount();
}

console.log('PASS B3: توزيع بلا تكرار افتتاحي · overpaid بعد إعادة تسعير بتأكيد · غموض قديم · افتتاحي مقفول ومدقّق · دفعة بلا تخمين صامت · CSV يجمع · فشل حفظ بلا نجاح وهمي');
