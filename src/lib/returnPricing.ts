/**
 * تسعير المرتجع — دالة واحدة للشاشة وللحفظ (E26)
 * =============================================
 * الشاشة كانت بتسعّر بسعر البيع الحالي، والحفظ بيسعّر بسعر الفاتورة الأصلية،
 * فالمجموع الظاهر مش المجموع المحفوظ. دلوقتي الاتنين بيستخدموا الدالة دي.
 */
import type { Invoice, InvoiceItem, Product } from '../types';
import { sliceCostSlices, summarizeSlices } from './layerCost';
import { isKnownUnitCost } from './costs';

const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;

/**
 * B-13 (r48): توزيع صافي الفاتورة على البنود بطريقة **أكبر باقي**.
 * العيب المقاس: فاتورة ٣ × ٣٣٫٣٣ بخصم ٠٫٠١ ⇒ صافي ٩٩٫٩٨. التوزيع القديم كان
 * بيتفعّل بس لما حقل `discount` > ٠، وأي خصم على السطر (أو أي فرق بين مجموع
 * البنود وإجمالي الفاتورة) كان بيتجاهله ⇒ صافي السطر ٩٩٫٩٩ ⇒ تلات مرتجعات
 * وحدة وحدة = ٩٩٫٩٩، يعني **قرش زيادة على صافي الفاتورة**.
 * الحل: الخصم الفعلي = مجموع البنود − إجمالي الفاتورة (مهما كان مصدره)،
 * والتوزيع بأكبر باقي على مستوى القرش، فمجموع صافي البنود = إجمالي الفاتورة
 * بالقرش مهما كان التقسيم.
 */
export function effectiveNetTotal(subtotal: number, invoice: Invoice | null | undefined): number {
  const declared = Number(invoice?.total);
  const net = Number.isFinite(declared) && declared > 0
    ? declared
    : subtotal - (Number(invoice?.discount) || 0);
  if (!(subtotal > 0)) return 0;
  return Math.min(Math.max(net, 0), subtotal);
}

export function allocateLargestRemainder(values: number[], netTotal: number): number[] {
  const total = values.reduce((a, b) => a + (Number(b) || 0), 0);
  if (!(total > 0)) return values.map(() => 0);
  const cents = Math.round(netTotal * 100);
  const ideal = values.map(v => cents * ((Number(v) || 0) / total));
  const floors = ideal.map(x => Math.floor(x));
  let remainder = cents - floors.reduce((a, b) => a + b, 0);
  const order = ideal
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => (b.frac - a.frac) || (a.i - b.i));
  const out = [...floors];
  for (let k = 0; k < order.length && remainder > 0; k++) { out[order[k].i] += 1; remainder -= 1; }
  if (remainder > 0) out[0] += remainder;
  return out.map(c => c / 100);
}

/** صافي كل بند في الفاتورة بعد توزيع الخصم — أساس تقفيل المرتجعات على مستوى الفاتورة */
/**
 * E202: صافي **سطر** الفاتورة بالفهرس.
 * العيب المقاس: `invoiceLineNets` مفتاحه `productId`، ففاتورة بسطرين لنفس الصنف
 * (6@20 + 6@25 = 270) كانت بتدمج السطرين وآخر سطر يغلب، فمرتجع السطر التاني
 * بيتقص لـ30 بدل 150 ⇒ إشعار 150 على فاتورة 270 (ناقص 120).
 */
export function invoiceLineNetsByIndex(invoice: Invoice | null | undefined): Map<number, { net: number; qty: number; productId: string; unitPrice: number }> {
  const out = new Map<number, { net: number; qty: number; productId: string; unitPrice: number }>();
  const items = invoice?.items || [];
  if (!items.length) return out;
  // U-09: إجمالي السطر المخزَّن حاكم — سعر وحدة مقرّب (33.33×3=99.99)
  // كان بيضيّع قرشًا من صافي سطر إجماليه 100.
  const values = items.map(ii => {
    const stored = Number(ii.total);
    return Number.isFinite(stored) && stored > 0
      ? stored : (Number(ii.unitPrice) || 0) * (Number(ii.quantity) || 0);
  });
  const subtotal = values.reduce((a, b) => a + b, 0);
  const netTotal = effectiveNetTotal(subtotal, invoice);
  const nets = allocateLargestRemainder(values, netTotal);
  items.forEach((ii, idx) => out.set(idx, {
    net: nets[idx],
    qty: Number(ii.quantity) || 0,
    productId: ii.productId,
    unitPrice: Number(ii.unitPrice) || 0
  }));
  return out;
}

export function invoiceLineNets(invoice: Invoice | null | undefined): Map<string, { net: number; qty: number }> {
  const out = new Map<string, { net: number; qty: number }>();
  for (const [, line] of invoiceLineNetsByIndex(invoice)) {
    const prev = out.get(line.productId) || { net: 0, qty: 0 };
    out.set(line.productId, { net: round2(prev.net + line.net), qty: prev.qty + line.qty });
  }
  return out;
}

export interface PricedReturn {
  pricedItems: InvoiceItem[];
  total: number;
  totalCost: number;
}

export interface ReturnPricingOptions {
  alreadyReturnedByLine?: Map<number, number>;
  alreadyReturnedQtyByLine?: Map<number, number>;
  /** 1.7.46: فواتير العميل نفسه — لتكلفة المرتجع غير المرتبط من سطور بيعه */
  customerInvoices?: Invoice[];
  /** 1.7.46: مرتجعات العميل السابقة (مرتبطة وغير مرتبطة) — دفتر استهلاك التكلفة */
  priorReturns?: any[];
  /** حدّ تاريخ المرتجع: فاتورة/مرتجع بعده لا يدخل اقتراحًا ولا تكلفة ولا سقفًا */
  asOfDate?: string;
}

export interface ReturnedLineTotals { qty: number; value: number }

