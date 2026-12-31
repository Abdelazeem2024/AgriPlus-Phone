/**
 * Band B/U-02+U-08: أرشفة السنوات القديمة.
 * ============================================================
 * المجموعة المغلقة اللي بتتشال: فواتير/تحصيلات/مرتجعات/مصروفات/تدقيق/
 * حركات مخزون قبل تاريخ القطع، بشرط إن مفيش تحصيل أو مرتجع لاحق مربوط
 * بالفاتورة (دي تفضل). الإيصالات والمدفوعات ومرتجعات المندوب والأصناف
 * وطبقات المخزون والمستندات الافتتاحية بتفضل — أساس المخزون وديون
 * المندوب ما يتلمسوش.
 *
 * أرصدة العملاء بتتحفظ بطريقة الفرق: الرصيد قبل، نشيل، الرصيد بعد،
 * والفرق يروح للرصيد الافتتاحي — وبعدها تحقق لكل عميل بفرق لا يتجاوز
 * قرشاً، وإلا الأرشفة كلها بتترفض بلا تطبيق.
 *
 * ترتيب الواجهة إلزامي: ملف الأرشيف الشامل يتصدّر ويتأكد الأول، وبعدها
 * بس الباقي يتطبق. أرقام الفواتير: أرضية العدّاد بتتحفظ قبل الشيل.
 */
import { customerBalance } from './statement';
import { invoiceSeqFloorByDay, generateId } from './utils';
import { repairOrphanProducts, alignRepairedStock, collectProductRefs, canonicalProductId } from './orphanProducts';
import { rebuildMissingStock, reconcileStockLayers } from './importStockRebuild';

export interface ArchivePlan {
  cutoff: string;
  remaining: any;
  counts: Record<string, number>;
  totalRemoved: number;
}

const dateOf = (row: any): string => String(row?.date || row?.createdAt || '').slice(0, 10);

export function planArchive(data: any, cutoff: string): ArchivePlan {
  const invoices: any[] = data.invoices || [];
  const collections: any[] = data.collections || [];
  const returns: any[] = data.returns || [];
  const linkedLater = new Set<string>();
  for (const row of [...collections, ...returns, ...((data.customerSettlements || []) as any[])]) {
    if (row?.invoiceId && dateOf(row) >= cutoff) linkedLater.add(String(row.invoiceId));
  }
  const archivedInvoiceIds = new Set<string>();
  for (const inv of invoices) {
    if (dateOf(inv) && dateOf(inv) < cutoff && !linkedLater.has(String(inv.id))) {
      archivedInvoiceIds.add(String(inv.id));
    }
  }
  const keepLinked = (row: any): boolean => {
    if (!dateOf(row) || dateOf(row) >= cutoff) return true;
    if (!row?.invoiceId) return false;
    // مربوط بفاتورة مؤرشفة = يتشال معاها؛ مربوط بفاتورة باقية = يفضل
    return !archivedInvoiceIds.has(String(row.invoiceId));
  };
  const remaining: any = { ...data };
  // E1029: الباقي بيانات مشتقة جديدة مش ملف مصدّر — بصمة ما قبل
  // الحذف عليه كانت بتخلي الاستيراد يرفض الأرشفة نفسها كـ«ملف
  // معدّل». بتتشال هنا وبتتختم من جديد عند الحفظ.
  delete remaining.integrityHash;
  const counts: Record<string, number> = {};
  const strip = (key: string, keep: (row: any) => boolean) => {
    const rows: any[] = Array.isArray(data[key]) ? data[key] : [];
    remaining[key] = rows.filter(keep);
    counts[key] = rows.length - remaining[key].length;
  };
  strip('invoices', inv => !archivedInvoiceIds.has(String(inv.id)));
  strip('collections', keepLinked);
  // تسوية قديمة تتشال مع الفترة وأثرها يترحّل للافتتاحي بفرق الرصيد،
  // والمربوطة بفاتورة باقية تفضل معاها (keepLinked) لا يتيمة الربط.
  strip('customerSettlements', keepLinked);
  strip('returns', keepLinked);
  strip('expenses', row => !dateOf(row) || dateOf(row) >= cutoff);
  strip('auditLogs', row => !dateOf(row) || dateOf(row) >= cutoff);
  strip('stockMovements', row => !dateOf(row) || dateOf(row) >= cutoff);

  // أرضية عدّاد أرقام الفواتير قبل ما القديم يتشال
  const floor = invoiceSeqFloorByDay([
    ...invoices.map((i: any) => String(i?.number || '')),
    ...((data.auditLogs || []).map((a: any) => String(a?.details || '')))
  ]);
  const counters: Record<string, number> = {
    ...((data.settings?.invoiceSeq || {}) as Record<string, number>)
  };
  for (const [day, seq] of Object.entries(floor)) {
    counters[day] = Math.max(Number(counters[day]) || 0, seq);
  }
  remaining.settings = { ...(data.settings || {}), invoiceSeq: counters };

  // أرصدة العملاء بطريقة الفرق + تحقق كامل
  const customers: any[] = data.customers || [];
  remaining.customers = customers.map((c: any) => ({ ...c }));
  for (const customer of remaining.customers) {
    const before = customerBalance(String(customer.id), data);
    const after = customerBalance(String(customer.id), remaining);
    const delta = Math.round((before - after) * 100) / 100;
    if (delta !== 0) {
      customer.openingBalance = Math.round(
        ((Number(customer.openingBalance) || 0) + delta) * 100) / 100;
    }
  }
  for (const customer of remaining.customers) {
    const before = customerBalance(String(customer.id), data);
    const after = customerBalance(String(customer.id), remaining);
    if (Math.abs(before - after) > 0.01) {
      throw new Error(
        `الأرشفة اترفضت: رصيد العميل «${customer.name || customer.id}» كان هيتغيّر `
        + `من ${before} إلى ${after}. لم يتم حذف أي حاجة.`);
    }
  }
  const totalRemoved = Object.values(counts).reduce((a, b) => a + b, 0);
  return { cutoff, remaining, counts, totalRemoved };
}

