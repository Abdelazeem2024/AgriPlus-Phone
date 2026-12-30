import { activeReturns } from './returns';
import { legacyPaidOnInvoice, invoiceOverpaid, buildInvoicePaymentIndex } from './invoicePayments';
import { statementPeriod } from './repBalance';
/**
 * بناء كشف حساب العميل — دالة واحدة بيستخدمها كشف الحساب والمساعد،
 * فالرصيد اللي على الشاشة هو نفسه اللي المساعد بيقوله (E24).
 *
 * الاسترداد النقدي للمرتجع بيتسجل كمدين: العميل خد فلوسه، فالمديونية
 * بترجع تزيد بقيمته بدل ما تفضل مخصومة كأنها رصيد له.
 */

/**
 * X-01 (r49): معرّف شارد — فاتورة/مرتجع/تحصيل بيشاور على عميل مش موجود في
 * قائمة العملاء (بيحصل من الترابط موبايل↔كمبيوتر أو استيراد بلا مطابقة).
 * قبل كده الصف كان بيختفي من الكشف خالص والرصيد يطلع «صفر كأنه حقيقة».
 * القاعدة: صف معرّفه مش موجود واسمه بيطابق العميل ⇒ يتحسب **وموسوم**،
 * والاسم اللي بيطابق أكتر من عميل ⇒ مايتحسبش لأي حد (بيبان كتحذير).
 */
/**
 * U-27: فهرس عملاء يُبنى مرة لكل كائن بيانات (معرّفات + عدّ الأسماء المطبّعة)
 * بدل مسح قائمة العملاء لكل سجل — كشف عميل مركّز كان تربيعيًا عند 10k.
 * التحقق من مرجع مصفوفة العملاء وطولها يمنع فهرسًا قديمًا بعد تعديل.
 */
interface CustomerIndex { customersRef: any; length: number; ids: Set<string>; nameCounts: Map<string, number>; nameFirstId: Map<string, string> }
const customerIndexCache = new WeakMap<object, CustomerIndex>();
const normName = (v: unknown) => String(v || '').trim().replace(/\s+/g, ' ');
export function customerIndex(data: any): CustomerIndex {
  const customers = data?.customers || [];
  const cached = data && typeof data === 'object' ? customerIndexCache.get(data) : undefined;
  if (cached && cached.customersRef === customers && cached.length === customers.length) return cached;
  const ids = new Set<string>();
  const nameCounts = new Map<string, number>();
  const nameFirstId = new Map<string, string>();
  for (const c of customers) {
    if (!c) continue;
    ids.add(String(c.id));
    const n = normName(c.name);
    if (n) {
      nameCounts.set(n, (nameCounts.get(n) || 0) + 1);
      if (!nameFirstId.has(n)) nameFirstId.set(n, String(c.id));
    }
  }
  const idx: CustomerIndex = { customersRef: customers, length: customers.length, ids, nameCounts, nameFirstId };
  if (data && typeof data === 'object') customerIndexCache.set(data, idx);
  return idx;
}

export function orphanCustomerRecord(record: any, data: any): boolean {
  const id = record && record.customerId;
  if (!id) return true;
  return !customerIndex(data).ids.has(String(id));
}

export function sameCustomerName(a: string | undefined, b: string | undefined): boolean {
  const x = normName(a);
  return x.length > 0 && x === normName(b);
}

export function belongsToCustomer(record: any, customer: { id: string; name?: string }, data: any): boolean {
  if (record && record.customerId === customer.id) return true;
  if (!orphanCustomerRecord(record, data)) return false;
  if (!sameCustomerName(record && record.customerName, customer.name)) return false;
  const idx = customerIndex(data);
  const n = normName(record?.customerName);
  return (idx.nameCounts.get(n) || 0) === 1 && idx.nameFirstId.get(n) === String(customer.id);
}

export function ambiguousOrphanMatchCount(record: any, data: any): number {
  if (!orphanCustomerRecord(record, data)) return 0;
  const name = normName(record?.customerName);
  if (!name) return 0;
  return customerIndex(data).nameCounts.get(name) || 0;
}

