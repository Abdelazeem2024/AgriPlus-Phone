/**
 * U-023/U-024/U-029/U-059/U-060/U-068/U-098 — مسار تصحيح يدوي للمجهول القديم
 * ==========================================================================
 * المجهول كان موسومًا ومحسوبًا «مش محسوب» في الرصيد/الكشف/الربح/المخزون،
 * لكن ما كانش فيه باب للمالك يصلّحه: البيانات القديمة تفضل مجهولة للأبد
 * أو يعدّل مستندًا جانبيًا فيكسر اتساق الباقي.
 *
 * هنا: قائمة صريحة بكل مجهول («مجهول/غير مؤكد»، والافتراض الآمن مسمّى
 * باسمه)، وتصحيح يدوي واحد بمصدر موثّق (تكلفة وحدة، أو تكلفة مصدر × نسبة
 * مصدر) بلا أي تخمين تلقائي. التصحيح على **المصدر** (استلام/أول مدة)
 * بينعكس على الطبقات وشرائح الفواتير/المرتجعات من نفس المصدر، فالرصيد
 * والكشف والربح والمخزون — وكلها مشتقة من نفس البيانات — تتفق بعدها.
 * كل تصحيح بيحمل سجلّه على البند نفسه (`costCorrection`) وسطر تدقيق
 * بيرجّعه المستدعي ليكتبه في نفس الحفظ.
 */
import { itemCostDetail } from './costs';
import { legacyRepReturnItemUnknown } from './repBalance';

export const UNKNOWN_COST_LABEL = 'مجهول/غير مؤكد';

export interface CostCorrectionRecord {
  unitCost: number;
  quantity: number;
  /** مصدر التكلفة كما كتبه المالك (فاتورة مورد/كشف/اتفاق) — إلزامي */
  sourceNote: string;
  /** لو التكلفة محسوبة من مصدر × نسبة */
  sourceUnitCost?: number;
  sourceRatioPercent?: number;
  correctedAt: string;
  basis: 'owner-entered';
}

export type UnknownCostKind = 'layer' | 'receipt' | 'invoice' | 'customer-return' | 'rep-return' | 'opening';

export interface UnknownCostIssue {
  id: string;
  kind: UnknownCostKind;
  docId: string;
  itemIndex: number;
  productId: string;
  productName: string;
  unknownQty: number;
  date: string;
  /** وسم صريح للواجهة — الافتراض الآمن لا يُقدَّم كحقيقة */
  label: string;
  basis: 'tagged' | 'safe-assumption';
}

export interface CostCorrectionInput {
  /** تكلفة الوحدة مباشرة… */
  unitCost?: number;
  /** …أو تكلفة مصدر × نسبة مصدر (٪) */
  sourceUnitCost?: number;
  sourceRatioPercent?: number;
  /** كمية التصحيح (غيابها = كل المجهول في البند) */
  quantity?: number;
  sourceNote: string;
  correctedAt?: string;
}

export interface CostCorrectionResult {
  ok: boolean;
  message: string;
  data?: any;
  correction?: CostCorrectionRecord;
  issue?: UnknownCostIssue;
  /** سطر تدقيق جاهز — المستدعي بيحفظه مع نفس العملية */
  audit?: { action: string; entity: string; entityId: string; details: string; amount: number; effectDate?: string };
  affected?: { layers: number; invoiceItems: number; returnItems: number; repReturnItems: number; receiptValueDelta: number };
}

const EPS = 0.00001;
/** مجهول بنود مرتجع مندوب فقط — حقل المستند نفسه مش مصدر (وإلا ما بيتصفرش) */
function repReturnItemsUnknownQty(ret: any): number {
  return (ret?.items || []).reduce((sum: number, it: any) =>
    sum + Math.max(Number(it?.costUnknownQty) || 0, Number(it?.costShortfallQty) || 0), 0);
}
const round2 = (n: number) => Math.round(n * 100) / 100;
const clone = (v: any) => JSON.parse(JSON.stringify(v ?? {}));

