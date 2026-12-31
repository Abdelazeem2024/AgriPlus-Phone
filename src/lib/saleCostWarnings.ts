/**
 * تحذيرات التكلفة عند حفظ البيع (C-15) — مصدر واحد للبابين
 * =========================================================
 * العيب المتكرر: التحذير كان مبني جوّه مسار **الإضافة** بس، فتعديل فاتورة
 * (نفس البيع بالظبط) بيمرّ بلا أي كلمة. والمراجع قاس الحالتين:
 *   · تعديل كمية سطر بيخسّره: بيع ٢×١٠ وتكلفتها ٦٠ ⇒ خسارة ١٠٠ اتخفظت بلا تحذير.
 *   · بيع وحدات من طبقة بتكلفة صفر (٣@٠) وسعر شراء غير مسجَّل ⇒ صفر تنبيهات،
 *     والربح على السطر «غير معروف» ومحدش قال للموظف.
 * القاعدة: نفس الحكم من البابين، ومكتوب مرة واحدة هنا.
 *
 * ثلاث حالات مختلفة، ولكل واحدة رسالتها:
 *  ١) سعر أقل من تكلفة **معروفة** ⇒ مبلغ مهدور بالجنيه.
 *  ٢) تكلفة مجهولة وسعر أقل من سعر الشراء المسجَّل ⇒ تحذير (السعر للعرض فقط،
 *     الحساب بيفضل «غير معروف»).
 *  ٣) (R38 — قرار المالك ١٤ ديسمبر) **مفيش** تحذير دائم على أي تكلفة مجهولة:
 *     هيبقى إزعاج لكل محل مش بيسجّل أسعار شراء. التكلفة المجهولة بتتوسّم
 *     `costUnknown` على السطر وبتظهر «غير معروفة» في تقارير الربح، مش صفر.
 */
export interface CostWarningItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  costAtSale?: number | null;
  knownCostTotal?: number;
  knownQty?: number;
  costShortfallQty?: number;
  costSlices?: Array<{ quantity: number; unitCost: number | null; costZeroKnown?: boolean; costUnknown?: boolean }>;
  costZeroKnown?: boolean;
}

const money = (n: number) => Math.round(n * 100) / 100;

/** B5/U-095: معروف/مجهول السطر بالوحدة — costAtSale=0 القديم مجهول لا معروف */
function knownPart(item: CostWarningItem): { knownQty: number; unit: number | null } {
  const qty = Math.max(0, Number(item.quantity) || 0);
  const slices = item.costSlices;
  if (Array.isArray(slices) && slices.length) {
    let knownQty = 0, knownTotal = 0, covered = 0;
    for (const sl of slices) {
      const q = Math.min(Math.max(0, Number(sl.quantity) || 0), Math.max(0, qty - covered));
      if (q <= 0) continue;
      covered += q;
      if (sl.unitCost != null && (Number(sl.unitCost) > 0 || sl.costZeroKnown === true) && sl.costUnknown !== true) { knownQty += q; knownTotal += q * Number(sl.unitCost); }
    }
    return { knownQty, unit: knownQty > 0 ? money(knownTotal / knownQty) : null };
  }
  let knownQty = Math.min(qty, Math.max(0, Number(item.knownQty) || 0));
  let knownTotal = Math.max(0, Number(item.knownCostTotal) || 0);
  const rawKnownQty = Math.max(0, Number(item.knownQty) || 0);
  if (rawKnownQty > qty && rawKnownQty > 0) knownTotal = knownTotal * (qty / rawKnownQty);
  if (!(knownQty > 0 && (knownTotal > 0 || item.costZeroKnown === true))) {
    const shortfall = Math.min(qty, Math.max(0, Number(item.costShortfallQty) || 0));
    if (Number(item.costAtSale) > 0 && shortfall < qty) {
      knownQty = qty - shortfall;
      knownTotal = knownQty * Number(item.costAtSale);
    } else if (item.costZeroKnown === true && Number(item.costAtSale) === 0 && shortfall < qty) {
      knownQty = qty - shortfall; knownTotal = 0;
    } else { knownQty = 0; knownTotal = 0; }
  }
  return { knownQty, unit: knownQty > 0 ? money(knownTotal / knownQty) : null };
}

