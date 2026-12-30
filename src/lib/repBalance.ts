/**
 * رصيد المندوب — مصدر واحد للقايمة والكشف (R19).
 *
 * العيب المقاس: قايمة المندوبين بتحسب «استلام − مرتجع − مدفوع» والكشف بيحسب
 * نفس الحاجة **زد** فرق الدفع الزيادة (`overpaidGap`) ⇒ القايمة ٠٫٠٠ والكشف −١٤٠
 * لنفس المندوب في نفس اللحظة. أي شاشة تقدر «تنسى» بند = رقمين لعميل واحد.
 *
 * القاعدة (قرار المالك ١٤ ديسمبر، واتوسّعت ١٨ ديسمبر ٢٠٢٦ F-09):
 * الرصيد = **أول مدة تحت المندوب + مستلم − مرتجع − مدفوع**.
 *   openingUnderRep + received − returns − payments
 * بضاعة أول المدة المسجَّلة تحت مندوب شركة هي بضاعة المحل خدها من الشركة
 * ولسه ما سدّدهاش ⇒ دين على المحل للمندوب/الشركة، مش مجرد مخزون. كان
 * الرصيد بيحسب الاستلامات بس، فأول مدة ٢٠×١٥=٣٠٠ تحت المندوب + استلام
 * ١٠٠٠ − دفعة ٥٠٠ كان بيطلع ٥٠٠ بدل ٨٠٠ (مقيس). المعتمد بس بيتحسب
 * (المسودة لسه ما دخلتش، والملغي خرج)، والدفعة الإضافية (extra_lot)
 * بضاعة جديدة من المندوب فبتزود الدين، أما تسوية الجرد فتصحيح عدّ
 * مخزون مش شراء ولا ردّ بضاعة فما تلمسش الدين. السطر بلا مندوب ما
 * يعملش دين لحد، والمستند ما بيتسجّلش كاستلام فمفيش عدّ مزدوج.
 * `overpaidGap` = كاش دفعه المندوب **زيادة** بعد تعديل إجمالي الاستلام لتحت.
 * بقى **بيان** على الاستلام وكشف المندوب، **مش بيتخصم** من الرصيد — لأن صف
 * الدفعة بقى بيحمل الكاش الفعلي كامل، فالخصم كان بيحسب الزيادة مرتين
 * (مقاس: استلام ١٠٠ مدفوع ٨٠ ثم تعديل الإجمالي لـ٦٠ ⇒ الرصيد −٤٠ بدل −٢٠).
 */
import type { AppData } from '../db/storage';
import { formatCurrency, formatBalance } from './utils';
import { isKnownUnitCost } from './costs';


/**
 * X-01 (r49): نفس قاعدة العميل للمندوب — صف معرّفه مش موجود في قائمة المناديب
 * واسمه بيطابق المندوب ⇒ يتحسب وموسوم، والاسم اللي بيطابق أكتر من مندوب ⇒
 * ممنوع التخمين (مايتحسبش لأي حد).
 */
interface RepIndex { repsRef: any; length: number; ids: Set<string>; nameCounts: Map<string, number>; nameFirstId: Map<string, string> }
const repIndexCache = new WeakMap<object, RepIndex>();
const normRepName = (v: unknown) => String(v || '').trim().replace(/\s+/g, ' ');
export function repIndex(data: any): RepIndex {
  const reps = data?.representatives || [];
  const cached = data && typeof data === 'object' ? repIndexCache.get(data) : undefined;
  if (cached && cached.repsRef === reps && cached.length === reps.length) return cached;
  const ids = new Set<string>(); const nameCounts = new Map<string, number>(); const nameFirstId = new Map<string, string>();
  for (const r of reps) {
    if (!r) continue;
    ids.add(String(r.id));
    const n = normRepName(r.name);
    if (n) { nameCounts.set(n, (nameCounts.get(n) || 0) + 1); if (!nameFirstId.has(n)) nameFirstId.set(n, String(r.id)); }
  }
  const idx: RepIndex = { repsRef: reps, length: reps.length, ids, nameCounts, nameFirstId };
  if (data && typeof data === 'object') repIndexCache.set(data, idx);
  return idx;
}

export function orphanRepRecord(record: any, data: any): boolean {
  const id = record && record.representativeId;
  if (!id) return true;
  return !repIndex(data).ids.has(String(id));
}

function sameRepName(a: string | undefined, b: string | undefined): boolean {
  const x = normRepName(a);
  return x.length > 0 && x === normRepName(b);
}

