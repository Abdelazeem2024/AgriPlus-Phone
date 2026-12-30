/**
 * تكلفة الطبقات (FIFO) — مصدر واحد للمتجر والشاشة.
 * B4: FIFO صارم بالتاريخ (بلا preferKnown)، طبقة مستقبلية لا تُستهلك قبل
 * تاريخها، وكل استهلاك يرجع بشرائح مصدره (كمية×تكلفة×تاريخ×استلام) عشان
 * المرتجع/الحذف/تعديل الاستلام يشتغلوا بالمصدر لا بالمطابقة بالسعر.
 */
import type { CostSlice, InventoryLayer } from '../types';
import { localDateString } from './utils';
import { isKnownUnitCost } from './costs';

export function sortLayersFifo<T extends { date: string }>(layers: T[]): T[] {
  const rank = (d: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(String(d || '')) ? 0 : 1);
  return layers
    .map((l, i) => ({ l, i }))
    .sort((a, b) => rank(a.l.date) - rank(b.l.date) || String(a.l.date).localeCompare(String(b.l.date)) || a.i - b.i)
    .map(x => x.l);
}

export interface ConsumeResult { cost: number; unknownQty: number; knownQty: number; slices: CostSlice[] }

/** خصم كمية من الطبقات بالأقدم أولاً. المستقبلية (بعد asOfDate) خارج الاستهلاك. */
export function consumeLayers(
  layers: InventoryLayer[], productId: string, quantity: number,
  opts: { preferUnknown?: boolean; asOfDate?: string; preferReceiptIds?: Set<string> } = {}
): ConsumeResult {
  let remaining = quantity;
  let cost = 0;
  const asOf = /^\d{4}-\d{2}-\d{2}/.test(String(opts.asOfDate || '')) ? String(opts.asOfDate) : localDateString();
  let productLayers = sortLayersFifo(layers.filter(l => l.productId === productId && l.quantity > 0
    && !(/^\d{4}-\d{2}-\d{2}/.test(String(l.date || '')) && String(l.date) > asOf)));
  // تسوية لتحت فقط: المجهولة أولًا حتى لا تتحول المعروفة لصفر. البيع/التعديل FIFO صارم.
  // مرتجع المندوب: طبقات استلام المندوب نفسه أولًا (FIFO داخلها) — تسعيره
  // بـFIFO مخزن المحل كان يعمل دينًا وهميًا (PDF-4: خصم 120 بدل 130).
  if (opts.preferReceiptIds && opts.preferReceiptIds.size) {
    const src = (l: any) => opts.preferReceiptIds!.has(String(l.originReceiptId || l.receiptId || ''));
    productLayers = [...productLayers.filter(src), ...productLayers.filter(l => !src(l))];
  }
  if (opts.preferUnknown) {
    productLayers = [
      ...productLayers.filter(l => !isKnownUnitCost(l.unitCost, (l as any).costZeroKnown, (l as any).costUnknown)),
      ...productLayers.filter(l => isKnownUnitCost(l.unitCost, (l as any).costZeroKnown, (l as any).costUnknown))
    ];
  }
  let unknownQty = 0;
  const slices: CostSlice[] = [];
  for (const layer of productLayers) {
    if (remaining <= 0.00001) break;
    const take = Math.min(layer.quantity, remaining);
    const known = isKnownUnitCost(layer.unitCost, (layer as any).costZeroKnown, (layer as any).costUnknown);
    if (known) cost += take * layer.unitCost; else unknownQty += take;
    slices.push({
      quantity: Math.round(take * 10000) / 10000,
      unitCost: known ? Number(layer.unitCost) : null,
      ...(known && Number(layer.unitCost) === 0 ? { costZeroKnown: true } : {}),
      date: String(layer.date || ''),
      receiptId: String((layer as any).originReceiptId || layer.receiptId || '') || undefined,
      layerId: layer.id,
      sourceLineIndex: (layer as any).sourceLineIndex
    });
    layer.quantity -= take;
    remaining -= take;
  }
  if (remaining > 0.00001) {
    unknownQty += remaining;
    slices.push({ quantity: Math.round(remaining * 10000) / 10000, unitCost: null, date: asOf });
  }
  return { cost, unknownQty, knownQty: Math.max(0, quantity - unknownQty), slices };
}

/** تقطيع شرائح محفوظة: تخطي alreadyQty ثم أخذ qty — مرتجعات متتالية بلا إعادة. */
export function sliceCostSlices(slices: CostSlice[] | undefined, alreadyQty: number, qty: number): CostSlice[] {
  const out: CostSlice[] = [];
  let skip = Math.max(0, alreadyQty);
  let left = Math.max(0, qty);
  for (const s of slices || []) {
    if (left <= 0.00001) break;
    let q = Number(s.quantity) || 0;
    if (skip > 0) { const sk = Math.min(q, skip); q -= sk; skip -= sk; }
    if (q <= 0.00001) continue;
    const take = Math.min(q, left);
    out.push({ ...s, quantity: Math.round(take * 10000) / 10000 });
    left -= take;
  }
  if (left > 0.00001) out.push({ quantity: Math.round(left * 10000) / 10000, unitCost: null, date: '' });
  return out;
}

export function summarizeSlices(slices: CostSlice[] | undefined): { knownQty: number; knownCostTotal: number; unknownQty: number } {
  let knownQty = 0, knownCostTotal = 0, unknownQty = 0;
  for (const s of slices || []) {
    const q = Number(s.quantity) || 0;
    if (isKnownUnitCost(s.unitCost, (s as any).costZeroKnown, (s as any).costUnknown)) { knownQty += q; knownCostTotal += q * Number(s.unitCost); }
    else unknownQty += q;
  }
  return { knownQty, knownCostTotal: Math.round(knownCostTotal * 100) / 100, unknownQty };
}

/** معاينة تكلفة مرتجع بلا استهلاك: نفس ترتيب وتاريخ المتجر، على نسخة. */
export function previewLayerCost(
  layers: InventoryLayer[] | undefined,
  items: { productId: string; quantity: number }[],
  asOfDate?: string,
  opts: { preferReceiptIds?: Set<string> } = {}
): { total: number; unitPrice: Map<string, number>; unknownQty: number; itemTotals: number[]; itemUnknownQty: number[] } {
  const clone = (layers || []).map(l => ({ ...l }));
  const unitPrice = new Map<string, number>();
  const itemTotals: number[] = [];
  const itemUnknownQty: number[] = [];
  let total = 0;
  let unknownQty = 0;
  for (const it of items) {
    const qty = Number(it.quantity) || 0;
    const c = consumeLayers(clone, it.productId, qty, { asOfDate, preferReceiptIds: opts.preferReceiptIds });
    total += c.cost;
    unknownQty += c.unknownQty;
    // B2: قيمة كل بند كما ستُحفظ بالظبط — الشاشة كانت تعرض سعر وحدة مقرّبًا
    // × الكمية فيختلف المعروض عن المحفوظ بقرش، وبند مكرر للصنف يغلب سعره.
    itemTotals.push(c.cost);
    itemUnknownQty.push(c.unknownQty);
    unitPrice.set(it.productId, qty > 0 ? Math.round((c.cost / qty) * 100) / 100 : 0);
  }
  return { total: Math.round(total * 100) / 100, unitPrice, unknownQty, itemTotals, itemUnknownQty };
}
