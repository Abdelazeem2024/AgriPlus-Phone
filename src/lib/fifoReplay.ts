/**
 * M-008: إعادة FIFO بعد نقل تاريخ استلام.
 * تعديل التاريخ كان بيحرّك الطبقة ويسيب شرائح البيوع المسجلة على توزيعها
 * القديم (شريحة بتاريخ بعد البيع نفسه). هنا إعادة بناء زمنية كاملة للصنف:
 * توريد (استلام/أول مدة) وبيع ومرتجع عميل ومرتجع مندوب بترتيب التاريخ،
 * وكل بيع يستهلك الأقدم المتاح في تاريخه.
 *
 * الأمان قبل الشمول: أي صنف فيه تسويات جرد/حركات تعديل، أو بيع قديم بلا
 * شرائح، أو كمية لا تتجمع على الرصيد، أو قيمة معروفة لا تتجمع
 * (تكلفة + رف = مشتريات) — الإعادة بتترفض بسبب صريح والمستدعي بيمنع نقل
 * التاريخ العابر لبيع بدل إعادة عمياء تكسر التتبع.
 */
import { sliceCostSlices, summarizeSlices } from './layerCost';

const EPS = 0.00001;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const clone = (v: any) => JSON.parse(JSON.stringify(v ?? {}));

export interface FifoReplayResult {
  ok: boolean;
  reason?: string;
  invoices?: any[];
  returns?: any[];
  representativeReturns?: any[];
  inventoryLayers?: any[];
}

interface PoolEntry {
  qty: number;
  unitCost: number | null;
  costZeroKnown?: boolean;
  date: string;
  originReceiptId?: string;
  sourceLineIndex?: number;
  layerReceiptId: string;
  seq: number;
}

function applyItemCost(item: any, slices: any[]): any {
  const sum = summarizeSlices(slices);
  const qty = Number(item.quantity) || 0;
  return {
    ...item,
    costSlices: slices,
    knownQty: sum.knownQty > EPS ? sum.knownQty : undefined,
    knownCostTotal: sum.knownCostTotal > EPS ? sum.knownCostTotal : undefined,
    costShortfallQty: sum.unknownQty > EPS ? sum.unknownQty : undefined,
    costUnknown: sum.unknownQty > EPS ? true : undefined,
    costAtSale: sum.unknownQty > EPS ? null : (qty > EPS ? sum.knownCostTotal / qty : item.costAtSale),
    costZeroKnown: sum.unknownQty <= EPS && sum.knownQty > EPS && sum.knownCostTotal <= EPS ? true : undefined
  };
}