/**
 * B2 (U-018/U-100): المرتجع السابق على كل سطر فاتورة — **مجمّعًا**، شاملًا
 * البنود القديمة بلا `lineIndex`.
 *
 * العيب: سقف الشاشة كان بياخد أول بند مطابق من كل مرتجع سابق (`find`)، والقديم
 * بلا فهرس كان خارج سقف سطر بعينه أصلًا، فالسطر المستنفد يبان متاحًا.
 * القاعدة: الصريح بفهرسه، والقديم يتوزّع ترتيبيًا على سطور صنفه: مطابقة السعر
 * (قبل الخصم أو صافي الوحدة) أولًا ثم أول سطر فيه متاح، ويتقسم على أكتر من
 * سطر لو كميته أكبر من متاح سطر واحد — الكمية والقيمة معًا، بلا عدّ مزدوج.
 */
export function returnedByLine(
  invoice: Invoice | null | undefined,
  savedReturns: any[] | undefined
): Map<number, ReturnedLineTotals> {
  const out = new Map<number, ReturnedLineTotals>();
  const items = invoice?.items || [];
  if (!invoice || !items.length) return out;
  const nets = invoiceLineNetsByIndex(invoice);
  const add = (idx: number, qty: number, value: number) => {
    const prev = out.get(idx) || { qty: 0, value: 0 };
    out.set(idx, { qty: prev.qty + qty, value: round2(prev.value + value) });
  };
  const active = (savedReturns || [])
    .filter((r: any) => r && !r.cancelledAt && r.invoiceId === invoice.id && r.dataDamaged !== true)
    .slice()
    .sort((a: any, b: any) => String(a.date || '').localeCompare(String(b.date || ''))
      || String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      || String(a.id || '').localeCompare(String(b.id || '')));
  const legacy: any[] = [];
  for (const ret of active) {
    for (const it of ret.items || []) {
      const idx = Number.isInteger(it?.lineIndex) ? Number(it.lineIndex) : -1;
      if (idx >= 0 && idx < items.length && items[idx].productId === it.productId) {
        add(idx, Number(it.quantity) || 0, Number(it.total) || 0);
      } else if (idx < 0) legacy.push(it);
    }
  }
  for (const it of legacy) {
    let qtyLeft = Number(it.quantity) || 0;
    let valueLeft = Number(it.total) || 0;
    if (!(qtyLeft > 0)) continue;
    const candidates = items
      .map((line, idx) => ({ line, idx }))
      .filter(({ line }) => line.productId === it.productId);
    if (!candidates.length) continue;
    const unit = Number(it.unitPrice) || (qtyLeft > 0 ? valueLeft / qtyLeft : 0);
    const exact = candidates.filter(({ line, idx }) => {
      const netUnit = nets.get(idx) && nets.get(idx)!.qty > 0 ? nets.get(idx)!.net / nets.get(idx)!.qty : 0;
      return Math.abs((Number(line.unitPrice) || 0) - unit) < 0.005 || Math.abs(netUnit - unit) < 0.005;
    });
    const ordered = [...exact, ...candidates.filter(c => !exact.includes(c))];
    for (const { line, idx } of ordered) {
      if (qtyLeft <= 0.00001) break;
      const room = Math.max(0, (Number(line.quantity) || 0) - (out.get(idx)?.qty || 0));
      if (room <= 0.00001) continue;
      const take = Math.min(room, qtyLeft);
      const isLastPiece = take >= qtyLeft - 0.00001;
      const value = isLastPiece ? valueLeft : round2(valueLeft * (take / qtyLeft));
      add(idx, take, value);
      qtyLeft -= take;
      valueLeft = round2(valueLeft - value);
    }
    if (qtyLeft > 0.00001) add(ordered[0].idx, qtyLeft, valueLeft); // فوق السطر: يفضل محسوبًا لا يختفي
  }
  return out;
}

export interface LastCustomerSalePrice {
  /** صافي سعر الوحدة بعد خصم الفاتورة — نفس أساس سقف unlinkedReturnCaps */
  unitPrice: number;
  /** U-09: صافي سطر البيع وكمية السطر — الإجمالي الحاكم للكسري */
  lineNet: number;
  lineQty: number;
  exactUnitPrice: number;
  invoiceId: string;
  invoiceNumber: string;
  date: string;
  lineIndex: number;
}

/**
 * 1.7.46 (قاعدة المالك 2026-12-20، لكل البرامج): سعر المرتجع غير المرتبط
 * يأتي من **آخر فاتورة بيع سابقة للعميل نفسه للصنف نفسه** ويُعرض على صاحب
 * المحل قبل الحفظ ليؤكّده أو يعدّله — لا من سعر بيع اليوم أبدًا.
 * «آخر» = الأحدث تاريخًا ثم إنشاءً ثم معرّفًا؛ داخل الفاتورة آخر سطر للصنف.
 * السعر = صافي الوحدة بعد توزيع خصم الفاتورة (invoiceLineNetsByIndex)، وهو
 * سعر البيع الفعلي ونفس أساس سقف القيمة التاريخية، فالاقتراح لا يصطدم
 * بالسقف بسبب الخصم. الفواتير التالفة وسطور الصافي الصفري لا تُقترح.
 */
