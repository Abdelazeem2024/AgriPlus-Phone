/**
 * E367 (r48 / تصحيح التكلفة): القاعدة واحدة مهما كان عدد الفواتير.
 *
 * الشكوى (البوّاب على r47): استلام ١٠@١٠٠ · فاتورتين بيع ٣+٣ بتكلفة ١٠٠ ·
 * تصحيح الاستلام لـ١٢٠ ⇒ قيل إن `costAtSale` فضل ١٠٠ والطبقة فضلت ٤@١٠٠،
 * بينما فاتورة واحدة التصحيح بيوصلها. القياس هنا على نفس الأرقام من مسار
 * المتجر الحقيقي: **التصحيح بيوصل في كل الحالات** على r47 وعلى r48 — فالحارس
 * ده **قفل** على الاتساق، مش كسر مقاس (الكسر الحقيقي لسه محتاج سكربت البوّاب).
 *
 * الحالات: فاتورة واحدة · فاتورتين · تلاتة · فاتورة + مرتجع · مرتجع قبل
 * التصحيح · مرتجع بعد التصحيح. وفي كل حالة: `costAtSale` على التكلفة الجديدة،
 * والطبقة الباقية بالتكلفة الجديدة، وربح الفاتورة يطابق الورق.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const OLD = 100, NEW = 120, SALE = 200;

type Case = {
  name: string;
  sales: number[];
  returnAfter?: number;   // كمية مرتجع بعد آخر فاتورة (قبل التصحيح)
  returnBefore?: boolean; // المرتجع قبل التصحيح (بعد أول فاتورة)
};

const cases: Case[] = [
  { name: 'فاتورة واحدة', sales: [5] },
  { name: 'فاتورتين ٣+٣', sales: [3, 3] },
  { name: 'تلات فواتير ٢+٢+٢', sales: [2, 2, 2] },
  { name: 'فاتورة + مرتجع بعدها', sales: [4], returnAfter: 1 },
  { name: 'مرتجع قبل التصحيح', sales: [3, 3], returnAfter: 1, returnBefore: true }
];

let n = 0;
for (const c of cases) {
  n += 1;
  const PID = 'p' + n, CID = 'c' + n, RID = 'r' + n;
  const seeded = makeData({
    customers: [{ id: CID, name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
    representatives: [{ id: RID, name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
    products: [{ id: PID, name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: OLD, salePrice: SALE, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
  });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
  const storage: any = await import('../../src/db/storage');
  storage.restoreMemoryCache?.(null);
  const app = await renderApp();
  const store = app.ctx() as any;

  await app.act(async () => {
    store.addStockReceipt({ representativeId: RID, representativeName: 'مندوب', date: '2026-12-01', notes: '',
      items: [{ productId: PID, productName: 'صنف', quantity: 10, unitCost: OLD }] });
  });
  const receiptId = savedData().stockReceipts[savedData().stockReceipts.length - 1].id;

  let day = 2;
  for (const q of c.sales) {
    await app.act(async () => {
      store.addInvoice({ customerId: CID, customerName: 'عميل',
        items: [{ productId: PID, productName: 'صنف', quantity: q, unitPrice: SALE, total: q * SALE }],
        subtotal: q * SALE, discount: 0, total: q * SALE, notes: '', date: `2026-12-0${day}` });
    });
    day += 1;
  }
  const lastInvoiceId = savedData().invoices[savedData().invoices.length - 1].id;

  if (c.returnAfter && c.returnBefore) {
    await app.act(async () => {
      store.addReturn({ invoiceId: lastInvoiceId, customerId: CID, customerName: 'عميل',
        items: [{ productId: PID, productName: 'صنف', quantity: c.returnAfter!, unitPrice: SALE, total: c.returnAfter! * SALE }],
        total: c.returnAfter! * SALE, refundAmount: 0, date: '2026-12-08', notes: '' });
    });
  }

  // التصحيح: نفس الاستلام بتكلفة ١٢٠
  await app.act(async () => {
    store.updateStockReceipt(receiptId, { representativeId: RID, representativeName: 'مندوب', date: '2026-12-01', notes: '',
      items: [{ productId: PID, productName: 'صنف', quantity: 10, unitCost: NEW }] });
  });

  if (c.returnAfter && !c.returnBefore) {
    await app.act(async () => {
      store.addReturn({ invoiceId: lastInvoiceId, customerId: CID, customerName: 'عميل',
        items: [{ productId: PID, productName: 'صنف', quantity: c.returnAfter!, unitPrice: SALE, total: c.returnAfter! * SALE }],
        total: c.returnAfter! * SALE, refundAmount: 0, date: '2026-12-09', notes: '' });
    });
  }

  const d = savedData();
  for (const inv of d.invoices.filter((i: any) => i.items.some((it: any) => it.productId === PID))) {
    for (const it of inv.items.filter((x: any) => x.productId === PID)) {
      assert.strictEqual(it.costAtSale, NEW,
        `${c.name}: تكلفة البيع في الفاتورة ${inv.number || inv.id} لازم ${NEW} — طلع ${it.costAtSale}`);
    }
  }
  const remaining = (d.inventoryLayers || [])
    .filter((l: any) => l.productId === PID && l.quantity > 0)
    .reduce((s: number, l: any) => s + l.quantity, 0);
  const soldQty = c.sales.reduce((a, b) => a + b, 0);
  const returnedQty = c.returnAfter || 0;
  assert.strictEqual(remaining, 10 - soldQty + returnedQty,
    `${c.name}: كمية المخزون بعد التصحيح — ${remaining}`);
  const badLayer = (d.inventoryLayers || []).find((l: any) => l.productId === PID && l.quantity > 0 && Math.abs(Number(l.unitCost) - NEW) > 0.001);
  assert.ok(!badLayer, `${c.name}: طبقة مخزون بالتكلفة القديمة — ${badLayer && badLayer.unitCost}`);

  // ربح الفاتورة = (سعر البيع − التكلفة الجديدة) × الكمية
  const totalQty = soldQty;
  const profit = d.invoices
    .filter((i: any) => i.items.some((it: any) => it.productId === PID))
    .reduce((s: number, i: any) => s + i.items.filter((x: any) => x.productId === PID)
      .reduce((ss: number, x: any) => ss + (SALE - (x.costAtSale ?? 0)) * x.quantity, 0), 0);
  assert.strictEqual(Math.round(profit), (SALE - NEW) * totalQty,
    `${c.name}: الربح على الورق ${(SALE - NEW) * totalQty} — طلع ${Math.round(profit)}`);
}

console.log('PASS E367: تصحيح التكلفة بيوصل لنفس التكلفة في فاتورة/فاتورتين/تلاتة + المرتجعات، والطبقة والربح مطابقين');