export function belongsToRep(record: any, rep: { id: string; name?: string }, data: any): boolean {
  if (record && record.representativeId === rep.id) return true;
  if (!orphanRepRecord(record, data)) return false;
  if (!sameRepName(record && record.representativeName, rep.name)) return false;
  const idx = repIndex(data);
  const n = normRepName(record?.representativeName);
  return (idx.nameCounts.get(n) || 0) === 1 && idx.nameFirstId.get(n) === String(rep.id);
}

/** B2 (U-029): مجهول تكلفة مرتجع مندوب واحد — من البنود أو حقل المرتجع، بلا عدّ مزدوج */
export function representativeReturnUnknownQty(ret: any): number {
  const itemUnknown = (ret?.items || []).reduce((sum: number, it: any) =>
    sum + Math.max(Number(it?.costUnknownQty) || 0, Number(it?.costShortfallQty) || 0), 0);
  return Math.max(itemUnknown, Number(ret?.costUnknownQty) || 0, Number(ret?.costShortfallQty) || 0);
}

/**
 * B2 (U-023/U-029/U-098) — مرتجع مندوب **قديم بلا وسم** سعره تحت أدنى
 * تكلفة مصدر مسجلة للصنف حتى تاريخ المرتجع (استلامات + أول مدة).
 *
 * ⚠️ ده **افتراض آمن، مش كشف مؤكد** (عيب ٧ مراجعة مستقلة): السعر تحت
 * أدنى تكلفة له تفسيران لا يمكن التمييز بينهما من البيانات وحدها —
 * (أ) متوسط مخفف لمعروف+مجهول بصفر (قديم مختلط)، أو (ب) خصم/سعر
 * متفاوض عليه مشروع على بضاعة معروفة كلها (مثال: مرتجع 5@50 وأدنى
 * تكلفة 60). لا يوجد تضييق رياضي يفصل بينهما بلا اختراع تكلفة أو
 * تجاهل مجهول حقيقي، فبنختار الاتجاه الآمن محاسبيًا: نعامل الفارق
 * كمية مجهولة **مكافئة بافتراض** = الكمية − (القيمة ÷ أدنى تكلفة)،
 * والرصيد يبقى «مش محسوب» بدل رقم واثق، والواجهة بتسمّيه افتراضًا
 * صراحةً. اللي سعره بين التكاليف لا يُكتشف ولا يُخمَّن (قيد موثق).
 * `basis: 'safe-assumption'` في النتيجة عشان أي مستدعي ما يقدّمهوش
 * كحقيقة مؤكدة.
 */
export function legacyRepReturnItemUnknown(data: any, ret: any, item: any): { unknownQty: number; knownQtyBound: number; minSourceCost: number; maxSourceCost: number; basis: 'safe-assumption' } | null {
  const qty = Number(item?.quantity) || 0;
  const unit = Number(item?.unitPrice) || 0;
  if (!(qty > 0) || !(unit > 0)) return null;
  if (Array.isArray(item?.costSlices) && item.costSlices.length) return null;
  if (Number(item?.knownQty) > 0 || Number(item?.costUnknownQty) > 0 || Number(item?.costShortfallQty) > 0) return null;
  if (Number(ret?.costUnknownQty) > 0 || Number(ret?.costShortfallQty) > 0) return null;
  const retDate = String(ret?.date || '');
  const costs: number[] = [];
  for (const rec of data?.stockReceipts || []) {
    if (retDate && String(rec?.date || '') > retDate) continue;
    for (const it of rec?.items || []) {
      if (it?.productId !== item.productId) continue;
      const c = Number(it?.unitCost) > 0 ? Number(it.unitCost) : (it?.costZeroKnown === true ? 0 : Number(it?.unitPrice));
      if (c > 0) costs.push(c);
    }
  }
  for (const doc of data?.openingStockDocs || []) {
    if (retDate && String(doc?.date || '') > retDate) continue;
    for (const line of [...(doc?.lines || []), ...((doc?.adjustments || []).flatMap((a: any) => a?.lines || []))]) {
      if (line?.productId === item.productId && Number(line?.unitCost) > 0 && line?.costKnown !== false && line?.costZeroKnown !== true) {
        costs.push(Number(line.unitCost));
      }
    }
  }
  if (!costs.length) return null;
  const minSourceCost = Math.min(...costs);
  const maxSourceCost = Math.max(...costs);
  if (!(unit < minSourceCost - 0.005)) return null;
  const knownTotal = unit * qty;
  const knownQtyBound = Math.min(qty, knownTotal / minSourceCost);
  return { unknownQty: Math.max(0, qty - knownQtyBound), knownQtyBound, minSourceCost, maxSourceCost, basis: 'safe-assumption' };
}