export function lastCustomerSalePrice(
  invoices: Invoice[] | undefined,
  customerId: string,
  productId: string,
  asOfDate?: string
): LastCustomerSalePrice | null {
  let best: (LastCustomerSalePrice & { stamp: string }) | null = null;
  for (const invoice of invoices || []) {
    if (!invoice || (invoice as any).dataDamaged === true) continue;
    if (asOfDate && String((invoice as any).date || '').slice(0, 10) > asOfDate) continue;
    if (String((invoice as any).customerId || '') !== String(customerId || '')) continue;
    // حدّ تاريخ المرتجع: فاتورة بعده لم تحدث وقت المرتجع فلا تُقترح
    if (asOfDate && String((invoice as any).date || '').slice(0, 10) > asOfDate) continue;
    const nets = invoiceLineNetsByIndex(invoice);
    (invoice.items || []).forEach((line: any, idx: number) => {
      if (!line || String(line.productId || '') !== String(productId || '')) return;
      const net = nets.get(idx);
      if (!net || !(net.qty > 0) || !(net.net > 0)) return;
      const unitPrice = round2(net.net / net.qty);
      if (!(unitPrice > 0)) return;
      const stamp = `${String((invoice as any).date || '')}|${String((invoice as any).createdAt || '')}|${String(invoice.id || '')}|${String(idx).padStart(6, '0')}`;
      if (!best || stamp > best.stamp) {
        best = {
          unitPrice, lineNet: net.net, lineQty: net.qty, exactUnitPrice: net.net / net.qty,
          invoiceId: String(invoice.id || ''),
          invoiceNumber: String((invoice as any).number || ''),
          date: String((invoice as any).date || '').slice(0, 10),
          lineIndex: idx, stamp
        };
      }
    });
  }
  if (!best) return null;
  const found: LastCustomerSalePrice & { stamp: string } = best;
  return {
    unitPrice: found.unitPrice, lineNet: found.lineNet, lineQty: found.lineQty,
    exactUnitPrice: found.exactUnitPrice, invoiceId: found.invoiceId,
    invoiceNumber: found.invoiceNumber, date: found.date, lineIndex: found.lineIndex
  };
}

interface SaleLineLot {
  invoice: Invoice;
  lineIndex: number;
  line: any;
  qty: number;
  netUnit: number;
  consumed: number;
}

/** شرائح تكلفة سطر بيع: المحفوظة كما هي، والقديم بلا شرائح يُبنى من معروفه/مجهوله بلا اختراع */
function saleLineSlices(line: any, invoiceDate: string): any[] {
  if (Array.isArray(line?.costSlices) && line.costSlices.length) {
    // M-007: المجهول أولًا — نفس ترتيب المرتجع المرتبط
    return [...line.costSlices].sort((a: any, b: any) =>
      (isKnownUnitCost(a.unitCost, a.costZeroKnown, a.costUnknown) ? 1 : 0) - (isKnownUnitCost(b.unitCost, b.costZeroKnown, b.costUnknown) ? 1 : 0));
  }
  const lineQty = Number(line?.quantity) || 0;
  if (!(lineQty > 0)) return [];
  const shortfall = Math.min(lineQty, Math.max(0, Number(line.costShortfallQty) || 0));
  let knownQty = Math.min(lineQty, Math.max(0, Number(line.knownQty) || 0));
  let knownTotal = Math.max(0, Number(line.knownCostTotal) || 0);
  if (!(knownQty > 0 && (knownTotal > 0 || line.costZeroKnown === true)) && Number(line.costAtSale) > 0 && shortfall < lineQty) {
    knownQty = lineQty - shortfall;
    knownTotal = knownQty * Number(line.costAtSale);
  }
  if (!(knownQty > 0) && line.costZeroKnown === true && Number(line.costAtSale) === 0 && shortfall < lineQty) {
    knownQty = lineQty - shortfall;
    knownTotal = 0;
  }
  const unknownQty = Math.max(0, lineQty - knownQty);
  const slices: any[] = [];
  if (unknownQty > 0.00001) slices.push({ quantity: unknownQty, unitCost: null, date: invoiceDate });
  if (knownQty > 0.00001 && (knownTotal > 0 || line.costZeroKnown === true)) {
    slices.push({ quantity: knownQty, unitCost: knownTotal / knownQty, date: invoiceDate,
      ...(knownTotal === 0 ? { costZeroKnown: true } : {}) });
  } else if (knownQty > 0.00001) {
    slices.push({ quantity: knownQty, unitCost: null, date: invoiceDate });
  }
  return slices;
}

export interface UnlinkedCostAllocation {
  costSlices: any[];
  knownQty: number;
  knownCostTotal: number;
  unknownQty: number;
  /** تاريخ أقدم فاتورة بيع مصدر — الطبقة الراجعة بتاريخ بيعها لا اليوم */
  sourceDate: string;
}

/**
 * 1.7.46: تكلفة المرتجع غير المرتبط موروثة من لقطات بيع العميل نفسه.
 * مثال المالك: تكلفة 100، بيع 5×300، مرتجع 2 غير مرتبط ⇒ تكلفة مرتجعات
 * 200 والربح 600 بالضبط (كان: تكلفة مجهولة وربح معروف 1000).
 *
 * الترتيب الثابت الموثق: سطور بيع العميل للصنف — مطابقة صافي سعر وحدة
 * المرتجع أولًا، ثم الأقدم فاتورةً (تاريخ/إنشاء/معرّف) ثم فهرس السطر؛
 * وداخل السطر شرائح التكلفة بمجهولها أولًا (M-007 كالمرتبط).
 * دفتر الاستهلاك: المرتجعات السابقة المرتبطة تُخصم من سطور فاتورتها
 * (returnedByLine شامل القديم بلا فهرس)، وغير المرتبطة تُعاد بنفس قاعدة
 * التخصيص بسعرها هي، وبنود المرتجع الحالي تستهلك تراكميًا — فلا تُخصَّص
 * نفس الوحدة مرتين. ما لا تاريخ بيع/تكلفة له يبقى مجهولًا مسمّى، ولا
 * يُخترع بسعر شراء/بيع اليوم.
 */
