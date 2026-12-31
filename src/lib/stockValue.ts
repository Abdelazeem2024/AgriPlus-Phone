/**
 * تقييم المخزون من طبقات التكلفة
 * ==============================
 * الطبقة اللي تكلفتها صفر أو مش مسجَّلة مش «بضاعة مجانية» — دي بضاعة
 * التكلفة بتاعتها مش معروفة. الكمية بتتعدّ، والقيمة بتتستبعد، والعدد بيتقال
 * صريحاً. أي شاشة بتعرض قيمة مخزون لازم تقول كام وحدة قيمتها مش داخلة.
 */
import type { InventoryLayer, Product } from '../types';
import { localDateString } from './utils';
import { sortLayersFifo } from './layerCost';
import { isKnownUnitCost } from './costs';

export interface StockValuation {
  /** قيمة الطبقات المعروفة فقط */
  value: number;
  /** كمية الطبقات المعروفة */
  knownQty: number;
  /** كمية من غير تكلفة معروفة */
  unknownQty: number;
  /** عدد الطبقات المجهولة */
  unknownLayers: number;
  /** C-16: وحدات على طبقات بتاريخ مستقبلي — مش على الرف النهارده */
  futureQty?: number;
  futureLayers?: number;
  hasUnknown: boolean;
}

export function valueLayers(layers: InventoryLayer[] | undefined, today?: string): StockValuation {
  const out: StockValuation = { value: 0, knownQty: 0, unknownQty: 0, unknownLayers: 0, hasUnknown: false, futureQty: 0, futureLayers: 0 };
  // E130: تاريخ محلي مش UTC — قبل منتصف الليل بالتوقيت المحلي UTC كان بيدي بكرة
  const todayStr = today || localDateString();
  for (const layer of layers || []) {
    const qty = Number(layer.quantity) || 0;
    if (qty <= 0.00001) continue;
    // C-16 (r49): طبقة بتاريخ **مستقبلي** (مستند أول مدة بتاريخ لسه ما جاءش)
    // ما تتقراش في تقييم النهارده — البضاعة دي مش على الرف.
    if (/^\d{4}-\d{2}-\d{2}/.test(String(layer.date || '')) && String(layer.date) > todayStr) {
      out.futureQty = (out.futureQty || 0) + qty;
      out.futureLayers = (out.futureLayers || 0) + 1;
      continue;
    }
    const cost = Number(layer.unitCost);
    // U-059: وسم costUnknown هو الحقيقة حتى لو unitCost موجب قديم — التقييم
    // كان بيحسبها معروفة بينما FIFO بيحسبها مجهولة (رقمان لنفس المخزون)
    if (!isKnownUnitCost(cost, (layer as any).costZeroKnown, (layer as any).costUnknown)) {
      out.unknownQty += qty;
      out.unknownLayers += 1;
      continue;
    }
    out.value += qty * cost;
    out.knownQty += qty;
  }
  out.hasUnknown = out.unknownLayers > 0;
  return out;
}

/**
 * AGP-117 / AGP-118 (r52): تقييم صنف واحد بطبقاته — **مقصوص على الرصيد**.
 *
 * قبل كده كان فيه تلات حقائق لنفس الصنف: كارت الداشبورد بيستثني الطبقة
 * المستقبلية، وتقرير المخزون بيجمع كل الطبقات بلا استثناء وبلا سقف. صنف رصيده
 * ٣ وطبقاته ٨×٦٠ كان بيتطبع ٤٨٠ «طبيعي»، وصنف بطبقة بتاريخ ٢٠٢٧ كان الداشبورد
 * بيقوله ٠ والتقرير ٣٠٠. الدالة دي هي المصدر الوحيد: FIFO بالتاريخ، الطبقة
 * المستقبلية برّه، والزيادة فوق الرصيد بتتسمّى `surplusQty` مش قيمة.
 */
