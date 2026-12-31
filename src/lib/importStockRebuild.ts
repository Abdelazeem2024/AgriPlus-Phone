/**
 * E1011 (محاكاة EC-01..62، 2026-12-30): ملف خارجي/مشترك (كمبيوتر+هاتف)
 * بيحمل الاستلامات والفواتير والمرتجعات بس بلا `currentStock` على الأصناف
 * وبلا `inventoryLayers`. الاستيراد كان بيقبله ويسيب المخزون `undefined`
 * والطبقات فاضية: شاشة الأصناف بلا رقم، وأول بيع بعد الاستيراد تكلفته
 * «غير معروفة» رغم إن البضاعة موجودة في الاستلامات، والمخزون بيتحوّل NaN.
 *
 * الإصلاح: صنف رصيده غايب/غير رقمي بس هو اللي يتعاد بناؤه من مستنداته
 * بترتيب زمني FIFO (استلام/أول مدة معتمد ← بيع/مرتجع مندوب ← مرتجع عميل
 * يرجع بطبقة بتكلفته المختومة). البيع قبل أي استلام أو فوق المتاح نقص
 * مجهول التكلفة أصلاً في فاتورته، فلا يخصم من استلام لاحق ولا يصنع رصيدًا
 * سالبًا هنا. **تكلفة البيوع القديمة المختومة `costAtSale` لا تُلمس أبدًا**
 * (قاعدة المالك: تكلفة البيع وقت البيع، ولا إعادة توزيع FIFO على الربح
 * القديم) — إعادة البناء للرف والطبقات الباقية فقط.
 * صنف رصيده موجود (حتى لو سالب/صفر) لا يُلمس، فبيانات البرنامج نفسه
 * وتصديره لا يتغيران، وإعادة التشغيل idempotent بمعرّفات طبقات حتمية.
 */
import { isKnownUnitCost } from './costs';
import { movementSignedQuantity } from './movements';

const EPS = 0.00001;
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const finiteNum = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
};
const dateOf = (r: any) => (/^\d{4}-\d{2}-\d{2}/.test(String(r?.date || '')) ? String(r.date).slice(0, 10) : '');

interface PoolLayer {
  id: string; productId: string; quantity: number; unitCost: number;
  costUnknown?: boolean; costZeroKnown?: boolean;
  receiptId: string; originReceiptId?: string; sourceLineIndex?: number; date: string;
}