export function allocateUnlinkedReturnCosts(
  customerInvoices: Invoice[] | undefined,
  priorReturnsIn: any[] | undefined,
  items: InvoiceItem[],
  asOfDate?: string
): UnlinkedCostAllocation[] {
  const invoices = (customerInvoices || []).filter(inv => inv && (inv as any).dataDamaged !== true
    && (!asOfDate || String((inv as any).date || '').slice(0, 10) <= asOfDate));
  // سابق بعد تاريخ المرتجع لم يستهلك شيئًا وقتها — خارج إعادة التشغيل
  const priorReturns = (priorReturnsIn || []).filter((r: any) =>
    !asOfDate || String(r?.date || '').slice(0, 10) <= asOfDate);
  const lotsByProduct = new Map<string, SaleLineLot[]>();
  const lotsFor = (productId: string): SaleLineLot[] => {
    let lots = lotsByProduct.get(productId);
    if (lots) return lots;
    lots = [];
    const sorted = [...invoices].sort((a: any, b: any) =>
      String(a.date || '').localeCompare(String(b.date || ''))
      || String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      || String(a.id || '').localeCompare(String(b.id || '')));
    for (const invoice of sorted) {
      const nets = invoiceLineNetsByIndex(invoice);
      (invoice.items || []).forEach((line: any, idx: number) => {
        if (!line || String(line.productId || '') !== String(productId)) return;
        const qty = Number(line.quantity) || 0;
        if (!(qty > 0)) return;
        const net = nets.get(idx);
        lots!.push({
          invoice, lineIndex: idx, line, qty,
          netUnit: net && net.qty > 0 ? net.net / net.qty : (Number(line.unitPrice) || 0),
          consumed: 0
        });
      });
    }
    // دفتر السابق المرتبط: كمية كل سطر فاتورة مستهلكة بمرتجعاتها
    for (const invoice of sorted) {
      const byLine = returnedByLine(invoice, priorReturns);
      for (const [idx, totals] of byLine) {
        const lot = lots.find(l => l.invoice.id === invoice.id && l.lineIndex === idx);
        if (lot) lot.consumed = Math.min(lot.qty, Math.max(lot.consumed, totals.qty));
      }
    }
    lotsByProduct.set(productId, lots);
    return lots;
  };
  const allocate = (productId: string, unitPrice: number, quantity: number): UnlinkedCostAllocation => {
    const lots = lotsFor(productId);
    const priceMatch = (lot: SaleLineLot) =>
      Math.abs(lot.netUnit - unitPrice) < 0.005 || Math.abs((Number(lot.line.unitPrice) || 0) - unitPrice) < 0.005;
    const ordered = [...lots.filter(priceMatch), ...lots.filter(l => !priceMatch(l))];
    let left = Math.max(0, quantity);
    const slices: any[] = [];
    let sourceDate = '';
    for (const lot of ordered) {
      if (left <= 0.00001) break;
      const free = Math.max(0, lot.qty - lot.consumed);
      if (free <= 0.00001) continue;
      const take = Math.min(free, left);
      const part = sliceCostSlices(
        saleLineSlices(lot.line, String((lot.invoice as any).date || '').slice(0, 10)),
        lot.consumed, take);
      slices.push(...part);
      if (!sourceDate) sourceDate = String((lot.invoice as any).date || '').slice(0, 10);
      lot.consumed += take;
      left -= take;
    }
    if (left > 0.00001) slices.push({ quantity: Math.round(left * 10000) / 10000, unitCost: null, date: '' });
    const sum = summarizeSlices(slices);
    return {
      costSlices: slices, knownQty: sum.knownQty,
      knownCostTotal: sum.knownCostTotal, unknownQty: sum.unknownQty, sourceDate
    };
  };
  // إعادة تشغيل المرتجعات السابقة غير المرتبطة بنفس القاعدة وبسعر كل منها
  const priorUnlinked = (priorReturns || [])
    .filter((r: any) => r && !r.cancelledAt && r.dataDamaged !== true && !r.invoiceId)
    .slice()
    .sort((a: any, b: any) => String(a.date || '').localeCompare(String(b.date || ''))
      || String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      || String(a.id || '').localeCompare(String(b.id || '')));
  for (const ret of priorUnlinked) {
    for (const it of ret.items || []) {
      const qty = Number(it.quantity) || 0;
      if (qty > 0) allocate(String(it.productId || ''), Number(it.unitPrice) || 0, qty);
    }
  }
  return (items || []).map(item =>
    allocate(String(item.productId || ''), Number(item.unitPrice) || 0, Number(item.quantity) || 0));
}


/**
 * U-09: قيمة مرتجع غير مرتبط من دفعات بيع العميل نفسها — **الإجمالي حاكم**.
 * سطر صافيّه 100 على 3 وحدات: سعر الوحدة المقرّب 33.33×3=99.99 يخسر قرشًا.
 * هنا كل قطعة بقيمتها التناسبية بالقرش، والقطعة اللي بتقفل دفعة البيع
 * تاخد باقيها بالظبط (33.33+33.33+33.34=100)، وسعر الوحدة المعروض تقريبي.
 * السابق المرتبط يخصم من دفعته، وغير المرتبط يُعاد بنفس القاعدة بقيمته
 * الفعلية، والشقيق في نفس النموذج يستهلك تراكميًا.
 */