export function valueProductLayers(
  layers: InventoryLayer[] | undefined,
  stock: number,
  today?: string
): StockValuation & { surplusQty: number; noLayerQty: number } {
  const out: StockValuation & { surplusQty: number; noLayerQty: number } = {
    value: 0, knownQty: 0, unknownQty: 0, unknownLayers: 0,
    futureQty: 0, futureLayers: 0, hasUnknown: false, surplusQty: 0, noLayerQty: 0
  };
  const todayStr = today || localDateString();
  const onHand = Math.max(0, Number(stock) || 0);
  let remaining = onHand;
  // B4/U-092: نفس ترتيب استهلاك FIFO بالحرف (بلا تاريخ آخرًا وبترتيب الإدخال)
  const ordered = sortLayersFifo([...(layers || [])]);
  for (const layer of ordered) {
    const qty = Number(layer.quantity) || 0;
    if (qty <= 0.00001) continue;
    if (/^\d{4}-\d{2}-\d{2}/.test(String(layer.date || '')) && String(layer.date) > todayStr) {
      out.futureQty = (out.futureQty || 0) + qty;
      out.futureLayers = (out.futureLayers || 0) + 1;
      continue;
    }
    const covered = Math.min(qty, remaining);
    const over = qty - covered;
    if (over > 0.00001) out.surplusQty += over;
    if (covered <= 0.00001) continue;
    remaining -= covered;
    const cost = Number(layer.unitCost);
    if (!isKnownUnitCost(cost, (layer as any).costZeroKnown, (layer as any).costUnknown)) {
      out.unknownQty += covered;
      out.unknownLayers += 1;
      continue;
    }
    out.value += covered * cost;
    out.knownQty += covered;
  }
  // B4/U-069: المستقبلية ليست «بلا تكلفة» — تُخصم من الرصيد قبل حساب noLayer،
  // وفائضها فوق الرصيد فائض طبقات لا قيمة.
  const futureCovered = Math.min(onHand, out.futureQty || 0);
  if ((out.futureQty || 0) > onHand + 0.00001) out.surplusQty += (out.futureQty || 0) - onHand;
  out.noLayerQty = Math.max(0, Math.round((onHand - futureCovered - out.knownQty - out.unknownQty) * 100) / 100);
  out.hasUnknown = out.unknownLayers > 0 || out.noLayerQty > 0.00001;
  out.value = Math.round(out.value * 100) / 100;
  out.surplusQty = Math.round(out.surplusQty * 100) / 100;
  return out;
}

/** كمية على الرف من غير أي طبقة تكلفة — بضاعة قديمة أو مستوردة بلا طبقات */
export function stockWithoutLayers(products: Product[] | undefined, layers: InventoryLayer[] | undefined): number {
  const covered = new Map<string, number>();
  for (const layer of layers || []) {
    const qty = Number(layer.quantity) || 0;
    if (qty <= 0) continue;
    covered.set(layer.productId, (covered.get(layer.productId) || 0) + qty);
  }
  let missing = 0;
  for (const p of products || []) {
    const onHand = Number(p.currentStock) || 0;
    const withLayer = covered.get(p.id) || 0;
    if (onHand > withLayer) missing += onHand - withLayer;
  }
  return missing;
}

/**
 * رقم واحد للعرض: القيمة المعروفة، ومعاها ما لا يُعرف.
 *
 * AGP-118 (P-067 / U-070): اللوحة كانت بتجمع **كل** الطبقات بلا سقف (`valueLayers`)،
 * فرصيد ٤ وطبقات ١٠@٧٠ كان التقرير يقول ٢٨٠ (مقصوص + «طبقات أكبر من الرصيد»)
 * واللوحة تقول ٧٠٠ «طبيعي». دلوقتي الاتنين من نفس المصدر: `valueProductLayers`
 * لكل صنف، والزيادة فوق الرصيد بترجع في `surplusQty` مش في القيمة.
 */
