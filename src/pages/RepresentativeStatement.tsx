import React, { useMemo, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowRight, FileText } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { formatCurrency, formatDate, localDateString, formatBalance } from '../lib/utils';
import { exportArabicTablePdf } from '../lib/pdf';
import { isCapacitorNative } from '../db/capacitorDb';
import { repBalance, statementBalanceText, belongsToRep, statementPeriod, repReturnUnvaluedUnknownQty, legacyAssumedUnknownQty, repOpeningRows } from '../lib/repBalance';
import { periodInverted, shortReportTitle, periodSubtitle } from '../lib/reportPeriod';
import { tryBeginInFlight, endInFlight } from '../lib/duplicateWrite';

/**
 * كشف حساب مندوب محاسبي كامل (صفحة مستقلة)
 *
 * R38b: الاتجاه (تصحيح المالك ١٤ ديسمبر ٨:٤٧ م): المندوب مندوب شركة المبيدات
 * والمحل بيشتري منه، فالمندوب **دائن** للمحل:
 *   الرصيد = أول مدة تحت المندوب + المستلم − المرتجعات − المدفوعات
 *   (F-09، ١٨ ديسمبر ٢٠٢٦: أول المدة تحت المندوب دين على المحل له).
 *   رصيد **موجب** ⇒ المحل استلم بضاعة أكتر مما دفع ⇒ **المستحق للمندوب على المحل**.
 *   رصيد **سالب** ⇒ المحل دفع أكتر مما استلم ⇒ **المستحق للمحل على المندوب**.
 *   صفر ⇒ مسدَّد بالكامل. الرقم بيتطبع بإشارته (مفيش abs)، والكلام جنبه بيقول
 *   مين ليه عند مين — مش العكس.
 */