export function allocateUnlinkedReturnValues(
  customerInvoices: Invoice[] | undefined,
  priorReturnsIn: any[] | undefined,
  items: InvoiceItem[],
  asOfDate?: string
): { total: number; unitPrice: number }[] {
  interface ValueLot { invoiceId: string; lineIndex: number; productId: string; qty: number; net: number; qtyLeft: number; valueLeft: number; date: string; createdAt: string }
  const invoices = (customerInvoices || []).filter(inv => inv && (inv as any).dataDamaged !== true
    && (!asOfDate || String((inv as any).date || '').slice(0, 10) <= asOfDate));
  const priorReturns = (priorReturnsIn || []).filter((r: any) =>
    !asOfDate || String(r?.date || '').slice(0, 10) <= asOfDate);
  const lotsByProduct = new Map<string, ValueLot[]>();
  const lotsFor = (productId: string): ValueLot[] => {
    let lots = lotsByProduct.get(productId);
    if (lots) return lots;
    lots = [];
    const sorted = [...invoices].sort((a: any, b: any) =>
      String(a.date || '').localeCompare(String(b.date || ''))
      || String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      || String(a.id || '').localeCompare(String(b.id || '')));
    for (const invoice of sorted) {
      for (const [idx, net] of invoiceLineNetsByIndex(invoice)) {
        if (String(net.productId) !== String(productId) || !(net.qty > 0)) continue;
        lots.push({ invoiceId: String(invoice.id), lineIndex: idx, productId, qty: net.qty, net: net.net,
          qtyLeft: net.qty, valueLeft: net.net, date: String((invoice as any).date || ''), createdAt: String((invoice as any).createdAt || '') });
      }
    }
    for (const invoice of sorted) {
      const byLine = returnedByLine(invoice, priorReturns);
      for (const [idx, totals] of byLine) {
        const lot = lots.find(l => l.invoiceId === String(invoice.id) && l.lineIndex === idx);
        if (!lot) continue;
        lot.qtyLeft = Math.max(0, lot.qty - totals.qty);
        lot.valueLeft = round2(Math.max(0, lot.net - totals.value));
      }
    }
    lotsByProduct.set(productId, lots);
    return lots;
  };
  const allocate = (productId: string, unitPrice: number, quantity: number, actualTotal?: number): number => {
    const lots = lotsFor(productId);
    const priceMatch = (lot: ValueLot) => lot.qty > 0
      && Math.abs(lot.net / lot.qty - unitPrice) < 0.005;
    const ordered = [...lots.filter(priceMatch), ...lots.filter(l => !priceMatch(l))];
    let left = Math.max(0, quantity);
    let total = 0;
    let actualLeft = actualTotal;
    for (const lot of ordered) {
      if (left <= 0.00001) break;
      if (lot.qtyLeft <= 0.00001) continue;
      const take = Math.min(lot.qtyLeft, left);
      const closesLot = take >= lot.qtyLeft - 0.00001;
      let value: number;
      if (actualLeft != null) {
        value = take >= left - 0.00001 ? actualLeft : round2(actualTotal! * (take / quantity));
        value = Math.min(value, lot.valueLeft);
        actualLeft = round2(actualLeft - value);
      } else {
        value = closesLot ? lot.valueLeft : Math.min(round2(lot.net * take / lot.qty), lot.valueLeft);
      }
      lot.qtyLeft = Math.max(0, lot.qtyLeft - take);
      lot.valueLeft = round2(Math.max(0, lot.valueLeft - value));
      total = round2(total + value);
      left -= take;
    }
    if (left > 0.00001) {
      // بلا دفعة بيع باقية: قيمة الوحدة المؤكدة كما هي (يدوية/سقف يفحص بره)
      total = round2(total + (actualLeft != null ? actualLeft : round2(unitPrice * left)));
    }
    return total;
  };
  const priorUnlinked = (priorReturns || [])
    .filter((r: any) => r && !r.cancelledAt && r.dataDamaged !== true && !r.invoiceId)
    .slice()
    .sort((a: any, b: any) => String(a.date || '').localeCompare(String(b.date || ''))
      || String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      || String(a.id || '').localeCompare(String(b.id || '')));
  for (const ret of priorUnlinked) {
    for (const it of ret.items || []) {
      const qty = Number(it.quantity) || 0;
      if (qty > 0) allocate(String(it.productId || ''), Number(it.unitPrice) || 0, qty,
        Number(it.total) || round2((Number(it.unitPrice) || 0) * qty));
    }
  }
  return (items || []).map(item => {
    const qty = Number(item.quantity) || 0;
    const total = allocate(String(item.productId || ''), Number(item.unitPrice) || 0, qty);
    return { total, unitPrice: qty > 0 ? round2(total / qty) : Number(item.unitPrice) || 0 };
  });
}

