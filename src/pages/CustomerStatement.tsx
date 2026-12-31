import React, { useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowRight, FileDown } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { formatCurrency, formatDate, formatBalance } from '../lib/utils';
import { printRtlReport } from '../lib/pdf';
import { isCapacitorNative } from '../db/capacitorDb';
import { buildCustomerStatement, customerAmbiguousWarnings, customerPeriodStatement } from '../lib/statement';
import { periodInverted, balanceAsOfLabel, shortReportTitle, periodSubtitle } from '../lib/reportPeriod';
import { tryBeginInFlight, endInFlight } from '../lib/duplicateWrite';

type Mode = 'summary' | 'detailed';

export default function CustomerStatement() {
  const { id } = useParams();
  const { data } = useApp();
  const [mode, setMode] = useState<Mode>('summary');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [exporting, setExporting] = useState(false);
  const customer = data.customers.find(c => c.id === id);

  // نفس الدالة اللي المساعد بيحسب بيها الرصيد — مصدر واحد (E24)
  const statement = useMemo(() => buildCustomerStatement(customer, data, mode), [customer, data, mode]);
  // AGP-083: فلتر الفترة — نفس دلالات كشف المندوب (مُرحَّل + حركة الفترة)
  const period = useMemo(
    () => customerPeriodStatement(statement, { fromDate, toDate }),
    [statement, fromDate, toDate]
  );
  const hasPeriod = !!(fromDate || toDate);
  const invertedPeriod = periodInverted(fromDate, toDate);
  // M-015: الفترة وهاتف العميل على المطبوع نفسه
  // U-38: الفترة/الهاتف سطر واحد تحت عنوان قصير، بلا تكرار
  const printSubtitle = periodSubtitle(fromDate, toDate, formatDate, 'هاتف العميل', customer?.phone);
  const balanceLabel = (n: number) => formatBalance(n, { debit: 'مدين', credit: 'دائن', zero: 'مسدد' });

  if (!customer) {
    return (
      <div className="p-6">
        <p>العميل غير موجود</p>
        <Link to="/customers" className="text-secondary">عودة</Link>
      </div>
    );
  }

  const exportPdf = () => {
    // U-35: فترة مقلوبة ما تتصدّرش
    if (invertedPeriod || !tryBeginInFlight('customer-statement-export')) return;
    setExporting(true);
    setTimeout(() => { setExporting(false); endInFlight('customer-statement-export'); }, 1500);
    if (mode === 'summary') {
      printRtlReport({
        title: shortReportTitle('كشف حساب', customer.name),
        subtitle: printSubtitle,
        companyName: data.settings?.name,
        companyPhone: data.settings?.phone,
        companyLogo: data.settings?.logo,
        headers: ['التاريخ', 'البيان', 'مدين', 'دائن', 'الرصيد'],
        rows: [
          ...(hasPeriod && period.opening !== 0 ? [['—', 'مُرحَّل من قبل الفترة', '', '', balanceLabel(period.opening)]] : []),
          ...period.rows.map(r => [
          r.date ? formatDate(r.date) : '—',
          r.desc,
          r.debit ? formatCurrency(r.debit) : '',
          r.credit ? formatCurrency(r.credit) : '',
          balanceLabel(r.balance)
          ]),
          // M-014: إجماليات الفترة + الختامي (المُرحَّل منفصل فوق)
          ['—', 'إجمالي الفترة', formatCurrency(period.totalDebit), formatCurrency(period.totalCredit), balanceLabel(period.balance)]
        ]
      });
    } else {
      printRtlReport({
        title: shortReportTitle('كشف حساب تفصيلي', customer.name),
        subtitle: printSubtitle,
        companyName: data.settings?.name,
        companyPhone: data.settings?.phone,
        companyLogo: data.settings?.logo,
        headers: ['التاريخ', 'البيان', 'التفاصيل / الأصناف', 'مدين', 'دائن', 'الرصيد'],
        rows: [
          ...(hasPeriod && period.opening !== 0 ? [['—', 'مُرحَّل من قبل الفترة', '', '', '', balanceLabel(period.opening)]] : []),
          ...period.rows.map(r => [
          r.date ? formatDate(r.date) : '—',
          r.desc,
          r.detail || '—',
          r.debit ? formatCurrency(r.debit) : '',
          r.credit ? formatCurrency(r.credit) : '',
          balanceLabel(r.balance)
          ]),
          ['—', 'إجمالي الفترة', '', formatCurrency(period.totalDebit), formatCurrency(period.totalCredit), balanceLabel(period.balance)]
        ]
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Link to="/customers" className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
            <ArrowRight className="w-5 h-5" />
          </Link>
          <div>
            <h2 className="text-2xl font-bold">كشف حساب: {customer.name}</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">{customer.phone}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <label className="text-xs text-slate-500 dark:text-slate-400">من</label>
          <input
            type="date" dir="ltr"
            value={fromDate}
            onChange={e => setFromDate(e.target.value)}
            data-testid="statement-from-date"
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none"
          />
          <label className="text-xs text-slate-500 dark:text-slate-400">إلى</label>
          <input
            type="date" dir="ltr"
            value={toDate}
            onChange={e => setToDate(e.target.value)}
            data-testid="statement-to-date"
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none"
          />
          {hasPeriod && (
            <button
              onClick={() => { setFromDate(''); setToDate(''); }}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 text-sm"
            >
              كل الفترة
            </button>
          )}
          <select
            value={mode}
            onChange={e => setMode(e.target.value as Mode)}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none"
          >
            <option value="summary">إجمالي</option>
            <option value="detailed">تفصيلي</option>
          </select>
          <button onClick={exportPdf} disabled={exporting || invertedPeriod} data-testid="statement-export" className="flex items-center gap-2 bg-secondary text-white px-4 py-2 rounded-xl text-sm disabled:opacity-50">
            <FileDown className="w-4 h-4" /> {exporting ? 'جاري التصدير' : (isCapacitorNative() ? 'تصدير PDF' : 'طباعة / PDF')}
          </button>
        </div>
      </div>

      {invertedPeriod && (
        <p className="text-sm text-amber-700 dark:text-amber-300">تاريخ «من» بعد تاريخ «إلى» — صحّح الفترة.</p>
      )}
      {customerAmbiguousWarnings(customer, data) > 0 && (
        <div data-testid="ambiguous-orphan-statement-badge" className="rounded-2xl p-4 border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 text-sm text-amber-800 dark:text-amber-300">
          <p className="font-bold">فيه فاتورة باسمك معرّفها مش موجود ومش قادر أحدد أنها لمين</p>
          <p>
            فيه {customerAmbiguousWarnings(customer, data)} سجل باسم «{customer.name}» ومعرّف عميله مش موجود،
            وفيه أكتر من عميل بنفس الاسم — فالسجل ده مش محسوب في الكشف ده ولا في كشف العميل التاني لحد ما يتحدد لمين.
          </p>
        </div>
      )}

      <div className="bg-surface rounded-2xl p-4 border border-slate-100 dark:border-slate-700 flex justify-between items-center">
        <span className="text-slate-500 dark:text-slate-400">{balanceAsOfLabel(toDate, formatDate)}</span>
        <span className={`text-xl font-bold ${period.balance > 0 ? 'text-orange-500' : 'text-secondary'}`}>
          {balanceLabel(period.balance)}
        </span>
      </div>

      <div className="bg-surface rounded-2xl shadow-soft border border-slate-100 dark:border-slate-700 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800">
            <tr>
              <th className="text-right p-3">التاريخ</th>
              <th className="text-right p-3">البيان</th>
              {mode === 'detailed' && <th className="text-right p-3">التفاصيل</th>}
              <th className="text-right p-3">مدين</th>
              <th className="text-right p-3">دائن</th>
              <th className="text-right p-3">الرصيد</th>
            </tr>
          </thead>
          <tbody>
            {hasPeriod && period.opening !== 0 && (
              <tr data-testid="statement-opening-row" className="border-t border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                <td className="p-3 whitespace-nowrap">—</td>
                <td className="p-3 font-medium">مُرحَّل من قبل الفترة</td>
                {mode === 'detailed' && <td className="p-3 text-xs text-slate-400">—</td>}
                <td className="p-3"></td>
                <td className="p-3"></td>
                <td className="p-3 font-bold">{balanceLabel(period.opening)}</td>
              </tr>
            )}
            {period.rows.length === 0 ? (
              <tr><td colSpan={mode === 'detailed' ? 6 : 5} className="p-8 text-center text-slate-400">لا توجد حركات</td></tr>
            ) : period.rows.map((r, i) => (
              <tr key={i} className="border-t border-slate-100 dark:border-slate-700">
                <td className="p-3 whitespace-nowrap">{r.date ? formatDate(r.date) : '—'}</td>
                <td className="p-3 font-medium">
                  {r.desc}
                  {Number((r as any).overpaidGap) > 0.005 && (
                    <span data-testid="statement-overpaid-badge" className="ms-2 inline-block rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                      دفعة زيادة {formatCurrency(Number((r as any).overpaidGap))} — رصيد دائن للعميل
                    </span>
                  )}
                  {r.orphanId && (
                    <span data-testid="orphan-id-badge" className="ms-2 inline-block rounded bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:bg-red-900/40 dark:text-red-300">
                      معرّف غير موجود — اتطابق بالاسم
                    </span>
                  )}
                </td>
                {mode === 'detailed' && <td className="p-3 text-xs text-slate-500 dark:text-slate-400 max-w-xs">{r.detail || '—'}</td>}
                <td className="p-3 text-orange-600 dark:text-orange-400">{r.debit ? formatCurrency(r.debit) : ''}</td>
                <td className="p-3 text-green-600 dark:text-green-400">{r.credit ? formatCurrency(r.credit) : ''}</td>
                <td className="p-3 font-bold">{balanceLabel(r.balance)}</td>
              </tr>
            ))}
          </tbody>
          {period.rows.length > 0 && (
            <tfoot className="bg-slate-50 dark:bg-slate-800 font-bold">
              <tr className="border-t-2 border-slate-300 dark:border-slate-600">
                <td className="p-3" colSpan={mode === 'detailed' ? 3 : 2}>إجمالي الفترة{hasPeriod && period.opening !== 0 ? ' (المُرحَّل منفصل فوق)' : ''}</td>
                <td className="p-3 text-orange-600 dark:text-orange-400">{formatCurrency(period.totalDebit)}</td>
                <td className="p-3 text-green-600 dark:text-green-400">{formatCurrency(period.totalCredit)}</td>
                <td className="p-3">{balanceLabel(period.balance)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