export function isAmbiguousOrphan(record: any, data: any): boolean {
  return ambiguousOrphanMatchCount(record, data) >= 2;
}

export function ambiguousOrphanRows(data: any): { invoices: any[]; returns: any[]; collections: any[]; customerSettlements: any[] } {
  const pick = (arr: any[]) => (arr || []).filter((r: any) => isAmbiguousOrphan(r, data));
  return {
    invoices: pick(data?.invoices || []),
    returns: pick(data?.returns || []),
    collections: pick(data?.collections || []),
    customerSettlements: pick(data?.customerSettlements || []),
  };
}

/** U-27: عدّ التحذيرات لكل اسم مرة واحدة — قائمة العملاء لا تعيد المسح لكل صف */
export const normalizeCustomerNameKey = normName;
export function ambiguousWarningsByName(data: any): Map<string, number> {
  const rows = ambiguousOrphanRows(data);
  const out = new Map<string, number>();
  for (const r of [...rows.invoices, ...rows.returns, ...rows.collections, ...rows.customerSettlements]) {
    const n = normName(r.customerName);
    if (n) out.set(n, (out.get(n) || 0) + 1);
  }
  return out;
}

export function customerAmbiguousWarnings(customer: { id: string; name?: string } | undefined, data: any): number {
  if (!customer) return 0;
  return ambiguousWarningsByName(data).get(normName(customer.name)) || 0;
}

export interface StatementRow {
  date: string;
  desc: string;
  debit: number;
  credit: number;
  detail?: string;
  sort: string;
  /** الصف ده معرّفه مش موجود في قائمة العملاء — اتطابق بالاسم */
  orphanId?: boolean;
  /** AGP-084: نوع الصف — بيسمح بجمع البنود اللي بتفسّر الرصيد بدل تقديرات */
  kind?: 'opening' | 'invoice' | 'discount' | 'legacyPaid' | 'collection' | 'return' | 'refund' | 'settlement' | 'cancelOutstanding' | 'cancelReview';
  /** B5/U-089: دفعة زيادة على الفاتورة — حق دائن لا يختفي من الكشف */
  overpaidGap?: number;
}

/**
 * B5/U-090: مفتاح ترتيب مركّب لا نصي خام. كان `date + createdAt` ففاتورة
 * مؤرخة ١/١٢ ومسجلة ١٥/١٢ تيجي بعد تحصيل ١/١٢ المسجل ٢/١٢ فيظهر الجارئ
 * دائنًا قبل المدين لنفس اليوم. الترتيب: تاريخ الأثر، ثم وقت الإنشاء **لو
 * في نفس يوم الأثر** (وإلا المدين أول اليوم والدائن آخره)، ثم رتبة النوع
 * (الخصم ملتصق بفاتورته)، ثم وقت الإنشاء الكامل حسمًا أخيرًا.
 */
export function statementSortKey(date: string, createdAt: string | undefined, kind: string): string {
  const day = String(date || '').slice(0, 10) || '0000-00-00';
  const created = String(createdAt || '');
  const rank: Record<string, string> = {
    opening: '0', invoice: '1', discount: '2', legacyPaid: '3',
    return: '4', refund: '5', collection: '6', settlement: '7', cancelOutstanding: '8', cancelReview: '9'
  };
  const debitKind = kind === 'opening' || kind === 'invoice' || kind === 'refund' || kind === 'cancelOutstanding';
  const time = created.slice(0, 10) === day && created.length > 11
    ? created.slice(11, 19)
    : (debitKind ? '00:00:00' : '23:59:59');
  return `${day}|${time}|${rank[kind] ?? '9'}|${created}`;
}

export interface StatementRowWithBalance extends StatementRow {
  balance: number;
}