export function priceReturnItems(
  items: InvoiceItem[],
  invoice: Invoice | null | undefined,
  _products: Product[] = [],
  options: ReturnPricingOptions = {}
): PricedReturn {
  const invItems = invoice?.items || [];
  const subtotal = invItems.reduce((s, ii) => s + (Number(ii.unitPrice) || 0) * (Number(ii.quantity) || 0), 0);
  const netByIndex = new Map<number, { net: number; qty: number }>();
  if (invItems.length && subtotal > 0) {
    for (const [idx, line] of invoiceLineNetsByIndex(invoice)) netByIndex.set(idx, { net: line.net, qty: line.qty });
  }
  // B2 (U-022/U-054/U-100): التقفيل **ترتيبي مجمّع**: السابق + الشقيق في نفس
  // النموذج/إعادة التسعير بيتحسبوا قبل كل بند. كان كل بند بيتقارن بنفس السقف
  // لوحده: بندا 1+1 على صافي 0.05 طلعوا 0.06، وبندا 1+2 على 100 طلعوا 99.99،
  // وإعادة تسعير مرتجعين بعد خصم طلعت 100.03.
  const cumQty = new Map<number, number>(options.alreadyReturnedQtyByLine || []);
  const cumValue = new Map<number, number>(options.alreadyReturnedByLine || []);
  // 1.7.46: غير المرتبط بتكلفة سطور بيع العميل نفسه (شاشة وحفظ من مصدر واحد)
  const unlinkedCosts = (!invoice && options.customerInvoices)
    ? allocateUnlinkedReturnCosts(options.customerInvoices, options.priorReturns, items || [], options.asOfDate)
    : null;
  // U-09: قيمة غير المرتبط من دفعات البيع (إجمالي حاكم) ما لم يعدّلها
  // صاحب المحل يدويًا — المعدّلة إجماليها سعر الوحدة المؤكد × الكمية.
  const unlinkedValues = (!invoice && options.customerInvoices)
    ? allocateUnlinkedReturnValues(options.customerInvoices, options.priorReturns, items || [], options.asOfDate)
    : null;

  const pricedItems = (items || []).map((item, itemIdx) => {
    const qty = Number(item.quantity) || 0;
    const ownIdx = Number.isInteger((item as any).lineIndex) ? Number((item as any).lineIndex) : -1;
    const ownIdxValid = ownIdx >= 0 && ownIdx < invItems.length
      && invItems[ownIdx].productId === item.productId;
    let invIdx = ownIdxValid ? ownIdx : -1;
    if (invIdx < 0) {
      const candidates = invItems
        .map((ii, idx) => ({ ii, idx }))
        .filter(({ ii }) => ii.productId === item.productId);
      const roomOf = (idx: number) => (Number(invItems[idx]?.quantity) || 0) - (cumQty.get(idx) || 0);
      const exact = candidates.filter(({ ii }) =>
        Math.abs((Number(ii.unitPrice) || 0) - (Number(item.unitPrice) || 0)) < 0.005);
      // بلا فهرس: مطابقة سعر فيها متاح، ثم أي سطر فيه متاح (القديم التاني يروح
      // للسطر التاني لا يقع على الأول المستنفد)، ثم أول مطابقة/أول سطر.
      invIdx = (exact.find(({ idx }) => roomOf(idx) > 0.00001)
        || candidates.find(({ idx }) => roomOf(idx) > 0.00001)
        || exact[0] || candidates[0])?.idx ?? -1;
    }
    const invItem = invIdx >= 0 ? invItems[invIdx] : undefined;
    const share = invIdx >= 0 ? netByIndex.get(invIdx) : undefined;
    let unitPrice = invItem
      ? (share && share.qty > 0 ? round2(share.net / share.qty) : invItem.unitPrice)
      : item.unitPrice;
    // B2: تقفيل ترتيبي مجمّع للقيمة (سابق + شقيق) — بلا قرش زائد.
    const beforeQty = invIdx >= 0 ? (cumQty.get(invIdx) || 0) : 0;
    // إجمالي البند من صافي السطر تناسبيًا بالقرش، لا سعر وحدة مقرّب × كمية:
    // 2 من سطر صافيّه 2060/12 = 343.33 لا 171.67×2=343.34.
    let total = round2(unitPrice * qty);
    if (share && invIdx >= 0) {
      const beforeValue = cumValue.get(invIdx) || 0;
      const remaining = round2(Math.max(0, share.net - beforeValue));
      const closesLine = beforeQty + qty >= share.qty - 0.00001;
      // قيمة البند تناسبيًا من صافي السطر بالقرش (لا سعر وحدة مقرّب × كمية:
      // 343.33 لا 343.34)، واللي بيقفل السطر ياخد الباقي فالمجموع = الصافي.
      const proportional = round2(share.net * qty / share.qty);
      total = closesLine ? remaining : Math.min(proportional, remaining);
      cumQty.set(invIdx, beforeQty + qty);
      cumValue.set(invIdx, round2(beforeValue + total));
    } else if (!invItem && (item as any).totalIsGoverning === true && Number(item.total) > 0) {
      // U-09: إجمالي صريح حاكم — لا يعاد حسابه من سعر وحدة مقرّب
      total = round2(Number(item.total));
      if (qty > 0) unitPrice = round2(total / qty);
    } else if (!invItem && unlinkedValues && (item as any).priceManual !== true) {
      total = unlinkedValues[itemIdx].total;
      unitPrice = unlinkedValues[itemIdx].unitPrice;
    }
    // B4: شرائح التكلفة بالمصدر تنتقل بتتابع الاستهلاك متخطية السابق والشقيق؛
    // والقديم بلا شرائح توزيع تناسبي لا يضيّع المعروف ولا يخترع مجهولًا معروفًا.
    let costSlices: any[] | undefined;
    let knownQty = 0;
    let knownCostTotal = 0;
    if (invItem && Array.isArray((invItem as any).costSlices) && (invItem as any).costSlices.length) {
      // M-007 (قرار المالك ١٨ ديسمبر ٢٠٢٦): المرتجع يتخصص للمجهول
      // التكلفة أولًا، ثم المعروف — ترتيب ثابت للمرتجعات المتتالية.
      const orderedSlices = [...(invItem as any).costSlices].sort((a: any, b: any) =>
        (isKnownUnitCost(a.unitCost, a.costZeroKnown, a.costUnknown) ? 1 : 0) - (isKnownUnitCost(b.unitCost, b.costZeroKnown, b.costUnknown) ? 1 : 0));
      costSlices = sliceCostSlices(orderedSlices, beforeQty, qty);
      const sum = summarizeSlices(costSlices as any);
      knownQty = sum.knownQty; knownCostTotal = sum.knownCostTotal;
    } else if (invItem) {
      const lineQty = Number(invItem.quantity) || 0;
      const ratio = lineQty > 0 ? Math.min(1, qty / lineQty) : 0;
      const shortfall = Math.min(lineQty, Math.max(0, Number(invItem.costShortfallQty) || 0));
      let lineKnownQty = Math.min(lineQty, Math.max(0, Number((invItem as any).knownQty) || 0));
      let lineKnownTotal = Math.max(0, Number((invItem as any).knownCostTotal) || 0);
      if (!(lineKnownQty > 0 && (lineKnownTotal > 0 || (invItem as any).costZeroKnown === true)) && Number(invItem.costAtSale) > 0 && shortfall < lineQty) {
        lineKnownQty = lineQty - shortfall;
        lineKnownTotal = lineKnownQty * Number(invItem.costAtSale);
      }
      if (!(lineKnownQty > 0) && (invItem as any).costZeroKnown === true && Number(invItem.costAtSale) === 0 && shortfall < lineQty) {
        lineKnownQty = lineQty - shortfall;
        lineKnownTotal = 0;
      }
      // M-007: بلا شرائح كمان المجهول أولًا (مع خصم مرتجع سابق استهلكه).
      const lineUnknownQty = Math.max(0, lineQty - lineKnownQty);
      const unknownLeft = Math.max(0, lineUnknownQty - beforeQty);
      const returnUnknown = Math.min(qty, unknownLeft);
      knownQty = Math.max(0, qty - returnUnknown);
      knownCostTotal = lineKnownQty > 0 ? lineKnownTotal * (knownQty / lineKnownQty) : 0;
      void ratio;
    } else if (unlinkedCosts) {
      const alloc = unlinkedCosts[itemIdx];
      costSlices = alloc.costSlices;
      knownQty = alloc.knownQty;
      knownCostTotal = alloc.knownCostTotal;
    } else if (Number((item as any).knownQty) > 0 && (Number((item as any).knownCostTotal) > 0 || (item as any).costZeroKnown === true)) {
      knownQty = Math.min(qty, Number((item as any).knownQty));
      knownCostTotal = Number((item as any).knownCostTotal);
      costSlices = (item as any).costSlices;
    } else if (isKnownUnitCost(item.costAtSale, (item as any).costZeroKnown, (item as any).costUnknown)) {
      knownQty = qty; knownCostTotal = Number(item.costAtSale) * qty;
    }
    const unknownQty = Math.max(0, qty - knownQty);
    let costAtSale: number | null = null;
    const zeroKnownAll = unknownQty <= 0.00001 && qty > 0 && knownCostTotal === 0 && knownQty > 0.00001;
    if (unknownQty <= 0.00001 && qty > 0 && (knownCostTotal > 0 || zeroKnownAll)) {
      knownQty = qty;
      costAtSale = invItem?.costAtSale != null && Number(invItem.costAtSale) > 0 && !costSlices?.length
        ? Number(invItem.costAtSale) : knownCostTotal / qty;
      if (!costSlices?.length) knownCostTotal = costAtSale * qty;
    }
    const out: any = { ...item, unitPrice, total, costAtSale, lineIndex: invIdx >= 0 ? invIdx : undefined };
    if (!invItem) out.totalIsGoverning = true; // U-09
    if (zeroKnownAll) out.costZeroKnown = true; else if (knownCostTotal > 0) delete out.costZeroKnown;
    if (costSlices?.length) out.costSlices = costSlices; else delete out.costSlices;
    if (knownQty > 0) { out.knownQty = knownQty; out.knownCostTotal = knownCostTotal; }
    else { delete out.knownQty; delete out.knownCostTotal; }
    if (unknownQty > 0.00001) { out.costShortfallQty = unknownQty; out.costUnknown = true; }
    else { delete out.costShortfallQty; delete out.costUnknown; }
    return out;
  });
  return {
    pricedItems,
    total: round2(pricedItems.reduce((s, i) => s + i.total, 0)),
    totalCost: pricedItems.reduce((s, i: any) => s + (Number(i.knownCostTotal) || 0), 0)
  };
}

