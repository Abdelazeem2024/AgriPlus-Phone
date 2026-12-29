import { Link } from 'react-router-dom';
import { matchesSearch } from '../lib/searchNormalize';
import { useState, useEffect, useMemo } from 'react';
import { Plus, Search, Pencil, Trash2, Phone, MapPin, FileText } from 'lucide-react';
import { useApp } from '../store/AppContext';
import type { Customer } from '../types';
import { appAlert, appConfirm } from '../lib/dialogs';
import { ambiguousWarningsByName, normalizeCustomerNameKey } from '../lib/statement';
import NumberInput, { invalidMoneyText } from '../components/NumberInput';
import { localDateString } from '../lib/utils';

export default function Customers() {
  const { data, addCustomer, updateCustomer, deleteCustomer } = useApp();
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(50);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState<{ name: string; phone: string; address: string; region: string; notes: string; status: 'active' | 'inactive'; openingBalance: number; openingBalanceDate: string }>({ name: '', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, openingBalanceDate: localDateString() });

  const filtered = data.customers.filter(c =>
    matchesSearch(search, c.name, c.phone, c.region)
  );
  // U-27: تحذيرات الاسم الملتبس مرة واحدة للقائمة لا لكل صف
  const ambiguousByName = useMemo(() => ambiguousWarningsByName(data), [data]);

  useEffect(() => { setVisibleCount(50); }, [search]);

  const openAdd = () => {
    setEditing(null);
    setForm({ name: '', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, openingBalanceDate: localDateString() });
    setShowForm(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setForm({ name: c.name, phone: c.phone, address: c.address, region: c.region, notes: c.notes, status: c.status, openingBalance: c.openingBalance || 0, openingBalanceDate: (c as any).openingBalanceDate || String(c.createdAt || '').slice(0, 10) });
    setShowForm(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    // E194: خانة فلوس فيها نص مش رقم ⇒ الحفظ يترفض بدل ما يكمّل بالقيمة القديمة بصمت
    const badMoney = invalidMoneyText();
    if (badMoney) { appAlert(`«${badMoney}» مش رقم — صحّح الخانة قبل الحفظ.`); return; }
    e.preventDefault();
    // E976: الاسم الفارغ كان بيترفض صامت (النموذج يفضل مفتوح بلا سبب)
    if (!form.name.trim()) { appAlert('أدخل اسم العميل'); return; }
    const saved = editing ? updateCustomer(editing.id, form) : addCustomer(form);
    if (saved !== true) return; // M-006: duplicate يفضل النموذج مفتوحًا
    setShowForm(false);
  };

  // E108: سؤال واحد بس، وهو المفيد. قبل كده كان بيسأل «هل أنت متأكد؟» ثم
  // المتجر يرفض — سؤالين، وأولهم مايقولش السبب.
  const handleDelete = (id: string) => { deleteCustomer(id); };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">العملاء</h2>
          <p className="text-sm text-slate-500">{data.customers.length} عميل</p>
        </div>
        <button onClick={openAdd} className="flex items-center gap-2 bg-secondary text-white px-4 py-2.5 rounded-xl font-medium hover:bg-emerald-600 transition-colors">
          <Plus className="w-4 h-4" /> إضافة عميل
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="بحث بالاسم أو الهاتف أو المنطقة..."
          className="w-full pr-10 pl-4 py-2.5 rounded-xl bg-surface border border-slate-200 dark:border-slate-700 outline-none focus:ring-2 focus:ring-secondary text-sm"
        />
      </div>

      <div className="bg-surface rounded-2xl shadow-soft border border-slate-100 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            <tr>
              <th className="text-right p-4 font-medium">الاسم</th>
              <th className="text-right p-4 font-medium">الهاتف</th>
              <th className="text-right p-4 font-medium">المنطقة</th>
              <th className="text-right p-4 font-medium">الحالة</th>
              <th className="text-right p-4 font-medium">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={5} className="p-8 text-center text-slate-400">لا يوجد عملاء</td></tr>
            ) : filtered.slice(0, visibleCount).map(c => (
              <tr key={c.id} className="border-t border-slate-100 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <td className="p-4 font-medium">
                  {c.name}
                  {(ambiguousByName.get(normalizeCustomerNameKey(c.name)) || 0) > 0 && (
                    <span data-testid="ambiguous-orphan-customer-badge" className="ms-2 inline-block rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                      فيه فاتورة باسمك معرّفها مش موجود ومش قادر أحدد أنها لمين
                    </span>
                  )}
                </td>
                <td className="p-4"><div className="flex items-center gap-1"><Phone className="w-3.5 h-3.5 text-slate-400" />{c.phone}</div></td>
                <td className="p-4"><div className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5 text-slate-400" />{c.region || '—'}</div></td>
                <td className="p-4">
                  <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${c.status === 'active' ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300' : 'bg-slate-100 text-slate-600'}`}>
                    {c.status === 'active' ? 'نشط' : 'متوقف'}
                  </span>
                </td>
                <td className="p-4">
                  <div className="flex gap-2">
                    <Link to={`/customers/${c.id}/statement`} title="كشف حساب" className="p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/30">
                      <FileText className="w-4 h-4 text-blue-500" />
                    </Link>
                    <button onClick={() => openEdit(c)} className="p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"><Pencil className="w-4 h-4 text-slate-500" /></button>
                    <button onClick={() => handleDelete(c.id)} className="p-2.5 ms-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30"><Trash2 className="w-4 h-4 text-danger" /></button>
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

      {showForm && (
        <div className="fixed inset-0 bg-black/40 z-40 flex items-center justify-center p-4 overflow-y-auto" >
          <form onClick={e => e.stopPropagation()} onSubmit={handleSubmit} className="bg-surface rounded-2xl p-6 w-full max-w-md shadow-xl space-y-4 my-6">
            <h3 className="text-lg font-bold">{editing ? 'تعديل عميل' : 'إضافة عميل جديد'}</h3>
            <input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="اسم العميل *" className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="رقم الهاتف" className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <input value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} placeholder="العنوان" className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <input value={form.region} onChange={e => setForm({ ...form, region: e.target.value })} placeholder="المنطقة" className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            {(() => {
              const locked = !!editing && (
                data.invoices.some(i => i.customerId === editing.id)
                || data.collections.some(c => c.customerId === editing.id)
                || data.returns.some(r => r.customerId === editing.id));
              return (
                <div className="space-y-1">
                  <label className="text-sm text-slate-600 dark:text-slate-300 block">الرصيد الافتتاحي</label>
                  <div className="flex gap-2">
                    <NumberInput step={0.01} value={form.openingBalance} disabled={locked} onChange={(v: number) => setForm({ ...form, openingBalance: v })} placeholder="رصيد افتتاحي / مديونية قديمة (إن وجدت)" className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary disabled:opacity-50" />
                    <input type="date" value={form.openingBalanceDate} disabled={locked} onChange={e => setForm({ ...form, openingBalanceDate: e.target.value })} className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none disabled:opacity-50" />
                  </div>
                  <p className="text-xs text-slate-500">
                    الموجب مديونية قديمة على العميل، والسالب رصيد دائن له. التاريخ تاريخ بداية الحساب وبيظهر في الكشف.
                    {locked ? ' مقفول: العميل عليه مستندات مسجلة، والتصحيح بيكون بتحصيل أو دفعة مقدمة بتاريخها.' : ' بعد أول فاتورة أو تحصيل بيبقى مقفول.'}
                  </p>
                </div>
              );
            })()}
            <textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="ملاحظات" rows={2} className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            {/* E108: مفتاح الحالة — الرسالة بتقول «أوقف العميل» فلازم يكون فيه
                مكان يوقف منه. الموقوف مايظهرش في فواتير جديدة وحسابه يفضل. */}
            <label className="flex items-center gap-3 text-sm">
              <span className="text-slate-600 dark:text-slate-300">حالة العميل</span>
              <select
                data-testid="customer-status"
                value={form.status}
                onChange={e => setForm({ ...form, status: e.target.value as 'active' | 'inactive' })}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent"
              >
                <option value="active">نشط</option>
                <option value="inactive">موقوف (مايظهرش في فواتير جديدة)</option>
              </select>
            </label>
            <div className="flex gap-3 pt-2">
              <button type="submit" className="flex-1 bg-secondary text-white py-2.5 rounded-xl font-medium hover:bg-emerald-600">حفظ</button>
              <button type="button" onClick={() => setShowForm(false)} className="flex-1 bg-slate-100 dark:bg-slate-700 py-2.5 rounded-xl font-medium">إلغاء</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