/** مجهول مرتجع مندوب شاملًا افتراض القديم الآمن — مصدر واحد لكل الصفحات */
export function repReturnUnknownQtyWithLegacy(data: any, ret: any): number {
  const tagged = representativeReturnUnknownQty(ret);
  if (tagged > 0) return tagged;
  return (ret?.items || []).reduce((sum: number, it: any) =>
    sum + (legacyRepReturnItemUnknown(data, ret, it)?.unknownQty || 0), 0);
}

/**
 * 1.7.46: مجهول التكلفة **غير المقيّم** في مرتجع مندوب — الوحدات اللي
 * صاحب المحل كتب قيمتها يدويًا محسوبة في totalValue والرصيد، فلا تُسمّى
 * «غير محسوبة»؛ تكلفتها تفضل مجهولة موسومة (representativeReturnUnknownQty
 * للحذف والطبقات). القديم بلا قيمة يدوية يفضل مقروءًا موسومًا كما هو.
 */
export function repReturnUnvaluedUnknownQty(data: any, ret: any): number {
  let taggedUnvalued = 0;
  let anyTagged = false;
  for (const it of ret?.items || []) {
    const unknown = Math.max(Number(it?.costUnknownQty) || 0, Number(it?.costShortfallQty) || 0);
    if (unknown > 0.00001) anyTagged = true;
    const valued = Number(it?.manualValueTotal) > 0 ? unknown : 0;
    taggedUnvalued += Math.max(0, unknown - valued);
  }
  const docUnknown = Math.max(Number(ret?.costUnknownQty) || 0, Number(ret?.costShortfallQty) || 0);
  if (anyTagged || docUnknown > 0.00001) {
    const itemUnknown = (ret?.items || []).reduce((s: number, it: any) =>
      s + Math.max(Number(it?.costUnknownQty) || 0, Number(it?.costShortfallQty) || 0), 0);
    // مجهول على المستند كله بلا بنود موسومة يفضل غير مقيّم
    return taggedUnvalued + Math.max(0, docUnknown - itemUnknown);
  }
  return repReturnUnknownQtyWithLegacy(data, ret);
}

/** الجزء المفترض افتراضًا آمنًا فقط (بلا وسم صريح) — للواجهة تسمّيه باسمه */
export function legacyAssumedUnknownQty(data: any, ret: any): number {
  if (representativeReturnUnknownQty(ret) > 0) return 0;
  return (ret?.items || []).reduce((sum: number, it: any) =>
    sum + (legacyRepReturnItemUnknown(data, ret, it)?.unknownQty || 0), 0);
}

/**
 * F-09 (قرار المالك ١٨ ديسمبر ٢٠٢٦): صفوف بضاعة أول المدة اللي تحت
 * المندوب ده — مصدر واحد لرقم الرصيد وسطور الكشف، عشان الشاشتين ما
 * يفترقوش. المعتمد بس؛ السطور الأساسية بتاريخ المستند والدفعات
 * الإضافية (extra_lot) بتاريخ التسوية. تسوية الجرد (stocktake) برّه:
 * تصحيح عدّ، مش بضاعة جاية من المندوب ولا راجعة له.
 */
export interface RepOpeningRow {
  docId: string;
  number: string;
  date: string;
  kind: 'base' | 'extra_lot';
  /** القيمة المعروفة (كمية × تكلفة) — دائن للمندوب يزيد المستحق له */
  value: number;
  /** وحدات تكلفتها غير معروفة — الدين الحقيقي أكبر من `value` بمقدار مجهول */
  unknownQty: number;
  lines: any[];
}