/**
 * B-15: اللي بيتحفظ هو السطور بعد التسعير بنفس اختيار العميل/الفاتورة الحالي،
 * والمعروض في الشاشة هو نفسه المحفوظ (نفس الدالة ونفس السابق المجمّع).
 */
export function buildReturnSave(
  items: InvoiceItem[],
  invoice: Invoice | null | undefined,
  products: Product[] = [],
  options: ReturnPricingOptions = {}
): PricedReturn {
  const priced = priceReturnItems(items, invoice, products, options);
  const total = round2(priced.pricedItems.reduce((s, i) => s + (Number(i.total) || 0), 0));
  return { ...priced, total };
}

/**
 * B2 (U-077) + 1.7.46 (قاعدة المالك): فك ربط المرتجع بفاتورته — يتشال
 * `lineIndex` وتكلفة سطر الفاتورة، والسعر **لا** يرجع لسعر بيع اليوم:
 * يُقترح من آخر فاتورة بيع سابقة للعميل للصنف نفسه، وبلا فاتورة سابقة
 * يبقى صفرًا موسومًا `priceManual` ليطلب صاحب المحل قيمة يدوية قبل الحفظ
 * (المتجر يرفض الصفر). الشاشة بتأكّد بالقيمتين قبل التنفيذ.
 */
export function unlinkReturnItems(
  items: InvoiceItem[],
  customerInvoices: Invoice[] = [],
  customerId = '',
  asOfDate?: string
): InvoiceItem[] {
  return (items || []).map((it: any) => {
    const last = lastCustomerSalePrice(customerInvoices, customerId, it.productId, asOfDate);
    const price = last ? last.unitPrice : 0;
    const qty = Number(it.quantity) || 0;
    // U-09: قفل سطر البيع كله بإجماليه الصافي، لا بسعر وحدة مقرّب × كمية
    const governingTotal = last
      ? (Math.abs(qty - last.lineQty) <= 0.00001 ? last.lineNet : round2(last.lineNet * qty / last.lineQty))
      : round2(price * qty);
    const out: any = { ...it, unitPrice: qty > 0 && last ? round2(governingTotal / qty) : price,
      total: governingTotal, totalIsGoverning: true };
    if (last) {
      out.priceSourceInvoiceNumber = last.invoiceNumber;
      out.priceSourceDate = last.date;
      delete out.priceManual;
    } else {
      out.priceManual = true;
      delete out.priceSourceInvoiceNumber;
      delete out.priceSourceDate;
    }
    delete out.lineIndex;
    delete out.costAtSale;
    delete out.knownQty;
    delete out.knownCostTotal;
    delete out.costSlices;
    delete out.costShortfallQty;
    delete out.costUnknown;
    delete out.costZeroKnown;
    return out;
  });
}

export interface UnlinkedProductCap {
  productId: string;
  name: string;
  requestedQty: number;
  requestedValue: number;
  availableQty: number;
  /** أقصى قيمة تاريخية صافية للكمية المطلوبة (بعد خصم فواتيرها) */
  maxValue: number;
}

/**
 * B2 (U-028): سقف المرتجع غير المرتبط من **التاريخي الصافي** لا سعر اليوم.
 *
 * كان سقف قيمة الصنف = إجمالي سطوره قبل خصم الفاتورة، ولكل بند لوحده:
 * شراء 10@100 وإرجاع 1 بسعر اليوم 1000 يمر، وتقسيم 600+600 على مشتريات
 * صنف 1000 يمر. هنا: كل سطر شراء «دفعة» بصافيها بعد الخصم، المرتجعات
 * السابقة تستهلك دفعاتها (المربوط بسطره، وغير المرتبط بالأعلى سعرًا أولًا
 * تحفّظًا)، والسقف للكمية المطلوبة مجمّعة لكل صنف = أعلى دفعات باقية.
 */