export function rebuildMissingStock<T extends Record<string, any>>(data: T): T {
  if (!data || !Array.isArray(data.products) || !data.products.length) return data;
  const layersIn: any[] = Array.isArray(data.inventoryLayers) ? data.inventoryLayers : [];
  let changed = false;
  const rebuiltLayers: PoolLayer[] = [];

  const products = data.products.map((p: any) => {
    if (!p || typeof p !== 'object') return p;
    const out = { ...p };
    for (const f of ['purchasePrice', 'salePrice', 'minStock'] as const) {
      if (finiteNum(out[f]) == null) { out[f] = 0; changed = true; }
      else if (typeof out[f] !== 'number') { out[f] = finiteNum(out[f]); changed = true; }
    }
    const stock = finiteNum(out.currentStock);
    if (stock != null) {
      if (typeof out.currentStock !== 'number') { out.currentStock = stock; changed = true; }
      return out;
    }
    changed = true;
    const pid = String(out.id || '');
    const existing = layersIn.filter(l => String(l?.productId || '') === pid && (finiteNum(l?.quantity) || 0) > EPS);
    if (existing.length) {
      out.currentStock = round6(existing.reduce((s, l) => s + Math.max(0, Number(l.quantity) || 0), 0));
      return out;
    }

    type Ev = { date: string; at: string; kind: number; seq: number; run: (pool: PoolLayer[]) => void };
    const events: Ev[] = [];
    let seq = 0;
    const push = (rec: any, kind: number, run: Ev['run']) =>
      events.push({ date: dateOf(rec), at: String(rec?.createdAt || ''), kind, seq: seq++, run });
    const supply = (rec: any, item: any, idx: number, sourceId: string) => {
      const qty = Number(item?.quantity) || 0;
      if (!(qty > EPS)) return;
      const known = isKnownUnitCost(item?.unitCost, item?.costZeroKnown, item?.costUnknown)
        && item?.costKnown !== false;
      push(rec, 0, pool => pool.push({
        id: `import-rebuild-${sourceId}-${idx}`,
        productId: pid, quantity: qty,
        unitCost: known ? Number(item.unitCost) : 0,
        ...(known ? (Number(item.unitCost) === 0 ? { costZeroKnown: true } : {}) : { costUnknown: true }),
        receiptId: sourceId, originReceiptId: sourceId, sourceLineIndex: idx,
        date: dateOf(rec)
      }));
    };
    const consume = (rec: any, item: any, kind: number) => {
      let left = Number(item?.quantity) || 0;
      if (!(left > EPS)) return;
      push(rec, kind, pool => {
        for (const layer of pool) {
          if (left <= EPS) break;
          const take = Math.min(layer.quantity, left);
          layer.quantity = round6(layer.quantity - take);
          left = round6(left - take);
        }
        // الباقي نقص بلا طبقة (بيع قبل الاستلام/فوق المتاح): لا طبقة سالبة
        // ولا خصم من توريد لاحق — تكلفته مجهولة في فاتورته أصلاً.
      });
    };

    for (const rec of data.stockReceipts || []) {
      (rec?.items || []).forEach((it: any, idx: number) => {
        if (String(it?.productId || '') === pid) supply(rec, it, idx, String(rec.id || 'receipt'));
      });
    }
    let hasOpeningAdjustments = false;
    for (const doc of data.openingStockDocs || []) {
      if (doc?.status !== 'approved') continue;
      (doc?.lines || []).forEach((line: any, idx: number) => {
        if (String(line?.productId || '') === pid) supply(doc, line, idx, String(doc.id || 'opening'));
      });
      // تسويات المستند (دفعة إضافية/جرد) جزء من رصيده الفعلي زي ما
      // repBalance وopeningEffectiveTotals بيحسبوها — تجاهلها كان بيخلي
      // الرف ناقصًا ودين المندوب شاملًا بضاعة مش موجودة.
      (doc?.adjustments || []).forEach((adj: any, ai: number) => {
        const adjRec = { ...doc, date: adj?.date || doc.date, createdAt: adj?.createdAt || doc.createdAt };
        (adj?.lines || []).forEach((line: any, idx: number) => {
          if (String(line?.productId || '') !== pid) return;
          hasOpeningAdjustments = true;
          supply(adjRec, line, idx, `${doc.id || 'opening'}-adj${ai}`);
        });
        (adj?.stocktake || []).forEach((row: any, idx: number) => {
          if (String(row?.productId || '') !== pid) return;
          const diff = Number(row?.diff) || 0;
          if (Math.abs(diff) <= EPS) return;
          hasOpeningAdjustments = true;
          if (diff > 0) {
            supply(adjRec, { quantity: diff, unitCost: row.unitCost, costUnknown: row.costUnknown, costZeroKnown: row.costZeroKnown }, idx, `${doc.id || 'opening'}-stocktake${ai}`);
          } else {
            consume(adjRec, { quantity: -diff }, 2);
          }
        });
      });
    }
    // حركات التسوية اليدوية (adjust من شاشة الأصناف) أحداث حقيقية حتى لو
    // فيه مستندات. opening_adjust نسخة حركة من تسوية المستند نفسه، فتتطبق
    // بس لو المستند مش حامل التسوية (ملف قديم) حتى لا تُحسب مرتين.
    for (const m of data.stockMovements || []) {
      if (String(m?.productId || '') !== pid) continue;
      const type = String(m?.type || '');
      if (type !== 'adjust' && !(type === 'opening_adjust' && !hasOpeningAdjustments)) continue;
      const signed = movementSignedQuantity(m);
      if (signed == null || Math.abs(signed) <= EPS) continue;
      if (signed > 0) {
        supply(m, { quantity: signed, unitCost: (m as any).unitCost, costUnknown: (m as any).costUnknown, costZeroKnown: (m as any).costZeroKnown }, 0, `movement-${m.id || pid}`);
      } else {
        consume(m, { quantity: -signed }, 2);
      }
    }
    for (const inv of data.invoices || []) {
      if (inv?.cancelledAt) continue;
      for (const it of inv?.items || []) if (String(it?.productId || '') === pid) consume(inv, it, 1);
    }
    for (const rr of data.representativeReturns || []) {
      if (rr?.cancelledAt) continue;
      for (const it of rr?.items || []) if (String(it?.productId || '') === pid) consume(rr, it, 2);
    }
    for (const ret of data.returns || []) {
      if (ret?.cancelledAt) continue;
      (ret?.items || []).forEach((it: any, idx: number) => {
        if (String(it?.productId || '') !== pid) return;
        const qty = Number(it?.quantity) || 0;
        if (!(qty > EPS)) return;
        push(ret, 3, pool => {
          const slices = Array.isArray(it?.costSlices) ? it.costSlices : [];
          if (slices.length) {
            let covered = 0;
            slices.forEach((sl: any, si: number) => {
              const q = Math.min(Math.max(0, Number(sl?.quantity) || 0), Math.max(0, qty - covered));
              if (q <= EPS) return;
              covered = round6(covered + q);
              const known = isKnownUnitCost(sl?.unitCost, sl?.costZeroKnown, sl?.costUnknown);
              pool.push({
                id: `import-rebuild-ret-${ret.id}-${idx}-${si}`, productId: pid, quantity: q,
                unitCost: known ? Number(sl.unitCost) : 0,
                ...(known ? (Number(sl.unitCost) === 0 ? { costZeroKnown: true } : {}) : { costUnknown: true }),
                receiptId: `ret-${ret.id}`,
                ...(sl?.receiptId ? { originReceiptId: String(sl.receiptId) } : {}),
                ...(sl?.sourceLineIndex != null ? { sourceLineIndex: sl.sourceLineIndex } : {}),
                date: dateOf(ret)
              });
            });
            if (qty - covered > EPS) {
              pool.push({
                id: `import-rebuild-ret-${ret.id}-${idx}-unknown`, productId: pid,
                quantity: round6(qty - covered), unitCost: 0, costUnknown: true,
                receiptId: `ret-${ret.id}`, date: dateOf(ret)
              });
            }
            return;
          }
          const known = isKnownUnitCost(it?.costAtSale, it?.costZeroKnown, it?.costUnknown)
            && !(Number(it?.costShortfallQty) > EPS);
          pool.push({
            id: `import-rebuild-ret-${ret.id}-${idx}`, productId: pid, quantity: qty,
            unitCost: known ? Number(it.costAtSale) : 0,
            ...(known ? (Number(it.costAtSale) === 0 ? { costZeroKnown: true } : {}) : { costUnknown: true }),
            receiptId: `ret-${ret.id}`, date: dateOf(ret)
          });
        });
      });
    }

    const pool: PoolLayer[] = [];
    if (events.length) {
      events
        .sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at)
          || a.kind - b.kind || a.seq - b.seq)
        .forEach(e => e.run(pool));
    } else {
      // لا مستندات بيع/توريد: حركات المخزون وحدها هي الدليل المتاح.
      let net = 0; let lastDate = '';
      for (const m of data.stockMovements || []) {
        if (String(m?.productId || '') !== pid) continue;
        const signed = movementSignedQuantity(m);
        if (signed == null) continue;
        net = round6(net + signed);
        if (dateOf(m) > lastDate) lastDate = dateOf(m);
      }
      if (net > EPS) {
        pool.push({
          id: `import-rebuild-movements-${pid}`, productId: pid, quantity: net,
          unitCost: 0, costUnknown: true, receiptId: 'stock-opening', date: lastDate
        });
      }
    }
    const remaining = pool.filter(l => l.quantity > EPS)
      .map(l => ({ ...l, quantity: round6(l.quantity) }));
    rebuiltLayers.push(...remaining);
    out.currentStock = round6(remaining.reduce((s, l) => s + l.quantity, 0));
    return out;
  });

  if (!changed && !rebuiltLayers.length) return data;
  return {
    ...data,
    products,
    inventoryLayers: rebuiltLayers.length ? [...layersIn, ...rebuiltLayers] : layersIn
  };
}

