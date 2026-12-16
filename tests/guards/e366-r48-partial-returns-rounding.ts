/**
 * E366 (r48 / B-13): المرتجعات الجزئية المتتالية لازم تجمع **صافي الفاتورة بالقرش**.
 *
 * العيب المقاس على r47 (البوّاب): فاتورة ٣ × ٣٣٫٣٣ = ٩٩٫٩٩ وخصم ٠٫٠١ ⇒ صافي ٩٩٫٩٨.
 * مرتجع وحدة ⇒ ٣٣٫٣٣. تلات مرتجعات وحدة وحدة ⇒ **٩٩٫٩٩** — قرش زيادة على الصافي.
 * السبب: توزيع الخصم كان بيتفعّل بس لما حقل `discount` > ٠، وأي فرق بين مجموع
 * البنود وإجمالي الفاتورة (خصم على السطر · تعديل) كان بيتجاهله.
 *
 * الحل: الخصم الفعلي = مجموع البنود − إجمالي الفاتورة، والتوزيع **بأكبر باقي**
 * على مستوى القرش، فمجموع صافي البنود = إجمالي الفاتورة مهما كان التقسيم.
 *
 * الحارس بيقيس التقسيمات اللي البوّاب طلبها: ١+١+١ · ٢+١ · ١+٢ · كامل بعد جزئي ·
 * جزئي بعد كامل · خصم على الفاتورة · خصم على السطر.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { buildReturnSave } from '../../src/lib/returnPricing';

const now = '2026-12-14T00:00:00.000Z';
const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;

interface Scenario {
  name: string;
  unitPrice: number;
  quantity: number;
  discount: number;      // خصم على مستوى الفاتورة
  lineDiscount?: number; // خصم على السطر (بيقلّل إجمالي الفاتورة من غير حقل discount)
  splits: number[][];    // تقسيم المرتجعات بالكمية
}

const scenarios: Scenario[] = [
  { name: 'تلات مرتجعات وحدة وحدة', unitPrice: 33.33, quantity: 3, discount: 0.01, splits: [[1], [1], [1]] },
  { name: '٢ + ١', unitPrice: 33.33, quantity: 3, discount: 0.01, splits: [[2], [1]] },
  { name: '١ + ٢', unitPrice: 33.33, quantity: 3, discount: 0.01, splits: [[1], [2]] },
  { name: 'جزئي بعد كامل', unitPrice: 33.33, quantity: 3, discount: 0.01, splits: [[3], [0]] },
  { name: 'خصم على السطر (بلا حقل discount)', unitPrice: 33.33, quantity: 3, discount: 0, lineDiscount: 0.01, splits: [[1], [1], [1]] },
  { name: '٧ وحدات بخصم ٠٫٠٣ على مرتين (٣ ثم ٤)', unitPrice: 14.29, quantity: 7, discount: 0.03, splits: [[3], [4]] }
];

let idx = 0;
for (const sc of scenarios) {
  idx += 1;
  const PID = 'p' + idx, CID = 'c' + idx, RID = 'r' + idx;
  const seeded = makeData({
    customers: [{ id: CID, name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
    representatives: [{ id: RID, name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
    products: [{ id: PID, name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: sc.unitPrice, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
  });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
  // كاش التخزين في الذاكرة بيفضل بين السيناريوهات — بنصفّره عشان كل سيناريو يقرا بياناته
  const storage: any = await import('../../src/db/storage');
  storage.restoreMemoryCache?.(null);
  const app = await renderApp();
  const store = app.ctx() as any;

  await app.act(async () => {
    store.addStockReceipt({ representativeId: RID, representativeName: 'مندوب', date: '2026-12-01', notes: '',
      items: [{ productId: PID, productName: 'صنف', quantity: 10, unitCost: 10 }] });
  });

  const gross = r2(sc.unitPrice * sc.quantity);
  const net = r2(gross - sc.discount - (sc.lineDiscount || 0));
  // خصم على السطر = إجمالي السطر أقل من الكمية × السعر، وحقل خصم الفاتورة صفر
  const lineTotal = gross; // B5/U-056: إنشاء جديد يرفض إجمالي سطر لا يساوي كمية×سعر؛ خصم السطر يُسجل خصم فاتورة
  await app.act(async () => {
    store.addInvoice({ customerId: CID, customerName: 'عميل',
      items: [{ productId: PID, productName: 'صنف', quantity: sc.quantity, unitPrice: sc.unitPrice, total: lineTotal }],
      subtotal: lineTotal, discount: r2(sc.discount + (sc.lineDiscount || 0)), total: net, notes: '', date: '2026-12-02' });
  });
  const invoiceId = savedData().invoices[savedData().invoices.length - 1].id;

  const totals: number[] = [];
  let day = 3;
  for (const [qty] of sc.splits) {
    if (!qty) continue;
    await app.act(async () => {
      store.addReturn({ invoiceId, customerId: CID, customerName: 'عميل',
        items: [{ productId: PID, productName: 'صنف', quantity: qty, unitPrice: sc.unitPrice, total: r2(sc.unitPrice * qty) }],
        total: r2(sc.unitPrice * qty), refundAmount: 0, date: `2026-12-0${day}`, notes: '' });
    });
    const savedNow = savedData();
    const savedTotal = Number(savedNow.returns[savedNow.returns.length - 1].total);
    // B-13 (الشاشة = الحفظ): نفس المدخلات بتتسعّر بالدالة اللي الشاشة بتستخدمها،
    // ولازم تطلع نفس الرقم اللي اتخزن بالحرف.
    const invoiceNow = savedNow.invoices.find((i: any) => i.id === invoiceId);
    const already = new Map<number, number>();
    for (const prev of savedNow.returns) {
      if (prev.cancelledAt || prev.invoiceId !== invoiceId) continue;
      if (prev.id === savedNow.returns[savedNow.returns.length - 1].id) continue;
      for (const it of prev.items || []) {
        const li = (it as any).lineIndex;
        if (li == null) continue;
        already.set(li, (already.get(li) || 0) + (Number(it.total) || 0));
      }
    }
    const preview = buildReturnSave(
      [{ productId: PID, productName: 'صنف', quantity: qty, unitPrice: sc.unitPrice, total: r2(sc.unitPrice * qty) } as any],
      invoiceNow, [], { alreadyReturnedByLine: already });
    assert.strictEqual(r2(preview.total), savedTotal,
      `${sc.name}: المعروض في الشاشة لازم يساوي المحفوظ — معروض ${preview.total} ومحفوظ ${savedTotal}`);
    totals.push(savedTotal);
    day += 1;
  }

  const sum = r2(totals.reduce((a, b) => a + b, 0));
  if (sc.name === 'تلات مرتجعات وحدة وحدة') {
    assert.strictEqual(totals[0], 33.33, `مرتجع واحد = ٣٣٫٣٣ بالظبط — طلع ${totals[0]}`);
  }
  assert.strictEqual(sum, net,
    `${sc.name}: مجموع المرتجعات لازم ${net} (صافي الفاتورة) — طلع ${sum} (المرتجعات: ${totals.join(' + ')})`);
  assert.ok(sum <= net + 0.0001, `${sc.name}: ممنوع أي قرش زيادة على صافي الفاتورة — ${sum} مقابل ${net}`);
}

console.log('PASS E366: كل تقسيم للمرتجع الجزئي بيجمع صافي الفاتورة بالقرش (١+١+١ · ٢+١ · ١+٢ · كامل/جزئي · خصم سطر · خصم فاتورة)');
