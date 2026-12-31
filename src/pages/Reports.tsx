import React from 'react';
import { activeReturns } from '../lib/returns';
import { useMemo, useState } from 'react';
import { useApp } from '../store/AppContext';
import { computeProfit, profitValueLabel } from '../lib/profit';
import { totalExpenses, applyExpensesToProfit } from '../lib/expenses';
import { movementsForExport } from '../lib/movements';
import { formatCurrency, formatDate, localDateString } from '../lib/utils';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { exportToJSONAsyncParts } from '../db/storage';
import { stockReportRows } from '../lib/stockValue';
import { saveFileOnDevice, saveFilePartsOnDevice } from '../lib/saveFile';
import { appAlert } from '../lib/dialogs';
import { profitGateLocked, useProfitGateLocked, PROFIT_LOCKED_LABEL } from '../lib/profitGate';
import { buildExcelWorkbook, type ExcelSheetOptions } from '../lib/excelExport';
import { tryBeginInFlight, endInFlight } from '../lib/duplicateWrite';

// E40: نسخة SheetJS الرسمية (0.20.3) مضمَّنة في src/vendor — نسخة npm 0.18.5
// وقفت عند ثغرات معروفة ومفيش لها إصلاح على npm.
async function exportExcel(rows: (string | number)[][], sheetName: string, fileName: string, opts?: ExcelSheetOptions) {
  // PH-24/S2: نفس مسار الحفظ الموحّد — على الهاتف Filesystem + Share
  // E974: إلغاء المشاركة مش فشل، وفشل إنشاء الملف تنبيه — الزر مايصمتش.
  // M-078: تنسيق أرقام وعروض وRTL من buildExcelWorkbook
  try {
    const XLSX = await import('../vendor/xlsx.mjs');
    const wb = buildExcelWorkbook(XLSX, rows, sheetName, opts);
    const b64 = (XLSX as any).write(wb, { type: 'base64', bookType: 'xlsx' });
    const res = await saveFileOnDevice(fileName, String(b64), { base64: true });
    if (!res.success && !res.canceled) appAlert('تعذّر تصدير Excel: ' + (res.message || 'خطأ غير معروف'));
  } catch (e: any) {
    appAlert('تعذّر تصدير Excel: ' + (e?.message || 'تعذّر تحميل مكتبة Excel'));
  }
}

async function exportPdf(
  title: string,
  headers: string[],
  rows: (string | number)[][],
  fileName: string,
  companyName?: string,
  companyPhone?: string,
  companyLogo?: string
) {
  try {
    const { exportArabicTablePdf } = await import('../lib/pdf');
    await exportArabicTablePdf({
      title,
      headers,
      rows,
      fileName,
      companyName,
      companyPhone,
      companyLogo
    });
  } catch (e: any) {
    appAlert('تعذّر تصدير التقرير: ' + (e?.message || 'خطأ غير معروف'));
  }
}