export function resolveCorrectionUnitCost(input: CostCorrectionInput): number | null {
  const direct = Number(input?.unitCost);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const src = Number(input?.sourceUnitCost);
  const ratio = Number(input?.sourceRatioPercent);
  if (Number.isFinite(src) && src > 0 && Number.isFinite(ratio) && ratio > 0 && ratio <= 100) {
    return src * ratio / 100;
  }
  return null;
}

function productName(data: any, productId: string, fallback?: string): string {
  return fallback || (data?.products || []).find((p: any) => p.id === productId)?.name || productId;
}

/** كل مجهول تكلفة في البيانات، موسومًا باسمه — مصدر واحد لقائمة التصحيح */
export function listUnknownCostIssues(data: any): UnknownCostIssue[] {
  const issues: UnknownCostIssue[] = [];
  const push = (i: UnknownCostIssue) => { if (i.unknownQty > EPS) issues.push(i); };

  for (const layer of data?.inventoryLayers || []) {
    const qty = Number(layer?.quantity) || 0;
    if (qty > EPS && (layer.costUnknown === true || !(Number(layer.unitCost) > 0)) && layer.costZeroKnown !== true) {
      push({
        id: `layer:${layer.id}`, kind: 'layer', docId: String(layer.id), itemIndex: -1,
        productId: layer.productId, productName: productName(data, layer.productId),
        unknownQty: qty, date: String(layer.date || ''), label: UNKNOWN_COST_LABEL, basis: 'tagged'
      });
    }
  }
  for (const rec of data?.stockReceipts || []) {
    (rec.items || []).forEach((item: any, idx: number) => {
      if (!(Number(item?.unitCost) > 0) && item?.costZeroKnown !== true && Number(item?.quantity) > EPS) {
        push({
          id: `receipt:${rec.id}:${idx}`, kind: 'receipt', docId: rec.id, itemIndex: idx,
          productId: item.productId, productName: productName(data, item.productId, item.productName),
          unknownQty: Number(item.quantity), date: String(rec.date || ''), label: UNKNOWN_COST_LABEL, basis: 'tagged'
        });
      }
    });
  }
  for (const inv of data?.invoices || []) {
    (inv.items || []).forEach((item: any, idx: number) => {
      const d = itemCostDetail(item, data?.products || []);
      push({
        id: `invoice:${inv.id}:${idx}`, kind: 'invoice', docId: inv.id, itemIndex: idx,
        productId: item.productId, productName: productName(data, item.productId, item.productName),
        unknownQty: d.unknownQty, date: String(inv.date || ''), label: UNKNOWN_COST_LABEL, basis: 'tagged'
      });
    });
  }
  for (const ret of data?.returns || []) {
    if (ret.cancelledAt) continue;
    (ret.items || []).forEach((item: any, idx: number) => {
      const d = itemCostDetail(item, data?.products || []);
      push({
        id: `customer-return:${ret.id}:${idx}`, kind: 'customer-return', docId: ret.id, itemIndex: idx,
        productId: item.productId, productName: productName(data, item.productId, item.productName),
        unknownQty: d.unknownQty, date: String(ret.date || ''), label: UNKNOWN_COST_LABEL, basis: 'tagged'
      });
    });
  }
  for (const ret of data?.representativeReturns || []) {
    (ret.items || []).forEach((item: any, idx: number) => {
      const tagged = Math.max(Number(item?.costUnknownQty) || 0, Number(item?.costShortfallQty) || 0);
      if (tagged > EPS) {
        push({
          id: `rep-return:${ret.id}:${idx}`, kind: 'rep-return', docId: ret.id, itemIndex: idx,
          productId: item.productId, productName: productName(data, item.productId, item.productName),
          unknownQty: tagged, date: String(ret.date || ''), label: UNKNOWN_COST_LABEL, basis: 'tagged'
        });
        return;
      }
      const legacy = legacyRepReturnItemUnknown(data, ret, item);
      if (legacy && legacy.unknownQty > EPS) {
        push({
          id: `rep-return:${ret.id}:${idx}`, kind: 'rep-return', docId: ret.id, itemIndex: idx,
          productId: item.productId, productName: productName(data, item.productId, item.productName),
          unknownQty: legacy.unknownQty, date: String(ret.date || ''),
          label: 'غير مؤكد — افتراض آمن (قد يكون خصمًا متفقًا عليه)', basis: 'safe-assumption'
        });
      }
    });
  }
  for (const doc of data?.openingStockDocs || []) {
    if (doc.status !== 'approved') continue;
    (doc.lines || []).forEach((line: any, idx: number) => {
      if ((line.costKnown === false || line.unitCost == null || !(Number(line.unitCost) > 0)) && line.costZeroKnown !== true) {
        const layer = (data?.inventoryLayers || []).find((l: any) => l.id === line.layerId);
        push({
          id: `opening:${doc.id}:${idx}`, kind: 'opening', docId: doc.id, itemIndex: idx,
          productId: line.productId, productName: productName(data, line.productId, line.productName),
          unknownQty: Number(line.quantity) || 0,
          date: String(doc.date || ''), label: UNKNOWN_COST_LABEL, basis: 'tagged'
        });
      }
    });
  }
  const ambiguousSources = new Set<string>();
  for (const i of issues.filter(x => x.kind === 'receipt' || x.kind === 'opening')) {
    const docs = i.kind === 'receipt' ? data?.stockReceipts : data?.openingStockDocs;
    const doc0 = (docs || []).find((d: any) => d.id === i.docId);
    const lines0 = i.kind === 'receipt' ? doc0?.items : doc0?.lines;
    const unknownSame = (lines0 || []).filter((x: any) => x.productId === i.productId && !(Number(x.unitCost) > 0) && x.costZeroKnown !== true).length;
    const noIndex = (data?.inventoryLayers || []).some((l: any) => (String(l.receiptId || '') === i.docId || String(l.originReceiptId || '') === i.docId) && l.productId === i.productId && l.sourceLineIndex == null && (l.costUnknown === true || !(Number(l.unitCost) > 0)));
    if (unknownSame > 1 && noIndex) ambiguousSources.add(`${i.docId}:${i.productId}`);
  }
  const sourceKeys = new Set(issues.filter(i => (i.kind === 'receipt' || i.kind === 'opening') && !ambiguousSources.has(`${i.docId}:${i.productId}`)).map(i => `${i.docId}:${i.productId}`));
  return issues.filter(i => {
    if (i.kind === 'layer') {
      const layer = (data?.inventoryLayers || []).find((l: any) => String(l.id) === i.docId);
      const origin = String(layer?.originReceiptId || layer?.receiptId || '');
      if (sourceKeys.has(`${origin}:${i.productId}`)) return false;
    }
    if (i.kind === 'invoice' || i.kind === 'customer-return') {
      const docs = i.kind === 'invoice' ? data?.invoices : data?.returns;
      const item = (docs || []).find((d: any) => d.id === i.docId)?.items?.[i.itemIndex];
      const fromSource = (item?.costSlices || []).some((sl: any) => sourceKeys.has(`${String(sl.receiptId || '')}:${i.productId}`) && !(Number(sl.unitCost) > 0));
      if (fromSource) return false;
    }
    return true;
  });
}

