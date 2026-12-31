/**
 * E1040: صنف مفقود ومستنداته باقية — إصلاح لا رفض للملف كله.
 * ============================================================
 * العيب المقاس (صورة المالك 2026-12-31): استيراد ملف فيه 11 حركة
 * مخزون على صنف مش موجود في قائمة الأصناف اترفض كله برسالة
 * «الملف مش صالح … (وكمان 10 مشكلة تانية)». الصنف اتحذف في إصدار
 * قديم قبل حارس الحذف (أو اتأرشفت فواتيره فبقى قابلًا للحذف ثم
 * رجعت بالأرشيف، أو دخل باستيراد جزئي بلا قسم أصناف)، وحركاته
 * ومستنداته فضلت — فتصدير البرنامج نفسه بقى غير قابل للاسترجاع،
 * وده ضد قاعدة المالك: ملف JSON القديم يُقبل بلا فقد.
 *
 * الإصلاح الجذري: الصنف المفقود يُعاد إنشاؤه **بنفس معرّفه**
 * وباسمه اللقطة من مستنداته، متوقفًا (active:false) فما يظهرش في
 * فواتير جديدة، ورصيده يتعاد بناؤه من مستنداته/حركاته بمسار
 * rebuildMissingStock القائم (currentStock غائب)، وأسعاره من آخر
 * مستند معروف أو صفر = «غير معروفة» بالاتفاق القائم، لا تكلفة
 * مخترعة. الإصلاح معلن في معاينة الاستيراد ونتيجته، مش صامت.
 *
 * حدود الإصلاح: مرجع بلا اسم لقطة وبمعرّف مش UUID (ملف غريب
 * تالف) يفضل مرفوضًا بالاسم في التحقق — لا نخترع صنفًا من لا شيء.
 * طبقة بلا productId أصلًا تفضل مرفوضة (قيمة شبحية).
 */

import { movementSignedQuantity } from './movements';

