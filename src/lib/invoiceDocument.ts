/**
 * U-41: مستند فاتورة بيع للطباعة/المشاركة — بلا تكلفة ولا ربح أبداً.
 * بيتبني من حقول البيع بس (صنف/عدد/سعر بيع/إجمالي)، وأي حقل تكلفة
 * داخل في السطور ما بيعدّيش للمستند.
 */
export interface SaleInvoiceLike {
  number?: string;
  customerName?: string;
  date?: string;
  items?: Array<Record<string, any>>;
  subtotal?: number;
  discount?: number;
  total?: number;
  notes?: string;
}

export interface SaleInvoiceDocument {
  title: string;
  subtitle: string;
  headers: string[];
  rows: (string | number)[][];
  fileName: string;
}

const money = (n: unknown): number => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
};

export function buildSaleInvoiceDocument(
  inv: SaleInvoiceLike,
  opts: {
    formatMoney: (n: number) => string;
    formatDate: (d: string) => string;
    remaining?: number;
  }
): SaleInvoiceDocument {
  const rows: (string | number)[][] = (inv.items || []).map(it => {
    const qty = money(it.quantity);
    const price = money(it.unitPrice);
    return [
      String(it.productName || ''),
      qty,
      opts.formatMoney(price),
      opts.formatMoney(money(it.total ?? qty * price))
    ];
  });
  const linesTotal = (inv.items || []).reduce(
    (s, it) => s + money(it.total ?? money(it.quantity) * money(it.unitPrice)), 0);
  const subtotal = money(inv.subtotal ?? linesTotal);
  const discount = money(inv.discount);
  const total = money(inv.total ?? Math.max(0, subtotal - discount));
  rows.push(['المجموع', '', '', opts.formatMoney(subtotal)]);
  if (discount > 0) rows.push(['الخصم', '', '', opts.formatMoney(discount)]);
  rows.push(['الصافي', '', '', opts.formatMoney(total)]);
  if (opts.remaining != null && Number.isFinite(opts.remaining)) {
    rows.push(['المتبقي', '', '', opts.formatMoney(Math.max(0, opts.remaining))]);
  }
  if (inv.notes?.trim()) rows.push(['ملاحظات', inv.notes.trim(), '', '']);
  const number = String(inv.number || '');
  return {
    title: `فاتورة بيع ${number}`.trim(),
    subtitle: [inv.customerName || '', inv.date ? opts.formatDate(inv.date) : '']
      .filter(Boolean).join(' | '),
    headers: ['الصنف', 'العدد', 'سعر البيع', 'الإجمالي'],
    rows,
    fileName: `فاتورة-بيع-${number || 'بدون-رقم'}.pdf`
  };
}