/** يملأ مجهول بند فاتورة/مرتجع (شرائح أو حقول) حتى كمية — بيرجّع اللي اتملأ فعلًا */
function fillItemUnknown(item: any, qtyToFill: number, unitCost: number, record: CostCorrectionRecord): number {
  const qty = Number(item?.quantity) || 0;
  if (!(qty > 0) || !(qtyToFill > EPS)) return 0;
  let remaining = Math.min(qtyToFill, qty);
  let filled = 0;
  const slices = Array.isArray(item.costSlices) ? item.costSlices : null;
  if (slices && slices.length) {
    const next: any[] = [];
    for (const sl of slices) {
      const q = Number(sl.quantity) || 0;
      const known = sl.unitCost != null && (Number(sl.unitCost) > 0 || sl.costZeroKnown === true) && sl.costUnknown !== true;
      if (!known && remaining > EPS && q > EPS) {
        const take = Math.min(q, remaining);
        next.push({ ...sl, quantity: take, unitCost, costCorrection: record });
        if (q - take > EPS) next.push({ ...sl, quantity: q - take });
        remaining -= take; filled += take;
      } else {
        next.push(sl);
      }
    }
    // شرائح لا تغطي الكمية كلها: الناقص مجهول بلا شريحة — بيتملى بشريحة موثقة
    const covered = next.reduce((s, sl) => s + (Number(sl.quantity) || 0), 0);
    if (remaining > EPS && covered < qty - EPS) {
      const take = Math.min(remaining, qty - covered);
      next.push({ quantity: take, unitCost, date: record.correctedAt.slice(0, 10), costCorrection: record });
      remaining -= take; filled += take;
    }
    item.costSlices = next;
  } else {
    const before = itemCostDetail(item, []);
    filled = Math.min(remaining, before.unknownQty);
    if (filled <= EPS) return 0;
    item.knownQty = Math.min(qty, before.knownQty + filled);
    item.knownCostTotal = round2(before.cost + filled * unitCost);
  }
  // إعادة اشتقاق الحقول من الشرائح/المعروف — مصدر واحد بعد التصحيح
  const after = itemCostDetail(item, []);
  item.knownQty = after.knownQty;
  item.knownCostTotal = round2(after.cost);
  if (after.unknownQty > EPS) {
    item.costUnknown = true;
    item.costShortfallQty = after.unknownQty;
    item.costAtSale = after.knownQty > EPS ? after.cost / after.knownQty : null;
  } else {
    delete item.costUnknown;
    delete item.costShortfallQty;
    item.costAtSale = qty > EPS ? after.cost / qty : unitCost;
  }
  item.costCorrection = record;
  return filled;
}

