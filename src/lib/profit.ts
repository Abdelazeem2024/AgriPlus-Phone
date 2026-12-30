/**
 * مصدر واحد لحساب الربح
 * =====================
 * قبل كده: كارت الأرباح، وصفوف الفواتير، والمساعد الذكي، وصفحة التقارير
 * كان كل واحد فيهم بيحسب التكلفة بطريقته. النتيجة أرقام مختلفة لنفس المحل
 * في نفس اليوم. هنا دالة واحدة هي المصدر الوحيد.
 */
import type { Invoice, Return as CustomerReturn, Product } from '../types';
import { summarizeCost, itemCostDetail } from './costs';
import { invoiceLineNetsByIndex } from './returnPricing';

export interface ProfitSummary {
  sales: number;
  cost: number;
  returnsTotal: number;
  returnsCost: number;
  netProfit: number;
  /** عدد البنود التي لا نعرف تكلفتها (بيع أو مرتجع) */
  unknownItems: number;
  /** عدد **الوحدات** التي لا نعرف تكلفتها — المجهول بيتقال بالوحدات مش بمال */
  unknownQty: number;
  /** هل كل التكاليف معروفة؟ لو false فالربح غير معروف */
  known: boolean;
  /** ربح المبيعات قبل المرتجعات (يجمع مع صفوف الفواتير) */
  salesProfit: number;
  /** أرقام الفواتير اللي فيها بند بلا تكلفة — عشان العميل يعرف يصلحها */
  unknownInvoiceNumbers: string[];
  /** أثر المرتجعات (تكلفتها ناقص قيمتها) — سالب غالباً */
  returnsNet: number;
  /** B5/U-096: إيراد الوحدات معروفة التكلفة فقط (بعد توزيع خصم الفاتورة) */
  knownSales: number;
  /** قيمة مرتجعات الوحدات معروفة التكلفة فقط */
  knownReturns: number;
  /** ربح الجزء المعروف وحده: (knownSales−cost) − (knownReturns−returnsCost) */
  knownProfit: number;
  hasKnownPart: boolean;
  /** U-20: المصروفات منفصلة عن ربح الوحدات المعروفة ما دام فيه مجهول */
  expensesTotal: number;
  knownQty: number;
  returnsKnownQty: number;
}

/**
 * نص صافي الربح — مصدر واحد لكل شاشة (R31، قرار المالك ١٤ ديسمبر).
 * القاعدة: الجزء المعروف بيتحسب، والمجهول بيتقال **بالوحدات**، والرقم مايتقدمش
 * كأنه كامل. أي شاشة بتعرض صافي الربح بتقرا من هنا، فمافيش شاشة بتنسى.
 */
export function profitValueLabel(p: ProfitSummary, fmt: (n: number) => string): string {
  if (p.known) return fmt(p.netProfit);
  // B5/U-096: «المعروف» = ربح الوحدات معروفة التكلفة فقط. كان بيجمع إيراد
  // المجهول كمان: معروف ٦٠/تكلفة ٢٠ + مجهول ١٤٠ كان بيقول ١٨٠ والصح ٤٠.
  const knownPart = p.hasKnownPart ? `المعروف ${fmt(p.knownProfit)}` : 'مفيش جزء معروف';
  const expenses = Number((p as any).expensesTotal) > 0 ? ` — مصروفات ${fmt(Number((p as any).expensesTotal))} منفصلة` : '';
  return `غير معروف (${knownPart}${expenses} — ناقص ${p.unknownQty} وحدة بتكلفة غير معروفة)`;
}

