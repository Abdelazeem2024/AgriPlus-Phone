/**
 * حساب التكلفة مع تمييز «غير معروفة» عن الصفر
 * ============================================
 * المشكلة التي يحلها هذا الملف: بند بيع بلا تكلفة مسجَّلة (لا طبقة FIFO
 * ولا سعر شراء) كان يُحسب بصفر، فيظهر ربحه كامل قيمة البيع. الصفر هنا ليس
 * رقماً حقيقياً، بل يعني «لا نعرف»، فيجب أن يظهر كذلك في كل شاشة فيها فلوس.
 */
import type { InvoiceItem, Product } from '../types';

export interface CostSummary {
  /** مجموع التكلفة للبنود المعروفة فقط */
  cost: number;
  /** عدد البنود التي لا نعرف تكلفتها */
  unknownItems: number;
  /** إجمالي الكميات في البنود المجهولة */
  unknownQty: number;
  /** B5/U-096: وحدات معروفة التكلفة — أساس إيراد «المعروف» لا كامل المبيعات */
  knownQty: number;
}

export interface ItemCostDetail { cost: number; knownQty: number; unknownQty: number }

/**
 * U-13: التكلفة معروفة لو موجبة، أو صفر **مؤكد صراحة** بعلم الهدية
 * (`costZeroKnown`). الصفر/الفراغ بلا علم (بيانات قديمة) يبقى مجهولًا —
 * لا نخترع ربحًا ولا نمحو دين مندوب بتعميم الصفر.
 */
export function isKnownUnitCost(unitCost: unknown, costZeroKnown?: unknown, costUnknown?: unknown): boolean {
  if (costUnknown === true) return false;
  if (unitCost == null || unitCost === '') return false;
  const c = Number(unitCost);
  if (!Number.isFinite(c) || c < 0) return false;
  return c > 0 || costZeroKnown === true;
}

/**
 * تكلفة الوحدة: costAtSale المسجَّلة وقت البيع فقط.
 * ممنوع الرجوع لسعر الشراء الحالي: البند اللي اتخزن بتكلفة null (نقص طبقات)
 * أو فاتورة قديمة بلا تكلفة تبقى «غير معروفة»، لا رقماً مؤكداً.
 * (الرجوع لسعر اليوم هو بالظبط عيب E61: ربح مقبول الشكل وغلط.)
 */
export function itemUnitCost(item: InvoiceItem, _products?: Product[]): number | null {
  if (item.costShortfallQty && item.costShortfallQty > 0) return null;
  // C-14 (المراجع): `costAtSale === 0` كان بيتحسب «تكلفة معروفة = صفر» ⇒ ربح
  // بكامل قيمة البيع لبند تكلفته مش مسجَّلة. الصفر معناه «مش عارف» مش «ببلاش».
  if (isKnownUnitCost(item.costAtSale, (item as any).costZeroKnown, (item as any).costUnknown)) {
    return Number(item.costAtSale);
  }
  return null;
}

export function itemCostDetail(item: InvoiceItem, products?: Product[]): ItemCostDetail {
  let cost = 0;
  let knownQtyTotal = 0;
  let unknownQty = 0;
  {
    const qty = Number(item.quantity) || 0;
    // B4/U-059: الشرائح هي الحقيقة عند وجودها — معروفها ومجهولها بالوحدة.
    const slices = (item as any).costSlices as any[] | undefined;
    if (Array.isArray(slices) && slices.length) {
      let known = 0, unknown = 0, covered = 0, knownQty = 0;
      for (const sl of slices) {
        const q = Math.min(Math.max(0, Number(sl.quantity) || 0), Math.max(0, qty - covered));
        if (q <= 0) continue;
        covered += q;
        if (isKnownUnitCost(sl.unitCost, sl.costZeroKnown, sl.costUnknown)) { known += q * Number(sl.unitCost); knownQty += q; }
        else unknown += q;
      }
      if (covered < qty - 0.00001) unknown += qty - covered;
      cost += known;
      knownQtyTotal += knownQty;
      if (unknown > 0.00001) unknownQty += unknown;
      return { cost, knownQty: knownQtyTotal, unknownQty };
    }
    const unit = itemUnitCost(item, products);
    if (unit == null) {
      // B4/U-094: knownQty لا تتجاوز كمية السطر (تناسبيًا)، وسطر قديم
      // costAtSale=60 مع shortfall=1 بلا حقول معروف ⇒ المعروف 9×60 لا صفر
      // ولا مجهول كامل الكمية.
      let knownQty = Math.min(qty, Math.max(0, Number((item as any).knownQty) || 0));
      let knownTotal = Math.max(0, Number((item as any).knownCostTotal) || 0);
      const rawKnownQty = Math.max(0, Number((item as any).knownQty) || 0);
      if (rawKnownQty > qty && rawKnownQty > 0) knownTotal = knownTotal * (qty / rawKnownQty);
      const zeroKnownPart = (item as any).costZeroKnown === true && knownQty > 0 && knownTotal === 0;
      if (!(knownQty > 0 && (knownTotal > 0 || zeroKnownPart))) {
        const shortfall = Math.min(qty, Math.max(0, Number(item.costShortfallQty) || 0));
        const legacyUnit = Number(item.costAtSale) > 0 ? Number(item.costAtSale) : 0;
        if (legacyUnit > 0 && shortfall > 0 && shortfall < qty) {
          knownQty = qty - shortfall;
          knownTotal = knownQty * legacyUnit;
        }
      }
      if (knownQty > 0 && (knownTotal > 0 || zeroKnownPart)) {
        cost += knownTotal;
        knownQtyTotal += knownQty;
        unknownQty += Math.max(0, qty - knownQty);
      } else {
        unknownQty += qty;
      }
      return { cost, knownQty: knownQtyTotal, unknownQty };
    }
    cost += unit * qty;
    knownQtyTotal += qty;
  }
  return { cost, knownQty: knownQtyTotal, unknownQty };
}

export function summarizeCost(items: InvoiceItem[], products: Product[]): CostSummary {
  let cost = 0, unknownItems = 0, unknownQty = 0, knownQty = 0;
  for (const item of items || []) {
    const d = itemCostDetail(item, products);
    cost += d.cost; knownQty += d.knownQty; unknownQty += d.unknownQty;
    if (d.unknownQty > 0.00001) unknownItems += 1;
  }
  // BigSim: التقريب لكل مستند كان بيتراكم (تكلفة مرتجعات +0.35 ومبيعات
  // +1.59 على 20 ألف فاتورة). التكلفة الدقيقة هنا، والتقريب مرة واحدة
  // عند الإجمالي/العرض — صف الفاتورة بيتنسق عند العرض أصلًا.
  return { cost, unknownItems, unknownQty, knownQty };
}
