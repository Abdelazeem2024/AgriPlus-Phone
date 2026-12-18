import { useState, useEffect } from 'react';
import { matchesSearch } from '../lib/searchNormalize';
import { Plus, Search, Trash2, FileText, Pencil } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { formatCurrency, formatDate } from '../lib/utils';
import { Link } from 'react-router-dom';
import { appAlert, appConfirm } from '../lib/dialogs';
import { isAmbiguousOrphan } from '../lib/statement';
import { invoiceRemaining, invoiceOverpaid } from '../lib/invoicePayments';

export default function Invoices() {
  const { data, deleteInvoice } = useApp();
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(50);

  const filtered = data.invoices.filter(i =>
    matchesSearch(search, i.number, i.customerName)
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  useEffect(() => { setVisibleCount(50); }, [search]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">فواتير البيع</h2>
          <p className="text-sm text-slate-500">{data.invoices.length} فاتورة</p>
        </div>
        <Link to="/invoices/new" className="flex items-center gap-2 bg-secondary text-white px-4 py-2.5 rounded-xl font-medium hover:bg-emerald-600">
          <Plus className="w-4 h-4" /> فاتورة جديدة
        </Link>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="بحث برقم الفاتورة أو العميل..."
          className="w-full pr-10 pl-4 py-2.5 rounded-xl bg-surface border border-slate-200 dark:border-slate-700 outline-none focus:ring-2 focus:ring-secondary text-sm" />
      </div>

      <div className="bg-surface rounded-2xl shadow-soft border border-slate-100 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800">
            <tr>
              <th className="text-right p-4 font-medium">رقم الفاتورة</th>
              <th className="text-right p-4 font-medium">العميل</th>
              <th className="text-right p-4 font-medium">التاريخ</th>
              <th className="text-right p-4 font-medium">الإجمالي</th>
              <th className="text-right p-4 font-medium">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={5} className="p-8 text-center text-slate-400">لا توجد فواتير</td></tr>
            ) : filtered.slice(0, visibleCount).map(inv => (
              <tr key={inv.id} className="border-t border-slate-100 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <td className="p-4 font-medium flex items-center gap-2"><FileText className="w-4 h-4 text-secondary" />{inv.number}</td>
                <td className="p-4">
                  {inv.customerName}
                  {isAmbiguousOrphan(inv, data) && (
                    <span data-testid="orphan-ambiguous-badge" className="ms-2 inline-block rounded bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:bg-red-900/40 dark:text-red-300">
                      معرّف عميل غير موجود — الاسم متطابق مع أكتر من عميل
                    </span>
                  )}
                </td>
                <td className="p-4">{formatDate(inv.date)}</td>
                <td className="p-4 font-bold text-secondary">
                  {formatCurrency(inv.total)}
                  <span className="block text-[11px] font-normal text-slate-500">متبقي {formatCurrency(invoiceRemaining(inv as any, data.collections, data.returns as any))}</span>
                  {(() => {
                    const gap = invoiceOverpaid(inv as any, data.collections, data.returns as any);
                    return gap > 0.005 ? (
                      <span className="block text-[11px] font-bold text-amber-600">دفعة زيادة {formatCurrency(gap)} — رصيد دائن للعميل</span>
                    ) : null;
                  })()}
                </td>
                <td className="p-4">
                  <div className="flex gap-2">
                    <Link to={`/invoices/${inv.id}/edit`} className="p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-slate-100" title="تعديل">
                      <Pencil className="w-4 h-4 text-slate-500" />
                    </Link>
                    <button onClick={() => deleteInvoice(inv.id)} className="p-2.5 ms-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-red-50" title="حذف">
                      <Trash2 className="w-4 h-4 text-danger" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {filtered.length > visibleCount && (
          <div className="p-4 text-center border-t border-slate-100 dark:border-slate-700">
            <button
              onClick={() => setVisibleCount(v => v + 50)}
              className="text-sm text-secondary font-medium hover:underline"
            >
              تحميل المزيد ({filtered.length - visibleCount} متبقٍ)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