export function repOpeningRows(data: any, rep: { id: string; name?: string }): RepOpeningRow[] {
  const rows: RepOpeningRow[] = [];
  const build = (doc: any, date: string, kind: RepOpeningRow['kind'], lines: any[]) => {
    const mine = (lines || []).filter((l: any) => belongsToRep(l, rep, data));
    if (!mine.length) return;
    let value = 0;
    let unknownQty = 0;
    for (const line of mine) {
      const qty = Number(line?.quantity) || 0;
      const cost = Number(line?.unitCost);
      // U-13: صفر مؤكد (هدية) معروف بقيمة صفر ولا دين؛ الفراغ القديم مجهول
      if (line?.costKnown === false || line?.unitCost == null || !Number.isFinite(cost) || cost < 0
        || (cost === 0 && line?.costZeroKnown !== true)) {
        unknownQty += qty;
      } else {
        value += qty * cost;
      }
    }
    rows.push({
      docId: String(doc?.id || ''), number: String(doc?.number || ''),
      date: String(date || doc?.date || ''), kind,
      value: Math.round(value * 100) / 100,
      unknownQty: Math.round(unknownQty * 100) / 100,
      lines: mine
    });
  };
  for (const doc of data?.openingStockDocs || []) {
    if (doc?.status !== 'approved') continue;
    build(doc, doc.date, 'base', doc.lines || []);
    for (const adj of doc.adjustments || []) {
      if (adj?.kind !== 'extra_lot') continue;
      build(doc, adj.date || doc.date, 'extra_lot', adj.lines || []);
    }
  }
  return rows;
}