export function replayFifoForProducts(
  data: any,
  productIds: string[],
  stockAfterByProduct: Map<string, number>
): FifoReplayResult {
  const next = clone(data);
  const invoices: any[] = next.invoices || [];
  const returns: any[] = next.returns || [];
  const repReturns: any[] = next.representativeReturns || [];
  let layers: any[] = next.inventoryLayers || [];

  for (const productId of productIds) {
    // ── أهلية: تسويات/تعديلات مخزون بتكسر إعادة البناء من المستندات ──
    const badMovement = (next.stockMovements || []).some((m: any) =>
      m.productId === productId && ['adjust', 'opening_adjust'].includes(String(m.type || '')));
    if (badMovement) return { ok: false, reason: 'فيه تسوية جرد/تعديل مخزون على الصنف' };
    const badLayer = layers.some((l: any) => l.productId === productId
      && ['stock-adjust', 'stock-opening'].includes(String(l.receiptId || '')));
    if (badLayer) return { ok: false, reason: 'فيه طبقة تسوية على الصنف' };

    // ── التوريد: استلامات + أول مدة معتمد (سطوره الأصلية بس) ──
    type Event = { date: string; seq: number; kind: string; run: () => void };
    const events: Event[] = [];
    const pool: PoolEntry[] = [];
    let seq = 0;
    let supplyQty = 0;
    let supplyKnownValue = 0;
    const addSupply = (date: string, qty: number, unitCost: number | null, receiptId: string, lineIdx: number, costZeroKnown = false) => {
      supplyQty += qty;
      if (unitCost != null && unitCost > 0) supplyKnownValue += qty * unitCost;
      const entry: PoolEntry = {
        qty, unitCost: unitCost != null && (unitCost > 0 || costZeroKnown) ? unitCost : null,
        costZeroKnown: costZeroKnown && unitCost === 0 ? true : undefined,
        date, originReceiptId: receiptId, sourceLineIndex: lineIdx,
        layerReceiptId: receiptId, seq: seq++
      };
      events.push({ date, seq: entry.seq, kind: 'supply', run: () => { pool.push(entry); } });
    };
    (next.stockReceipts || []).forEach((rec: any) => {
      (rec.items || []).forEach((it: any, idx: number) => {
        if (it.productId !== productId) return;
        const qty = Number(it.quantity) || 0;
        if (qty > EPS) addSupply(String(rec.date || ''), qty,
          it.unitCost == null ? null : Number(it.unitCost), String(rec.id), idx, it.costZeroKnown === true);
      });
    });
    (next.openingStockDocs || []).forEach((doc: any) => {
      if (doc.status !== 'approved') return;
      if ((doc.adjustments || []).length) {
        // تسويات على المستند: الصنف غير مؤهل لو سطوره فيه
        if ((doc.lines || []).some((l: any) => l.productId === productId)) {
          events.push({ date: '9999-12-31', seq: seq++, kind: 'bad', run: () => {} });
        }
      }
      (doc.lines || []).forEach((line: any, idx: number) => {
        if (line.productId !== productId) return;
        const qty = Number(line.quantity) || 0;
        if (qty > EPS) addSupply(String(doc.date || ''), qty,
          line.costKnown === false || line.unitCost == null ? null : Number(line.unitCost),
          String(doc.id), idx, line.costZeroKnown === true);
      });
    });
    if (events.some(e => e.kind === 'bad')) {
      return { ok: false, reason: 'مستند أول مدة عليه تسويات' };
    }

    const consume = (qty: number, asOf: string): any[] => {
      let remaining = qty;
      const slices: any[] = [];
      const ordered = pool
        .filter(e => e.qty > EPS && !(e.date && e.date > asOf))
        .sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq);
      for (const entry of ordered) {
        if (remaining <= EPS) break;
        const take = Math.min(entry.qty, remaining);
        entry.qty -= take;
        remaining -= take;
        slices.push({
          quantity: Math.round(take * 10000) / 10000,
          unitCost: entry.unitCost,
          ...(entry.costZeroKnown ? { costZeroKnown: true } : {}),
          date: entry.date,
          receiptId: entry.originReceiptId,
          sourceLineIndex: entry.sourceLineIndex
        });
      }
      if (remaining > EPS) {
        slices.push({ quantity: Math.round(remaining * 10000) / 10000, unitCost: null, date: asOf });
      }
      return slices;
    };

    let salesQty = 0;
    let repQty = 0;
    let custReturnQty = 0;
    // شرائح الفاتورة الجديدة لكل سطر — مرتجع العميل بياخد منها بترتيبه
    const invoiceSlicesByKey = new Map<string, any[]>();
    const returnedByKey = new Map<string, number>();

    for (const inv of invoices) {
      (inv.items || []).forEach((it: any, idx: number) => {
        if (it.productId !== productId) return;
        if (!Array.isArray(it.costSlices) || !it.costSlices.length) {
          events.push({ date: '9999-12-31', seq: seq++, kind: 'bad-legacy', run: () => {} });
          return;
        }
        const qty = Number(it.quantity) || 0;
        salesQty += qty;
        const mySeq = seq++;
        events.push({
          date: String(inv.date || ''), seq: mySeq, kind: 'sale',
          run: () => {
            const slices = consume(qty, String(inv.date || ''));
            invoiceSlicesByKey.set(`${inv.id}:${idx}`, slices);
            inv.items[idx] = applyItemCost(it, slices);
          }
        });
      });
    }
    for (const ret of repReturns) {
      (ret.items || []).forEach((it: any, idx: number) => {
        if (it.productId !== productId) return;
        if (!Array.isArray(it.costSlices) || !it.costSlices.length) {
          events.push({ date: '9999-12-31', seq: seq++, kind: 'bad-legacy', run: () => {} });
          return;
        }
        const qty = Number(it.quantity) || 0;
        repQty += qty;
        const mySeq = seq++;
        events.push({
          date: String(ret.date || ''), seq: mySeq, kind: 'rep-return',
          run: () => {
            const slices = consume(qty, String(ret.date || ''));
            const sum = summarizeSlices(slices);
            ret.items[idx] = {
              ...it, costSlices: slices,
              unitPrice: qty > EPS ? sum.knownCostTotal / qty : 0,
              knownQty: sum.knownQty > EPS ? sum.knownQty : undefined,
              knownCostTotal: sum.knownCostTotal > EPS ? sum.knownCostTotal : undefined,
              costZeroKnown: sum.unknownQty <= EPS && sum.knownQty > EPS && sum.knownCostTotal <= EPS ? true : undefined,
              costUnknownQty: sum.unknownQty > EPS ? sum.unknownQty : undefined
            };
          }
        });
      });
    }
    for (const ret of returns) {
      if (ret.cancelledAt) continue;
      (ret.items || []).forEach((it: any, idx: number) => {
        if (it.productId !== productId) return;
        const qty = Number(it.quantity) || 0;
        custReturnQty += qty;
        const mySeq = seq++;
        events.push({
          date: String(ret.date || ''), seq: mySeq, kind: 'cust-return',
          run: () => {
            // مصدر المرتجع شرائح فاتورته بعد إعادة البناء؛ بلا ربط/سطر
            // بياخد من أول سطر للصنف في الفاتورة، وبلا فاتورة أصلًا
            // بيرجع مجهولًا زي ما كان (مش تخمين تكلفة).
            let slices: any[] | null = null;
            if (ret.invoiceId) {
              const inv = invoices.find((i: any) => i.id === ret.invoiceId);
              const lineIdx = it.lineIndex != null ? Number(it.lineIndex)
                : (inv?.items || []).findIndex((x: any) => x.productId === productId);
              const key = `${ret.invoiceId}:${lineIdx}`;
              const src = invoiceSlicesByKey.get(key);
              if (src) {
                const already = returnedByKey.get(key) || 0;
                slices = sliceCostSlices(src, already, qty);
                returnedByKey.set(key, already + qty);
              }
            }
            if (!slices) slices = [{ quantity: qty, unitCost: null, date: String(ret.date || '') }];
            ret.items[idx] = applyItemCost(it, slices);
            for (const sl of slices) {
              if (!(Number(sl.quantity) > EPS)) continue;
              pool.push({
                qty: Number(sl.quantity),
                unitCost: sl.unitCost != null && (Number(sl.unitCost) > 0 || sl.costZeroKnown === true) ? Number(sl.unitCost) : null,
                costZeroKnown: sl.costZeroKnown === true && Number(sl.unitCost) === 0 ? true : undefined,
                date: String(sl.date || ret.date || ''),
                originReceiptId: sl.receiptId,
                sourceLineIndex: sl.sourceLineIndex,
                layerReceiptId: 'ret-' + ret.id,
                seq: seq++
              });
            }
          }
        });
      });
    }
    if (events.some(e => e.kind === 'bad-legacy')) {
      return { ok: false, reason: 'فيه بيع/مرتجع مندوب قديم بلا شرائح تكلفة' };
    }

    // ترتيب زمني: التوريد قبل البيع في نفس اليوم، والمرتجع بعد بيعه
    const kindRank: Record<string, number> = { supply: 0, sale: 1, 'rep-return': 2, 'cust-return': 3 };
    events.sort((a, b) => a.date.localeCompare(b.date)
      || (kindRank[a.kind] ?? 9) - (kindRank[b.kind] ?? 9) || a.seq - b.seq);
    for (const e of events) e.run();

    // ── ثوابت: الكمية تتجمع على الرصيد، والمعروف يتجمع على المشتريات ──
    const stockAfter = stockAfterByProduct.get(productId);
    const expectedStock = supplyQty - salesQty - repQty + custReturnQty;
    if (stockAfter != null && Math.abs(expectedStock - stockAfter) > 0.001) {
      return { ok: false, reason: `كمية المستندات (${expectedStock}) لا تتجمع على الرصيد (${stockAfter})` };
    }
    const knownOf = (items: any[]) => items
      .filter((it: any) => it.productId === productId)
      .reduce((s: number, it: any) => s + summarizeSlices(it.costSlices).knownCostTotal, 0);
    const salesKnown = invoices.reduce((s, inv) => s + knownOf(inv.items || []), 0);
    const repKnown = repReturns.reduce((s, r) => s + knownOf(r.items || []), 0);
    const custKnown = returns.filter((r: any) => !r.cancelledAt)
      .reduce((s, r) => s + knownOf(r.items || []), 0);
    const shelf = pool.filter(e => e.qty > EPS);
    const shelfKnown = shelf.reduce((s, e) => s + (e.unitCost ? e.qty * e.unitCost : 0), 0);
    const invariant = salesKnown - custKnown + repKnown + shelfKnown;
    if (Math.abs(invariant - supplyKnownValue) > 0.02) {
      return { ok: false, reason: `القيمة المعروفة لا تتجمع (تكلفة+رف ${round2(invariant)} ≠ مشتريات ${round2(supplyKnownValue)})` };
    }

    // إجماليات المرتجعات من بنودها بعد إعادة البناء
    for (const ret of returns) {
      if (ret.cancelledAt) continue;
      if (!(ret.items || []).some((it: any) => it.productId === productId)) continue;
      ret.totalCost = round2((ret.items || []).reduce((s: number, it: any) =>
        s + summarizeSlices(it.costSlices).knownCostTotal, 0));
    }
    for (const ret of repReturns) {
      if (!(ret.items || []).some((it: any) => it.productId === productId)) continue;
      ret.totalValue = round2((ret.items || []).reduce((s: number, it: any) =>
        s + (Number(it.unitPrice) || 0) * (Number(it.quantity) || 0), 0));
      const uq = (ret.items || []).reduce((s: number, it: any) => s + (Number(it.costUnknownQty) || 0), 0);
      if (uq > EPS) ret.costUnknownQty = uq; else delete ret.costUnknownQty;
    }

    // طبقات الرف للصنف من الباقي في المجمع
    const otherLayers = layers.filter((l: any) => l.productId !== productId);
    const shelfLayers = shelf.map((e, i) => ({
      id: `fifo-${e.layerReceiptId}-${productId}-${i}`,
      productId,
      quantity: Math.round(e.qty * 10000) / 10000,
      unitCost: e.unitCost ?? 0,
      costUnknown: e.unitCost != null ? undefined : true,
      ...(e.costZeroKnown ? { costZeroKnown: true } : {}),
      receiptId: e.layerReceiptId,
      originReceiptId: e.layerReceiptId.startsWith('ret-') ? e.originReceiptId : undefined,
      sourceLineIndex: e.sourceLineIndex,
      date: e.date
    }));
    layers = [...otherLayers, ...shelfLayers];
  }

  return { ok: true, invoices, returns, representativeReturns: repReturns, inventoryLayers: layers };
}
