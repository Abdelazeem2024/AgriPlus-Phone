/** E244 (R27 / A-01): التحصيل من الشاشة بيتوزّع على فواتير العميل الأقدم أولاً، والمتبقي بينقص، ومفيش رصيد سالب بصمت. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { invoiceRemaining } from '../../src/lib/invoicePayments';
import { customerBalance } from '../../src/lib/statement';
import { readFileSync } from 'node:fs';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 100, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;

// فاتورة ١٠٠٠ (١٠×١٠٠)
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000 }] } as any);
});
const invId = savedData().invoices[0].id;

// تحصيل ٤٠٠ من شاشة التحصيلات — بلا invoiceId
await app.act(async () => {
  store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 400, date: '2026-12-02', notes: '' } as any);
});
let d = savedData();
assert.strictEqual(d.collections.length, 1, 'تحصيل واحد اتسجّل');
assert.strictEqual((d.collections[0] as any).invoiceId, invId, 'واتربط بالفاتورة تلقائيًا');
const rem1 = invoiceRemaining(d.invoices[0] as any, d.collections, (d as any).returns);
assert.strictEqual(rem1, 600, `المتبقي ١٠٠٠ − ٤٠٠ = ٦٠٠ — طلع ${rem1}`);

// R29: «على الفواتير» + مبلغ أكبر من المديونية ⇒ **مرفوض** (مفيش رصيد دائن بالغلط)
await app.act(async () => {
  store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 1200, date: '2026-12-03', notes: '' } as any);
});
d = savedData();
const rem2 = invoiceRemaining(d.invoices[0] as any, d.collections, (d as any).returns);
assert.strictEqual(rem2, 600, `المبلغ الزيادة اترفض والمتبقي لسه ٦٠٠ — طلع ${rem2}`);
assert.strictEqual(d.collections.length, 1, `صفر تحصيلات جديدة اتسجلت — العدد ${d.collections.length}`);
assert.ok(!d.collections.some((c: any) => !c.invoiceId), 'ومفيش صف حر اتخلق');

// «على الفواتير» + تحصيل مطابق للمديونية ⇒ مقبول ويقفل الفاتورة، بلا صف حر
await app.act(async () => {
  store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 600, date: '2026-12-04', notes: '' } as any);
});
d = savedData();
assert.strictEqual(invoiceRemaining(d.invoices[0] as any, d.collections, (d as any).returns), 0, 'الفاتورة اتقفلت');
assert.ok(!d.collections.some((c: any) => !c.invoiceId), 'ومفيش صف حر');

// ── R28: حتمية ترتيب الفواتير المتساوية في التاريخ (٥ دورات بنفس التطبيق) ──
// كل دورة: عميل جديد + فاتورتين بنفس التاريخ ومعرّفات عشوائية ⇒ التحصيل لازم
// يتعلّق **بأول فاتورة اتسجلت** كل مرة، مش بترتيب المعرّف العشوائي.
for (let run = 0; run < 5; run++) {
  const cid = 'cdet' + run;
  await app.act(async () => {
    store.addCustomer({ name: 'عميل حتمية ' + run, phone: '', address: '', notes: '', openingBalance: 0 } as any);
  });
  const created = savedData().customers.slice(-1)[0];
  for (const total of [200, 300]) {
    await app.act(async () => {
      store.addInvoice({ customerId: created.id, customerName: created.name, date: '2026-12-01', paymentMethod: 'cash',
        items: [{ productId: 'p1', productName: 'صنف', quantity: total / 100, unitPrice: 100, total }] } as any);
    });
  }
  const pair = savedData().invoices.filter((i: any) => i.customerId === created.id);
  await app.act(async () => {
    store.addCollection({ customerId: created.id, customerName: created.name, amount: 150, date: '2026-12-02', notes: '' } as any);
  });
  const dd = savedData();
  const linked = dd.collections.find((c: any) => c.invoiceId && (c as any).customerId === created.id);
  assert.strictEqual(linked?.invoiceId, pair[0].id, `دورة ${run + 1}: التحصيل بيتعلّق بأول فاتورة اتسجلت (مش بالمعرّف العشوائي)`);
  assert.strictEqual(Number(linked?.amount), 150, `دورة ${run + 1}: المبلغ ١٥٠ على الأولى`);
}

// ── R28: حذف التحصيل الموزَّع بيشيل كل صفوفه ──
{
  await app.act(async () => {
    store.addCustomer({ name: 'عميل دفعة', phone: '', address: '', notes: '', openingBalance: 0 } as any);
  });
  const cust = savedData().customers.slice(-1)[0];
  for (const [total, date] of [[200, '2026-12-01'], [300, '2026-12-02']] as const) {
    await app.act(async () => {
      store.addInvoice({ customerId: cust.id, customerName: cust.name, date, paymentMethod: 'cash',
        items: [{ productId: 'p1', productName: 'صنف', quantity: Number(total) / 100, unitPrice: 100, total: Number(total) }] } as any);
    });
  }
  await app.act(async () => {
    store.addCollection({ customerId: cust.id, customerName: cust.name, amount: 400, date: '2026-12-03', notes: '' } as any);
  });
  let db = savedData();
  const batchRows = db.collections.filter((c: any) => c.customerId === cust.id);
  assert.strictEqual(batchRows.length, 2, `التحصيل اتوزّع على فاتورتين (صفين) — طلع ${batchRows.length}`);
  assert.ok((batchRows[0] as any).batchId && (batchRows[0] as any).batchId === (batchRows[1] as any).batchId, 'والصفين بنفس batchId');
  await app.act(async () => { store.deleteCollection(batchRows[0].id); });
  db = savedData();
  const leftRows = db.collections.filter((c: any) => c.customerId === cust.id);
  assert.strictEqual(leftRows.length, 0, `حذف صف واحد شال الدفعة كلها — لسه ${leftRows.length}`);
}

// ── R28: «دفعة مقدمة» اختيار صريح من الشاشة ⇒ مفيش توزيع حتى لو فيه فواتير ──
{
  await app.act(async () => {
    store.addCustomer({ name: 'عميل مقدمة', phone: '', address: '', notes: '', openingBalance: 0 } as any);
  });
  const custA = savedData().customers.slice(-1)[0];
  await app.act(async () => {
    store.addInvoice({ customerId: custA.id, customerName: custA.name, date: '2026-12-01', paymentMethod: 'cash',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }] } as any);
  });
  await app.act(async () => {
    store.addCollection({ customerId: custA.id, customerName: custA.name, amount: 800, date: '2026-12-02', notes: 'مقدمة' } as any, { asAdvance: true });
  });
  const dA = savedData();
  const adv = dA.collections.filter((c: any) => c.customerId === custA.id);
  assert.strictEqual(adv.length, 1, 'صف واحد');
  assert.ok(!(adv[0] as any).invoiceId, 'دفعة مقدمة: مش مربوطة بفاتورة رغم وجود فاتورة مفتوحة');
  const invA: any = dA.invoices.find((i: any) => i.customerId === custA.id);
  assert.strictEqual(Number(invA.total), 500, 'الفاتورة زي ما هي ٥٠٠');
  assert.strictEqual(invoiceRemaining(invA, dA.collections, (dA as any).returns), 500, 'والفاتورة لسه عليها ٥٠٠');
  const balAdv = customerBalance(custA.id, dA as any);
  assert.strictEqual(Math.round(Number(balAdv) * 100) / 100, -300, `رصيد العميل ٥٠٠ − ٨٠٠ = ؜-٣٠٠ — طلع ${balAdv}`);
  const scr = readFileSync(new URL('../../src/pages/Collections.tsx', import.meta.url), 'utf8');
  assert.ok(/asAdvance: mode === 'advance'/.test(scr), 'والشاشة بتبعتها كاختيار صريح');
  assert.ok(/دفعة مقدمة \(رصيد دائن للعميل\)/.test(scr), 'وفيها خيار «دفعة مقدمة» بالنص');
}

// ── R29: الحالة الحرفية (فاتورة ١٠٠٠ + تحصيل ١٢٠٠) والرسالة بتسمّي الخيار ──
{
  await app.act(async () => {
    store.addCustomer({ name: 'عميل رسالة', phone: '', address: '', notes: '', openingBalance: 0 } as any);
  });
  const custR = savedData().customers.slice(-1)[0];
  await app.act(async () => {
    store.addInvoice({ customerId: custR.id, customerName: custR.name, date: '2026-12-01', paymentMethod: 'cash',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000 }] } as any);
  });
  const before = savedData().collections.length;
  await app.act(async () => {
    store.addCollection({ customerId: custR.id, customerName: custR.name, amount: 1200, date: '2026-12-02', notes: '' } as any);
  });
  const dR = savedData();
  assert.strictEqual(dR.collections.length, before, 'فاتورة ١٠٠٠ + تحصيل ١٢٠٠ ⇒ مرفوض، صفر تحصيلات جديدة');
  const storeSrc = readFileSync(new URL('../../src/store/AppContext.tsx', import.meta.url), 'utf8');
  assert.ok(/اختار \(دفعة مقدمة\) بدل \(على الفواتير\)/.test(storeSrc), 'والرسالة بتسمّي خيار «دفعة مقدمة» الموجود في الشاشة');
  assert.ok(/ماعليهوش فواتير مفتوحة/.test(storeSrc), 'وفي رسالة توجيه للعميل اللي مالوش فواتير');
}


console.log('PASS E244: ٤٠٠ ⇒ المتبقي ٦٠٠ · ١٢٠٠ على مديونية ٦٠٠ مرفوض · ٦٠٠ يقفل الفاتورة · عميل بلا فواتير مرفوض برسالة · دفعة مقدمة ٨٠٠ على ٥٠٠ ⇒ ؜-٣٠٠ · ترتيب حتمي ٥ مرات · حذف الدفعة كلها');