export function valuationSummary(
  products: Product[] | undefined,
  layers: InventoryLayer[] | undefined,
  today?: string
): StockValuation & { surplusQty: number } {
  const out: StockValuation & { surplusQty: number } = {
    value: 0, knownQty: 0, unknownQty: 0, unknownLayers: 0,
    futureQty: 0, futureLayers: 0, hasUnknown: false, surplusQty: 0
  };
  const known = new Set<string>();
  for (const p of products || []) {
    known.add(p.id);
    // valueProductLayers بتشتغل على طبقات صنف واحد — الفلترة مسؤولية النداء
    const v = valueProductLayers((layers || []).filter(l => l.productId === p.id), Number(p.currentStock) || 0, today);
    out.value += v.value;
    out.knownQty += v.knownQty;
    out.unknownQty += v.unknownQty + v.noLayerQty; // رصيد بلا طبقة = مجهول القيمة، يظهر بعدده لا صفرًا
    out.unknownLayers += v.unknownLayers;
    out.futureQty = (out.futureQty || 0) + (v.futureQty || 0);
    out.futureLayers = (out.futureLayers || 0) + (v.futureLayers || 0);
    out.surplusQty += v.surplusQty;
    if (v.hasUnknown) out.hasUnknown = true;
  }
  // B4/U-070: طبقة صنف محذوف/يتيمة لا تدخل القيمة بلا قص — تُسمى فائضًا
  // محتاج جرد، زي فائض أي صنف موجود بالحرف.
  for (const l of layers || []) {
    if (known.has(l.productId)) continue;
    const qty = Number(l.quantity) || 0;
    if (qty <= 0.00001) continue;
    out.surplusQty += qty;
    if (/^\d{4}-\d{2}-\d{2}/.test(String(l.date || '')) && String(l.date) > (today || localDateString())) {
      out.futureQty = (out.futureQty || 0) + qty;
      out.futureLayers = (out.futureLayers || 0) + 1;
    }
  }
  out.value = Math.round(out.value * 100) / 100;
  out.surplusQty = Math.round(out.surplusQty * 100) / 100;
  return out;
}

/**
 * البيع أكتر من المخزون — تحذير بيسأل، مش رفض صامت
 * ================================================
 * قرار المالك (١١ ديسمبر، ومنقول لنسخة الهاتف ١٣ ديسمبر): محل بيبيع بضاعة قبل
 * ما يسجّل استلامها لازم يقدر يسجّل البيعة. المخزون ينزل للسالب، والصنف بيظهر
 * «رصيد سالب — محتاج جرد». الشاشة والمتجر بيستخدموا الدالتين دول، فالقاعدة واحدة.
 */
export interface StockShortage {
  productId: string;
  productName: string;
  /** المتاح في البرنامج دلوقتي */
  available: number;
  /** المطلوب في المستند */
  required: number;
  /** وحدات البيع اللي فوق المتاح الموجب */
  short: number;
  /** الرصيد بعد البيع (سالب) */
  resultingStock: number;
  /**
   * PDF-3 (قاعدة اليقين أو التأكد): حقيقة الطبقات وقت التحذير — نفس
   * استهلاك FIFO اللي هيحصل فعلًا. رصيد 0 وطبقات فائض 10×60 وبيع 1:
   * التحذير القديم قال «التكلفة غير معروفة» والبيع استهلك 60 معروفة.
   * الرسالة لازم تطابق النتيجة: معروف/مجهول بالأرقام، وفائض الطبقات
   * فوق الرصيد مسمّى (محتاج جرد) لا مخفي.
   */
  layerQty: number;
  /** طبقات فوق الرصيد الموجب — تناقض رصيد/طبقات محتاج جرد */
  surplusLayerQty: number;
  /** من المطلوب: وحدات هتتغطى بطبقة معروفة التكلفة */
  knownCoverQty: number;
  knownCoverCost: number;
  /** من المطلوب: وحدات تكلفتها غير معروفة فعلًا (طبقة مجهولة أو بلا طبقة) */
  unknownCoverQty: number;
}

const num = (v: number) => Math.round(v * 1000) / 1000;