export interface RepairedProduct {
  id: string;
  name: string;
  /** عدد الصفوف/البنود اللي كانت بتشاور على الصنف المفقود */
  refs: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RefInfo {
  refs: number;
  name: string;
  nameDate: string;
  nameRank: number;
  nameAt: string;
  salePrice: number;
  saleDate: string;
  purchasePrice: number;
  purchaseDate: string;
  unit: string;
  firstDate: string;
  lastDate: string;
  /** صافي الحركات — العجز السالب لا يختفي بصفر */
  movementNet: number;
  hasMovements: boolean;
  /** توريد موثّق بالمستندات وصافيها — عجزها يفضل سالبًا */
  docSupply: number;
  docNet: number;
  layerQty: number;
  openingAdjustNet: number;
  hasOpeningAdjustments: boolean;
}

/** معرّف موحّد: قصّ مسافات، وUUID بحروف صغيرة — نفس الصنف لا يتكرر */
export const canonicalProductId = (id: any): string => {
  const t = String(id ?? '').trim();
  return UUID_RE.test(t) ? t.toLowerCase() : t;
};

const dateOf = (row: any): string =>
  /^\d{4}-\d{2}-\d{2}/.test(String(row?.date || row?.createdAt || ''))
    ? String(row.date || row.createdAt).slice(0, 10) : '';

/** كل مراجع الأصناف في البيانات: معرّف موحّد → لقطات الاسم/الأسعار/الصافي */
export function collectProductRefs(data: any): Map<string, RefInfo> {
  const refs = new Map<string, RefInfo>();
  const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
  const note = (id: any, row: any, item: any,
    kind: 'sale' | 'purchase' | 'other' | 'movement' | 'layer',
    delta = 0, supply = 0) => {
    const pid = canonicalProductId(id);
    if (!pid) return;
    let info = refs.get(pid);
    if (!info) {
      info = { refs: 0, name: '', nameDate: '', nameRank: 0, nameAt: '', salePrice: 0, saleDate: '',
        purchasePrice: 0, purchaseDate: '', unit: '', firstDate: '', lastDate: '',
        movementNet: 0, hasMovements: false, docSupply: 0, docNet: 0, layerQty: 0,
        openingAdjustNet: 0, hasOpeningAdjustments: false };
      refs.set(pid, info);
    }
    info.refs += 1;
    if (kind === 'movement') {
      info.hasMovements = true;
      const signed = movementSignedQuantity(row);
      if (signed != null) {
        info.movementNet = round6(info.movementNet + signed);
        // تسوية يدوية حدث مستندي؛ opening_adjust نسخة من تسوية
        // المستند نفسه فلا تُحسب مرتين في صافي المستندات.
        if (String(row?.type || '') === 'opening_adjust') {
          info.openingAdjustNet = round6(info.openingAdjustNet + signed);
        }
        if (String(row?.type || '') === 'adjust') {
          info.docNet = round6(info.docNet + signed);
          if (signed > 0) info.docSupply = round6(info.docSupply + signed);
        }
      }
    } else {
      info.docNet = round6(info.docNet + delta);
      info.docSupply = round6(info.docSupply + supply);
      if (kind === 'layer') info.layerQty = round6(info.layerQty + Math.max(0, Number(item?.quantity) || 0));
    }
    const date = dateOf(row);
    if (date && (!info.firstDate || date < info.firstDate)) info.firstDate = date;
    if (date && date > info.lastDate) info.lastDate = date;
    const name = String(item?.productName ?? row?.productName ?? '').trim();
    const rank = kind === 'movement' || kind === 'layer' ? 1 : 2;
    const at = String(row?.createdAt || date || '');
    if (name && (at > info.nameAt || (at === info.nameAt && rank >= info.nameRank))) {
      info.name = name; info.nameDate = date; info.nameRank = rank; info.nameAt = at;
    }
    const unit = String(item?.unit ?? '').trim();
    if (unit && !info.unit) info.unit = unit;
    const price = Number(item?.unitPrice);
    if (Number.isFinite(price) && price > 0 && date >= info.saleDate) {
      info.salePrice = price; info.saleDate = date;
    }
    const cost = Number(item?.unitCost);
    if (Number.isFinite(cost) && cost > 0 && item?.costUnknown !== true
      && date >= info.purchaseDate) {
      info.purchasePrice = cost; info.purchaseDate = date;
    }
  };
  const qty = (it: any) => Math.max(0, Number(it?.quantity) || 0);
  const items = (rows: any, kind: 'sale' | 'purchase' | 'other',
    deltaOf: (row: any, it: any) => [number, number]) => {
    for (const row of Array.isArray(rows) ? rows : []) {
      for (const it of Array.isArray(row?.items) ? row.items : []) {
        const [delta, supply] = deltaOf(row, it);
        note(it?.productId, row, it, kind, delta, supply);
      }
    }
  };
  items(data?.invoices, 'sale', (r, it) => [r?.cancelledAt ? 0 : -qty(it), 0]);
  items(data?.returns, 'sale', (r, it) => r?.cancelledAt ? [0, 0] : [qty(it), qty(it)]);
  items(data?.stockReceipts, 'purchase', (_r, it) => [qty(it), qty(it)]);
  items(data?.representativeReturns, 'other', (r, it) => [r?.cancelledAt ? 0 : -qty(it), 0]);
  for (const m of Array.isArray(data?.stockMovements) ? data.stockMovements : []) {
    note(m?.productId, m, m, 'movement');
  }
  for (const l of Array.isArray(data?.inventoryLayers) ? data.inventoryLayers : []) {
    note(l?.productId, l, l, 'layer');
  }
  for (const doc of Array.isArray(data?.openingStockDocs) ? data.openingStockDocs : []) {
    const approved = doc?.status === 'approved';
    for (const line of Array.isArray(doc?.lines) ? doc.lines : []) {
      note(line?.productId, doc, line, 'purchase',
        approved ? qty(line) : 0, approved ? qty(line) : 0);
    }
    for (const adj of Array.isArray(doc?.adjustments) ? doc.adjustments : []) {
      const adjRow = { ...doc, date: adj?.date || doc.date };
      for (const line of Array.isArray(adj?.lines) ? adj.lines : []) {
        note(line?.productId, adjRow, line, 'purchase',
          approved ? qty(line) : 0, approved ? qty(line) : 0);
      }
      for (const row of Array.isArray(adj?.stocktake) ? adj.stocktake : []) {
        const diff = Number(row?.diff) || 0;
        note(row?.productId, adjRow, row, 'purchase',
          approved ? diff : 0, approved ? Math.max(0, diff) : 0);
      }
    }
  }
  for (const doc of Array.isArray(data?.openingStockDocs) ? data.openingStockDocs : []) {
    for (const adj of Array.isArray(doc?.adjustments) ? doc.adjustments : []) {
      for (const row of [...(Array.isArray(adj?.lines) ? adj.lines : []),
        ...(Array.isArray(adj?.stocktake) ? adj.stocktake : [])]) {
        const info = refs.get(canonicalProductId(row?.productId));
        if (info) info.hasOpeningAdjustments = true;
      }
    }
  }
  return refs;
}

/** إعادة كتابة productId لصورته الموحّدة/الموجودة — نسخ عند الكتابة بس */
function rewriteProductIds(data: any, targetOf: (raw: any) => string | null): any {
  let out = data;
  const fixRow = (row: any): any => {
    if (!row || typeof row !== 'object') return row;
    const target = targetOf(row.productId);
    return target && target !== row.productId ? { ...row, productId: target } : row;
  };
  const fixItems = (rows: any): any => {
    if (!Array.isArray(rows)) return rows;
    let changed = false;
    const next = rows.map((row: any) => {
      if (!row || !Array.isArray(row.items)) return row;
      let rowChanged = false;
      const items = row.items.map((it: any) => {
        const fixed = fixRow(it);
        if (fixed !== it) rowChanged = true;
        return fixed;
      });
      if (rowChanged) { changed = true; return { ...row, items }; }
      return row;
    });
    return changed ? next : rows;
  };
  const fixFlat = (rows: any): any => {
    if (!Array.isArray(rows)) return rows;
    let changed = false;
    const next = rows.map((row: any) => {
      const fixed = fixRow(row);
      if (fixed !== row) changed = true;
      return fixed;
    });
    return changed ? next : rows;
  };
  for (const key of ['invoices', 'returns', 'stockReceipts', 'representativeReturns']) {
    const next = fixItems(out[key]);
    if (next !== out[key]) out = { ...out, [key]: next };
  }
  for (const key of ['stockMovements', 'inventoryLayers']) {
    const next = fixFlat(out[key]);
    if (next !== out[key]) out = { ...out, [key]: next };
  }
  if (Array.isArray(out.openingStockDocs)) {
    let changed = false;
    const docs = out.openingStockDocs.map((doc: any) => {
      if (!doc || typeof doc !== 'object') return doc;
      let next = doc;
      const lines = fixFlat(doc.lines);
      if (lines !== doc.lines) next = { ...next, lines };
      if (Array.isArray(doc.adjustments)) {
        let adjChanged = false;
        const adjustments = doc.adjustments.map((adj: any) => {
          if (!adj || typeof adj !== 'object') return adj;
          let a = adj;
          const al = fixFlat(adj.lines);
          if (al !== adj.lines) a = { ...a, lines: al };
          const st = fixFlat(adj.stocktake);
          if (st !== adj.stocktake) a = { ...a, stocktake: st };
          if (a !== adj) adjChanged = true;
          return a;
        });
        if (adjChanged) next = { ...next, adjustments };
      }
      if (next !== doc) changed = true;
      return next;
    });
    if (changed) out = { ...out, openingStockDocs: docs };
  }
  return out;
}

/**
 * يعيد إنشاء الأصناف المفقودة اللي مستنداتها باقية. لا يلمس صنفًا
 * موجودًا، ولا يعدّل أي مستند. بلا يتامى قابلين للإصلاح يرجع نفس
 * الكائن (idempotent، وبلا نسخ على البيانات الكبيرة السليمة).
 */
export function repairOrphanProducts<T extends Record<string, any>>(
  data: T
): { data: T; repaired: RepairedProduct[] } {
  if (!data || typeof data !== 'object' || !Array.isArray(data.products)) {
    return { data, repaired: [] };
  }
  const existingByCanonical = new Map<string, string>();
  for (const p of data.products) {
    const exact = String(p?.id ?? '');
    if (exact && !existingByCanonical.has(canonicalProductId(exact))) {
      existingByCanonical.set(canonicalProductId(exact), exact);
    }
  }
  const repaired: RepairedProduct[] = [];
  const added: any[] = [];
  for (const [pid, info] of collectProductRefs(data)) {
    if (existingByCanonical.has(pid)) continue;
    // ملف غريب: معرّف قصير بلا اسم لقطة — التحقق يرفضه بالاسم
    if (!info.name && !UUID_RE.test(pid)) continue;
    const name = info.name || `صنف محذوف ${pid.slice(0, 8)}`;
    // العجز السالب لا يختفي بصفر مهما كان المرجع الجانبي: توريد
    // موثّق ناقصه بيع أكبر (استلام 20 وبيع 25 ⇒ −5)، أو صافي
    // حركات سالب بلا توريد موثّق يغطيه (فاتورة ملغاة/طبقة صفرية
    // بجانبه لا تصفّره). الرصيد السالب حالة معتمدة «محتاج جرد».
    const effectiveMovementNet = info.hasOpeningAdjustments
      ? Math.round((info.movementNet - info.openingAdjustNet) * 1e6) / 1e6
      : info.movementNet;
    const deficit = info.docSupply > 0.00001 && info.docNet < -0.00001
      ? info.docNet
      : info.hasMovements && effectiveMovementNet < -0.00001
        && info.docNet <= 0.00001 && info.layerQty <= 0.00001
        ? effectiveMovementNet : null;
    added.push({
      id: pid,
      name,
      tradeName: '',
      activeIngredient: '',
      concentration: '',
      company: '',
      unit: info.unit || 'وحدة',
      purchasePrice: info.purchasePrice,
      salePrice: info.salePrice,
      minStock: 0,
      // currentStock غائب عمدًا: rebuildMissingStock يعيد بناء
      // الرصيد والطبقات من المستندات/الحركات، لا رقم مخترع هنا —
      // إلا العجز السالب فوق فيُثبَّت كما هو.
      ...(deficit != null ? { currentStock: deficit } : {}),
      category: 'insecticide',
      notes: 'أُعيد إنشاؤه عند الاستيراد — راجع بياناته',
      active: false,
      repairedOrphan: true,
      repairedStockPending: true,
      createdAt: info.firstDate ? `${info.firstDate}T00:00:00.000Z` : '',
      updatedAt: info.lastDate ? `${info.lastDate}T00:00:00.000Z` : ''
    });
    repaired.push({ id: pid, name, refs: info.refs });
  }
  const addedIds = new Set(added.map(p => p.id));
  const rewritten = rewriteProductIds(data, (raw: any) => {
    const canonical = canonicalProductId(raw);
    if (!canonical) return null;
    return existingByCanonical.get(canonical)
      || (addedIds.has(canonical) ? canonical : null);
  });
  if (!added.length) return { data: rewritten, repaired };
  return { data: { ...rewritten, products: [...data.products, ...added] }, repaired };
}

/** محاذاة رصيد المُصلَح لصافي مستنداته بعد إعادة البناء:
 * بيع فوق الاستلام غطّاه توريد لاحق (استلام 20، بيع 25، مرتجع 10)
 * كان بيخلي طبقات/رصيد 10 والصافي المستندي 5 صامتًا. الفائض
 * يُقصّ من أقدم الطبقات والرصيد يبقى الصافي، مرة واحدة عند
 * الإصلاح (علامة pending تُمسح فلا تلمس بيعًا لاحقًا مشروعًا). */
export function alignRepairedStock<T extends Record<string, any>>(data: T): T {
  if (!data || !Array.isArray(data.products)) return data;
  const pending = data.products.filter((p: any) => p?.repairedStockPending);
  if (!pending.length) return data;
  const refs = collectProductRefs(data);
  let layers: any[] = Array.isArray(data.inventoryLayers) ? data.inventoryLayers : [];
  let layersChanged = false;
  const products = data.products.map((p: any) => {
    if (!p?.repairedStockPending) return p;
    const { repairedStockPending: _pending, ...rest } = p;
    const info = refs.get(canonicalProductId(p.id));
    const stock = Number(rest.currentStock);
    if (!info || info.docSupply <= 0.00001 || !Number.isFinite(stock)
      || stock <= info.docNet + 0.00001) return rest;
    let excess = Math.round((stock - info.docNet) * 1e6) / 1e6;
    layers = layers.map((l: any) => {
      if (excess <= 0.00001 || canonicalProductId(l?.productId) !== canonicalProductId(p.id)) return l;
      const take = Math.min(Math.max(0, Number(l.quantity) || 0), excess);
      if (take <= 0) return l;
      excess = Math.round((excess - take) * 1e6) / 1e6;
      layersChanged = true;
      return { ...l, quantity: Math.round(((Number(l.quantity) || 0) - take) * 1e6) / 1e6 };
    }).filter((l: any) => !(canonicalProductId(l?.productId) === canonicalProductId(p.id)
      && !(Number(l.quantity) > 0.00001)));
    return { ...rest, currentStock: info.docNet };
  });
  return { ...data, products, ...(layersChanged ? { inventoryLayers: layers } : {}) };
}

/** سطر إعلان الإصلاح للمعاينة/النتيجة — أسماء لا معرّفات */
export function describeRepairedProducts(repaired: RepairedProduct[]): string {
  if (!repaired.length) return '';
  const names = repaired.slice(0, 12).map(r => `«${r.name}»`).join('، ')
    + (repaired.length > 12 ? ` وكمان ${repaired.length - 12}` : '');
  const refs = repaired.reduce((s, r) => s + r.refs, 0);
  return `${repaired.length} صنف كان محذوفًا ومستنداته باقية (${names} — ${refs} مرجع) `
    + 'أُعيد إنشاؤه متوقفًا بنفس اسمه ورصيده من مستنداته، بلا فقد أي مستند. راجع بياناته من شاشة الأصناف.';
}