export interface ReceiptTotalMismatch { receiptId: string; date: string; lineTotal: number; totalValue: number; diff: number }
export function repBalance(data: AppData, repId: string): { receivedValue: number; openingValue: number; openingBalance: number; openingUnknownQty: number; openingUnknownDocs: number; returnedValue: number; paid: number; cashPaid: number; bonusTotal: number; discountTotal: number; overpaid: number; balance: number; unknownCostQty: number; unknownCostDocs: number; returnsUnknownQty: number; returnsUnknownDocs: number; balanceKnown: boolean; receiptMismatches: ReceiptTotalMismatch[]; receiptMismatchTotal: number } {
  const rep = (data.representatives || []).find((r: any) => r.id === repId);
  const receipts = (data.stockReceipts || []).filter((s: any) => belongsToRep(s, rep || { id: repId }, data));
  const returns = (data.representativeReturns || []).filter((r: any) => belongsToRep(r, rep || { id: repId }, data));
  const payments = (data.payments || []).filter((p: any) => belongsToRep(p, rep || { id: repId }, data));
  let receivedValue = 0;
  // R20 (كسر ١): الاستلام اللي تكلفته لسه مااتحددتش كان بيتحسب صفر ⇒ الكشف
  // كان يقول «بضاعة مستلمة 0.00» ويطلع حكم «المندوب مدين للمحل» بالعكس.
  // التكلفة المجهولة تفضل مجهولة: بنعدّ وحداتها، والرصيد بيبقى «مش محسوب».
  let unknownCostQty = 0;
  let unknownCostDocs = 0;
  // U-29: إجمالي استلام يخالف مجموع بنوده المعروفة بأكتر من قرش = تلف
  // مسمّى والرصيد مش محسوب — لا نستبدل الإجمالي بمجموع البنود (القديم
  // بلا بنود تكلفة يفضل بإجماليه) ولا نصفّر الفرق بصمت.
  const receiptMismatches: ReceiptTotalMismatch[] = [];
  for (const rec of receipts as any[]) {
    // R20b (الاستلام المختلط): الفرع القديم كان بيعتبر «totalValue > 0 ⇒ كله معروف»
    // وبيبصّ على البنود بس لما الإجمالي صفر ⇒ استلام ٥@٦٠ + ٥ بلا تكلفة (totalValue 300)
    // كان بيطلع «المحل مديون 100» وهو رقم ناقص. بنفحص البنود **دايمًا**، وبنضم
    // `costUnknownQty` المخزَّن (r15) لأن بعض الاستلامات بتتخزن بالحقل ده بس.
    let known = 0;
    let unknown = 0;
    // D-20 (r44، تراجُع مقاس): الاستلامات القديمة (قبل ما `unitCost` يتولّد) عندها
    // `unitPrice` و`total` بس. الكود كان بيعدّها «تكلفة غير معروفة» ⇒ كل مندوب في
    // محل قديم بيشوف «الرصيد مش محسوب» بدل رقمه الصح — أسوأ من العيب الأصلي.
    // القاعدة: التكلفة معروفة لو السطر فيه `unitCost` أو `unitPrice`، أو الاستلام
    // نفسه له `totalValue` **ومفيش سطر فيه أي تكلفة** (مستند قديم شكله كده).
    const anyLineCost = (rec.items || []).some((it: any) => Number(it?.unitCost) > 0 || Number(it?.unitPrice) > 0 || it?.costZeroKnown === true);
    const legacyTotal = !anyLineCost && Number(rec.totalValue) > 0;
    const legacyQty = (rec.items || []).reduce((t: number, x: any) => t + (Number(x?.quantity) || 0), 0);
    for (const item of rec.items || []) {
      const qty = Number(item?.quantity) || 0;
      const unitCost = Number(item?.unitCost);
      const unitPrice = Number(item?.unitPrice);
      if (unitCost > 0) known += unitCost * qty;
      else if (item?.costZeroKnown === true && unitCost === 0) known += 0; // U-13 هدية معروفة
      else if (unitPrice > 0) known += unitPrice * qty;
      else if (legacyTotal) known += (Number(rec.totalValue) / Math.max(1, legacyQty)) * qty;
      else unknown += qty;
    }
    if (rec.totalValue != null && rec.totalValue > 0) receivedValue += rec.totalValue;
    else receivedValue += known;
    {
      const allLinesKnown = (rec.items || []).length > 0 && unknown === 0 && !(Number(rec.costUnknownQty) > 0);
      const declared = Number(rec.totalValue);
      if (allLinesKnown && Number.isFinite(declared)
        && Math.abs(declared - known) > 0.01) {
        receiptMismatches.push({
          receiptId: String(rec.id || ''), date: String(rec.date || ''),
          lineTotal: Math.round(known * 100) / 100,
          totalValue: Math.round(declared * 100) / 100,
          diff: Math.round((declared - known) * 100) / 100
        });
      }
    }
    unknownCostQty += Math.max(unknown, Number(rec.costUnknownQty) || 0);
    // B-05: الرسالة بتعدّ المستندات المجهولة، مش الوحدات — صاحب المتجر بيدوّر
    // على المستند اللي محتاج يكتب تكلفته، مش على عدد الوحدات.
    if (unknown > 0 || Number(rec.costUnknownQty) > 0) unknownCostDocs += 1;
  }
  const returnedValue = (returns as any[]).reduce((s, r) => s + (Number(r.totalValue) || 0), 0);
  // B2 (U-029): مجهول المرتجعات كان بره balanceKnown — رصيد واثق رغم قيمة
  // مرتجع مجهولة. المجهول من أي باب (استلام أو مرتجع) يمنع الحكم على الرصيد.
  let returnsUnknownQty = 0;
  let returnsUnknownDocs = 0;
  for (const ret of returns as any[]) {
    const unknown = repReturnUnvaluedUnknownQty(data, ret);
    if (unknown > 0.00001) { returnsUnknownQty += unknown; returnsUnknownDocs += 1; }
  }
  const paid = (payments as any[]).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  // B5/U-036: الكاش والمكافأة والخصم منفصلون — الرصيد ينقص بمجموعهم،
  // لكن «المدفوع له» كاشًا لا يشمل مكافأة لم تخرج من الخزنة.
  const cashPaid = (payments as any[]).filter(p => !p.kind || p.kind === 'cash')
    .reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const bonusTotal = (payments as any[]).filter(p => p.kind === 'bonus')
    .reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const discountTotal = (payments as any[]).filter(p => p.kind === 'discount')
    .reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const overpaid = (receipts as any[]).reduce((s, r) => s + (Number(r.overpaidGap) || 0), 0);
  // F-09: أول مدة تحت المندوب = دين على المحل له. مشتق من المستندات
  // المعتمدة نفسها، فتعديل المسودة/إلغاؤها/حذفها والدفعة الإضافية
  // وتصحيح التكلفة المجهولة والتصدير/الاستيراد كلها بتتحرك معاه تلقائيًا،
  // والدفعات للمندوب (كاش/مكافأة/خصم) تقلّله زي ما تقلّل دين الاستلام.
  // BigSim (2026-12-30): رصيد المندوب الافتتاحي الصريح في الملف المشترك
  // (rep-02 ‏+1500 وrep-04 ‏-400) كان بيستورد ويتسقط من كل رصيد/كشف/
  // مساعد بصمت. موجب = مستحق للمندوب على المحل زي باقي الرصيد.
  const openingBalance = Math.round((Number((rep as any)?.openingBalance) || 0) * 100) / 100;
  const openingRows = repOpeningRows(data, rep || { id: repId });
  const openingValue = Math.round(openingRows.reduce((s, r) => s + r.value, 0) * 100) / 100;
  const openingUnknownQty = Math.round(openingRows.reduce((s, r) => s + r.unknownQty, 0) * 100) / 100;
  const openingUnknownDocs = new Set(openingRows.filter(r => r.unknownQty > 0).map(r => r.docId)).size;
  return {
    receivedValue,
    openingValue,
    openingBalance,
    openingUnknownQty,
    openingUnknownDocs,
    returnedValue,
    paid,
    cashPaid: Math.round(cashPaid * 100) / 100,
    bonusTotal: Math.round(bonusTotal * 100) / 100,
    discountTotal: Math.round(discountTotal * 100) / 100,
    overpaid,
    unknownCostQty,
    unknownCostDocs: unknownCostDocs + returnsUnknownDocs + openingUnknownDocs,
    returnsUnknownQty,
    returnsUnknownDocs,
    receiptMismatches,
    receiptMismatchTotal: Math.round(receiptMismatches.reduce((sum, m) => sum + m.diff, 0) * 100) / 100,
    // مجهول أول المدة زي مجهول الاستلام: الرصيد «مش محسوب» مش رقم واثق ناقص
    // U-29: وفرق بنود/إجمالي الاستلام كمان يمنع الحكم الواثق
    balanceKnown: unknownCostQty === 0 && returnsUnknownQty === 0 && openingUnknownQty === 0 && receiptMismatches.length === 0,
    balance: Math.round((openingBalance + openingValue + receivedValue - returnedValue - paid) * 100) / 100
  };
}