export default function Reports() {
  const { data } = useApp();
  const companyName = data.settings?.name;
  const companyPhone = data.settings?.phone;
  const companyLogo = data.settings?.logo;
  // M-082: قفل كل زر تصدير لحد انتهاء البناء والمشاركة/الإلغاء
  const [exporting, setExporting] = useState<string | null>(null);
  const runExport = (key: string, fn: () => Promise<void> | void) => async () => {
    // E1033: علم الحالة وحده بيقرأ قديمًا في الضغطة المُنتظرة
    if (!tryBeginInFlight('reports-export')) return;
    setExporting(key);
    try { await fn(); } finally { setExporting(null); endInFlight('reports-export'); }
  };

  // useMemo مهم هنا فعلياً: totalCost تحديداً تحتوي reduce متداخلاً داخل
  // reduce آخر (فواتير × بنود كل فاتورة) — عملية مكلفة تكبر مع تراكم سنوات
  // من البيانات، ولا داعي لإعادة حسابها إلا عند تغيّر البيانات فعلياً
  const { totalSales, totalCollections, totalReturns, netProfit, unknownCostItems, expensesTotal, profitLabel } = useMemo(() => {
    const totalSales = data.invoices.reduce((s, i) => s + i.total, 0);
    const totalCollections = data.collections.reduce((s, c) => s + c.amount, 0);
    const totalReturns = activeReturns(data.returns).reduce((s, r) => s + r.total, 0);
    const expensesTotal = totalExpenses(data.expenses);
    const profit = applyExpensesToProfit(
      computeProfit(data.invoices, activeReturns(data.returns), data.products), expensesTotal);
    return {
      totalSales,
      totalCollections,
      totalReturns,
      netProfit: profit.netProfit,
      unknownCostItems: profit.unknownItems,
      // R31: نفس دالة العرض بتاعة صفحة الأرباح — شاشة تانية، نفس الكلام
      expensesTotal,
      profitLabel: profitValueLabel(profit, formatCurrency)
    };
  }, [data.invoices, data.collections, data.returns, data.products, data.expenses]);

  // M-002: نفس بوابة الأرباح على كارت الربح وتصدير التكلفة/النسخة الشاملة
  const profitLocked = useProfitGateLocked(data.settings);
  const guardProfitExport = (): boolean => {
    // E998: فحص طازج وقت الضغط — قيمة الرسم ممكن تكون من قبل انتهاء المهلة
    if (!profitGateLocked(data.settings)) return true;
    appAlert(`${PROFIT_LOCKED_LABEL} — افتح صفحة الأرباح بكلمة المرور الأول وبعدها صدّر.`);
    return false;
  };

  const handleExportJSON = async () => {
    if (!guardProfitExport()) return;
    // PH-24/S2: مسار واحد للهاتف والكمبيوتر. E974: إلغاء المشاركة مش فشل،
    // وفشل إنشاء النسخة نفسها بيطلع تنبيه بدل ما الزر يصمت.
    try {
      const res = await saveFilePartsOnDevice(`نسخة-احتياطية-${localDateString()}.json`, await exportToJSONAsyncParts());
      if (!res.success && !res.canceled) appAlert('تعذّر تصدير النسخة: ' + (res.message || 'خطأ غير معروف'));
    } catch (e: any) {
      appAlert('تعذّر تصدير النسخة: ' + (e?.message || 'خطأ غير معروف'));
    }
  };

  const salesRows = useMemo(() => data.invoices.map(inv => [
    inv.number, inv.customerName, inv.date, inv.subtotal, inv.discount, inv.total
  ]), [data.invoices]);

  // M-014: صف إجماليات تقرير المبيعات من نفس صفوفه
  const salesTotalsRow = ['الإجمالي', '', '',
    Math.round(data.invoices.reduce((s, i) => s + (Number(i.subtotal) || 0), 0) * 100) / 100,
    Math.round(data.invoices.reduce((s, i) => s + (Number(i.discount) || 0), 0) * 100) / 100,
    Math.round(data.invoices.reduce((s, i) => s + (Number(i.total) || 0), 0) * 100) / 100];
  const exportSalesExcel = () => exportExcel(
      [['رقم الفاتورة', 'العميل', 'التاريخ', 'المجموع', 'الخصم', 'الصافي'], ...salesRows, salesTotalsRow],
      'المبيعات',
      `تقرير-المبيعات-${localDateString()}.xlsx`,
      { moneyCols: [3, 4, 5] }
    );

  const exportSalesPdf = () => exportPdf(
      'تقرير المبيعات',
      ['رقم الفاتورة', 'العميل', 'التاريخ', 'المجموع', 'الخصم', 'الصافي'],
      [...salesRows, salesTotalsRow],
      `تقرير-المبيعات-${localDateString()}.pdf`,
      companyName,
      companyPhone,
      companyLogo
    );

  // E199: القيمة من طبقات التكلفة (نفس رقم الكارت)، مش الكمية × آخر سعر شراء
  const stockReport = useMemo(() => stockReportRows(data.products, data.inventoryLayers), [data.products, data.inventoryLayers]);
  const stockRows = useMemo(() => stockReport.map(r => [
    r.name, r.tradeName, r.stock, r.minStock, r.purchasePrice, r.salePrice,
    r.value,
    [(r.unknownQty > 0 || r.noLayerQty > 0) ? `${(Number(r.unknownQty) || 0) + (Number(r.noLayerQty) || 0)} وحدة بلا تكلفة` : '',
     r.futureQty > 0 ? `${r.futureQty} وحدة مستقبلية مش على الرف` : '',
     r.surplusQty > 0 ? `${r.surplusQty} وحدة طبقات فائضة` : ''].filter(Boolean).join(' · '),
    r.status
  ]), [stockReport]);
  const stockTotal = useMemo(
    () => Math.round(stockReport.reduce((t, r) => t + r.value, 0) * 100) / 100,
    [stockReport]
  );

  // U-34: أعمدة واحدة للمخزون Excel وPDF، وبوابة التكلفة على الاتنين
  const stockHeaders = ['الصنف', 'التجاري', 'المخزون', 'الحد الأدنى', 'شراء', 'بيع', 'قيمة المخزون (طبقات)', 'بلا تكلفة', 'الحالة'];
  const stockExportRows = [...stockRows, ['الإجمالي', '', '', '', '', '', stockTotal, '', '']];
  const exportStockExcel = () => {
    if (!guardProfitExport()) return;
    return exportExcel(
      [stockHeaders, ...stockExportRows],
      'المخزون',
      `تقرير-المخزون-${localDateString()}.xlsx`,
      { qtyCols: [2, 3], moneyCols: [4, 5, 6] }
    );
  };
  const exportStockPdf = () => {
    if (!guardProfitExport()) return;
    return exportPdf(
      'تقرير المخزون', stockHeaders, stockExportRows,
      `تقرير-المخزون-${localDateString()}.pdf`,
      companyName, companyPhone, companyLogo
    );
  };

  const movementExport = useMemo(() => movementsForExport(data.stockMovements), [data.stockMovements]);
  const movementsRows = movementExport.rows;

  const exportMovementsExcel = () => exportExcel(
      [['التاريخ', 'الصنف', 'النوع', 'الكمية', 'الرصيد بعد الحركة', 'المرجع', 'ملاحظات'], ...movementsRows],
      'حركة المخزون',
      `حركة-المخزون-${localDateString()}.xlsx`,
      { qtyCols: [3, 4] }
    );

  const exportMovementsPdf = () => exportPdf(
      'حركة المخزون',
      // AGP-085: العناوين كانت ٦ والقيم ٧ (عمود «الرصيد بعد الحركة» مضاف
      // للصفوف بس) فكل عمود كان بيتزح.
      ['التاريخ', 'الصنف', 'النوع', 'الكمية', 'الرصيد بعد الحركة', 'المرجع', 'ملاحظات'],
      movementsRows,
      `حركة-المخزون-${localDateString()}.pdf`,
      companyName,
      companyPhone,
      companyLogo
    );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-2xl font-bold">التقارير</h2>
          <p className="text-sm text-slate-500">ملخصات وتصدير</p>
        </div>
        <button onClick={runExport('backup', handleExportJSON)} disabled={!!exporting} className="flex items-center gap-2 bg-slate-800 text-white px-4 py-2.5 rounded-xl text-sm hover:bg-slate-700 disabled:opacity-50">
          <Download className="w-4 h-4" /> {exporting === 'backup' ? 'جاري التصدير' : 'نسخة احتياطية'}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[
          { label: 'إجمالي المبيعات', value: formatCurrency(totalSales) },
          { label: 'إجمالي التحصيلات', value: formatCurrency(totalCollections) },
          { label: 'قيمة المرتجعات', value: formatCurrency(totalReturns) },
          { label: 'إجمالي المصروفات', value: formatCurrency(expensesTotal) },
          { label: 'صافي الربح', value: profitLocked ? PROFIT_LOCKED_LABEL : profitLabel }
        ].map((c, i) => (
          <div key={i} className="bg-surface rounded-2xl p-5 shadow-soft border border-slate-100 dark:border-slate-700">
            <p className="text-sm text-slate-500">{c.label}</p>
            <p className="text-xl font-bold mt-1">{c.value}</p>
          </div>
        ))}
      </div>


      <ExpensesPeriodReport data={data} exportExcel={exportExcel} exportPdf={exportPdf}
        exporting={exporting} runExport={runExport}
        companyName={companyName} companyPhone={companyPhone} companyLogo={companyLogo} />

      {!profitLocked && unknownCostItems > 0 && (
        <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 text-sm text-amber-800 dark:text-amber-200">
          يوجد {unknownCostItems} بند بيع بدون تكلفة مسجَّلة، لذلك صافي الربح غير معروف.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-surface rounded-2xl p-5 shadow-soft border border-slate-100 dark:border-slate-700 space-y-3">
          <h3 className="font-bold flex items-center gap-2"><FileText className="w-5 h-5 text-secondary" /> تقرير المبيعات</h3>
          <p className="text-xs text-slate-500">{data.invoices.length} فاتورة</p>
          <div className="flex gap-2">
            <button onClick={runExport('sales-xlsx', exportSalesExcel)} disabled={!!exporting} className="flex-1 flex items-center justify-center gap-1 bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 py-2 rounded-xl text-sm disabled:opacity-50">
              <FileSpreadsheet className="w-4 h-4" /> {exporting === 'sales-xlsx' ? 'جاري التصدير' : 'Excel'}
            </button>
            <button onClick={runExport('sales-pdf', exportSalesPdf)} disabled={!!exporting} className="flex-1 flex items-center justify-center gap-1 bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300 py-2 rounded-xl text-sm disabled:opacity-50">
              {exporting === 'sales-pdf' ? 'جاري التصدير' : 'PDF'}
            </button>
          </div>
        </div>

        <div className="bg-surface rounded-2xl p-5 shadow-soft border border-slate-100 dark:border-slate-700 space-y-3">
          <h3 className="font-bold flex items-center gap-2"><FileSpreadsheet className="w-5 h-5 text-secondary" /> تقرير المخزون</h3>
          <p className="text-xs text-slate-500">{data.products.length} صنف</p>
          <div className="flex gap-2">
            <button onClick={runExport('stock-xlsx', exportStockExcel)} disabled={!!exporting} className="flex-1 flex items-center justify-center gap-1 bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 py-2 rounded-xl text-sm disabled:opacity-50">
              <FileSpreadsheet className="w-4 h-4" /> {exporting === 'stock-xlsx' ? 'جاري التصدير' : 'Excel'}
            </button>
            <button onClick={runExport('stock-pdf', exportStockPdf)} disabled={!!exporting} data-testid="stock-pdf-export" className="flex-1 flex items-center justify-center gap-1 bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300 py-2 rounded-xl text-sm disabled:opacity-50">
              {exporting === 'stock-pdf' ? 'جاري التصدير' : 'PDF'}
            </button>
          </div>
        </div>

        <div className="bg-surface rounded-2xl p-5 shadow-soft border border-slate-100 dark:border-slate-700 space-y-3">
          <h3 className="font-bold flex items-center gap-2"><FileText className="w-5 h-5 text-secondary" /> حركة المخزون</h3>
          <p className="text-xs text-slate-500">{movementExport.summary}</p>
          <div className="flex gap-2">
            <button onClick={runExport('mov-xlsx', exportMovementsExcel)} disabled={!!exporting} className="flex-1 flex items-center justify-center gap-1 bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 py-2 rounded-xl text-sm disabled:opacity-50">
              {exporting === 'mov-xlsx' ? 'جاري التصدير' : 'Excel'}
            </button>
            <button onClick={runExport('mov-pdf', exportMovementsPdf)} disabled={!!exporting} className="flex-1 flex items-center justify-center gap-1 bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300 py-2 rounded-xl text-sm disabled:opacity-50">
              {exporting === 'mov-pdf' ? 'جاري التصدير' : 'PDF'}
            </button>
          </div>
        </div>
      </div>

      <div className="bg-surface rounded-2xl p-6 shadow-soft border border-slate-100 dark:border-slate-700">
        <h3 className="font-bold mb-4">آخر الفواتير</h3>
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800">
            <tr>
              <th className="text-right p-3">الرقم</th>
              <th className="text-right p-3">العميل</th>
              <th className="text-right p-3">التاريخ</th>
              <th className="text-right p-3">المبلغ</th>
            </tr>
          </thead>
          <tbody>
            {data.invoices.slice(-10).reverse().map(inv => (
              <tr key={inv.id} className="border-t border-slate-100 dark:border-slate-700">
                <td className="p-3">{inv.number}</td>
                <td className="p-3">{inv.customerName}</td>
                <td className="p-3">{formatDate(inv.date)}</td>
                <td className="p-3 font-medium">{formatCurrency(inv.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {data.invoices.length === 0 && <p className="text-center text-slate-400 py-6">لا توجد بيانات</p>}
      </div>
    </div>
  );
}


function ExpensesPeriodReport({ data, exportExcel, exportPdf, exporting, runExport, companyName, companyPhone, companyLogo }: any) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // M-080: فلتر مقلوب رسالته صريحة، مش صفر صامت
  const inverted = !!(from && to && from > to);
  const rows = inverted ? [] : (data.expenses || [])
    .filter((e: any) => (!from || e.date >= from) && (!to || e.date <= to))
    .sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)));
  const total = totalExpenses(rows);
  const tableRows = rows.map((e: any) => [e.date, e.category, e.amount, e.note || '']);
  const inputCls = 'px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none';
  return (
    <div className="bg-surface rounded-2xl p-5 shadow-soft border border-slate-100 dark:border-slate-700 space-y-3">
      <h3 className="font-bold">المصروفات</h3>
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1">
          <span className="text-xs font-bold block">من</span>
          <input data-testid="expenses-report-from" type="date" dir="ltr" value={from}
            onChange={e => setFrom(e.target.value)} className={inputCls} />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-bold block">إلى</span>
          <input data-testid="expenses-report-to" type="date" dir="ltr" value={to}
            onChange={e => setTo(e.target.value)} className={inputCls} />
        </label>
        <p className="text-sm font-extrabold pb-2">الإجمالي: {formatCurrency(total)}</p>
        <button type="button" disabled={!!exporting || inverted}
          onClick={runExport('exp-xlsx', () => exportExcel(
            [['التاريخ', 'التصنيف', 'المبلغ', 'ملاحظة'], ...tableRows, ['', 'الإجمالي', total, '']],
            'المصروفات', `تقرير-المصروفات-${localDateString()}.xlsx`, { moneyCols: [2] }))}
          className="flex items-center gap-1 bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 px-4 py-2 rounded-xl text-sm disabled:opacity-50">
          <FileSpreadsheet className="w-4 h-4" /> {exporting === 'exp-xlsx' ? 'جاري التصدير' : 'Excel'}
        </button>
        <button type="button" disabled={!!exporting || inverted}
          onClick={runExport('exp-pdf', () => exportPdf(
            'تقرير المصروفات', ['التاريخ', 'التصنيف', 'المبلغ', 'ملاحظة'],
            [...tableRows, ['', 'الإجمالي', total, '']],
            `تقرير-المصروفات-${localDateString()}.pdf`, companyName, companyPhone, companyLogo))}
          className="flex items-center gap-1 bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300 px-4 py-2 rounded-xl text-sm disabled:opacity-50">
          {exporting === 'exp-pdf' ? 'جاري التصدير' : 'PDF'}
        </button>
      </div>
      {inverted ? (
        <p data-testid="expenses-report-inverted" className="text-sm text-amber-700 dark:text-amber-300">تاريخ «من» بعد تاريخ «إلى» — صحّح الفترة.</p>
      ) : rows.length === 0 ? (
        <p className="text-center text-slate-400 py-4 text-sm">لا توجد مصروفات في الفترة دي</p>
      ) : (
        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-sm" data-testid="expenses-report-table">
            <thead className="bg-slate-50 dark:bg-slate-800">
              <tr>
                <th className="text-right p-3">التاريخ</th>
                <th className="text-right p-3">التصنيف</th>
                <th className="text-right p-3">المبلغ</th>
                <th className="text-right p-3">ملاحظة</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e: any) => (
                <tr key={e.id} className="border-t border-slate-100 dark:border-slate-700">
                  <td className="p-3">{formatDate(e.date)}</td>
                  <td className="p-3">{e.category}</td>
                  <td className="p-3 font-medium">{formatCurrency(e.amount)}</td>
                  <td className="p-3">{e.note || '—'}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-slate-200 dark:border-slate-600 font-bold">
                <td className="p-3" colSpan={2}>الإجمالي</td>
                <td className="p-3">{formatCurrency(total)}</td>
                <td className="p-3"></td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