/** أصناف المستند اللي كميتها أكبر من المتاح، بفرق مسمّى */
export function stockShortages(
  items: { productId: string; productName?: string; quantity: number }[] | undefined,
  products: Product[] | undefined,
  layers?: InventoryLayer[],
  asOfDate?: string
): StockShortage[] {
  const need = new Map<string, number>();
  for (const it of items || []) {
    const q = Number(it.quantity) || 0;
    if (q <= 0) continue;
    need.set(it.productId, (need.get(it.productId) || 0) + q);
  }
  const out: StockShortage[] = [];
  for (const [productId, required] of need) {
    const product = (products || []).find((p) => p.id === productId);
    // B4/U-066/069: currentStock يشمل مستقبليًا — المتاح اليوم يخصم طبقاته
    const asOf = asOfDate || localDateString();
    const futureQty = layers ? layers
      .filter(l => l.productId === productId && Number(l.quantity) > 0
        && /^\d{4}-\d{2}-\d{2}/.test(String(l.date || '')) && String(l.date) > asOf)
      .reduce((sum, l) => sum + Number(l.quantity), 0) : 0;
    const available = (Number(product?.currentStock) || 0) - Math.min(Math.max(0, Number(product?.currentStock) || 0), futureQty);
    if (required > available + 0.00001) {
      // PDF-3: محاكاة استهلاك FIFO نفسه (بلا تعديل) عشان التحذير يقول
      // اللي هيحصل: طبقة فائض معروفة فوق رصيد صفر هتتستهلك فعلًا.
      const consumable = sortLayersFifo((layers || []).filter(l => l.productId === productId
        && Number(l.quantity) > 0
        && !(/^\d{4}-\d{2}-\d{2}/.test(String(l.date || '')) && String(l.date) > asOf)));
      const layerQty = consumable.reduce((s, l) => s + Number(l.quantity), 0);
      let left = required, knownCoverQty = 0, knownCoverCost = 0, unknownCoverQty = 0;
      for (const l of consumable) {
        if (left <= 0.00001) break;
        const take = Math.min(Number(l.quantity), left);
        if (isKnownUnitCost(l.unitCost, (l as any).costZeroKnown, (l as any).costUnknown)) {
          knownCoverQty += take; knownCoverCost += take * Number(l.unitCost);
        } else unknownCoverQty += take;
        left -= take;
      }
      if (left > 0.00001) unknownCoverQty += left;
      out.push({
        productId,
        productName: product?.name || '',
        available: num(available),
        required: num(required),
        // E976: رصيد سالب أصلًا (-3) وبيع 2: «الفرق 5» كان مضلّل وبيغطي
        // وحدات مجهولة أكتر من اللي اتباعت. النقص = فوق المتاح الموجب (2)،
        // والرصيد بعد البيع (-5) بيتقال لوحده في التحذير.
        short: num(required - Math.max(0, available)),
        resultingStock: num(available - required),
        layerQty: num(layerQty),
        surplusLayerQty: num(Math.max(0, layerQty - Math.max(0, available))),
        knownCoverQty: num(knownCoverQty),
        knownCoverCost: Math.round(knownCoverCost * 100) / 100,
        unknownCoverQty: num(unknownCoverQty)
      });
    }
  }
  return out;
}

/** نص التحذير اللي بيتعرض للمستخدم قبل ما يكمّل، أو null لو مفيش نقص */
export function stockShortageWarning(list: StockShortage[]): string | null {
  if (!list.length) return null;
  const lines = list.map((s) => {
    let line = `«${s.productName}»: المتاح ${s.available}، المطلوب ${s.required}، الفرق ${s.short} — الرصيد بعد البيع ${s.resultingStock}`;
    // PDF-3: الرسالة تطابق الاستهلاك الفعلي بالأرقام — فائض طبقات معروف
    // فوق الرصيد مش «تكلفة غير معروفة»، والمجهول الحقيقي بس بيتسمى مجهول.
    if (s.surplusLayerQty > 0.00001) {
      line += `\n  طبقات التكلفة ${s.layerQty} وحدة، منها فائض ${s.surplusLayerQty} فوق الرصيد — تناقض رصيد/طبقات محتاج جرد.`;
    }
    if (s.knownCoverQty > 0.00001) {
      line += `\n  هيتخصم من الطبقات: ${s.knownCoverQty} وحدة بتكلفة معروفة ${s.knownCoverCost} جنيه.`;
    }
    if (s.unknownCoverQty > 0.00001) {
      line += `\n  ${s.unknownCoverQty} وحدة تكلفتها غير معروفة (مفيش طبقة معروفة تغطيها)، فربحها هيظهر «غير معروف» مش صفر.`;
    }
    return line;
  });
  return (
    `البيع أكتر من المخزون:\n${lines.join('\n')}\n\n` +
    'مسموح، والمخزون هينزل تحت الصفر ويفضل ظاهر «رصيد سالب — محتاج جرد».\n' +
    'لو المخزون ناقص فعلاً: اعمل فاتورة شراء للصنف، أو سجّل بضاعة أول المدة من صفحة المشتريات.\n\n' +
    'تحب تكمل؟'
  );
}