export type RepBalanceCell = { text: string; note: string; tone: 'debit' | 'credit' | 'zero' | 'unknown' };

/**
 * B-05 (مانع التسليم): قايمة المندوبين كانت بتطبع «٠٫٠٠» حتى لما الرصيد غير معروف
 * — فيه استلام بضاعته بتكلفة غير مقروءة. الصفر هنا **رقم كذب**: بيقول للمحل
 * «المندوب مسلّم حسابه» وهو حسابه لسه مش محسوب. الكشف كان بيقول الصح،
 * والقايمة كانت بتقول العكس — رقمين لحالة واحدة.
 *
 * القاعدة (زي تكلفة الصنف): المجهول عمره ما يتكتب رقم. الخانة بتعرض «—»
 * مع وسم بعدد المستندات المجهولة، واللون بيبقى رمادي مش أحمر/أزرق.
 */
export function repBalanceCell(bal: { balance: number; balanceKnown: boolean; unknownCostDocs?: number; unknownCostQty?: number; receiptMismatches?: ReceiptTotalMismatch[] }): RepBalanceCell {
  if (!bal.balanceKnown) {
    const docs = Number(bal.unknownCostDocs) || 0;
    const qty = Number(bal.unknownCostQty) || 0;
    const mismatches = bal.receiptMismatches || [];
    if (mismatches.length) {
      const m = mismatches[0];
      return { text: '—', note: `الرصيد مش محسوب — إجمالي استلام ${m.date} (${m.totalValue}) يخالف مجموع بنوده (${m.lineTotal}) بفرق ${m.diff}${mismatches.length > 1 ? ` و${mismatches.length - 1} استلام آخر` : ''} — صحّح الاستلام`, tone: 'unknown' };
    }
    const what = docs > 0 ? `${docs} مستند قيمته غير مقروءة` : `${qty} وحدة بتكلفة غير معروفة`;
    return { text: '—', note: `الرصيد مش محسوب — مش شامل ${what}`, tone: 'unknown' };
  }
  const tone: RepBalanceCell['tone'] = bal.balance > 0 ? 'debit' : bal.balance < 0 ? 'credit' : 'zero';
  return {
    // M-010: السالب بتسمية صريحة جنب الرقم، مش إشارة بس
    text: bal.balance < -0.005
      ? formatBalance(bal.balance, { debit: 'مستحق للمندوب', credit: 'المندوب مدين للمحل', zero: 'مسدد' })
      : formatCurrency(bal.balance),
    // موجب = المستحق للمندوب على المحل ⇒ سالب = المندوب مدين للمحل (قرار المالك R38b)
    note: bal.balance < 0 ? 'المندوب مدين للمحل' : '',
    tone
  };
}

/**
 * B-05b (تكملة B-05): كشف المندوب كان بيعرض «الرصيد المتبقي ٠٫٠٠ ج.م» وتحته
 * «الرصيد مش محسوب» — الشاشة الواحدة بتقول رقم وتنفيه. نفس قاعدة القايمة:
 * المجهول مايتكتبش رقم. الرقم الكبير «—»، والتفسير تحتيه.
 */
