import { useState } from 'react';
import { matchesSearch } from '../lib/searchNormalize';
import { Link } from 'react-router-dom';
import { Plus, Search, Pencil, Trash2, FileText, Phone } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { repBalance, repBalanceCell, unlinkableRepRecords } from '../lib/repBalance';
import type { Representative } from '../types';
import { appAlert, appConfirm } from '../lib/dialogs';
import NumberInput from '../components/NumberInput';
import { localDateString } from '../lib/utils';

export default function Representatives() {
  const { data, addRepresentative, updateRepresentative, deleteRepresentative } = useApp();
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  // E1033: مفتاح نموذج الإضافة — يتولّد عند فتح النموذج ولا يتجدد بعد النجاح،
  // فالضغطة التانية المُنتظرة بنفس المفتاح ما تسجّلش سجلًا تانيًا.
  const [formRequestId, setFormRequestId] = useState(() => crypto.randomUUID());

  const [editing, setEditing] = useState<Representative | null>(null);
  const [form, setForm] = useState({ name: '', phone: '', company: '', openingBalance: 0, openingBalanceDate: localDateString() });

  const filtered = data.representatives.filter(r =>
    matchesSearch(search, r.name, r.phone, r.company)
  );

  // R19: نفس دالة الكشف — مفيش معادلة تانية في الشاشة
  const getRepBalance = (repId: string) => repBalance(data, repId);

  const openAdd = () => {
    setFormRequestId(crypto.randomUUID());
    setEditing(null);
    setForm({ name: '', phone: '', company: '', openingBalance: 0, openingBalanceDate: localDateString() });
    setShowForm(true);
  };

  const openEdit = (r: Representative) => {
    setFormRequestId(crypto.randomUUID());
    setEditing(r);
    setForm({ name: r.name, phone: r.phone, company: r.company || '', openingBalance: r.openingBalance || 0, openingBalanceDate: r.openingBalanceDate || String(r.createdAt || '').slice(0, 10) || localDateString() });
    setShowForm(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      appAlert('أدخل اسم المندوب');
      return;
    }
    // E976: النموذج ما يقفلش لو المتجر رفض (اسم فارغ/تكرار اتلغى تأكيده)
    const saved = editing
      ? updateRepresentative(editing.id, { ...form, region: editing.region || '', notes: editing.notes || '', requestId: formRequestId } as any)
      : addRepresentative({ ...form, region: '', notes: '', requestId: formRequestId });
    if (saved !== true) return; // M-006: duplicate يفضل النموذج مفتوحًا
    setShowForm(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">المندوبون</h2>
          <p className="text-sm text-slate-500">{data.representatives.length} مندوب</p>
        </div>
        <button onClick={openAdd} className="flex items-center gap-2 bg-secondary text-white px-4 py-2.5 rounded-xl font-medium hover:bg-emerald-600">
          <Plus className="w-4 h-4" /> إضافة مندوب
        </button>
      </div>

      {/* AGP-122 (P-071 / U-072): سجلات مندوبين مش قابلة للربط (اسم مش مطابق
          لمندوب واحد) كانت بتختفي بصامت من الرصيد والكشف والسقف — قائمة مراجعة. */}
      {(() => {
        const unlinked = unlinkableRepRecords(data);
        if (!unlinked.length) return null;
        return (
          <div data-testid="unlinkable-rep-records" className="rounded-2xl border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 p-4">
            <p className="text-sm font-bold text-amber-800 dark:text-amber-200">
              {unlinked.length} سجل مندوب مش قابل للربط — مش داخل في رصيد أي مندوب
            </p>
            <ul className="mt-2 space-y-1 text-xs text-amber-800 dark:text-amber-200">
              {unlinked.slice(0, 5).map((u, i) => (
                <li key={i}>
                  {u.kind} {u.date} ({u.id.slice(0, 8)}) · «{u.name || 'بلا اسم'}» · {u.amount} · {u.reason}
                </li>
              ))}
            </ul>
            {unlinked.length > 5 && <p className="mt-1 text-xs text-amber-700">و{unlinked.length - 5} غيرهم…</p>}
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              صحّح الاسم أو اربط السجل بمندوب.
            </p>
          </div>
        );
      })()}

      <div className="relative max-w-md">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="بحث بالاسم أو الهاتف أو الشركة..."
          className="w-full pr-10 pl-4 py-2.5 rounded-xl bg-surface border border-slate-200 dark:border-slate-700 outline-none focus:ring-2 focus:ring-secondary text-sm" />
      </div>

      <div className="bg-surface rounded-2xl shadow-soft border border-slate-100 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800">
            <tr>
              <th className="text-right p-4 font-medium">الاسم</th>
              <th className="text-right p-4 font-medium">الهاتف</th>
              <th className="text-right p-4 font-medium">الشركة</th>
              <th className="text-right p-4 font-medium">الرصيد</th>
              <th className="text-right p-4 font-medium">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={5} className="p-8 text-center text-slate-400">لا يوجد مندوبون</td></tr>
            ) : filtered.map(r => {
              const bal = getRepBalance(r.id);
              const cell = repBalanceCell(bal);
              return (
                <tr key={r.id} className="border-t border-slate-100 dark:border-slate-700">
                  <td className="p-4 font-medium">
                        {r.name}
                        {(r as any).active === false && <span data-testid={`rep-paused-${r.id}`} className="mr-2 px-2 py-0.5 rounded-full text-[11px] bg-amber-100 text-amber-800">موقوف</span>}
                      </td>
                  <td className="p-4"><span className="flex items-center gap-1"><Phone className="w-3.5 h-3.5 text-slate-400" />{r.phone || '—'}</span></td>
                  <td className="p-4">{r.company || '—'}</td>
                  <td data-testid={`rep-balance-${r.id}`} className={`p-4 font-bold ${cell.tone === 'debit' ? 'text-orange-600' : cell.tone === 'credit' ? 'text-blue-600' : 'text-slate-500'}`}>
                    {cell.text}
                    {cell.note && (
                      <span className={`block text-xs font-normal ${cell.tone === 'credit' ? 'text-blue-600' : 'text-slate-500'}`}>{cell.note}</span>
                    )}
                  </td>
                  <td className="p-4">
                    <div className="flex gap-2">
                      <Link to={`/representatives/${r.id}/statement`} title="كشف حساب" className="p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-blue-50">
                        <FileText className="w-4 h-4 text-blue-500" />
                      </Link>
                      <button onClick={() => openEdit(r)} className="p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-slate-100"><Pencil className="w-4 h-4 text-slate-500" /></button>
                      <button onClick={() => deleteRepresentative(r.id)} className="p-2.5 ms-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-red-50"><Trash2 className="w-4 h-4 text-danger" /></button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>

      {showForm && (
        <div className="fixed inset-0 bg-black/40 z-40 flex items-center justify-center p-4 overflow-y-auto" >
          <form onClick={e => e.stopPropagation()} onSubmit={handleSubmit} className="bg-surface rounded-2xl p-6 w-full max-w-md shadow-xl space-y-4 my-6">
            <h3 className="text-lg font-bold">{editing ? 'تعديل مندوب' : 'إضافة مندوب'}</h3>
            <input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
              placeholder="اسم المندوب" className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })}
              placeholder="رقم الهاتف" className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <input value={form.company} onChange={e => setForm({ ...form, company: e.target.value })}
              placeholder="اسم الشركة" className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <div className="flex gap-2">
              <NumberInput step={0.01} value={form.openingBalance} onChange={(v: number) => setForm({ ...form, openingBalance: v })} placeholder="رصيد افتتاحي (إن وجد)" className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
              <input type="date" value={form.openingBalanceDate} onChange={e => setForm({ ...form, openingBalanceDate: e.target.value })} className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />
            </div>
            <div className="flex gap-3">
              <button type="submit" className="flex-1 bg-secondary text-white py-2.5 rounded-xl font-medium">حفظ</button>
              <button type="button" onClick={() => setShowForm(false)} className="flex-1 bg-slate-100 dark:bg-slate-700 py-2.5 rounded-xl">إلغاء</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