export function computeProfit(
  invoicesIn: Invoice[],
  returnsIn: CustomerReturn[],
  products: Product[]
): ProfitSummary {
  // U-40: الفلترة داخل الدالة نفسها — أي مستدعٍ يمرر الملغي أثره صفر،
  // لا اعتماد على أن كل شاشة تتذكر activeReturns.
  const invoices = (invoicesIn || []).filter((i: any) => i && !(i as any).cancelledAt);
  const returns = (returnsIn || []).filter((r: any) => r && !r.cancelledAt);
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const sales = round2((invoices || []).reduce((s, i) => s + i.total, 0));
  const invoiceCosts = (invoices || []).map(inv => summarizeCost(inv.items, products));
  const cost = round2(invoiceCosts.reduce((s, c) => s + c.cost, 0));
  const returnsTotal = round2((returns || []).reduce((s, r) => s + r.total, 0));
  const returnCosts = (returns || []).map(r => summarizeCost(r.items, products));
  const returnsCost = round2(returnCosts.reduce((s, c) => s + c.cost, 0));
  // B2 مصفوفة: مرتجع مربوط بيلغي مجهول بيعه بقدره — بيع مختلط اترجع كله
  // صافي ربحه صفر يقينًا، وكان المجهول بيتعدّ مرتين (بيع + مرتجع) فيفضل
  // «غير معروف» للأبد. غير المرتبط مجهوله يفضل مجهولًا (مفيش بيع يقابله هنا).
  const invoiceIds = new Set((invoices || []).map(i => i.id));
  // سقف الإلغاء لكل فاتورة+صنف: مرتجع مجهول أكبر من مجهول بيعه لا يلغي
  // مجهول صنف/فاتورة تانية ولا يحوّل الربح «معروفًا» (PDF-8).
  const invUnknownByKey = new Map<string, number>();
  (invoices || []).forEach(inv => {
    for (const item of inv.items || []) {
      const d = itemCostDetail(item, products);
      if (d.unknownQty > 0) {
        const k = `${inv.id}|${item.productId}`;
        invUnknownByKey.set(k, (invUnknownByKey.get(k) || 0) + d.unknownQty);
      }
    }
  });
  let linkedReturnUnknownQty = 0;
  let linkedReturnUnknownItems = 0;
  let unlinkedReturnUnknownQty = 0;
  let unlinkedReturnUnknownItems = 0;
  (returns || []).forEach((r, idx) => {
    if (r.invoiceId && invoiceIds.has(r.invoiceId)) {
      let excess = 0;
      for (const item of r.items || []) {
        const d = itemCostDetail(item, products);
        if (!(d.unknownQty > 0)) continue;
        const k = `${r.invoiceId}|${item.productId}`;
        const avail = invUnknownByKey.get(k) || 0;
        const cancel = Math.min(avail, d.unknownQty);
        invUnknownByKey.set(k, avail - cancel);
        linkedReturnUnknownQty += cancel;
        excess += d.unknownQty - cancel;
      }
      if (excess > 0.00001) { unlinkedReturnUnknownQty += excess; unlinkedReturnUnknownItems += 1; }
      else if (returnCosts[idx].unknownQty > 0) linkedReturnUnknownItems += returnCosts[idx].unknownItems;
    } else {
      unlinkedReturnUnknownQty += returnCosts[idx].unknownQty;
      unlinkedReturnUnknownItems += returnCosts[idx].unknownItems;
    }
  });
  const invoiceUnknownQty = invoiceCosts.reduce((s, c) => s + c.unknownQty, 0);
  const invoiceUnknownItems = invoiceCosts.reduce((s, c) => s + c.unknownItems, 0);
  const unknownQty = Math.max(0, invoiceUnknownQty - linkedReturnUnknownQty) + unlinkedReturnUnknownQty;
  const unknownItems = (unknownQty > 0.00001
    ? Math.max(0, invoiceUnknownItems - linkedReturnUnknownItems) + unlinkedReturnUnknownItems
    : 0);
  // أرقام الفواتير اللي فيها البند المجهول — عشان العميل يروح يصلحها بنفسه
  // إيراد المعروف: صافي كل سطر بعد توزيع الخصم × نسبة وحداته المعروفة.
  let knownSales = 0;
  for (const inv of invoices || []) {
    const nets = invoiceLineNetsByIndex(inv);
    (inv.items || []).forEach((item, idx) => {
      const qty = Number(item.quantity) || 0;
      if (!(qty > 0)) return;
      const d = itemCostDetail(item, products);
      const lineNet = nets.get(idx)?.net ?? (Number(item.total) || 0);
      knownSales += lineNet * Math.min(1, d.knownQty / qty);
    });
  }
  let knownReturns = 0;
  for (const r of returns || []) {
    for (const item of r.items || []) {
      const qty = Number(item.quantity) || 0;
      if (!(qty > 0)) continue;
      const d = itemCostDetail(item, products);
      knownReturns += (Number(item.total) || 0) * Math.min(1, d.knownQty / qty);
    }
  }
  knownSales = Math.round(knownSales * 100) / 100;
  knownReturns = Math.round(knownReturns * 100) / 100;
  const knownProfit = Math.round(((knownSales - cost) - (knownReturns - returnsCost)) * 100) / 100;
  const hasKnownPart = invoiceCosts.some(c => c.knownQty > 0.00001) || returnCosts.some(c => c.knownQty > 0.00001);
  const unknownInvoiceNumbers = (invoices || [])
    .filter((_inv, idx) => invoiceCosts[idx].unknownItems > 0)
    .map(inv => inv.number);
  return {
    sales,
    cost,
    returnsTotal,
    returnsCost,
    netProfit: Math.round((sales - cost - returnsTotal + returnsCost) * 100) / 100,
    unknownItems,
    unknownQty,
    unknownInvoiceNumbers,
    known: unknownQty <= 0.00001,
    // تفصيل يخلي صفوف الشاشة تجمع مع الكارت: ربح المبيعات قبل المرتجعات،
    // وأثر المرتجعات، ثم الصافي
    salesProfit: Math.round((sales - cost) * 100) / 100,
    returnsNet: Math.round((returnsCost - returnsTotal) * 100) / 100,
    knownSales, knownReturns, knownProfit, hasKnownPart, expensesTotal: 0,
    knownQty: invoiceCosts.reduce((sum,c)=>sum+c.knownQty,0),
    returnsKnownQty: returnCosts.reduce((sum,c)=>sum+c.knownQty,0)
  };
}
