/**
 * تجهيز حركات المخزون للتصدير
 * ===========================
 * التصدير كان بياخد أول 500 حركة من القائمة، والحركات بتتضاف في آخرها،
 * فالمستخرج كان الأقدم ويسقط الأحدث بصمت. هنا نصدّر كل الحركات، الأحدث أولاً،
 * ومعاها عدد المصدَّر من الإجمالي ليُطبع على الورقة والشاشة.
 */
import type { StockMovement } from '../types';

export interface MovementExport {
  rows: (string | number)[][];
  exported: number;
  total: number;
  summary: string;
  /** عدد الحركات الملغاة (فاتورة اتحذفت) اللي اتشالت من العدّ */
  cancelled?: number;
}

const TYPE_LABELS: Record<string, string> = {
  in: 'إدخال',
  out: 'إخراج',
  return_in: 'مرتجع وارد',
  return_out: 'مرتجع صادر',
  adjust: 'تسوية',
  opening: 'بضاعة أول المدة',
  opening_adjust: 'تسوية بضاعة أول المدة'
};

/**
 * AGP-085 (r52): إشارة الحركة. قبل كده التسويات كانت بتتخزن بالقيمة المطلقة
 * بلا اتجاه، فمجموع الحركات ماكانش بيجمع على الرصيد. الحركات القديمة (بلا
 * `direction`) بتتقرا من نص الملاحظة «قديم ← جديد» ولو مش واضح تبقى غير معروفة.
 */
export function movementSignedQuantity(m: StockMovement): number | null {
  const qty = Number(m.quantity) || 0;
  if (m.type === 'in' || m.type === 'return_in' || m.type === 'opening') return qty;
  if (m.type === 'out' || m.type === 'return_out') return -qty;
  if (m.direction) return m.direction === 'in' ? qty : -qty;
  // حركة قديمة: نحاول نقرا الاتجاه من الملاحظة
  const m2 = String((m as any).notes || '').match(/(-?\d+(?:\.\d+)?)\s*←\s*(-?\d+(?:\.\d+)?)/);
  if (m2) {
    const before = Number(m2[1]); const after = Number(m2[2]);
    if (Number.isFinite(before) && Number.isFinite(after) && Math.abs(after - before) > 0.00001) {
      return after > before ? Math.abs(after - before) : -Math.abs(after - before);
    }
  }
  return null;
}

export function movementsForExport(movements: StockMovement[] | undefined): MovementExport {
  const all = [...(movements || [])];
  // ترتيب صريح: التاريخ ثم وقت الإنشاء، الأحدث أولاً — لا نعتمد على ترتيب
  // المصفوفة القادم من التخزين المحلي أو من قاعدة البيانات (E12)
  const ordered = all.slice().sort((a, b) => {
    const byDate = String(b.date).localeCompare(String(a.date));
    if (byDate !== 0) return byDate;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
  // E104: الفاتورة المحذوفة بتسيب حركتها الأصلية وقيداً عكسياً بمرجع -REV
  // (تاريخ محفوظ، صح). لكن التقرير كان بيعدّ الاتنين، فعدد الحركات يفضل أعلى
  // من الواقع بحركتين لكل فاتورة محذوفة. الزوج الملغي بيتشال من العرض والعدّ،
  // والاتنين بيفضلوا في الدفتر.
  const byRef = new Map<string, number[]>();
  all.forEach((m, i) => {
    const key = String(m.reference || '');
    const list = byRef.get(key);
    if (list) list.push(i); else byRef.set(key, [i]);
  });
  const cancelled = new Set<number>();
  for (const [ref, idxs] of byRef) {
    if (!ref.endsWith('-REV')) continue;
    const originals = byRef.get(ref.slice(0, -4));
    if (originals && originals.length) {
      originals.forEach(i => cancelled.add(i));
      idxs.forEach(i => cancelled.add(i));
    }
  }
  // B4/U-035: زوج REV لا يُخفى من التصدير — الدفتر المصدَّر لازم يفسّر الرصيد
  // الجاري من أوله لآخره؛ الملغي يُعدّ ويُسمى في الملخص ولا يختفي.
  const visible = ordered;
  // AGP-085 (P-033 / U-035): الرصيد الجارٍ كان **متجمّعًا على كل الأصناف**
  // بمتغيّر واحد (acc) ⇒ صنف A +10 ثم B +5 ثم A −3 كان يطبع 10/15/12 ورصيد A
  // الحقيقي 7، وملخص «الرصيد بعد آخر حركة» يجمع وحدات أصناف مختلفة.
  // القاعدة: رصيد جارٍ **لكل صنف**، والملخص يقول رصيد كل صنف لوحده.
  const ascending = visible.slice().reverse();
  const running = new Map<any, number>();
  const accByProduct = new Map<string, number>();
  const productKey = (m: StockMovement) => String((m as any).productId || m.productName || '');
  let unknownRows = 0;
  for (const m of ascending) {
    const key = productKey(m);
    const signed = movementSignedQuantity(m);
    if (signed == null) { unknownRows += 1; running.set(m, accByProduct.get(key) ?? 0); continue; }
    const next = Math.round(((accByProduct.get(key) || 0) + signed) * 100) / 100;
    accByProduct.set(key, next);
    running.set(m, next);
  }
  const lastBalances = ascending.reduce((acc, m) => {
    const key = productKey(m);
    const bal = running.get(m) ?? 0;
    acc.set(key, { name: String(m.productName || key), balance: bal });
    return acc;
  }, new Map<string, { name: string; balance: number }>());
  const rows: (string | number)[][] = visible.map(m => {
    const signed = movementSignedQuantity(m);
    return [
      String(m.date), String(m.productName), String(TYPE_LABELS[m.type] || m.type),
      signed == null ? (Number(m.quantity) || 0) : signed,
      Number(running.get(m) ?? 0),
      String(m.reference || ''), String(m.notes || '')
    ];
  });
  const cancelledCount = cancelled.size;
  return {
    rows,
    exported: rows.length,
    total: visible.length,
    cancelled: cancelledCount,
    summary: `تم تصدير ${rows.length} من ${visible.length} حركة` +
      // صنف واحد: نفس صياغة الكشف القديمة (الرقم هو رصيد الصنف فعلًا).
      // أكتر من صنف: رصيد كل صنف لوحده — الجمع على أصناف مختلفة كان غلط.
      (lastBalances.size === 1
        ? ` · الرصيد بعد آخر حركة: ${Math.round([...lastBalances.values()][0].balance * 100) / 100}`
        : lastBalances.size > 1
          ? ` · رصيد آخر حركة لكل صنف: ${[...lastBalances.values()]
              .map(v => `${v.name} ${Math.round(v.balance * 100) / 100}`)
              .join(' · ')}`
          : '') +
      (unknownRows ? ` · ${unknownRows} حركة اتجاهها غير معروف` : '') +
      (cancelledCount ? ` (منها ${cancelledCount} حركة ملغاة بأزواجها العكسية — ظاهرة وصافيها صفر)` : '')
  };
}