/** E1023: فجوة رصيد بلا طبقات لا تعيش صامتة. موثّقة بالمستندات تُبنى،
 * وغير الموثّقة طبقة مجهولة صريحة قابلة للتصحيح — لا تكلفة مخترعة.
 * الفائض لا يُقصّ هنا (قد يكون الرصيد هو الخطأ) ويُسمّى في تحذير الاستيراد. */
export function reconcileStockLayers<T extends Record<string, any>>(data: T): T {
  if (!data || !Array.isArray(data.products)) return data;
  let layers: any[] = Array.isArray(data.inventoryLayers) ? [...data.inventoryLayers] : [];
  let changed = false;
  // بند 6: فهرس طبقات بمرور واحد بدل فلترة كل الطبقات لكل صنف
  const mineByPid = new Map<string, any[]>();
  const sumByPid = new Map<string, number>();
  for (const l of layers) {
    const pid = String(l?.productId || '');
    const arr = mineByPid.get(pid);
    if (arr) arr.push(l); else mineByPid.set(pid, [l]);
    sumByPid.set(pid, (sumByPid.get(pid) || 0) + Math.max(0, Number(l?.quantity) || 0));
  }
  const refreshPid = (pid: string) => {
    const mine = layers.filter(l => String(l?.productId || '') === pid);
    mineByPid.set(pid, mine);
    sumByPid.set(pid, mine.reduce((s, l) => s + Math.max(0, Number(l?.quantity) || 0), 0));
  };
  for (const p of data.products) {
    const pid = String(p?.id || ''); const stock = finiteNum(p?.currentStock);
    if (!pid || stock == null || stock <= EPS) continue;
    const mine = mineByPid.get(pid) || [];
    const sum = round6(sumByPid.get(pid) || 0);
    const gap = round6(stock - sum);
    if (gap <= EPS) continue;
    {
      const trial: any = { ...data, products: data.products.map((x: any) => x === p ? { ...x, currentStock: undefined } : x), inventoryLayers: [] };
      const rebuilt: any = rebuildMissingStock(trial);
      const rp = (rebuilt.products || []).find((x: any) => String(x?.id || '') === pid);
      const rl = (rebuilt.inventoryLayers || []).filter((l: any) => String(l?.productId || '') === pid);
      const existingIsPrefix = mine.every((l: any) => rl.some((r: any) =>
        String(r.receiptId || '') === String(l.receiptId || '') && r.sourceLineIndex === l.sourceLineIndex
        && Math.abs((Number(r.unitCost) || 0) - (Number(l.unitCost) || 0)) <= EPS
        && (Number(r.quantity) || 0) + EPS >= (Number(l.quantity) || 0)));
      if (rp && Math.abs((Number(rp.currentStock) || 0) - stock) <= EPS && rl.length && existingIsPrefix) {
        layers = [...layers.filter(l => String(l?.productId || '') !== pid), ...rl]; changed = true; refreshPid(pid); continue;
      }
    }
    const gapId = `gap-unknown-${pid}`;
    const existing = layers.find(l => String(l?.id || '') === gapId);
    if (existing) {
      if (Math.abs((Number(existing.quantity) || 0) - gap) > EPS || !existing.costUnknown) {
        layers = layers.map(l => l === existing ? { ...l, quantity: round6((Number(l.quantity) || 0) + gap), unitCost: 0, costUnknown: true, receiptId: 'stock-gap' } : l);
        changed = true; refreshPid(pid);
      }
    } else {
      layers.push({ id: gapId, productId: pid, quantity: gap, unitCost: 0, costUnknown: true, receiptId: 'stock-gap', date: '' });
      changed = true; refreshPid(pid);
    }
  }
  return changed ? { ...data, inventoryLayers: layers } : data;
}
