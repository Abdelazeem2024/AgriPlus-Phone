import { useState, useEffect } from 'react';
import { matchesSearch } from '../lib/searchNormalize';
import { Plus, Search, Pencil, Trash2, AlertTriangle, Power } from 'lucide-react';
import { useApp } from '../store/AppContext';
import type { Product } from '../types';
import { appAlert, appConfirm } from '../lib/dialogs';
import NumberInput, { invalidMoneyText } from '../components/NumberInput';
import { negativeStockLabel } from '../lib/stockValue';
import { formatCurrency } from '../lib/utils';
import { useProfitGateLocked, PROFIT_MASKED_VALUE } from '../lib/profitGate';
import { useFocusRecord, FOCUS_ROW_CLASS } from '../lib/useFocusRecord';

const emptyForm = {
  name: '',
  activeIngredient: '',
  company: '',
  minStock: 0,
  // defaults kept for data model
  tradeName: '',
  concentration: '',
  unit: 'عبوة',
  purchasePrice: 0,
  salePrice: 0,
  category: 'insecticide' as const,
  notes: ''
};

export default function Products() {
  const { data, addProduct, updateProduct, deleteProduct, setProductActive } = useApp();
  // E999/M-002: سعر شراء الصنف على نفس بوابة الأرباح — مقنّع طول ما
  // الجلسة مقفولة (فتح صفحة الأرباح بيفتحه لنفس المهلة)، وباقي
  // الشاشة والإدخال شغالين زي ما هما.
  const profitLocked = useProfitGateLocked(data.settings);
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(50);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [quickName, setQuickName] = useState('');
  // E1033: مفتاح نموذج الإضافة — يتولّد عند فتح النموذج ولا يتجدد بعد النجاح،
  // فالضغطة التانية المُنتظرة بنفس المفتاح ما تسجّلش سجلًا تانيًا.
  const [formRequestId, setFormRequestId] = useState(() => crypto.randomUUID());
  const [quickRequestId, setQuickRequestId] = useState(() => crypto.randomUUID());
  const [quickPrice, setQuickPrice] = useState(0);
  const quickAdd = () => {
    if (!quickName.trim()) { appAlert('أدخل اسم الصنف'); return; }
    if (!(quickPrice > 0)) { appAlert('أدخل سعر البيع'); return; }
    const saved = addProduct({ ...emptyForm, name: quickName.trim(), salePrice: quickPrice, requestId: quickRequestId });
    if (saved === true) { setQuickName(''); setQuickPrice(0); setQuickRequestId(crypto.randomUUID()); }
  };

  const filtered = data.products.filter(p =>
    matchesSearch(search, p.name, p.tradeName, p.activeIngredient, p.company)
  );

  useEffect(() => { setVisibleCount(50); }, [search]);
  const focusId = useFocusRecord(filtered.map(p => p.id), setVisibleCount);

  const openAdd = () => {
    setFormRequestId(crypto.randomUUID());
    setEditing(null);
    setForm(emptyForm);
    setShowForm(true);
  };

  const openEdit = (p: Product) => {
    setFormRequestId(crypto.randomUUID());
    setEditing(p);
    setForm({
      name: p.name,
      activeIngredient: p.activeIngredient,
      company: p.company,
      minStock: p.minStock,
      tradeName: p.tradeName,
      concentration: p.concentration,
      unit: p.unit,
      purchasePrice: p.purchasePrice,
      salePrice: p.salePrice,
      category: p.category as typeof emptyForm.category,
      notes: p.notes
    });
    setShowForm(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    // E194: خانة فلوس فيها نص مش رقم ⇒ الحفظ يترفض بدل ما يكمّل بالقيمة القديمة بصمت
    const badMoney = invalidMoneyText();
    if (badMoney) { appAlert(`«${badMoney}» مش رقم — صحّح الخانة قبل الحفظ.`); return; }
    e.preventDefault();
    if (!form.name.trim()) {
      appAlert('أدخل اسم الصنف');
      return;
    }
    // E110: سعر البيع مطلوب. من غيره الصنف بيتحفظ بصفر، وصاحب المحل يكتب
    // السعر بيده في كل فاتورة.
    if (!(Number(form.salePrice) > 0)) {
      appAlert('أدخل سعر البيع (لازم يكون أكبر من صفر)');
      return;
    }
    // E976: أسعار/حد أدنى بالسالب تترفض في الواجهة والمتجر معًا، والنموذج
    // ما يقفلش لو المتجر رفض (تكرار الاسم واتلغى التأكيد مثلًا) فيضيع الإدخال.
    if (Number(form.purchasePrice) < 0) {
      appAlert('سعر الشراء مايكونش بالسالب');
      return;
    }
    if (Number(form.minStock) < 0) {
      appAlert('الحد الأدنى للمخزون مايكونش بالسالب');
      return;
    }
    const saved = editing ? updateProduct(editing.id, { ...form, requestId: formRequestId } as any) : addProduct({ ...form, requestId: formRequestId });
    if (saved !== true) return; // M-006: duplicate يفضل النموذج مفتوحًا
    setShowForm(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">الأصناف والمخزون</h2>
          <p className="text-sm text-slate-500">{data.products.length} صنف</p>
        </div>
        <button onClick={openAdd} className="flex items-center gap-2 bg-secondary text-white px-4 py-2.5 rounded-xl font-medium hover:bg-emerald-600">
          <Plus className="w-4 h-4" /> إضافة صنف
        </button>
      </div>

      <div className="flex flex-wrap gap-2 items-center bg-surface border border-slate-200 dark:border-slate-700 rounded-2xl p-3">
        <input data-testid="quick-product-name" value={quickName} onChange={e => setQuickName(e.target.value)}
          placeholder="اسم الصنف" className="flex-1 min-w-40 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary text-sm" />
        <NumberInput data-testid="quick-product-price" min={0.01} step={0.01} value={quickPrice}
          onChange={(v: number) => setQuickPrice(v)} placeholder="سعر البيع"
          className="w-36 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary text-sm" />
        <button type="button" data-testid="quick-product-save" onClick={quickAdd}
          className="flex items-center gap-2 bg-secondary text-white px-4 py-2.5 rounded-xl font-medium hover:bg-emerald-600">
          <Plus className="w-4 h-4" /> حفظ
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="بحث باسم الصنف أو المادة أو الشركة..."
          className="w-full pr-10 pl-4 py-2.5 rounded-xl bg-surface border border-slate-200 dark:border-slate-700 outline-none focus:ring-2 focus:ring-secondary text-sm" />
      </div>

      <div className="bg-surface rounded-2xl shadow-soft border border-slate-100 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800">
            <tr>
              <th className="text-right p-4 font-medium">اسم الصنف</th>
              <th className="text-right p-4 font-medium">المادة الفعالة</th>
              <th className="text-right p-4 font-medium">الشركة</th>
              <th className="text-right p-4 font-medium">المخزون</th>
              <th className="text-right p-4 font-medium">الحد الأدنى</th>
              <th className="text-right p-4 font-medium">سعر الشراء</th>
              <th className="text-right p-4 font-medium">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={7} className="p-8 text-center text-slate-400">لا توجد أصناف</td></tr>
            ) : filtered.slice(0, visibleCount).map(p => (
              <tr key={p.id} data-testid={`product-row-${p.id}`} data-focus-id={p.id} className={`border-t border-slate-100 dark:border-slate-700 ${p.id === focusId ? FOCUS_ROW_CLASS : p.active === false ? 'bg-amber-50/60 dark:bg-amber-900/10' : ''}`}>
                <td className="p-4 font-medium">
                  <span className={p.active === false ? 'line-through text-slate-400' : ''}>{p.name}</span>
                  {p.active === false && (
                    <span data-testid={`product-paused-${p.id}`} className="mr-2 px-2 py-0.5 rounded-full text-[11px] bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">موقوف</span>
                  )}
                </td>
                <td className="p-4">{p.activeIngredient || '—'}</td>
                <td className="p-4">{p.company || '—'}</td>
                <td className="p-4">
                  <div className="flex items-center gap-1">
                    {p.currentStock <= p.minStock && <AlertTriangle className="w-4 h-4 text-amber-500" />}
                    <span className={p.currentStock <= p.minStock ? 'text-danger font-bold' : ''}>{p.currentStock}</span>
                    {negativeStockLabel(p.currentStock) && (
                      <span data-testid={`product-negative-${p.id}`} className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">{negativeStockLabel(p.currentStock)}</span>
                    )}
                  </div>
                </td>
                <td className="p-4">{p.minStock}</td>
                <td className="p-4" data-testid={`product-purchase-${p.id}`}>{profitLocked ? PROFIT_MASKED_VALUE : formatCurrency(p.purchasePrice || 0)}</td>
                <td className="p-4">
                  <div className="flex gap-2">
                    <button onClick={() => openEdit(p)} className="p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-slate-100"><Pencil className="w-4 h-4 text-slate-500" /></button>
                    <button onClick={() => setProductActive(p.id, p.active === false)} title={p.active === false ? 'تشغيل الصنف' : 'إيقاف الصنف'} className="p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-amber-50"><Power className="w-4 h-4 text-amber-600" /></button>
                    <button onClick={() => deleteProduct(p.id)} className="p-2.5 ms-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-red-50"><Trash2 className="w-4 h-4 text-danger" /></button>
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
            <h3 className="text-lg font-bold">{editing ? 'تعديل صنف' : 'إضافة صنف جديد'}</h3>
            <input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
              placeholder="اسم الصنف" className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <input value={form.activeIngredient} onChange={e => setForm({ ...form, activeIngredient: e.target.value })}
              placeholder="المادة الفعالة" className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <input value={form.company} onChange={e => setForm({ ...form, company: e.target.value })}
              placeholder="اسم الشركة" className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            {/* E110: سعر البيع — مطلوب، وبيتعرض بالقيمة المحفوظة عند التعديل */}
            <NumberInput required min={0.01} step={0.01} value={form.salePrice}
              onChange={(v: number) => setForm({ ...form, salePrice: v })}
              placeholder="سعر البيع" className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <NumberInput min={0} value={form.minStock} onChange={(v: number) => setForm({ ...form, minStock: v })}
              placeholder="الحد الأدنى من المخزون" className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <div className="flex gap-3 pt-2">
              <button type="submit" className="flex-1 bg-secondary text-white py-2.5 rounded-xl font-medium">حفظ</button>
              <button type="button" onClick={() => setShowForm(false)} className="flex-1 bg-slate-100 dark:bg-slate-700 py-2.5 rounded-xl">إلغاء</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