export function statementBalanceText(statement: { balance: number; balanceKnown: boolean }): string {
  if (!statement.balanceKnown) return '—';
  // M-010: نفس تسمية القايمة للسالب
  if (statement.balance < -0.005) {
    return formatBalance(statement.balance, { debit: 'مستحق للمندوب', credit: 'المندوب مدين للمحل', zero: 'مسدد' });
  }
  return formatCurrency(statement.balance);
}

/**
 * AGP-124 (P-073 / B-06): كشف المندوب بفلتر تاريخ.
 *
 * العيب الباقي: «الرصيد مش محسوب» كان مربوطًا بحالة **كل الزمن**، فاستلام بتكلفة
 * غير معروفة بعد نهاية الفترة كان بيخلّي ختامي فترة معروفة «—»؛ وبالمقابل
 * «الرصيد الكلي لكل الزمن» كان بيطبع رقمًا حتى لو المجهول موجود.
 *
 * القاعدة: الفترة تُحكم بنفسها — المجهول اللي **جوه الفترة** (أو قبل بدايتها،
 * لأنه داخل في المُرحَّل) هو اللي يمنع الحكم على ختاميها. المجهول اللي بعد
 * نهاية الفترة ما يلمسش ختاميها، لكنه يمنع الحكم على رصيد كل الزمن.
 */
export interface StatementRowLike {
  date: string;
  debit: number;
  credit: number;
  unknownQty?: number;
  /** U-29: خلاف إجمالي/بنود — يمنع الحكم على الرصيد كالمجهول */
  mismatchNote?: string;
}

export interface StatementPeriodOptions {
  fromDate?: string;
  toDate?: string;
  allTimeBalance: number;
  allTimeKnown: boolean;
}

export function statementPeriod<T extends StatementRowLike>(rows: T[], opts: StatementPeriodOptions) {
  const fromDate = opts.fromDate || '';
  const toDate = opts.toDate || '';
  const inRange = (d: string) => (!fromDate || d >= fromDate) && (!toDate || d <= toDate);
  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

  const opening = fromDate
    ? round2(rows.filter(r => r.date < fromDate).reduce((s, r) => s + r.debit - r.credit, 0))
    : 0;
  const periodRows = rows.filter(r => inRange(r.date));
  const totalDebit = round2(periodRows.reduce((s, r) => s + r.debit, 0));
  const totalCredit = round2(periodRows.reduce((s, r) => s + r.credit, 0));
  const periodClosing = round2(opening + totalDebit - totalCredit);

  // المجهول اللي بيدخل في حكم الفترة: كل اللي تاريخه ≤ نهاية الفترة (بما فيهم
  // اللي قبل بدايتها، لأنه داخل في المُرحَّل). اللي بعد النهاية مالوش علاقة.
  const unknownInPeriodQty = rows
    .filter(r => (!toDate || r.date <= toDate) && (Number(r.unknownQty) || 0) > 0)
    .reduce((s, r) => s + (Number(r.unknownQty) || 0), 0);

  const mismatchInPeriod = rows.some(r => (!toDate || r.date <= toDate) && !!r.mismatchNote);
  const balance = toDate ? periodClosing : opts.allTimeBalance;
  const balanceKnown = toDate ? unknownInPeriodQty === 0 && !mismatchInPeriod : opts.allTimeKnown;
  // B5/U-074: المُرحَّل نفسه قد يكون مجهولًا (مجهول قبل «من») فلا يُطبع رقمًا،
  // والجارئ بعد أول سطر مجهول يفضل «مش محسوب» لا يرجع رقمًا واثقًا.
  const unknownBeforeQty = fromDate
    ? rows.filter(r => r.date < fromDate && (Number(r.unknownQty) || 0) > 0)
        .reduce((sum, r) => sum + (Number(r.unknownQty) || 0), 0)
    : 0;
  const mismatchBefore = fromDate
    ? rows.some(r => r.date < fromDate && !!r.mismatchNote) : false;
  const openingKnown = unknownBeforeQty === 0 && !mismatchBefore;
  let seenUnknown = !openingKnown;
  const periodRowsKnown = periodRows.map(r => {
    if ((Number(r.unknownQty) || 0) > 0 || r.mismatchNote) seenUnknown = true;
    return !seenUnknown;
  });

  return {
    openingKnown,
    unknownBeforeQty,
    periodRowsKnown,
    opening: fromDate ? round2(balance - (totalDebit - totalCredit)) : opening,
    periodRows,
    totalDebit,
    totalCredit,
    periodClosing,
    balance,
    balanceKnown,
    unknownInPeriodQty,
    mismatchInPeriod,
    balanceAllTime: opts.allTimeBalance,
    balanceAllTimeKnown: opts.allTimeKnown
  };
}