export default function RepresentativeStatement() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data } = useApp();
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [exporting, setExporting] = useState(false);
  const invertedPeriod = periodInverted(fromDate, toDate);

  const rep = data.representatives.find(r => r.id === id);

  const statement = useMemo(() => {
    if (!rep) return null;

    type Row = {
      date: string;
      type: string;
      ref: string;
      debit: number;
      credit: number;
      notes: string;
      /** R20: وحدات بتكلفة غير معروفة في السطر ده (0 = السطر سليم) */
      unknownQty?: number;
      unknownRef?: string;
      mismatchNote?: string;
      /** R38: مبلغ بياني (دفعة زيادة) — بيتعرض ومايدخلش في الرصيد ولا في الإجماليات */
      infoAmount?: number;
    };

    // كل الحركة بلا فلترة: الرصيد المُرحَّل بيتحسب منها (E30)
    const allRows: Row[] = [];
    const inRange = (d: string) => {
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    };

    // BigSim: الرصيد الافتتاحي الصريح سطر في الكشف من نفس مصدر الرصيد
    const repOpeningBalance = Math.round((Number((rep as any).openingBalance) || 0) * 100) / 100;
    if (repOpeningBalance !== 0) {
      allRows.push({
        date: String((rep as any).openingBalanceDate || rep.createdAt || '').slice(0, 10),
        type: 'رصيد افتتاحي',
        ref: '',
        debit: repOpeningBalance > 0 ? repOpeningBalance : 0,
        credit: repOpeningBalance < 0 ? Math.abs(repOpeningBalance) : 0,
        notes: repOpeningBalance > 0 ? 'رصيد افتتاحي مستحق للمندوب على المحل' : 'رصيد افتتاحي مستحق للمحل على المندوب'
      });
    }

    for (const rec of (data.stockReceipts || []).filter(s => belongsToRep(s, rep, data))) {
      let val = 0;
      // R20 (كسر ١ — سطح السطر والـPDF): التكلفة غير المحددة بتتخزن **0 مش null**،
      // فالفرع القديم كان بيعدّها صفر ويطبع «0.00 ج.م» على الشاشة وفي الـPDF.
      let unknownQty = 0;
      // R20b: بنفحص البنود **دايمًا** (مش بس لما الإجمالي صفر) وبنضم الحقل المخزَّن،
      // عشان الاستلام المختلط ما يطلعش «مديون 100» بلا تنبيه.
      let known = 0;
      let unknownItems = 0;
      let giftQty = 0;
      for (const item of rec.items) {
        const raw = (item as any).unitCost;
        const unitCost = raw == null
          ? (data.products.find(p => p.id === item.productId)?.purchasePrice || 0)
          : Number(raw);
        // U-13: هدية صفر مؤكدة معروفة — لا مجهولة
        if (unitCost === 0 && (item as any).costZeroKnown) giftQty += Number(item.quantity) || 0;
        else if (!(unitCost > 0)) unknownItems += Number(item.quantity) || 0;
        else known += unitCost * (Number(item.quantity) || 0);
      }
      if (rec.totalValue != null && rec.totalValue > 0) val = rec.totalValue;
      else val = known;
      unknownQty = Math.max(unknownItems, Number((rec as any).costUnknownQty) || 0);
      // U-29: خلاف إجمالي الاستلام مع بنوده مسمّى في السطر والرصيد غير محسوب
      const mismatchNote = unknownQty <= 0 && rec.items.length > 0
        && rec.totalValue != null && Number.isFinite(Number(rec.totalValue))
        && Math.abs(Number(rec.totalValue) - known) > 0.01
        ? `خلاف إجمالي: مسجل ${formatCurrency(Number(rec.totalValue))} ومجموع البنود ${formatCurrency(known)} — الرصيد غير محسوب حتى يُصحَّح الاستلام`
        : undefined;
      allRows.push({
        date: rec.date,
        type: 'استلام بضاعة',
        ref: rec.id.slice(0, 8),
        // R21b: الجزء المعروف يفضل معروض (٣٠٠ مش صفر) — كان بيخفي الـ٣٠٠ والكارت
        // يقول ٠٫٠٠ والرصيد ١٠٠ ⇒ شاشتين في نفس الصفحة بيفرقوا ٣٠٠.
        debit: val,
        credit: 0,
        unknownQty,
        mismatchNote,
        unknownRef: unknownQty > 0 ? `استلام ${rec.date} (${String(rec.id).slice(0, 8)})` : undefined,
        notes: rec.items.map(i => `${i.productName}×${i.quantity}`).join('، ') + (rec.notes ? ` | ${rec.notes}` : '') +
          (giftQty > 0 ? ` | هدية بتكلفة صفر مؤكدة: ${giftQty} وحدة` : '') +
          (mismatchNote ? ` | ${mismatchNote}` : '') +
          (unknownQty > 0 ? ` | تكلفة غير معروفة: ${unknownQty} وحدة` : '')
      });
    }

    // F-09 (قرار المالك ١٨ ديسمبر ٢٠٢٦): بضاعة أول المدة تحت المندوب دين
    // على المحل له — سطر دائن في الكشف بتاريخ المستند (والدفعة الإضافية
    // بتاريخها)، من نفس مصدر رقم الرصيد (repOpeningRows) فالكشف والقايمة
    // ما يفترقوش، والمجهول منها يمنع الحكم على الرصيد زي الاستلام.
    for (const row of repOpeningRows(data, rep)) {
      allRows.push({
        date: row.date,
        type: 'بضاعة أول المدة',
        ref: row.number || row.docId.slice(0, 8),
        debit: row.value,
        credit: 0,
        unknownQty: row.unknownQty,
        unknownRef: row.unknownQty > 0 ? `أول مدة ${row.date} (${row.number || row.docId.slice(0, 8)})` : undefined,
        notes: row.lines.map((i: any) => `${i.productName}×${i.quantity}`).join('، ')
          + (row.kind === 'extra_lot' ? ' | دفعة إضافية على مستند أول المدة' : ' | بضاعة أول المدة تحت المندوب — دين على المحل')
          + (row.unknownQty > 0 ? ` | تكلفة غير معروفة: ${row.unknownQty} وحدة` : '')
      });
    }

    for (const ret of (data.representativeReturns || []).filter(r => belongsToRep(r, rep, data))) {
      // B2 (U-029): سطر المرتجع يحمل مجهوله — الرصيد الجاري بعده «مش محسوب»
      // والفترة اللي فيها المجهول ما تتحكمش برقم واثق.
      const unknownQty = repReturnUnvaluedUnknownQty(data, ret);
      allRows.push({
        date: ret.date,
        type: 'مرتجع بضاعة',
        ref: ret.id.slice(0, 8),
        debit: 0,
        credit: ret.totalValue || 0,
        unknownQty,
        unknownRef: unknownQty > 0 ? `مرتجع ${ret.date} (${String(ret.id).slice(0, 8)})` : undefined,
        notes: ret.items.map(i => `${i.productName}×${i.quantity}`).join('، ') + (ret.notes ? ` | ${ret.notes}` : '') +
          ((ret.items || []).some((i: any) => Number(i.manualValueTotal) > 0)
            ? ` | قيمة يدوية محسوبة: ${(ret.items || []).reduce((sum: number, i: any) => sum + (Number(i.manualValueTotal) || 0), 0)} (التكلفة غير معروفة)` : '') +
          (unknownQty > 0
            ? (legacyAssumedUnknownQty(data, ret) > 0
              ? ` | قيمة غير مؤكدة بافتراض آمن: ${Math.round(unknownQty * 100) / 100} وحدة مكافئة (قد يكون خصمًا متفقًا عليه)`
              : ` | قيمة غير معروفة: ${unknownQty} وحدة`)
            : '')
      });
    }

    // R38 (قرار المالك ١٤ ديسمبر): «دفعة زيادة» **بيان** مش حركة مالية.
    // صف الدفعة بقى بيحمل الكاش الفعلي كامل، فالرصيد = مستلم − مرتجع − مدفوع،
    // والزيادة بتتعرض بالمبلغ والتاريخ من غير ما تتخصم تاني.
    for (const rc of (data.stockReceipts || []).filter((r: any) => belongsToRep(r, rep, data) && Number((r as any).overpaidGap) > 0.005)) {
      const gap = Number((rc as any).overpaidGap);
      allRows.push({
        date: rc.date,
        type: 'دفعة زيادة',
        ref: String(rc.id).slice(0, 8),
        debit: 0,
        credit: 0,
        infoAmount: gap,
        notes: `دفعة زيادة ${gap} — بيان، مش داخل في الرصيد`
          + ((rc as any).overpaidNote ? ` | ${(rc as any).overpaidNote}` : '')
      });
    }

    for (const pay of (data.payments || []).filter(p => belongsToRep(p, rep, data))) {
      allRows.push({
        date: pay.date,
        type: (pay as any).kind === 'bonus' ? 'مكافأة مندوب' : (pay as any).kind === 'discount' ? 'خصم مندوب' : 'دفعة',
        ref: pay.id.slice(0, 8),
        debit: 0,
        credit: pay.amount,
        notes: pay.notes || ((pay as any).kind === 'bonus' ? 'مكافأة غير نقدية' : (pay as any).kind === 'discount' ? 'خصم غير نقدي' : 'دفعة نقدية')
      });
    }

    // B5/U-074/U-090: نفس اليوم المدين قبل الدائن (الترتيب الأبجدي للنوع
    // كان بيقدّم الدائن)، والبيان آخرًا.
    const typeRank: Record<string, number> = { 'رصيد افتتاحي': 0, 'بضاعة أول المدة': 0, 'استلام بضاعة': 0, 'مرتجع بضاعة': 1, 'دفعة': 2, 'مكافأة مندوب': 2, 'خصم مندوب': 2, 'دفعة زيادة': 3 }; // U-36
    allRows.sort((a, b) => a.date.localeCompare(b.date)
      || (typeRank[a.type] ?? 9) - (typeRank[b.type] ?? 9)
      || a.ref.localeCompare(b.ref));

    // AGP-124 (P-073 / B-06): حساب الفترة في دالة واحدة قابلة للاختبار
    // (`statementPeriod`) — المُرحَّل والخِتامي والمجهول اللي **جوه** الفترة.
    // المجهول اللي بعد نهاية الفترة ما يمنعش الحكم على ختاميها (كان بيمنعه).
    const shared = repBalance(data, rep.id);
    const period = statementPeriod(allRows, {
      fromDate, toDate,
      allTimeBalance: shared.balance,
      allTimeKnown: shared.balanceKnown
    });

    let running = period.opening;
    const withBalance = period.periodRows.map((r, i) => {
      running += r.debit - r.credit;
      return { ...r, balance: running, balanceKnownAfter: period.periodRowsKnown[i] };
    });
    const periodUnknownReceiptQty = period.periodRows
      .filter(r => r.type === 'استلام بضاعة' || r.type === 'بضاعة أول المدة').reduce((sum, r) => sum + (r.unknownQty || 0), 0);
    const periodUnknownReturnQty = period.periodRows
      .filter(r => r.type === 'مرتجع بضاعة').reduce((sum, r) => sum + (r.unknownQty || 0), 0);
    const totalDebit = period.totalDebit;
    const totalCredit = period.totalCredit;

    return {
      rows: withBalance,
      opening: period.opening,
      totalDebit,
      totalCredit,
      balance: period.balance,
      // الرصيد الكلي (كل الزمن) — بيظهر لوحده لما الفترة مفتوحة على حدّ
      balanceAllTime: period.balanceAllTime,
      balanceAllTimeKnown: period.balanceAllTimeKnown,
      balanceAsOf: toDate || '',
      // AGP-124: الحكم على ختامي الفترة من مجهول **الفترة**، مش من مجهول كل الزمن
      balanceKnown: period.balanceKnown,
      unknownInPeriodQty: period.unknownInPeriodQty,
      unknownCostQty: shared.unknownCostQty,
      // E-08b: وحدات مرتجع المندوب اللي تكلفتها غير معروفة — الكشف بيقولها بالكلام
      returnsUnknownQty: shared.returnsUnknownQty,
      openingKnown: period.openingKnown,
      unknownBeforeQty: period.unknownBeforeQty,
      periodUnknownReceiptQty,
      periodUnknownReturnQty,
      periodLabel: (fromDate || toDate)
        ? `في الفترة ${fromDate || 'من البداية'} ← ${toDate || 'لحد النهاردة'}`
        : 'لكل الزمن',
      unknownReceipts: period.periodRows.filter(r => (r.unknownQty || 0) > 0).map(r => r.unknownRef || '').filter(Boolean)
    };
  }, [rep, data, fromDate, toDate]);

  if (!rep) {
    return (
      <div className="text-center py-20">
        <p className="text-slate-500 mb-4">المندوب غير موجود</p>
        <Link to="/representatives" className="text-secondary hover:underline">العودة للمندوبين</Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex items-center gap-3">
        <button onClick={() => navigate('/representatives')} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
          <ArrowRight className="w-5 h-5" />
        </button>
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <FileText className="w-6 h-6 text-secondary" />
            كشف حساب مندوب
          </h2>
          <p className="text-sm text-slate-500">{rep.name} — {rep.phone} — {rep.region || 'بدون منطقة'}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 items-end">
        <div>
          <label className="text-xs text-slate-500 block mb-1">من تاريخ</label>
          <input type="date" dir="ltr" value={fromDate} onChange={e => setFromDate(e.target.value)}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />
        </div>
        <div>
          <label className="text-xs text-slate-500 block mb-1">إلى تاريخ</label>
          <input type="date" dir="ltr" value={toDate} onChange={e => setToDate(e.target.value)}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />
        </div>
        {(fromDate || toDate) && (
          <button onClick={() => { setFromDate(''); setToDate(''); }}
            className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-sm">مسح الفلتر</button>
        )}
        {/* U-037: window.print() صامتة في WebView الهاتف — الزرار للكمبيوتر بس،
            وعلى الهاتف زرار PDF اللي جنبه بيشارك ملفًا حقيقيًا */}
        {!isCapacitorNative() && (
          <button onClick={() => window.print()} disabled={invertedPeriod}
            className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-sm">طباعة المتصفح</button>
        )}
        <button
          disabled={exporting || invertedPeriod}
          data-testid="rep-statement-export"
          onClick={async () => {
            if (!statement || invertedPeriod || !tryBeginInFlight('rep-statement-export')) return;
            setExporting(true);
            try {
            await exportArabicTablePdf({
              // U-38: عنوان قصير، والفترة/الهاتف سطر واحد تحته
              title: shortReportTitle('كشف حساب مندوب', rep.name),
              companyName: data.settings?.name,
              companyPhone: data.settings?.phone,
              companyLogo: data.settings?.logo,
              subtitle: periodSubtitle(fromDate, toDate, formatDate, 'هاتف المندوب', rep.phone),
              headers: ['التاريخ', 'النوع', 'المرجع', 'دائن للمندوب', 'مدين على المندوب', 'الرصيد', 'ملاحظات'],
              rows: [
                ...((statement.opening !== 0 || !statement.openingKnown) ? [[
                  fromDate ? formatDate(fromDate) : '—', 'رصيد مُرحَّل', '—',
                  '', '', statement.openingKnown ? Number(statement.opening).toFixed(2) : 'مش محسوب', 'حركة ما قبل بداية الفترة'
                ] as (string | number)[]] : []),
                ...statement.rows.map(r => [
                formatDate(r.date), r.type, r.ref,
                r.debit
                  ? r.debit.toFixed(2) + ((r.unknownQty || 0) > 0 ? ` + غير معروف (${r.unknownQty} وحدة)` : '')
                  : ((r.unknownQty || 0) > 0 ? `غير معروف (${r.unknownQty} وحدة)` : ''),
                r.credit
                  ? r.credit.toFixed(2) + ((r.unknownQty || 0) > 0 ? ` + غير معروف (${r.unknownQty} وحدة)` : '')
                  : ((r.unknownQty || 0) > 0 ? `غير معروف (${r.unknownQty} وحدة)` : ''),
                !(r as any).balanceKnownAfter ? 'مش محسوب' : Number(r.balance).toFixed(2),
                r.notes || ''
              ]),
              // M-014: صف إجماليات الفترة على المطبوع (المُرحَّل منفصل فوق)
              ['—', 'إجمالي الفترة', '—',
                statement.totalDebit.toFixed(2), statement.totalCredit.toFixed(2),
                statement.balanceKnown ? Number(statement.balance).toFixed(2) : 'مش محسوب', '']],
              // R21: الورقة اللي بتوصل للمندوب لازم تقول إن الرصيد ناقص، مش تطبع أرقام واثقة
              footerNote: statement.balanceKnown
                ? undefined
                : `الرصيد مش محسوب — قيمة غير معروفة ${statement.periodLabel}. المعروف دائن للمندوب ${formatCurrency(statement.totalDebit)} ومدين على المندوب ${formatCurrency(statement.totalCredit)}`,
              fileName: `كشف-حساب-مندوب-${rep.name}-${localDateString()}.pdf`,
              ltrColumns: [3, 4, 5]
            });
            } finally { setExporting(false); endInFlight('rep-statement-export'); }
          }}
          className="mr-auto px-4 py-2 rounded-xl bg-slate-800 text-white text-sm hover:bg-slate-700 disabled:opacity-50"
        >
          {exporting ? 'جاري التصدير' : 'تصدير PDF'}
        </button>
      </div>

      {invertedPeriod && (
        <p data-testid="rep-statement-inverted" className="text-sm text-amber-700 dark:text-amber-300">تاريخ «من» بعد تاريخ «إلى» — صحّح الفترة.</p>
      )}
      {statement && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-surface rounded-2xl p-5 shadow-soft border border-slate-100 dark:border-slate-700">
              <p className="text-sm text-slate-500">بضاعة استلمها المحل {statement.periodLabel} (تزيد اللي للمندوب)</p>
              {statement.periodUnknownReceiptQty <= 0 ? (
                <p className="text-xl font-bold text-orange-600 mt-1">{formatCurrency(statement.totalDebit)}</p>
              ) : (
                <div className="mt-1">
                  <p className="text-xl font-bold text-amber-600">
                    {formatCurrency(statement.totalDebit)} <span className="text-sm font-normal">(المعروف)</span>
                  </p>
                  <p className="text-xs font-medium text-amber-600 mt-0.5">
                    ناقص بضاعة بتكلفة غير معروفة في الفترة: {statement.periodUnknownReceiptQty} وحدة
                    {statement.unknownReceipts && statement.unknownReceipts.length > 0
                      ? ` — ${statement.unknownReceipts.join(' · ')}`
                      : ''}
                  </p>
                </div>
              )}
            </div>
            <div className="bg-surface rounded-2xl p-5 shadow-soft border border-slate-100 dark:border-slate-700">
              <p className="text-sm text-slate-500">مرتجعات ومدفوعات {statement.periodLabel} (تقلّل اللي للمندوب)</p>
              <p className="text-xl font-bold text-green-600 mt-1">
                {formatCurrency(statement.totalCredit)}
                {statement.periodUnknownReturnQty > 0 && <span className="text-sm font-normal"> (المعروف)</span>}
              </p>
              {statement.periodUnknownReturnQty > 0 && (
                <p data-testid="statement-return-unknown-cost" className="text-xs text-amber-700 mt-1">
                  فيه مرتجع مندوب بقيمة غير معروفة في الفترة: {statement.periodUnknownReturnQty} وحدة — مش محسوبة في الإجمالي ده
                </p>
              )}
            </div>
            <div className="bg-surface rounded-2xl p-5 shadow-soft border border-slate-100 dark:border-slate-700">
              <p className="text-sm text-slate-500">
                الرصيد المتبقي{(statement as any).balanceAsOf ? ` لحد ${(statement as any).balanceAsOf}` : ''}
              </p>
              <p data-testid="statement-balance" className={`text-xl font-bold mt-1 ${!statement.balanceKnown ? 'text-slate-500' : statement.balance > 0 ? 'text-orange-600' : statement.balance < 0 ? 'text-blue-600' : 'text-slate-500'}`}>
                {statementBalanceText(statement)}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {!statement.balanceKnown
                  ? 'الرصيد غير محسوب — قيمة غير معروفة'
                  : statement.balance > 0
                    ? 'المستحق للمندوب على المحل'
                    : statement.balance < 0
                      ? 'المستحق للمحل على المندوب (دفع أكتر مما استلم)'
                      : 'مسدَّد بالكامل'}
              </p>
              {(statement as any).balanceAsOf ? (
                <p data-testid="statement-all-time" className="text-xs text-slate-400 mt-1">
                  {(statement as any).balanceAllTimeKnown === false
                    ? 'الرصيد الكلي: — (قيمة غير معروفة)'
                    : `الرصيد الكلي لحد النهاردة: ${Number((statement as any).balanceAllTime || 0).toFixed(2)}`}
                </p>
              ) : null}
            </div>
          </div>

          <div className="bg-surface rounded-2xl shadow-soft border border-slate-100 dark:border-slate-700 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800">
                <tr>
                  <th className="text-right p-3 font-medium">التاريخ</th>
                  <th className="text-right p-3 font-medium">النوع</th>
                  <th className="text-right p-3 font-medium">المرجع</th>
                  <th className="text-right p-3 font-medium">دائن للمندوب</th>
                  <th className="text-right p-3 font-medium">مدين على المندوب</th>
                  <th className="text-right p-3 font-medium">الرصيد</th>
                  <th className="text-right p-3 font-medium">ملاحظات</th>
                </tr>
              </thead>
              <tbody>
                {(statement.opening !== 0 || !statement.openingKnown) && (
                  <tr data-testid="rep-opening" className="border-t border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60">
                    <td className="p-3">{fromDate ? formatDate(fromDate) : '—'}</td>
                    <td className="p-3"><span className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200">رصيد مُرحَّل</span></td>
                    <td className="p-3 font-mono text-xs">—</td>
                    <td className="p-3">—</td>
                    <td className="p-3">—</td>
                    <td className="p-3 font-bold">{statement.openingKnown
                      ? (statement.opening < -0.005
                        ? formatBalance(statement.opening, { debit: 'مستحق للمندوب', credit: 'المندوب مدين للمحل', zero: 'مسدد' })
                        : formatCurrency(statement.opening))
                      : 'مش محسوب'}</td>
                    <td className="p-3 text-xs text-slate-500">حركة ما قبل بداية الفترة</td>
                  </tr>
                )}
                {statement.rows.length === 0 ? (
                  <tr><td colSpan={7} className="p-8 text-center text-slate-400">لا توجد حركات في هذه الفترة</td></tr>
                ) : statement.rows.map((r, i) => (
                  <tr key={i} className="border-t border-slate-100 dark:border-slate-700">
                    <td className="p-3">{formatDate(r.date)}</td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                        (r.type === 'استلام بضاعة' || r.type === 'بضاعة أول المدة') ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300' :
                        r.type === 'مرتجع بضاعة' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' :
                        r.type === 'دفعة زيادة' ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' :
                        'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'
                      }`}>{r.type}</span>
                    </td>
                    <td className="p-3 font-mono text-xs">{r.ref}</td>
                    <td className="p-3 text-orange-600 font-medium">
                      {r.debit ? formatCurrency(r.debit) : (r.unknownQty || 0) > 0 ? '' : '—'}
                      {(r.unknownQty || 0) > 0 && (
                        <span className="block text-xs text-amber-600">+ غير معروف ({r.unknownQty} وحدة)</span>
                      )}
                    </td>
                    <td className="p-3 text-green-600 font-medium">
                      {r.credit ? formatCurrency(r.credit) : (r.infoAmount
                        ? <span className="text-slate-500">{formatCurrency(r.infoAmount)} <span className="text-[11px]">(بيان)</span></span>
                        : '—')}
                    </td>
                    <td className={`p-3 font-bold ${!(r as any).balanceKnownAfter ? 'text-slate-500' : r.balance > 0 ? 'text-orange-600' : r.balance < 0 ? 'text-blue-600' : ''}`}>
                      {(r as any).balanceKnownAfter
                        ? (r.balance < -0.005
                          ? formatBalance(r.balance, { debit: 'مستحق للمندوب', credit: 'المندوب مدين للمحل', zero: 'مسدد' })
                          : formatCurrency(r.balance))
                        : 'مش محسوب'}
                    </td>
                    <td className="p-3 text-xs text-slate-500 max-w-[200px] truncate">{r.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
              {statement.rows.length > 0 && (
                <tfoot className="bg-slate-50 dark:bg-slate-800 font-bold">
                  <tr>
                    <td className="p-3" colSpan={3}>الإجمالي</td>
                    <td className="p-3 text-orange-600">{formatCurrency(statement.totalDebit)}</td>
                    <td className="p-3 text-green-600">{formatCurrency(statement.totalCredit)}</td>
                    <td className="p-3">{statementBalanceText(statement)}</td>
                    <td></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          <p className="text-xs text-slate-400 text-center">
            الرصيد = أول مدة تحت المندوب + المستلم − المرتجعات − المدفوعات · «دفعة زيادة» بيان فقط
          </p>
        </>
      )}
    </div>
  );
}