/** يملأ طبقات مجهولة مطابقة حتى كمية (تقسيم جزئي عند الحاجة) */
function fillLayers(data: any, match: (l: any) => boolean, qtyToFill: number, unitCost: number, record: CostCorrectionRecord): number {
  let remaining = qtyToFill;
  let touched = 0;
  const layers = data.inventoryLayers || [];
  for (let i = 0; i < layers.length && remaining > EPS; i++) {
    const layer = layers[i];
    if (!match(layer)) continue;
    const qty = Number(layer.quantity) || 0;
    if (!(qty > EPS) || layer.costZeroKnown === true || !(layer.costUnknown === true || !(Number(layer.unitCost) > 0))) continue;
    const take = Math.min(qty, remaining);
    if (take < qty - EPS) {
      layers.splice(i + 1, 0, { ...layer, id: `${layer.id}-u${Math.round(record.quantity * 1000)}-${i}`, quantity: qty - take });
      layer.quantity = take;
    }
    layer.unitCost = unitCost;
    delete layer.costUnknown;
    layer.costCorrection = record;
    remaining -= take; touched += 1;
  }
  return touched;
}

/** شرائح مجهولة من مصدر بعينه في فواتير/مرتجعات — نفس تكلفة المصدر بعد تصحيحه */
function fillSourceSlices(data: any, receiptId: string, productId: string, unitCost: number, record: CostCorrectionRecord, sourceLineIndex?: number): { invoiceItems: number; returnItems: number; repReturnItems: number } {
  const counts = { invoiceItems: 0, returnItems: 0, repReturnItems: 0 };
  const scan = (docs: any[], key: 'invoiceItems' | 'returnItems' | 'repReturnItems', isRep = false) => {
    for (const doc of docs || []) {
      if (doc.cancelledAt) continue;
      for (const item of doc.items || []) {
        if (item.productId !== productId || !Array.isArray(item.costSlices)) continue;
        const unknownFromSource = item.costSlices
          .filter((sl: any) => String(sl.receiptId || '') === receiptId && (sourceLineIndex == null || sl.sourceLineIndex == null || sl.sourceLineIndex === sourceLineIndex) && !(Number(sl.unitCost) > 0) && sl.costZeroKnown !== true)
          .reduce((s: number, sl: any) => s + (Number(sl.quantity) || 0), 0);
        if (unknownFromSource <= EPS) continue;
        // ملء شرائح المصدر فقط: بنمرّر الكمية وبنقصر الشرائح المعدّلة على المصدر
        let remaining = unknownFromSource;
        for (const sl of item.costSlices) {
          if (remaining <= EPS) break;
          if (String(sl.receiptId || '') !== receiptId || (sourceLineIndex != null && sl.sourceLineIndex != null && sl.sourceLineIndex !== sourceLineIndex) || Number(sl.unitCost) > 0 || sl.costZeroKnown === true) continue;
          sl.unitCost = unitCost;
          sl.costCorrection = record;
          remaining -= Number(sl.quantity) || 0;
        }
        if (isRep) {
          const known = item.costSlices.filter((sl: any) => Number(sl.unitCost) > 0 || sl.costZeroKnown === true);
          item.knownQty = known.reduce((s: number, sl: any) => s + (Number(sl.quantity) || 0), 0);
          item.knownCostTotal = round2(known.reduce((s: number, sl: any) => s + (Number(sl.quantity) || 0) * Number(sl.unitCost), 0));
          const stillUnknown = Math.max(0, (Number(item.quantity) || 0) - item.knownQty);
          if (stillUnknown > EPS) item.costUnknownQty = stillUnknown; else delete item.costUnknownQty;
          item.costCorrection = record;
          // قيمة المرتجع المعروفة بتزيد بقدر ما اتصحح من مصدره
          doc.totalValue = round2((Number(doc.totalValue) || 0) + unknownFromSource * unitCost);
          const docUnknown = repReturnItemsUnknownQty(doc);
          if (docUnknown > EPS) doc.costUnknownQty = docUnknown; else delete doc.costUnknownQty;
        } else {
          const after = itemCostDetail(item, []);
          item.knownQty = after.knownQty;
          item.knownCostTotal = round2(after.cost);
          if (after.unknownQty > EPS) { item.costUnknown = true; item.costShortfallQty = after.unknownQty; }
          else { delete item.costUnknown; delete item.costShortfallQty; }
          item.costAtSale = after.knownQty > EPS ? after.cost / after.knownQty : null;
          item.costCorrection = record;
          if (key === 'returnItems') {
            doc.totalCost = round2((doc.items || []).reduce((s: number, it: any) => s + itemCostDetail(it, []).cost, 0));
          }
        }
        counts[key] += 1;
      }
    }
  };
  scan(data.invoices, 'invoiceItems');
  scan(data.returns, 'returnItems');
  scan(data.representativeReturns, 'repReturnItems', true);
  return counts;
}