export function saleCostWarnings(
  items: CostWarningItem[],
  products: Array<{ id: string; purchasePrice?: number }>,
  opts: { shortageByProduct?: Map<string, number>; discount?: number; subtotal?: number } = {}
): string | null {
  const losses: string[] = [];
  const unknownBelowRecorded: string[] = [];
  // B5/U-095: السعر الفعلي بعد خصم الفاتورة — خصم يخسّر كان بيمر بلا تحذير
  // لأن التحذير بيقارن سعر السطر قبل الخصم.
  const subtotal = Number(opts.subtotal) > 0
    ? Number(opts.subtotal)
    : (items || []).reduce((sum, i) => sum + (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0), 0);
  const discount = Math.min(Math.max(0, Number(opts.discount) || 0), Math.max(0, subtotal));
  const factor = subtotal > 0 ? (subtotal - discount) / subtotal : 1;

  for (const item of items || []) {
    const qty = Number(item.quantity) || 0;
    const price = Math.round((Number(item.unitPrice) || 0) * factor * 10000) / 10000;
    const { knownQty, unit } = knownPart(item);
    // الخسارة على الوحدات المعروفة بس — المختلط كان بيضخّمها على كامل الكمية
    if (unit != null && knownQty > 0 && price < unit) {
      losses.push(`- "${item.productName}": التكلفة ${unit} والبيع بعد الخصم ${money(price)} — بتضيع ${money((unit - price) * knownQty)} جنيه على ${knownQty} وحدة معروفة التكلفة`);
    }
    const unknownHere = Math.max(0, qty - knownQty);
    if (unknownHere <= 0) continue;
    const shortage = Math.max(0, Number(opts.shortageByProduct?.get(item.productId)) || 0);
    const unexplained = Math.max(0, unknownHere - shortage);
    if (unexplained <= 0) continue;
    const recorded = Number(products.find(p => p.id === item.productId)?.purchasePrice) || 0;
    if (recorded > 0 && price < recorded) {
      unknownBelowRecorded.push(`- "${item.productName}": البيع بعد الخصم ${money(price)} وسعر الشراء المسجَّل ${recorded} — والتكلفة الفعلية غير معروفة على ${unexplained} وحدة`);
    }
  }

  const parts: string[] = [];
  if (unknownBelowRecorded.length) {
    parts.push('⚠️ بيع بأقل من التكلفة المسجَّلة\n\n' + unknownBelowRecorded.join('\n')
      + '\n\nالتكلفة الفعلية مش معروفة (مفيش طبقة استلام)، والربح على السطر هيتحسب «غير معروف». هل تريد المتابعة؟');
  }
  if (losses.length) {
    parts.push('⚠️ بيع بأقل من التكلفة\n\n' + losses.join('\n')
      + '\n\nالفرق هيظهر خسارة على السطر. هل تريد المتابعة؟');
  }
  return parts.length ? parts.join('\n\n') : null;
}

/** خريطة النقص لكل صنف — عشان التحذير مايكررش وحدات «البيع أكتر من المخزون».
 * PDF-3: اللي اتشرح في تحذير النقص هو الوحدات المجهولة فعلًا
 * (unknownCoverQty) لا الفرق كله — فائض طبقات معروف فوق رصيد صفر
 * تكلفته معروفة ومش بيغطي وحدات مجهولة تانية من الشرح. */
export function shortageMap(shortages: Array<{ productId: string; short: number; unknownCoverQty?: number }>): Map<string, number> {
  const map = new Map<string, number>();
  for (const s of shortages || []) {
    const explained = s.unknownCoverQty != null ? Number(s.unknownCoverQty) || 0 : Number(s.short) || 0;
    map.set(s.productId, (map.get(s.productId) || 0) + explained);
  }
  return map;
}