export function buildCustomerStatement(
  customer: { id: string; openingBalance?: number; openingBalanceDate?: string; createdAt?: string } | undefined,
  data: any,
  mode: 'summary' | 'detailed' = 'summary'
): { rows: StatementRowWithBalance[]; balance: number; opening: number } {
  if (!customer) return { rows: [], balance: 0, opening: 0 };
  const opening = customer.openingBalance || 0;
  const rows: StatementRow[] = [];
  // U-27: فهارس مرة واحدة — مدفوع/زيادة لكل فاتورة واسم فاتورة التحصيل
  const payIndex = buildInvoicePaymentIndex(data.collections, data.returns, data.customerSettlements);
  const invoiceById = new Map<string, any>((data.invoices || []).map((i: any) => [String(i.id), i]));
  const myInvoices = (data.invoices || []).filter((i: any) => belongsToCustomer(i, customer as any, data));

  if (opening !== 0) {
    // U-057: تاريخ الافتتاحي الحقيقي (أو تاريخ إنشاء العميل للبيانات القديمة)
    // بدل date:'' — كشف الفترة كان بيحط الافتتاحي في فترة غلط/بلا تاريخ.
    const openingDate = /^\d{4}-\d{2}-\d{2}/.test(String(customer.openingBalanceDate || ''))
      ? String(customer.openingBalanceDate).slice(0, 10)
      : (/^\d{4}-\d{2}-\d{2}/.test(String(customer.createdAt || '')) ? String(customer.createdAt).slice(0, 10) : '');
    rows.push({
      date: openingDate,
      desc: opening > 0 ? 'رصيد افتتاحي (مديونية على العميل)' : 'رصيد افتتاحي دائن (لصالح العميل)',
      kind: 'opening',
      debit: opening > 0 ? opening : 0,
      credit: opening < 0 ? Math.abs(opening) : 0,
      sort: statementSortKey(openingDate, undefined, 'opening')
    });
  }

  for (const inv of myInvoices) {
    const itemsDetail = inv.items.map((it: any) => `${it.productName} (${it.quantity}×${it.unitPrice})`).join(' — ');
    // A-22 (المراجع): الكشف التفصيلي كان بيعرض صافي الفاتورة من غير سطر خصم،
    // فالأصناف مش بتجمع على الإجمالي والعميل مش شايف ليه الرقم أقل.
    // في التفصيلي: مدين بقيمة الأصناف قبل الخصم + سطر خصم دائن ⇒ نفس الرصيد بالظبط.
    // B5/U-090: الخصم التفصيلي مقيّد بمجموع البنود — خصم مستورد أكبر منها
    // كان بيضخّم المدين (total+discount بلا سقف) ولو الرصيد النهائي سليم.
    const grossItems = (inv.items || []).reduce((sum: number, it: any) =>
      sum + (Number(it.total) || (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0)), 0);
    const invTotal = Number(inv.total) || 0;
    const invDiscount = Math.min(
      Math.max(0, Number(inv.discount) || 0),
      Math.max(0, grossItems - invTotal));
    const showDiscount = mode === 'detailed' && invDiscount > 0.00001;
    // M-022: الدفعة الزيادة محسوبة من المصدر الواحد — الحقل المخزن
    // للتوافق بس، ومرتجع بعد سداد كامل كان ما بيظهرش في الكشف.
    const overpaidGap = payIndex.overpaid(inv);
    rows.push({
      date: inv.date,
      desc: mode === 'detailed' ? `فاتورة ${inv.number}` : `فاتورة بيع ${inv.number}`,
      kind: 'invoice',
      debit: showDiscount ? invTotal + invDiscount : inv.total,
      credit: 0,
      detail: mode === 'detailed'
        ? `الأصناف: ${itemsDetail} | إجمالي: ${inv.total}` + (overpaidGap > 0.005 ? ` | دفعة زيادة ${overpaidGap} رصيد دائن للعميل` : '')
        : (overpaidGap > 0.005 ? `دفعة زيادة ${overpaidGap} رصيد دائن للعميل` : undefined),
      overpaidGap: overpaidGap > 0.005 ? overpaidGap : undefined,
      sort: statementSortKey(inv.date, inv.createdAt, 'invoice'),
      orphanId: orphanCustomerRecord(inv, data)
    });
    if (showDiscount) {
      rows.push({
        date: inv.date,
        desc: `خصم فاتورة ${inv.number}`,
        kind: 'discount',
        debit: 0,
        credit: invDiscount,
        detail: `خصم مسجّل على الفاتورة — الصافي بعد الخصم: ${inv.total}`,
        sort: statementSortKey(inv.date, inv.createdAt, 'discount')
      });
    }
  }

  // R10: الحقل القديم `paid` اللي مش مرآة لصفوف «مسدد الآن» = فلوس حقيقية ⇒
  // دائن مرة واحدة (نفس دالة القراءة الموحّدة، مش قاعدة تانية).
  for (const inv of myInvoices) {
    const legacy = payIndex.legacyPaid(inv);
    if (legacy > 0.00001) {
      rows.push({
        date: inv.date,
        desc: mode === 'detailed' ? `مدفوع مع الفاتورة ${inv.number}` : 'مدفوع مع الفاتورة',
        kind: 'legacyPaid',
        debit: 0,
        credit: legacy,
        detail: mode === 'detailed' ? 'دفعة مسجّلة على الفاتورة قبل نظام التحصيلات' : undefined,
        sort: statementSortKey(inv.date, inv.createdAt, 'legacyPaid')
      });
    }
  }

  for (const col of (data.collections || []).filter((c: any) => belongsToCustomer(c, customer as any, data))) {
    // B5/U-089: سطر التحصيل يسمّي فاتورته/دفعته — كان «تحصيل» مجردة فلا
    // يعرف العميل ولا الموظف الفلوس دي على أي فاتورة.
    const linkedInv = col.invoiceId ? invoiceById.get(String(col.invoiceId)) : null;
    const what = linkedInv ? `تحصيل — فاتورة ${linkedInv.number}`
      : col.openingSettlement ? 'تحصيل — سداد رصيد افتتاحي'
      : col.batchId ? 'تحصيل — دفعة موزعة'
      : 'تحصيل — دفعة مقدمة/على الحساب';
    rows.push({
      date: col.date,
      desc: what + (col.notes ? ` — ${col.notes}` : ''),
      kind: 'collection',
      debit: 0,
      credit: col.amount,
      detail: col.batchId ? `جزء من دفعة موزعة (${String(col.batchId).slice(0, 8)})` : undefined,
      sort: statementSortKey(col.date, col.createdAt, 'collection')
    });
  }

  for (const ret of activeReturns<any>(data.returns).filter((r: any) => belongsToCustomer(r, customer as any, data))) {
    const itemsDetail = ret.items.map((it: any) => `${it.productName} (${it.quantity})`).join(' — ');
    rows.push({
      date: ret.date,
      desc: mode === 'detailed' ? 'مرتجع' : 'مرتجع مبيعات',
      kind: 'return',
      debit: 0,
      credit: ret.total,
      detail: mode === 'detailed' ? itemsDetail : undefined,
      sort: statementSortKey(ret.date, ret.createdAt, 'return'),
      orphanId: orphanCustomerRecord(ret, data)
    });
    // الاسترداد النقدي: يرجّع جزءاً من دائن المرتجع لأنه اتدفع كاش للعميل
    const refund = Number(ret.refundAmount || 0);
    if (refund > 0) {
      rows.push({
        date: ret.date,
        desc: 'استرداد نقدي للمرتجع',
        kind: 'refund',
        debit: refund,
        credit: 0,
        detail: mode === 'detailed' ? `مبلغ اتدفع نقداً للعميل مقابل المرتجع` : undefined,
        sort: statementSortKey(ret.date, ret.createdAt, 'refund')
      });
    }
  }

  // 1.7.51: تسوية العميل — دائن صريح بلا كاش. هنا بس بيتحسب أثرها،
  // فالكشف والرصيد والمديونون والمساعد والطباعة كلهم من نفس الصف.
  for (const st of (data.customerSettlements || []).filter((s: any) => belongsToCustomer(s, customer as any, data))) {
    rows.push({
      date: st.date,
      desc: 'تسوية عميل' + (st.invoiceId ? ` — فاتورة ${st.invoiceNumber || invoiceById.get(String(st.invoiceId))?.number || ''}` : '') + (st.notes ? ` — ${st.notes}` : ''),
      kind: 'settlement',
      debit: 0,
      credit: Number(st.amount) || 0,
      detail: mode === 'detailed' ? 'خصم من مديونية العميل — مش تحصيل نقدي، الخزنة ما اتحركتش' : undefined,
      sort: statementSortKey(st.date, st.createdAt, 'settlement'),
      orphanId: orphanCustomerRecord(st, data)
    });
  }

  // مرتجع اتلغى والعميل ما رجّعش الكاش اللي اتدفع له: الكاش يفضل مديونية عليه
  // (الإلغاء شال أثر البضاعة بس، مش أثر الفلوس).
  for (const ret of (data.returns || []).filter((r: any) => r.cancelledAt && Number(r.cashRefundOutstanding || 0) > 0 && belongsToCustomer(r, customer as any, data))) {
    // A-14 (المراجع): السطر كان بتاريخ المرتجع، والفلوس بقت مستحقة على العميل يوم
    // الإلغاء. التاريخ الغلط بيحط المديونية في فترة غلط في الكشف.
    const cancelDay = String(ret.cancelledAt || ret.date).slice(0, 10);
    rows.push({
      date: cancelDay,
      desc: 'كاش مرتجع ملغي — مستحق على العميل',
      kind: 'cancelOutstanding',
      debit: Number(ret.cashRefundOutstanding),
      credit: 0,
      detail: mode === 'detailed' ? `المرتجع اتلغى في ${cancelDay} والعميل ما رجّعش الكاش المسترد` : undefined,
      sort: statementSortKey(cancelDay, ret.cancelledAt, 'cancelOutstanding')
    });
  }

  // U-31: مرتجع ملغي قديم كاشه المسترد بلا حالة رد مسجلة — سطر مراجعة
  // مسمّى بمبلغه، بلا مدين/دائن: لا نخمّن أنه رجع ولا أنه مستحق.
  for (const ret of (data.returns || []).filter((r: any) => r.cancelledAt && r.cashRefundReviewNeeded === true && belongsToCustomer(r, customer as any, data))) {
    const cancelDay = String(ret.cancelledAt || ret.date).slice(0, 10);
    const refund = Number(ret.refundAmount) || 0;
    rows.push({
      date: cancelDay,
      desc: `كاش مرتجع ملغي ${refund} — حالة ردّه غير مسجلة، يحتاج مراجعة (غير محسوب في الرصيد)`,
      kind: 'cancelReview',
      debit: 0,
      credit: 0,
      detail: 'حدّد من صفحة مرتجعات العملاء: العميل رجّع الكاش كله/جزءًا منه/ما رجّعوش — قبلها لا يُحسب مستحقًا ولا مردودًا.',
      sort: statementSortKey(cancelDay, ret.cancelledAt, 'cancelReview')
    });
  }

  rows.sort((a, b) => a.sort.localeCompare(b.sort));
  let balance = 0;
  const withBalance = rows.map(r => {
    balance += r.debit - r.credit;
    return { ...r, balance };
  });
  return { rows: withBalance, balance, opening };
}