/**
 * صفوف تقرير المخزون المطبوع — القيمة من **طبقات التكلفة** مش من آخر سعر شراء.
 * (3@60 + 5@70 = 530 طبقات، والتقرير كان بيطبع 8×70 = 560 — فرق 30 جنيه.)
 */
export interface StockReportRow {
  name: string;
  tradeName: string;
  stock: number;
  minStock: number;
  purchasePrice: number;
  salePrice: number;
  value: number;
  unknownQty: number;
  /** كمية عليها طبقات تكلفة */
  layerQty: number;
  /** كمية في الرصيد من غير أي طبقة تكلفة */
  noLayerQty: number;
  futureQty: number;
  surplusQty: number;
  status: string;
}

export function stockReportRows(products: Product[] | undefined, layers: InventoryLayer[] | undefined): StockReportRow[] {
  const byProduct = new Map<string, InventoryLayer[]>();
  for (const l of layers || []) {
    const list = byProduct.get(l.productId);
    if (list) list.push(l); else byProduct.set(l.productId, [l]);
  }
  return (products || []).map(p => {
    const stock = Number(p.currentStock) || 0;
    const minStock = Number(p.minStock) || 0;
    const v = valueProductLayers(byProduct.get(p.id), stock);
    const agg = {
      value: v.value,
      unknownQty: v.unknownQty,
      layerQty: Math.round(((v.knownQty || 0) + (v.unknownQty || 0) + (v.surplusQty || 0)) * 100) / 100
    };
    // C-10 (المراجع): الرصيد السالب كان بيتقال عليه «منخفض» بس، والكمية اللي
    // مالهاش طبقة تكلفة مكانت بتتحسبش خالص — صنف رصيده 10 وطبقاته 4 كان
    // بيطلع «طبيعي» والقيمة ناقصة من غير ما حد يعرف.
    const noLayerQty = v.noLayerQty;
    // AGP-118: الطبقة الزيادة كانت مخبّية — الحالة كانت بتتحسب من stock−layerQty
    // بس، فزيادة الطبقات كانت بتعدّي «طبيعي» والقيمة تتضاعف. AGP-117: طبقة
    // بتاريخ مستقبلي مكانتش بتتشوف هنا خالص.
    // B5/U-063: كل الوسوم المنطبقة معًا — الاختيار المتسلسل كان بيخفي
    // الفائض/المستقبلي/المنخفض ورا «رصيد سالب» (وغيره ورا اللي قبله).
    const labels: string[] = [];
    if (stock < -0.00001) labels.push('رصيد سالب — محتاج جرد');
    if ((v.surplusQty || 0) > 0.00001) labels.push('طبقات أكبر من الرصيد — محتاج جرد');
    if ((v.futureQty || 0) > 0.00001) labels.push('فيه طبقة بتاريخ مستقبلي — مش على الرف');
    if (noLayerQty > 0.00001 || agg.unknownQty > 0.00001) labels.push('بلا تكلفة');
    if (stock <= minStock) labels.push('منخفض');
    const status = labels.length ? labels.join(' · ') : 'طبيعي';
    return {
      name: p.name,
      tradeName: p.tradeName || '',
      stock,
      minStock,
      purchasePrice: Number(p.purchasePrice) || 0,
      salePrice: Number(p.salePrice) || 0,
      value: Math.round(agg.value * 100) / 100,
      unknownQty: agg.unknownQty,
      layerQty: agg.layerQty,
      noLayerQty,
      futureQty: v.futureQty || 0,
      surplusQty: v.surplusQty || 0,
      status
    };
  });
}

/** B5/U-063: وسم الرصيد السالب الصريح — نفس نص التقرير، للوحة والأصناف */
export function negativeStockLabel(stock: number): string | null {
  return Number(stock) < -0.00001 ? 'رصيد سالب — محتاج جرد' : null;
}


/** مصدر واحد لتنبيه نقص المخزون في الرئيسية والجرس. */
export function lowStockProducts<T extends { currentStock: number; minStock: number }>(products: T[] | undefined | null): T[] {
  return (products || [])
    .filter(p => Number(p.currentStock) <= Number(p.minStock))
    .sort((a, b) => Number(a.currentStock) - Number(b.currentStock));
}