/**
 * AGP-122 (P-071 / U-072): سجلات المندوبين **غير القابلة للربط** — سجل معرّفه
 * لمندوب اتحذف، واسمه مش مطابق لمندوب واحد بس (ولا واحد، أو أكتر من واحد).
 * دي سجلات بتفضل بره الرصيد والكشف وسقف المرتجع، فلازم تظهر في قائمة مراجعة
 * بدل ما تختفي بصامت.
 */
export interface UnlinkableRepRecord {
  kind: 'استلام' | 'مرتجع' | 'دفعة' | 'أول مدة';
  id: string;
  date: string;
  name: string;
  amount: number;
  reason: string;
}

export function unlinkableRepRecords(data: any): UnlinkableRepRecord[] {
  const reps: any[] = (data && data.representatives) || [];
  const repIds = new Set(reps.map((r: any) => r.id));
  const norm = (v: any) => String(v || '').trim().replace(/\s+/g, ' ');
  const out: UnlinkableRepRecord[] = [];
  const check = (rec: any, kind: UnlinkableRepRecord['kind'], amount: number) => {
    const rid = rec && rec.representativeId;
    if (!rid || repIds.has(rid)) return;
    const name = String(rec.representativeName || '').trim();
    const matches = reps.filter((r: any) => norm(r.name) === norm(name));
    if (matches.length === 1) return; // مطابق بالاسم — belongsToRep بيلقطه
    out.push({
      kind, id: String(rec.id || ''), date: String(rec.date || ''), name,
      amount: Math.round((Number(amount) || 0) * 100) / 100,
      reason: matches.length === 0 ? 'مفيش مندوب بالاسم ده' : `الاسم مشترك بين ${matches.length} مندوبين`
    });
  };
  for (const r of (data && data.stockReceipts) || []) check(r, 'استلام', r.totalValue);
  for (const r of (data && data.representativeReturns) || []) check(r, 'مرتجع', r.totalValue);
  for (const p of (data && data.payments) || []) check(p, 'دفعة', p.amount);
  for (const d of (data && data.openingStockDocs) || []) {
    const openingLines = [...(d.lines || []),
      ...((d.adjustments || []).flatMap((a: any) => a.lines || []))];
    for (const line of openingLines) {
      if (!line || (!line.representativeId && !String(line.representativeName || '').trim())) continue;
      // B5/U-072: سطر أول مدة باسم فقط (بلا معرّف) أو في تسوية كان خارج
      // قائمة المراجعة — يظهر لو اسمه لا يطابق مندوبًا واحدًا بالضبط.
      const rec = { ...line, id: d.id, date: d.date, representativeName: line.representativeName };
      if (!line.representativeId) {
        const name = String(line.representativeName || '').trim();
        const matches = reps.filter((r: any) => norm(r.name) === norm(name));
        if (matches.length === 1) continue;
        out.push({
          kind: 'أول مدة', id: String(d.id || ''), date: String(d.date || ''), name,
          amount: Math.round((Number(line.quantity) || 0) * (Number(line.unitCost) || 0) * 100) / 100,
          reason: matches.length === 0 ? 'مفيش مندوب بالاسم ده' : `الاسم مشترك بين ${matches.length} مندوبين`
        });
        continue;
      }
      check(rec, 'أول مدة', (Number(line.quantity) || 0) * (Number(line.unitCost) || 0));
    }
  }
  return out;
}

/** معرّفات مصادر بضاعة مندوب (استلاماته + مستندات أول مدة تحته) لتسعير مرتجعه */
export function repSourceReceiptIds(data: any, rep: { id: string; name?: string }): Set<string> {
  const ids = new Set<string>();
  for (const rec of data?.stockReceipts || []) if (belongsToRep(rec, rep, data)) ids.add(String(rec.id));
  for (const row of repOpeningRows(data, rep)) if (row.docId) ids.add(String(row.docId));
  return ids;
}