/**
 * AGP-084 (r52): بنود الرصيد من نفس صفوف الكشف — عشان أي شاشة (المساعد مثلاً)
 * تعرض أرقام تجمع على الرصيد بدل «مشتريات ومدفوع» ناقصين الافتتاحي والمرتجعات.
 */
export function customerLedger(customer: { id: string; name?: string; openingBalance?: number } | undefined, data: any): {
  opening: number; invoices: number; discounts: number; legacyPaid: number;
  collections: number; returns: number; refunds: number; settlements: number; cancelOutstanding: number;
  balance: number; reconciles: boolean; gap: number;
} {
  if (!customer) {
    return { opening: 0, invoices: 0, discounts: 0, legacyPaid: 0, collections: 0, returns: 0, refunds: 0, settlements: 0, cancelOutstanding: 0, balance: 0, reconciles: true, gap: 0 };
  }
  const st = buildCustomerStatement(customer as any, data, 'summary');
  const sum = (kind: string, side: 'debit' | 'credit') =>
    st.rows.filter((r: any) => r.kind === kind).reduce((s: number, r: any) => s + (Number(r[side]) || 0), 0);
  const opening = sum('opening', 'debit') - sum('opening', 'credit');
  const invoices = sum('invoice', 'debit');
  const discounts = sum('discount', 'credit');
  const legacyPaid = sum('legacyPaid', 'credit');
  const collections = sum('collection', 'credit');
  const returns = sum('return', 'credit');
  const refunds = sum('refund', 'debit');
  const settlements = sum('settlement', 'credit');
  const cancelOutstanding = sum('cancelOutstanding', 'debit');
  const computed = opening + invoices - discounts - legacyPaid - collections - returns + refunds - settlements + cancelOutstanding;
  const gap = Math.round((st.balance - computed) * 100) / 100;
  return {
    opening, invoices, discounts, legacyPaid, collections, returns, refunds, settlements, cancelOutstanding,
    balance: st.balance, reconciles: Math.abs(gap) < 0.005, gap
  };
}