export function unlinkedReturnCaps(
  invoices: Invoice[] | undefined,
  prevReturns: any[] | undefined,
  items: InvoiceItem[] | undefined,
  asOfDate?: string
): UnlinkedProductCap[] {
  interface Lot { invoiceId: string; lineIndex: number; productId: string; qty: number; value: number }
  const lots: Lot[] = [];
  for (const invoice of invoices || []) {
    if (!invoice || (invoice as any).dataDamaged === true) continue;
    for (const [idx, net] of invoiceLineNetsByIndex(invoice)) {
      if (net.qty > 0) lots.push({ invoiceId: invoice.id, lineIndex: idx, productId: net.productId, qty: net.qty, value: net.net });
    }
  }
  const unitOf = (lot: Lot) => lot.qty > 0 ? lot.value / lot.qty : 0;
  const consume = (candidates: Lot[], qtyIn: number, valueIn: number) => {
    let qtyLeft = qtyIn;
    let valueLeft = valueIn;
    for (const lot of candidates) {
      if (qtyLeft <= 0.00001) break;
      if (lot.qty <= 0.00001) continue;
      const take = Math.min(lot.qty, qtyLeft);
      const lotValue = take >= lot.qty - 0.00001 ? lot.value : lot.value * (take / lot.qty);
      const charged = take >= qtyLeft - 0.00001 ? valueLeft : valueIn * (take / qtyIn);
      lot.qty -= take;
      lot.value = Math.max(0, lot.value - Math.max(lotValue, Math.min(charged, lot.value)));
      qtyLeft -= take;
      valueLeft -= charged;
    }
  };
  const active = (prevReturns || []).filter((r: any) => r && !r.cancelledAt && r.dataDamaged !== true
    && (!asOfDate || String(r.date || '').slice(0, 10) <= asOfDate));
  for (const ret of active) {
    for (const it of ret.items || []) {
      const qty = Number(it.quantity) || 0;
      const value = Number(it.total) || 0;
      if (!(qty > 0)) continue;
      const idx = Number.isInteger(it?.lineIndex) ? Number(it.lineIndex) : -1;
      let candidates: Lot[];
      if (ret.invoiceId && idx >= 0) {
        candidates = lots.filter(l => l.invoiceId === ret.invoiceId && l.lineIndex === idx && l.productId === it.productId);
      } else if (ret.invoiceId) {
        candidates = lots.filter(l => l.invoiceId === ret.invoiceId && l.productId === it.productId)
          .sort((a, b) => unitOf(b) - unitOf(a));
      } else {
        candidates = lots.filter(l => l.productId === it.productId)
          .sort((a, b) => unitOf(b) - unitOf(a));
      }
      if (!candidates.length) {
        // مرتجع سابق مرتبط بفاتورة مش موجودة في مشتريات العميل الحالية:
        // كميته تفضل مستهلكة من دفعات الصنف، لا تعود متاحة مرة تانية.
        candidates = lots.filter(l => l.productId === it.productId).sort((a, b) => unitOf(b) - unitOf(a));
      }
      consume(candidates, qty, value);
    }
  }
  const requested = new Map<string, { name: string; qty: number; value: number }>();
  for (const it of items || []) {
    const prev = requested.get(it.productId) || { name: it.productName, qty: 0, value: 0 };
    prev.qty += Number(it.quantity) || 0;
    prev.value += Number(it.total) || (Number(it.unitPrice) || 0) * (Number(it.quantity) || 0);
    requested.set(it.productId, prev);
  }
  return [...requested.entries()].map(([productId, req]) => {
    const remaining = lots.filter(l => l.productId === productId && l.qty > 0.00001)
      .sort((a, b) => unitOf(b) - unitOf(a));
    const availableQty = remaining.reduce((s, l) => s + l.qty, 0);
    let qtyLeft = req.qty;
    let maxValue = 0;
    for (const lot of remaining) {
      if (qtyLeft <= 0.00001) break;
      const take = Math.min(lot.qty, qtyLeft);
      maxValue += take >= lot.qty - 0.00001 ? lot.value : lot.value * (take / lot.qty);
      qtyLeft -= take;
    }
    return {
      productId, name: req.name,
      requestedQty: req.qty, requestedValue: round2(req.value),
      availableQty, maxValue: round2(maxValue)
    };
  });
}

/**
 * AGP-127 + B2 (U-018): المتاح للإرجاع من سطر فاتورة = كمية السطر − بنود
 * النموذج لنفس السطر − المرتجعات السارية المحفوظة على نفس السطر (شاملة
 * القديم بلا فهرس لما الفاتورة تتمّرر).
 */
export function availableRoomForLine(
  lineQty: number,
  formItems: { quantity?: number; lineIndex?: number }[] | undefined,
  savedReturns: any[] | undefined,
  invoiceId: string | undefined,
  lineIndex: number,
  invoice?: Invoice | null
): number {
  const inForm = (formItems || [])
    .filter(i => Number(i.lineIndex) === lineIndex)
    .reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
  let saved = 0;
  if (invoice && invoice.id === invoiceId) {
    saved = returnedByLine(invoice, savedReturns).get(lineIndex)?.qty || 0;
  } else {
    for (const ret of savedReturns || []) {
      if (!ret || ret.cancelledAt || ret.invoiceId !== invoiceId) continue;
      for (const it of ret.items || []) {
        if (Number(it.lineIndex) !== lineIndex) continue;
        saved += Number(it.quantity) || 0;
      }
    }
  }
  return Math.max(0, Math.round(((Number(lineQty) || 0) - inForm - saved) * 100) / 100);
}