/** قرار المالك 2026-12-31: أرشفة اختيارية للفواتير المسددة كاملة فقط
 * بعد ثلاث سنوات. بيانات العميل لا تُحذف أبدًا، والملف قابل للاسترجاع
 * بالدمج لا بالاستبدال. */
import { buildInvoicePaymentIndex } from './invoicePayments';
import { computeIntegrityHash, canonicalJson } from './dataIntegrity';
export const PAID_INVOICE_ARCHIVE_FORMAT = 'agri-plus-paid-invoice-archive';
export interface PaidInvoiceArchivePlan extends ArchivePlan {
  archive: any; invoiceIds: string[];
  /** E1038/D3: مصروفات الفترة اتأرشفت مع الفواتير (فترة مقفولة كاملة) */
  expensesArchived: boolean;
  /** مصروفات قديمة فضلت لأن لسه فيه فواتير/مرتجعات قديمة باقية */
  oldExpensesKept: number;
}
export function paidInvoiceArchiveCutoff(today = new Date()): string {
  // E1035: 29 فبراير − 3 سنين كان بيتدحرج لـ1 مارس، فيأرشف فاتورة
  // 1 مارس قبل ما تكمل ثلاث سنوات بيوم. اليوم يتقص لآخر يوم في الشهر.
  const year = today.getFullYear() - 3, month = today.getMonth();
  const lastDay = new Date(year, month + 1, 0).getDate();
  const day = Math.min(today.getDate(), lastDay);
  return `${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
}
const archiveAuditEntry = (action: string, cutoff: string, details: string, amount: number) => ({
  id: generateId(), action, entity: 'paidInvoiceArchive', entityId: String(cutoff || ''),
  details, timestamp: new Date().toISOString(), amount,
  direction: 'out' as const, effectDate: String(cutoff || '').slice(0, 10)
});
export function planPaidInvoiceArchive(data:any, cutoff=paidInvoiceArchiveCutoff()): PaidInvoiceArchivePlan {
  const index = buildInvoicePaymentIndex(data.collections||[], data.returns||[], data.customerSettlements||[]);
  // E1035 (مقيس): فاتورة 2022 اتسددت بتحصيل/تسوية أمس كانت بتتأرشف
  // ويتشال معاها كاش الفترة الحالية من الخزينة والكشف والتقارير —
  // الرصيد ثابت لكن فلوس اليوم بتختفي. أي حركة مربوطة أحدث من القطع
  // (تحصيل/تسوية/مرتجع ملغي/حركة مخزون) تمنع أرشفة فاتورتها.
  const activeReturnInvoices = new Set<string>();
  // E1038/D1 (مقيس): مرتجع ملغي عليه كاش مستحق للعميل (أو علم مراجعة
  // كاش) مربوط بفاتورة قديمة مسددة: الفاتورة كانت تتأرشف والمرتجع
  // يتشال معاها فيختفي دين الكاش من الرصيد، وفحص الرصيد يرفض
  // أرشفة المحل كله (300 ← 0). الصح: الفاتورة دي ومرتجعها يفضلوا،
  // وباقي الفواتير تتأرشف عادي.
  const cancelledCashInvoices = new Set<string>();
  const recentLinkedInvoices = new Set<string>();
  const noteLinked = (rows:any[], ref:(r:any)=>string) => {
    for (const r of rows || []) {
      const id = ref(r); if (!id) continue;
      const d = dateOf(r);
      if (!d || d > cutoff) recentLinkedInvoices.add(id);
    }
  };
  for (const r of data.returns || []) {
    if (!r?.invoiceId) continue;
    if (!r.cancelledAt) activeReturnInvoices.add(String(r.invoiceId));
    else if ((Number(r.cashRefundOutstanding) || 0) > 0.005
      || r.cashRefundReviewNeeded === true) {
      cancelledCashInvoices.add(String(r.invoiceId));
    }
  }
  noteLinked(data.collections, (r:any)=>String(r?.invoiceId||''));
  noteLinked(data.customerSettlements, (r:any)=>String(r?.invoiceId||''));
  noteLinked(data.returns, (r:any)=>String(r?.invoiceId||''));
  noteLinked(data.stockMovements, (m:any)=>String(m?.reference||'').replace(/-REV$/,''));
  const eligible = (data.invoices||[]).filter((inv:any)=>{
    const date=dateOf(inv); const total=Number(inv?.total)||0;
    // E1038/D6: القطع شامل (date<=cutoff) مقصود — فاتورة تاريخها يوم
    // القطع بالظبط مر عليها ثلاث سنوات كاملة («مر عليها ثلاث سنوات»).
    // وإجمالي صفر (هدية/تصحيح) يتأرشف لو مفيش باقي ولا زيادة، بدل ما
    // يفضل للأبد؛ السالب لا.
    return !!date && date<=cutoff && total>=0 && Number.isFinite(total) && !inv.cancelledAt
      && !activeReturnInvoices.has(String(inv.id))
      && !cancelledCashInvoices.has(String(inv.id))
      && !recentLinkedInvoices.has(String(inv.id))
      && (!inv.updatedAt || String(inv.updatedAt).slice(0,10)<=cutoff)
      && index.remaining(inv)<=0.005 && index.overpaid(inv)<=0.005;
  });
  const ids=new Set(eligible.map((x:any)=>String(x.id)));
  const linked=(key:string)=>(data[key]||[]).filter((r:any)=>ids.has(String(r?.invoiceId||'')));
  // E1038/D3 (محاكاة): مصروفات الفترة القديمة لو فضلت بعد خروج
  // مبيعاتها، ربح السنة المؤرشفة يبان خسارة وهمية. ولو اتشالت ولسه
  // فيه فواتير قديمة باقية (غير مسددة) الربح يبان أكبر من الحقيقي.
  // الأقل خطأً: المصروفات تتأرشف مع الفترة بس لما الفترة تقفل كاملة
  // (مفيش فاتورة/مرتجع قديم باقي)، وغير كده تفضل مع تحذير صريح.
  const oldRemaining = (rows:any[], totalOf:(r:any)=>number) => (rows||[]).some((r:any)=>
    !r?.cancelledAt && dateOf(r) && dateOf(r)<=cutoff && totalOf(r)>0.005
    && !ids.has(String(r?.id||'')) && !ids.has(String(r?.invoiceId||'')));
  const periodClosed = eligible.length > 0
    && !oldRemaining(data.invoices, (r:any)=>Number(r?.total)||0)
    && !oldRemaining(data.returns, (r:any)=>Number(r?.total)||0);
  const oldExpenses=(data.expenses||[]).filter((r:any)=>dateOf(r) && dateOf(r)<=cutoff);
  const archivedExpenses = periodClosed ? oldExpenses : [];
  const archive:any={format:PAID_INVOICE_ARCHIVE_FORMAT,version:1,createdAt:new Date().toISOString(),cutoff,
    invoices:eligible,collections:linked('collections'),returns:linked('returns'),
    customerSettlements:linked('customerSettlements'),
    stockMovements:(data.stockMovements||[]).filter((m:any)=>ids.has(String(m.reference||'').replace(/-REV$/,''))),
    expenses:archivedExpenses,
    counts:{},totals:{},
    customers:(data.customers||[]).filter((c:any)=>eligible.some((i:any)=>String(i.customerId)===String(c.id))),
    // E1040: لقطات الأصناف المذكورة في المؤرشف — الصنف ممكن يتحذف
    // بعد الأرشفة (مستنداته خرجت)، واسترجاع الأرشيف من غيره كان
    // بيزرع فواتير وحركات يتيمة تكسر التصدير الجاي.
    products:(()=>{const pids=new Set<string>();
      for(const inv of eligible) for(const it of inv.items||[]) if(it?.productId) pids.add(String(it.productId));
      for(const m of (data.stockMovements||[])) if(ids.has(String(m?.reference||'').replace(/-REV$/,'')) && m?.productId) pids.add(String(m.productId));
      return (data.products||[]).filter((p:any)=>pids.has(String(p.id)));})()};
  const remaining={...data}; delete remaining.integrityHash;
  const counts:Record<string,number>={};
  for(const key of ['invoices','collections','returns','customerSettlements','stockMovements','expenses']){
    const rows=data[key]||[]; const remove=new Set((archive[key]||[]).map((r:any)=>String(r.id)));
    remaining[key]=rows.filter((r:any)=>!remove.has(String(r.id))); counts[key]=rows.length-remaining[key].length;
  }
  // العملاء وكل الأقسام الأخرى كما هي حرفيًا.
  remaining.customers=(data.customers||[]).map((c:any)=>({...c}));
  for(const customer of remaining.customers){
    const before=customerBalance(String(customer.id),data), after=customerBalance(String(customer.id),remaining);
    if(Math.abs(before-after)>0.01) throw new Error(`الأرشفة اترفضت: رصيد العميل «${customer.name||customer.id}» كان هيتغيّر من ${before} إلى ${after}. لم يتم حذف أي حاجة.`);
  }
  const floor=invoiceSeqFloorByDay([...(data.invoices||[]).map((i:any)=>String(i?.number||''))]);
  const counters={...((data.settings?.invoiceSeq||{}) as Record<string,number>)};
  for(const [day,seq] of Object.entries(floor)) counters[day]=Math.max(Number(counters[day])||0,seq);
  remaining.settings={...(data.settings||{}),invoiceSeq:counters};
  archive.counts={...counts,products:archive.products.length}; archive.totals={sales:eligible.reduce((a:any,i:any)=>a+(Number(i.total)||0),0),
    collections:archive.collections.reduce((a:any,r:any)=>a+(Number(r.amount)||0),0),
    expenses:archivedExpenses.reduce((a:any,r:any)=>a+(Number(r.amount)||0),0)};
  // E1038/D5: snapshot أرصدة العملاء اتشالت — كانت بتتحسب ومحدش
  // بيقرأها، ونسخة بايتة توحي بتحقق مش موجود. ملفات قديمة فيها
  // snapshot بتتقرأ عادي وبتتجاهل في الدمج.
  archive.integrityHash=computeIntegrityHash({...archive,integrityHash:''});
  // بند 11 من المواصفة: سطر تدقيق في الباقي عن عملية الأرشفة نفسها
  if (eligible.length) {
    remaining.auditLogs=[archiveAuditEntry('paid_invoice_archive', cutoff,
      `أرشفة ${eligible.length} فاتورة مسددة قبل ${cutoff} بإجمالي ${archive.totals.sales}`
      + (archivedExpenses.length ? ` ومصروفات فترة ${archivedExpenses.length} بإجمالي ${archive.totals.expenses}` : ''),
      archive.totals.sales), ...(data.auditLogs||[])];
  }
  return {cutoff,remaining,counts,totalRemoved:Object.values(counts).reduce((a,b)=>a+b,0),archive,
    invoiceIds:[...ids] as string[],expensesArchived:periodClosed && archivedExpenses.length>0,
    // E1038b: مصروف بلا تاريخ ما يتأرشفش أبدًا (تاريخه مجهول) فلازم
    // يتحسب في تحذير «اللي فضل» حتى لو الفترة مقفولة، وإلا ربح
    // الفترة يبان ناقصه بلا تنبيه.
    oldExpensesKept:(data.expenses||[]).filter((r:any)=>
      !archivedExpenses.some((e:any)=>String(e.id)===String(r.id))
      && (!dateOf(r)||dateOf(r)<=cutoff)).length};
}
/**
 * E1038/D2: التحقق من ملف الأرشيف **المكتوب** قبل حذف أي فاتورة:
 * إعادة تحليل النص، ومطابقة الأعداد والإجماليات وأول/آخر رقم فاتورة
 * والبصمة مع الخطة. فشل أي مطابقة = لا حذف، ورسالة مسمّاة.
 */
export function verifyPaidInvoiceArchiveParsed(parsed:any, expected:any): {ok:boolean;message?:string} {
  const fail=(message:string)=>({ok:false,message});
  if(!isPaidInvoiceArchive(parsed)) return fail('ملف الأرشيف المكتوب مش مقروء كأرشيف فواتير مسددة');
  for(const key of ['invoices','collections','returns','customerSettlements','stockMovements','expenses']){
    const got=Array.isArray(parsed[key])?parsed[key].length:0;
    const want=Array.isArray(expected?.[key])?expected[key].length:0;
    if(got!==want) return fail(`عدد ${key} في الملف المكتوب ${got} والمفروض ${want}`);
  }
  if(Array.isArray(expected?.products)
    && (Array.isArray(parsed.products)?parsed.products.length:0)!==expected.products.length)
    return fail('عدد أصناف الأرشيف في الملف المكتوب مش مطابق للخطة');
  const sales=(parsed.invoices||[]).reduce((a:any,i:any)=>a+(Number(i.total)||0),0);
  const coll=(parsed.collections||[]).reduce((a:any,r:any)=>a+(Number(r.amount)||0),0);
  if(Math.abs(sales-(Number(expected?.totals?.sales)||0))>0.005)
    return fail(`إجمالي مبيعات الملف المكتوب ${sales} والمفروض ${expected?.totals?.sales}`);
  if(Math.abs(coll-(Number(expected?.totals?.collections)||0))>0.005)
    return fail(`إجمالي تحصيلات الملف المكتوب ${coll} والمفروض ${expected?.totals?.collections}`);
  const nums=(rows:any[])=>rows.map((i:any)=>String(i?.number||''));
  const gotNums=nums(parsed.invoices||[]), wantNums=nums(expected?.invoices||[]);
  if(gotNums[0]!==wantNums[0]||gotNums[gotNums.length-1]!==wantNums[wantNums.length-1])
    return fail('أول/آخر رقم فاتورة في الملف المكتوب مش مطابق للخطة');
  if(!parsed.integrityHash||parsed.integrityHash!==expected?.integrityHash
    ||parsed.integrityHash!==computeIntegrityHash({...parsed,integrityHash:''}))
    return fail('بصمة ملف الأرشيف المكتوب مش مطابقة');
  return {ok:true};
}
export function verifyPaidInvoiceArchiveText(text:string, expected:any): {ok:boolean;message?:string} {
  let parsed:any;
  try{ parsed=JSON.parse(text); }
  catch{ return {ok:false,message:'ملف الأرشيف المكتوب مش JSON سليم (كتابة ناقصة؟)'}; }
  return verifyPaidInvoiceArchiveParsed(parsed, expected);
}
export function isPaidInvoiceArchive(value:any):boolean{return value?.format===PAID_INVOICE_ARCHIVE_FORMAT&&value?.version===1&&Array.isArray(value.invoices)}
export function mergePaidInvoiceArchive(data:any, archive:any){
  if(!isPaidInvoiceArchive(archive)) throw new Error('ملف الأرشيف غير معروف أو تالف — لم يتم تغيير أي حاجة.');
  if(!archive.integrityHash || archive.integrityHash!==computeIntegrityHash({...archive,integrityHash:''}))
    throw new Error('ملف الأرشيف بلا بصمة أو معدّل أو تالف — لم يتم تغيير أي حاجة.');
  // ملف قديم بلا قسم مصروفات (قبل E1038) بيندمج عادي بمصروفات فاضية،
  // وsnapshot قديمة بتتجاهل (D5).
  const archExpenses=Array.isArray(archive.expenses)?archive.expenses:[];
  for(const key of ['invoices','collections','returns','customerSettlements','stockMovements'])
    if(Number(archive.counts?.[key])!==(archive[key]||[]).length) throw new Error('ملف الأرشيف تالف: عدد '+key+' لا يطابق محتواه. لم يتم تغيير أي حاجة.');
  if(Array.isArray(archive.expenses)&&Number(archive.counts?.expenses)!==archExpenses.length)
    throw new Error('ملف الأرشيف تالف: عدد expenses لا يطابق محتواه. لم يتم تغيير أي حاجة.');
  // E1040: أرشيف جديد يحمل لقطات أصنافه؛ القديم بلا قسم أصناف
  // بيندمج عادي والأصناف المفقودة تتعاد إنشاؤها من لقطات البنود.
  const archProducts=Array.isArray(archive.products)?archive.products:[];
  if(Array.isArray(archive.products)&&Number(archive.counts?.products)!==archProducts.length)
    throw new Error('ملف الأرشيف تالف: عدد products لا يطابق محتواه. لم يتم تغيير أي حاجة.');
  { const seen=new Set<string>(); for(const r of archProducts){
      if(!r?.id||seen.has(String(r.id))) throw new Error('ملف الأرشيف تالف: صنف بلا معرّف أو مكرر داخل الملف. لم يتم تغيير أي حاجة.');
      seen.add(String(r.id)); } }
  // E1038b: مصروف بمبلغ سالب/غير رقمي أو إجمالي مصروفات مش مطابق
  // كان بيندمج ويلوّث الربح — رفض كامل مسمّى بلا تغيير.
  if(Array.isArray(archive.expenses)){
    let expSum=0;
    for(const r of archExpenses){
      const amount=Number(r?.amount);
      if(!Number.isFinite(amount)||amount<0)
        throw new Error('ملف الأرشيف تالف: مصروف بمبلغ غير صالح. لم يتم تغيير أي حاجة.');
      expSum+=amount;
    }
    if(Math.abs(expSum-(Number(archive.totals?.expenses)||0))>0.005)
      throw new Error('ملف الأرشيف تالف: إجمالي المصروفات لا يطابق محتواه. لم يتم تغيير أي حاجة.');
  }
  const sales=(archive.invoices||[]).reduce((a:any,i:any)=>a+(Number(i.total)||0),0);
  const coll=(archive.collections||[]).reduce((a:any,r:any)=>a+(Number(r.amount)||0),0);
  if(Math.abs(sales-(Number(archive.totals?.sales)||0))>0.005||Math.abs(coll-(Number(archive.totals?.collections)||0))>0.005)
    throw new Error('ملف الأرشيف تالف: إجمالياته لا تطابق محتواه. لم يتم تغيير أي حاجة.');
  // E1035: دمج يتيم كان بيعدّي هنا وينفجر بعدين في الاستيراد أو
  // يعيش فاتورة بلا عميل/تحصيل بلا فاتورة. الرفض هنا صريح وبلا تغيير:
  // كل مرجع لازم يوجد في الحالي أو في الأرشيف نفسه، والمبالغ سليمة.
  const knownCustomers=new Set([...(data.customers||[]),...(archive.customers||[])].map((c:any)=>String(c?.id||'')));
  const knownInvoices=new Set([...(data.invoices||[]),...(archive.invoices||[])].map((i:any)=>String(i?.id||'')));
  for(const inv of archive.invoices||[]){
    // E1038/D6: إجمالي صفر صالح (هدية/تصحيح) — السالب بس المرفوض
    if(!knownCustomers.has(String(inv?.customerId||''))||!(Number(inv?.total)>=0)||!Number.isFinite(Number(inv?.total)))
      throw new Error('ملف الأرشيف تالف: فاتورة بلا عميل معروف أو بإجمالي غير صالح. لم يتم تغيير أي حاجة.');
  }
  for(const key of ['collections','customerSettlements','returns']){
    for(const r of archive[key]||[]){
      const amount=Number(key==='returns'?r?.total:r?.amount);
      if(!knownInvoices.has(String(r?.invoiceId||''))
        ||(r?.customerId&&!knownCustomers.has(String(r.customerId)))
        ||!Number.isFinite(amount)||amount<0)
        throw new Error('ملف الأرشيف تالف: سجل مربوط بفاتورة/عميل غير موجود أو بمبلغ غير صالح. لم يتم تغيير أي حاجة.');
    }
  }
  for(const key of ['customers','invoices','collections','returns','customerSettlements','stockMovements']){
    if(!Array.isArray(archive[key])) throw new Error('ملف الأرشيف تالف: قسم '+key+' غير صالح. لم يتم تغيير أي حاجة.');
    const seen=new Set<string>(); for(const r of archive[key]){ if(seen.has(String(r?.id))) throw new Error('ملف الأرشيف تالف: سجل مكرر داخل الملف. لم يتم تغيير أي حاجة.'); seen.add(String(r?.id)); }
  }
  { const seen=new Set<string>(); for(const r of archExpenses){ if(seen.has(String(r?.id))) throw new Error('ملف الأرشيف تالف: سجل مكرر داخل الملف. لم يتم تغيير أي حاجة.'); seen.add(String(r?.id)); } }
  const archNums=new Set<string>(); for(const inv of archive.invoices){const num=String(inv.number||'').trim(); if(num&&archNums.has(num)) throw new Error('ملف الأرشيف تالف: رقم فاتورة مكرر داخل الملف. لم يتم تغيير أي حاجة.'); if(num)archNums.add(num);}
  // E1038/D4 (مقيس): فاتورة واحدة مكررة برقمها كانت بترفض استرجاع
  // الأرشيف كله. دلوقتي المكرر بيعدّي (يتخطى) ويتحسب، والباقي
  // يندمج: فاتورة مكررة برقم/بصمة أو بنفس المعرّف بصورة مختلفة
  // بتتخطى هي ومربوطاتها، وتحصيل/تسوية/مرتجع مكرر بصمته بيتخطى
  // لوحده. التلف البنيوي فوق (بصمة/أعداد/يتيم/مبلغ) لسه رفض كامل.
  const skippedCounts:Record<string,number>={};
  const skip=(key:string)=>{skippedCounts[key]=(skippedCounts[key]||0)+1;};
  const currentById=(key:string)=>new Map((data[key]||[]).map((r:any)=>[String(r.id),r]));
  // E1038b (توأم مقيس): تحصيلان متساويان 500+500 في نفس اليوم
  // وواحد منهم أُعيد إدخاله بمعرّف مختلف — مطابقة البصمة كمجموعة
  // كانت بتخطّي الاثنين والرصيد يبقى 500 بدل 0. المطابقة دلوقتي
  // متعددة العدد: نتخطى على قد مرات وجود البصمة في الحالي بس
  // (من غير الصفوف اللي معرّفها في الأرشيف أصلًا)، والزايد يندمج.
  const budgetOf=(rows:any[],archiveRows:any[],keyOf:(r:any)=>string|null)=>{
    const archiveIds=new Set((archiveRows||[]).map((r:any)=>String(r?.id||'')));
    const budget=new Map<string,number>();
    for(const r of rows||[]){
      if(archiveIds.has(String(r?.id||''))) continue;
      const k=keyOf(r); if(k==null) continue;
      budget.set(k,(budget.get(k)||0)+1);
    }
    return budget;
  };
  const spend=(budget:Map<string,number>,k:string)=>{
    const left=budget.get(k)||0;
    if(left<=0) return false;
    budget.set(k,left-1); return true;
  };
  const fp=(i:any)=>[i.customerId,String(i.date||'').slice(0,10),i.total,(i.items||[]).length].join('|');
  const numberBudget=budgetOf(data.invoices,archive.invoices,
    (i:any)=>String(i?.number||'').trim()||null);
  const fpBudget=budgetOf(data.invoices,archive.invoices,
    (i:any)=>i?.number?null:fp(i));
  const curInvoices=currentById('invoices');
  const skippedInvoiceIds=new Set<string>();
  for(const inv of archive.invoices||[]){
    const old=curInvoices.get(String(inv.id));
    if(old){ if(canonicalJson(old)!==canonicalJson(inv)){skippedInvoiceIds.add(String(inv.id));skip('invoices');} continue; }
    if((inv.number&&spend(numberBudget,String(inv.number).trim()))
      ||(!inv.number&&spend(fpBudget,fp(inv)))){
      skippedInvoiceIds.add(String(inv.id));skip('invoices');
    }
  }
  // E1038b: سجل مربوط بلا customerId (ملف قديم) بيتملى من عميل
  // فاتورته المربوطة — حتمي وبيتحسب في النتيجة. عميل مختلف عن عميل
  // الفاتورة بيتحفظ حرفيًا زي ما هو: رفضه كان هيخلي أرشيفًا سليمًا
  // غير قابل للاسترجاع، والبيانات الأصلية أمانة.
  const invoiceCustomer=new Map([...(data.invoices||[]),...(archive.invoices||[])]
    .map((i:any)=>[String(i?.id||''),String(i?.customerId||'')]));
  let filledCustomerIds=0;
  const fillCustomer=(rows:any[])=>(rows||[]).map((r:any)=>{
    if(r?.customerId||!r?.invoiceId) return r;
    const cid=invoiceCustomer.get(String(r.invoiceId));
    if(!cid) return r;
    filledCustomerIds++;
    return {...r,customerId:cid};
  });
  archive={...archive,collections:fillCustomer(archive.collections),
    customerSettlements:fillCustomer(archive.customerSettlements),
    returns:fillCustomer(archive.returns)};
  const collFp=(r:any)=>[r.customerId,r.invoiceId,r.amount,String(r.date||'').slice(0,10)].join('|');
  const retFp=(r:any)=>[r.customerId,r.invoiceId,r.total,String(r.date||'').slice(0,10)].join('|');
  const fingerprintDups=new Set<string>();
  const markFingerprintDups=(key:string,fpOf:(r:any)=>string)=>{
    const budget=budgetOf(data[key],archive[key],fpOf);
    const cur=currentById(key);
    for(const r of archive[key]||[]){
      if(!cur.has(String(r.id))&&spend(budget,fpOf(r))) fingerprintDups.add(key+':'+String(r.id));
    }
  };
  markFingerprintDups('collections',collFp);
  markFingerprintDups('customerSettlements',collFp);
  markFingerprintDups('returns',retFp);
  const out={...data}; delete out.integrityHash; const counts:Record<string,number>={};
  const sections:Record<string,any[]>={customers:archive.customers,invoices:archive.invoices,
    collections:archive.collections,returns:archive.returns,
    customerSettlements:archive.customerSettlements,stockMovements:archive.stockMovements,
    expenses:archExpenses};
  let addedSales=0;
  for(const key of Object.keys(sections)){
    const current=[...(data[key]||[])]; const byId=new Map(current.map((r:any)=>[String(r.id),r])); let added=0;
    for(const row of sections[key]||[]){
      if(!row?.id) throw new Error(`ملف الأرشيف تالف: سجل بلا معرّف في ${key}. لم يتم تغيير أي حاجة.`);
      const linkedInvoice=key==='stockMovements'
        ? String(row.reference||'').replace(/-REV$/,'') : String(row.invoiceId||'');
      if(key!=='invoices'&&key!=='customers'&&key!=='expenses'&&skippedInvoiceIds.has(linkedInvoice)){skip(key);continue;}
      if(key==='invoices'&&skippedInvoiceIds.has(String(row.id))) continue;
      if(fingerprintDups.has(key+':'+String(row.id))){skip(key);continue;}
      const old=byId.get(String(row.id));
      if(old){
        // العميل الحالي يفضل زي ما هو دايمًا؛ غيره بنفس المعرّف
        // بصورة مختلفة بيتخطى ويتحسب بدل رفض الكل (D4)
        if(key!=='customers'&&canonicalJson(old)!==canonicalJson(row)) skip(key);
      }
      else {current.push(row);byId.set(String(row.id),row);added++;
        if(key==='invoices') addedSales+=Number(row.total)||0;}
    }
    out[key]=current;counts[key]=added;
  }
  // E1040: صنف الأرشيف المحذوف من الحالي يرجع بلقطته متوقفًا
  // (رصيده الحالي صفر — بضاعته اتباعت/اتأرشفت، والتاريخ بس اللي
  // بيرجع)، والقديم بلا لقطات يتعاد إنشاؤه من أسماء البنود.
  const currentProductIds=new Set((data.products||[]).map((p:any)=>String(p.id)));
  // رصيد حي حالي لصنف محذوف (حركة 7/استلام 10/طبقة 6 باقية في
  // الحالي وليست في الأرشيف) لا يمسحه الاسترجاع ولا يناقض طبقاته:
  // يُحسب بمحاكاة مسار الاستيراد العادي نفسه على الحالي وحده
  // (إصلاح يتيم ← إعادة بناء ← مصالحة طبقات ← محاذاة)، فالأرشيف
  // والاستيراد العادي يعطيان الرقم نفسه بلا فئة استثناءات.
  const liveSim=alignRepairedStock(reconcileStockLayers(
    rebuildMissingStock(repairOrphanProducts(data).data)));
  const liveStockById=new Map<string,number>();
  for(const p of (liveSim.products||[]) as any[]){
    if(p?.repairedOrphan && Number.isFinite(Number(p.currentStock))){
      liveStockById.set(canonicalProductId(p.id),Number(p.currentStock));
    }
  }
  const liveStockOf=(id:any)=>liveStockById.get(canonicalProductId(id)) ?? 0;
  const restoredProducts=archProducts
    .filter((p:any)=>!currentProductIds.has(String(p.id)))
    .map((p:any)=>({...p,active:false,repairedOrphan:true,
      currentStock:liveStockOf(p.id),notes:String(p.notes||'')||'أُعيد إنشاؤه عند استرجاع الأرشيف — راجع بياناته'}));
  out.products=[...(data.products||[]),...restoredProducts];
  counts.products=restoredProducts.length;
  const repair=repairOrphanProducts(out);
  const repairedProducts=[
    ...restoredProducts.map((p:any)=>({id:String(p.id),name:String(p.name||p.id),
      refs:collectProductRefs(out).get(canonicalProductId(p.id))?.refs||0})),
    ...repair.repaired];
  // الأرشيف القديم بلا لقطات: البيع المؤرشف انعكس على الرصيد وقت
  // حذفه، فالمُعاد إنشاؤه رصيده صفر كتصميم الجديد لا سالبًا بقيمة
  // البيع كله (بيع 25 كان بيرجع −25).
  const legacyRepairedIds=new Set(repair.repaired.map((r:any)=>r.id));
  const restoredIds=new Set([...legacyRepairedIds,
    ...restoredProducts.map((p:any)=>String(p.id))]);
  // طبقات المحاكاة تُحمل مع الرصيد لا الرصيد وحده: طبقة حية 6 +
  // مرتجع عميل 3 كان بيخرج 3/6 متناقضًا والاستيراد العادي 3/3.
  const simLayerIds=new Set([...restoredIds]
    .filter((id)=>liveStockById.has(canonicalProductId(id)))
    .map((id)=>canonicalProductId(id)));
  const finalLayers=simLayerIds.size?[
    ...((repair.data.inventoryLayers||[]) as any[])
      .filter((l:any)=>!simLayerIds.has(canonicalProductId(l?.productId))),
    ...((liveSim.inventoryLayers||[]) as any[])
      .filter((l:any)=>simLayerIds.has(canonicalProductId(l?.productId))),
  ]:(repair.data.inventoryLayers||[]);
  const finalOut={...repair.data,inventoryLayers:finalLayers,
    products:(repair.data.products||[]).map((p:any)=>
      legacyRepairedIds.has(String(p.id))
        ?{...p,currentStock:liveStockOf(p.id),repairedStockPending:undefined}:p)};
  const rejectedDuplicates=Object.values(skippedCounts).reduce((a,b)=>a+b,0);
  const totalAdded=Object.values(counts).reduce((a,b)=>a+b,0);
  // E1038b: استرجاع تانٍ بيضيف صفر — سطر تدقيق عنه ضوضاء بتكبر
  // السجل بلا حدث. السطر بس لما حاجة اتضافت فعلًا.
  if(totalAdded>0){
    finalOut.auditLogs=[archiveAuditEntry('paid_invoice_archive_restore', String(archive.cutoff||''),
      `استرجاع أرشيف قبل ${archive.cutoff||''}: أُضيف ${counts.invoices||0} فاتورة بإجمالي ${addedSales}`
      +(rejectedDuplicates?` وتخطّى ${rejectedDuplicates} سجل مكرر`:'')
      +(repairedProducts.length?` وأُعيد إنشاء ${repairedProducts.length} صنف محذوف متوقفًا`:''),
      addedSales), ...(data.auditLogs||[])];
  }
  return {data:finalOut,counts,totalAdded,rejectedDuplicates,skippedCounts,filledCustomerIds,repairedProducts};
}