/** رصيد العميل: نفس معادلة الكشف بالظبط — مصدر واحد */
/** أرصدة كل العملاء بمرور واحد O(المستندات) — قائمة العملاء لا تبني كشفًا لكل صف (PDF-7) */
export function customerBalances(data: any): Map<string, number> {
  const out = new Map<string, number>();
  const idx = customerIndex(data);
  for (const c of data?.customers || []) if (c) out.set(String(c.id), Number(c.openingBalance) || 0);
  const owner = (rec: any): string | null => {
    if (rec?.customerId && idx.ids.has(String(rec.customerId))) return String(rec.customerId);
    const n = normName(rec?.customerName);
    return n && (idx.nameCounts.get(n) || 0) === 1 ? (idx.nameFirstId.get(n) || null) : null;
  };
  const add = (rec: any, delta: number) => { const id = owner(rec); if (id) out.set(id, (out.get(id) || 0) + delta); };
  const payIndex = buildInvoicePaymentIndex(data?.collections, data?.returns);
  for (const inv of data?.invoices || []) { add(inv, Number(inv.total) || 0); add(inv, -payIndex.legacyPaid(inv)); }
  for (const col of data?.collections || []) add(col, -(Number(col.amount) || 0));
  for (const ret of activeReturns<any>(data?.returns)) { add(ret, -(Number(ret.total) || 0)); add(ret, Number(ret.refundAmount) || 0); }
  for (const st of data?.customerSettlements || []) add(st, -(Number(st.amount) || 0));
  for (const ret of data?.returns || []) {
    if (ret.cancelledAt && Number(ret.cashRefundOutstanding || 0) > 0) add(ret, Number(ret.cashRefundOutstanding));
  }
  return out;
}