export function applyUnknownCostCorrection(data: any, issueId: string, input: CostCorrectionInput): CostCorrectionResult {
  const sourceNote = String(input?.sourceNote || '').trim();
  if (sourceNote.length < 3) {
    return { ok: false, message: 'اكتب مصدر التكلفة (فاتورة مورد/كشف/اتفاق) — التصحيح لازم يكون موثّقًا، ومفيش تخمين تلقائي.' };
  }
  const unitCost = resolveCorrectionUnitCost(input);
  if (unitCost != null && unitCost > 1_000_000_000) {
    return { ok: false, message: `تكلفة الوحدة (${unitCost}) فوق سقف المليار — غالبًا صفر زيادة. صحّحها أولًا.` };
  }
  if (unitCost == null) {
    return { ok: false, message: 'أدخل تكلفة وحدة أكبر من صفر، أو تكلفة مصدر ونسبة مصدر بين ١٪ و١٠٠٪.' };
  }
  if (issueId.startsWith('layer:') && input.quantity != null) {
    const layer0 = (data.inventoryLayers || []).find((l: any) => String(l.id) === issueId.slice(6));
    const origin0 = String(layer0?.originReceiptId || layer0?.receiptId || '');
    const hasSource = [...(data.stockReceipts || []), ...(data.openingStockDocs || [])].some((d: any) => d.id === origin0);
    if (hasSource) return { ok: false, message: 'طلب جزئي على طبقة مصدرها مجهول مرفوض: التصحيح على المصدر يكون بكمية السطر كاملة، ولن يتمدد طلبك صامتًا.' };
  }
  const issue = listUnknownCostIssues(data).find(i => i.id === issueId);
  if (!issue) return { ok: false, message: 'البند ده ما بقاش مجهولًا (اتصحح أو اتغيّر) — حدّث القائمة.' };
  const fillQty = input.quantity == null ? issue.unknownQty : Number(input.quantity);
  if (!Number.isFinite(fillQty) || fillQty <= EPS || fillQty > issue.unknownQty + 0.001) {
    return { ok: false, message: `كمية التصحيح لازم تكون بين صفر و${issue.unknownQty} (المجهول في البند).` };
  }
  // تصحيح المصدر جزئيًا بيوزّع التكلفة على وحدات مش معروف أيّها — ممنوع تخمينًا
  if ((issue.kind === 'receipt' || issue.kind === 'opening') && fillQty < issue.unknownQty - 0.001) {
    return { ok: false, message: 'تصحيح الاستلام/أول المدة بيكون على كل الكمية المجهولة في السطر مرة واحدة، عشان ما نوزّعش تكلفة على وحدات بالحدس. للتصحيح الجزئي صحّح الطبقة/البند نفسه.' };
  }

  if (issue.kind === 'receipt' || issue.kind === 'opening') {
    const docs = issue.kind === 'receipt' ? data.stockReceipts : data.openingStockDocs;
    const doc0 = (docs || []).find((d: any) => d.id === issue.docId);
    const lines0 = issue.kind === 'receipt' ? doc0?.items : doc0?.lines;
    const unknownSame = (lines0 || []).filter((x: any) => x.productId === issue.productId && !(Number(x.unitCost) > 0) && x.costZeroKnown !== true).length;
    const layers0 = (data.inventoryLayers || []).filter((l: any) => (String(l.receiptId || '') === issue.docId || String(l.originReceiptId || '') === issue.docId) && l.productId === issue.productId && (l.costUnknown === true || !(Number(l.unitCost) > 0)));
    if (unknownSame > 1 && layers0.some((l: any) => l.sourceLineIndex == null)) {
      return { ok: false, message: 'غامض: أكثر من سطر مجهول لنفس الصنف وطبقة بلا رقم سطر — لن نلوّن طبقة سطر آخر بالحدس. صحّح الطبقة نفسها أو راجع المستند.' };
    }
  }
  const next = clone(data);
  const record: CostCorrectionRecord = {
    unitCost, quantity: fillQty, sourceNote,
    ...(Number(input.sourceUnitCost) > 0 && Number(input.sourceRatioPercent) > 0
      ? { sourceUnitCost: Number(input.sourceUnitCost), sourceRatioPercent: Number(input.sourceRatioPercent) } : {}),
    correctedAt: input.correctedAt || new Date().toISOString(),
    basis: 'owner-entered'
  };
  const affected = { layers: 0, invoiceItems: 0, returnItems: 0, repReturnItems: 0, receiptValueDelta: 0 };

  if (issue.kind === 'receipt') {
    const rec = (next.stockReceipts || []).find((r: any) => r.id === issue.docId);
    const item = rec?.items?.[issue.itemIndex];
    if (!rec || !item) return { ok: false, message: 'الاستلام مش موجود.' };
    item.unitCost = unitCost;
    item.costCorrection = record;
    affected.receiptValueDelta = round2(fillQty * unitCost);
    rec.totalValue = round2((Number(rec.totalValue) || 0) + affected.receiptValueDelta);
    if (Number(rec.costUnknownQty) > 0) {
      rec.costUnknownQty = Math.max(0, Number(rec.costUnknownQty) - fillQty);
      if (rec.costUnknownQty <= EPS) delete rec.costUnknownQty;
    }
    // M-001: طبقة المرتجع receiptId=ret-<id> وأصلها originReceiptId=الاستلام —
    // المطابقة بالأصل كمان، وإلا التصحيح ما يوصلش للوحدات المرتجعة.
    affected.layers = fillLayers(next, l => (String(l.receiptId || '') === rec.id || String(l.originReceiptId || '') === rec.id) && l.productId === issue.productId && (l.sourceLineIndex == null || l.sourceLineIndex === issue.itemIndex), fillQty, unitCost, record);
    Object.assign(affected, { ...affected, ...fillSourceSlices(next, rec.id, issue.productId, unitCost, record, issue.itemIndex) });
  } else if (issue.kind === 'opening') {
    const doc = (next.openingStockDocs || []).find((d: any) => d.id === issue.docId);
    const line = doc?.lines?.[issue.itemIndex];
    if (!doc || !line) return { ok: false, message: 'مستند أول المدة مش موجود.' };
    line.unitCost = unitCost;
    line.costKnown = true;
    line.costCorrection = record;
    if (Number(doc.approvedUnknownLines) > 0) doc.approvedUnknownLines = Math.max(0, Number(doc.approvedUnknownLines) - 1);
    affected.receiptValueDelta = round2(fillQty * unitCost);
    doc.approvedValue = round2((Number(doc.approvedValue) || 0) + affected.receiptValueDelta);
    affected.layers = fillLayers(next, l => (String(l.receiptId || '') === doc.id || String(l.originReceiptId || '') === doc.id) && l.productId === issue.productId && (l.sourceLineIndex == null || l.sourceLineIndex === issue.itemIndex || String(l.id || '') === String(line.layerId || '')), fillQty, unitCost, record);
    Object.assign(affected, { ...affected, ...fillSourceSlices(next, doc.id, issue.productId, unitCost, record, issue.itemIndex) });
  } else if (issue.kind === 'layer') {
    const layer = (next.inventoryLayers || []).find((l: any) => String(l.id) === issue.docId);
    if (!layer) return { ok: false, message: 'الطبقة مش موجودة.' };
    // طبقة مصدرها استلام/أول مدة مجهول: التصحيح على المصدر عشان الرصيد يتفق
    // M-001: طبقة مرتجعة أصلها استلام/أول مدة — التصحيح على الأصل.
    const originId = String(layer.originReceiptId || layer.receiptId || '');
    const receipt = (next.stockReceipts || []).find((r: any) => r.id === originId);
    const receiptIdx = receipt ? (layer.sourceLineIndex != null ? layer.sourceLineIndex : (receipt.items || []).findIndex((it: any) => it.productId === issue.productId && !(Number(it.unitCost) > 0) && it.costZeroKnown !== true)) : -1;
    const opening = (next.openingStockDocs || []).find((d: any) => d.id === originId);
    const openingIdx = opening ? (layer.sourceLineIndex != null ? layer.sourceLineIndex : (opening.lines || []).findIndex((ln: any) => ln.productId === issue.productId && (ln.costKnown === false || !(Number(ln.unitCost) > 0)) && ln.costZeroKnown !== true)) : -1;
    const ambiguousReceipt = receipt && layer.sourceLineIndex == null && (receipt.items || []).filter((it: any) => it.productId === issue.productId && !(Number(it.unitCost) > 0) && it.costZeroKnown !== true).length > 1;
    if (receipt && receiptIdx >= 0 && !ambiguousReceipt) {
      return applyUnknownCostCorrection(data, `receipt:${receipt.id}:${receiptIdx}`, { ...input, quantity: undefined });
    }
    const ambiguousOpening = opening && layer.sourceLineIndex == null && (opening.lines || []).filter((ln: any) => ln.productId === issue.productId && (ln.costKnown === false || !(Number(ln.unitCost) > 0)) && ln.costZeroKnown !== true).length > 1;
    if (opening && openingIdx >= 0 && !ambiguousOpening) {
      return applyUnknownCostCorrection(data, `opening:${opening.id}:${openingIdx}`, { ...input, quantity: undefined });
    }
    affected.layers = fillLayers(next, l => String(l.id) === issue.docId, fillQty, unitCost, record);
  } else if (issue.kind === 'invoice' || issue.kind === 'customer-return') {
    const docs = issue.kind === 'invoice' ? next.invoices : next.returns;
    const doc = (docs || []).find((d: any) => d.id === issue.docId);
    const item = doc?.items?.[issue.itemIndex];
    if (!doc || !item) return { ok: false, message: 'المستند مش موجود.' };
    const filled = fillItemUnknown(item, fillQty, unitCost, record);
    if (filled <= EPS) return { ok: false, message: 'مفيش مجهول يتصحح في البند ده.' };
    if (issue.kind === 'invoice') {
      affected.invoiceItems = 1;
      // مرتجع مربوط بنفس الفاتورة والصنف: نفس الوحدات، نفس التكلفة
      for (const ret of next.returns || []) {
        if (ret.cancelledAt || ret.invoiceId !== doc.id) continue;
        for (const rItem of ret.items || []) {
          if (rItem.productId !== issue.productId) continue;
          if (fillItemUnknown(rItem, filled, unitCost, record) > EPS) {
            affected.returnItems += 1;
            ret.totalCost = round2((ret.items || []).reduce((s: number, it: any) => s + itemCostDetail(it, []).cost, 0));
          }
        }
      }
    } else {
      affected.returnItems = 1;
      doc.totalCost = round2((doc.items || []).reduce((s: number, it: any) => s + itemCostDetail(it, []).cost, 0));
    }
  } else if (issue.kind === 'rep-return') {
    const ret = (next.representativeReturns || []).find((r: any) => r.id === issue.docId);
    const item = ret?.items?.[issue.itemIndex];
    if (!ret || !item) return { ok: false, message: 'مرتجع المندوب مش موجود.' };
    if (issue.basis === 'safe-assumption') {
      // قديم بلا وسم: المعروف = قيمة البند الحالية، والمجهول المكافئ بيتملى
      // بتكلفة المالك — أو المالك بيأكد إنه خصم متفق عليه بتكلفة = سعر المرتجع
      // نفسه فيدخلها صراحةً؛ في الحالتين القرار مكتوب وموثّق، مش تخمين كود.
      const qty = Number(item.quantity) || 0;
      const knownValue = round2((Number(item.unitPrice) || 0) * qty);
      const filled = Math.min(fillQty, issue.unknownQty);
      item.knownQty = Math.min(qty, qty - issue.unknownQty + filled);
      item.knownCostTotal = round2(knownValue + filled * unitCost);
      const stillUnknown = Math.max(0, issue.unknownQty - filled);
      if (stillUnknown > EPS) item.costUnknownQty = stillUnknown; else delete item.costUnknownQty;
      item.costCorrection = record;
      ret.totalValue = round2((Number(ret.totalValue) || 0) + filled * unitCost);
    } else {
      const filled = fillItemUnknown(item, fillQty, unitCost, record);
      if (filled <= EPS) return { ok: false, message: 'مفيش مجهول يتصحح في البند ده.' };
      // fillItemUnknown بيكتب costShortfallQty — مرتجع المندوب وسمه costUnknownQty
      if (Number(item.costShortfallQty) > EPS) item.costUnknownQty = Number(item.costShortfallQty);
      else delete item.costUnknownQty;
      delete item.costShortfallQty;
      delete item.costUnknown;
      ret.totalValue = round2((Number(ret.totalValue) || 0) + filled * unitCost);
    }
    const docUnknown = repReturnItemsUnknownQty(ret);
    if (docUnknown > EPS) ret.costUnknownQty = docUnknown; else delete ret.costUnknownQty;
    affected.repReturnItems = 1;
  }

  return {
    ok: true,
    message: `اتصحح ${fillQty} وحدة من «${issue.productName}» بتكلفة ${unitCost} — المصدر: ${sourceNote}`,
    data: next,
    correction: record,
    issue,
    audit: {
      action: 'unknown_cost_correction',
      entity: issue.kind,
      entityId: issue.docId,
      details: `تصحيح تكلفة مجهولة (${issue.label}): ${issue.productName} × ${fillQty} بتكلفة وحدة ${unitCost}`
        + (record.sourceUnitCost ? ` (مصدر ${record.sourceUnitCost} × ${record.sourceRatioPercent}٪)` : '')
        + ` — مصدر موثّق: ${sourceNote}`,
      amount: round2(fillQty * unitCost),
      effectDate: issue.date || undefined
    },
    affected
  };
}