export function customerBalance(customerId: string, data: any): number {
  const customer = (data.customers || []).find((c: any) => c.id === customerId);
  return buildCustomerStatement(customer, data, 'summary').balance;
}

/**
 * AGP-083 (U-046): فلتر فترة لكشف العميل — نفس دلالات كشف المندوب (statementPeriod)
 * عشان الفلترين مايختلفوش: المُرحَّل = صافي كل اللي قبل «من»، والحركة = اللي جوه الفترة،
 * والرصيد = مُرحَّل + حركة الفترة.
 */
export function customerPeriodStatement(
  statement: { rows: StatementRowWithBalance[]; balance: number },
  opts: { fromDate?: string; toDate?: string }
) {
  const tagged = statement.rows.map((r, idx) => ({
    date: r.date || '', debit: r.debit, credit: r.credit, srcIndex: idx
  }));
  const period = statementPeriod(tagged, {
    fromDate: opts.fromDate, toDate: opts.toDate, allTimeBalance: statement.balance, allTimeKnown: true
  });
  let running = period.opening;
  const rows = period.periodRows.map(t => {
    running = Math.round((running + t.debit - t.credit + Number.EPSILON) * 100) / 100;
    return { ...statement.rows[t.srcIndex], balance: running };
  });
  return {
    rows,
    opening: period.opening,
    totalDebit: period.totalDebit,
    totalCredit: period.totalCredit,
    balance: period.balance,
    balanceKnown: period.balanceKnown
  };
}

export interface CashRefundAvailability {
  /** المدفوع فعلًا: تحصيلات العميل + مدفوع قديم على فواتيره */
  paidActual: number;
  /** كاش خرج قبل كده: مسترد مرتجعات سارية + كاش ملغي غير مردود */
  cashOutBefore: number;
  balanceBefore: number;
  /** أقصى مسترد نقدي للمرتجع ده */
  available: number;
}

/**
 * B2 (U-028/U-051): سقف المسترد النقدي — مصدر واحد للمربوط وغير المرتبط.
 *
 * كان للمربوط = المحصَّل على الفاتورة بس (دفعة مقدمة 1000 وفاتورة 200 ومرتجع
 * كامل بمسترد 200 يترفض «المتاح 0»)، ولغير المرتبط = المشتريات (عميل ما دفعش
 * يسترد كاشًا)، وكاش مرتجع ملغي غير مردود ماكانش بيتخصم فيتدفع مرتين.
 *
 * القاعدة: مجموع الكاش الخارج مايعدّيش المدفوع فعلًا + رصيد افتتاحي دائن −
 * كاش خرج قبل كده (ساري + ملغي غير مردود). دفعة مقدمة تنفع، ومشتريات بلا دفع
 * ما تنفعش، ومرتجع جزئي مسترده بقدر المحصَّل يمشي والباقي يفضل مديونية.
 */
export function cashRefundAvailability(
  customer: { id: string; name?: string; openingBalance?: number } | undefined,
  data: any,
  returnTotal: number
): CashRefundAvailability {
  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  if (!customer) return { paidActual: 0, cashOutBefore: 0, balanceBefore: 0, available: 0 };
  const collectionsPaid = (data?.collections || [])
    .filter((c: any) => belongsToCustomer(c, customer as any, data))
    .reduce((s: number, c: any) => s + (Number(c.amount) || 0), 0);
  const payIndex = buildInvoicePaymentIndex(data?.collections, data?.returns);
  const legacyPaid = (data?.invoices || [])
    .filter((i: any) => belongsToCustomer(i, customer as any, data))
    .reduce((s: number, i: any) => s + payIndex.legacyPaid(i), 0);
  const paidActual = round2(collectionsPaid + legacyPaid);
  let cashOutBefore = 0;
  for (const ret of data?.returns || []) {
    if (!belongsToCustomer(ret, customer as any, data)) continue;
    if (!ret.cancelledAt) cashOutBefore += Number(ret.refundAmount) || 0;
    // U-31: كاش قيد المراجعة قد يكون لسه بره — يتحجز من المتاح لحد الحسم
    // الصريح، فلا يُدفع مرتين؛ الرصيد نفسه لا يخمّنه مدينًا.
    else if (ret.cashRefundReviewNeeded === true) cashOutBefore += Number(ret.refundAmount) || 0;
    else cashOutBefore += Number(ret.cashRefundOutstanding) || 0;
  }
  cashOutBefore = round2(cashOutBefore);
  const balanceBefore = round2(buildCustomerStatement(customer as any, data, 'summary').balance);
  const openingCredit = Math.max(0, -(Number(customer.openingBalance) || 0));
  const pool = Math.max(0, paidActual + openingCredit - cashOutBefore);
  void returnTotal; // سقف المسترد ≤ قيمة المرتجع نفسه بيتفحص في المتجر
  return { paidActual, cashOutBefore, balanceBefore, available: round2(pool) };
}
