import { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { EXPENSE_CATEGORIES, totalExpenses, expensesByCategory } from '../lib/expenses';
import { formatCurrency, localDateString } from '../lib/utils';
import type { Expense } from '../types';
import NumberInput, { invalidMoneyText } from '../components/NumberInput';
import { appAlert } from '../lib/dialogs';

const NEW_CATEGORY = '__new_category__';
const CUSTOM_CATEGORIES_KEY = 'agri-expense-custom-categories';

function storedCustomCategories(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(CUSTOM_CATEGORIES_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((c: unknown) => typeof c === 'string' && c.trim()).map((c: string) => c.trim()) : [];
  } catch { return []; }
}

export default function Expenses() {
  const { data, addExpense, updateExpense, deleteExpense } = useApp();
  const expenses = useMemo(
    () => [...(data.expenses || [])].sort((a, b) => b.date.localeCompare(a.date)),
    [data.expenses]
  );
  const [editing, setEditing] = useState<Expense | null>(null);
  // E1033: مفتاح نموذج الإضافة — يتولّد عند فتح النموذج ولا يتجدد بعد النجاح،
  // فالضغطة التانية المُنتظرة بنفس المفتاح ما تسجّلش سجلًا تانيًا.
  const [formRequestId, setFormRequestId] = useState(() => crypto.randomUUID());

  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [amount, setAmount] = useState(0);
  const [date, setDate] = useState(localDateString());
  const [note, setNote] = useState('');
  // افتراضيًا مصروفات الشهر الحالي — وحقل تاريخ فاضي كان بيظهر كلمات
  // يوم/شهر/سنة معكوسة في الاتجاه العربي.
  const [from, setFrom] = useState(() => localDateString().slice(0, 8) + '01');
  const [to, setTo] = useState(() => localDateString());
  const [newCategory, setNewCategory] = useState('');
  const [quickCategory, setQuickCategory] = useState('');
  const [customCategories, setCustomCategories] = useState<string[]>(storedCustomCategories);
  // التصنيفات المخصصة: المحفوظة محليًا + أي تصنيف في مصروفات مسجلة
  // (فيسافر مع التصدير/الاستيراد داخل المصروفات نفسها).
  const allCategories = useMemo(() => {
    const seen = new Set<string>(EXPENSE_CATEGORIES as readonly string[]);
    const custom: string[] = [];
    for (const c of [...customCategories, ...expenses.map(x => x.category)]) {
      const name = String(c || '').trim();
      if (name && !seen.has(name)) { seen.add(name); custom.push(name); }
    }
    return [...EXPENSE_CATEGORIES, ...custom];
  }, [customCategories, expenses]);

  const shown = expenses.filter(e => (!from || e.date >= from) && (!to || e.date <= to));
  const total = totalExpenses(shown);
  const byCategory = expensesByCategory(shown);

  const reset = () => {
    setFormRequestId(crypto.randomUUID());
    setEditing(null);
    setCategory(EXPENSE_CATEGORIES[0]);
    setAmount(0);
    setDate(localDateString());
    setNote('');
    setNewCategory('');
  };

  const submit = () => {
    if (invalidMoneyText()) return;
    let effectiveCategory = category;
    if (category === NEW_CATEGORY) {
      effectiveCategory = newCategory.trim();
      if (!effectiveCategory) { appAlert('اكتب اسم التصنيف الجديد.'); return; }
      if (allCategories.includes(effectiveCategory)) {
        appAlert('التصنيف ده موجود أصلًا في القائمة.');
        return;
      }
    }
    const input = { category: effectiveCategory, amount, date, note, requestId: formRequestId };
    const ok = editing ? updateExpense(editing.id, input) : addExpense(input);
    if (ok === true) {
      if (category === NEW_CATEGORY) {
        const next = [...customCategories, effectiveCategory];
        setCustomCategories(next);
        try { localStorage.setItem(CUSTOM_CATEGORIES_KEY, JSON.stringify(next)); } catch { /* يفضل مشتقًا من المصروف المسجل */ }
      }
      reset();
    }
  };

  const addQuickCategory = () => {
    const name = quickCategory.trim();
    if (!name) { appAlert('اكتب اسم الصنف.'); return; }
    if (name.length > 60) { appAlert('اسم الصنف طويل.'); return; }
    if (name === NEW_CATEGORY) { appAlert('اكتب اسم صنف صحيح.'); return; }
    const existing = allCategories.find(c => c.trim().toLocaleLowerCase('ar-EG') === name.toLocaleLowerCase('ar-EG'));
    if (existing) {
      if (!editing) setCategory(existing);
      setQuickCategory('');
      appAlert('الصنف ده موجود أصلًا في القائمة.');
      return;
    }
    const next = [...customCategories, name];
    setCustomCategories(next);
    try { localStorage.setItem(CUSTOM_CATEGORIES_KEY, JSON.stringify(next)); } catch { /* يظهر بعد تسجيل مصروف به */ }
    if (!editing) setCategory(name);
    setQuickCategory('');
  };

  const startEdit = (e: Expense) => {
    setFormRequestId(crypto.randomUUID());
    setEditing(e);
    setCategory(e.category);
    setAmount(e.amount);
    setDate(e.date);
    setNote(e.note || '');
  };

  const inputCls = 'w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none focus:ring-2 focus:ring-secondary';

  return (
    <div className="space-y-4 max-w-3xl">
      <h1 className="text-2xl font-extrabold">المصروفات</h1>

      <div className="bg-surface border border-slate-200 dark:border-slate-700 rounded-2xl p-4 space-y-3">
        <div className="flex gap-2">
          <input data-testid="expense-add-category-input" type="text" value={quickCategory}
            onChange={e => setQuickCategory(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addQuickCategory(); } }}
            placeholder="اسم صنف مصروف جديد" className={inputCls} />
          <button type="button" data-testid="expense-add-category" onClick={addQuickCategory}
            className="shrink-0 flex items-center gap-1 px-3 py-2.5 rounded-xl bg-slate-800 text-white dark:bg-slate-700 text-sm font-bold">
            <Plus className="w-4 h-4" /> إضافة صنف
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-xs font-bold">التصنيف</span>
            <select data-testid="expense-category" value={category}
              onChange={e => setCategory(e.target.value)} className={inputCls}>
              {allCategories.map(c => <option key={c} value={c}>{c}</option>)}
              {!allCategories.includes(category) && category !== NEW_CATEGORY && (
                <option value={category}>{category}</option>
              )}
              <option value={NEW_CATEGORY}>تصنيف جديد…</option>
            </select>
          </label>
          {category === NEW_CATEGORY && (
            <label className="space-y-1">
              <span className="text-xs font-bold">اسم التصنيف</span>
              <input data-testid="expense-new-category" type="text" value={newCategory}
                onChange={e => setNewCategory(e.target.value)} className={inputCls} />
            </label>
          )}
          <label className="space-y-1">
            <span className="text-xs font-bold">المبلغ</span>
            <NumberInput min={0} step={0.01} value={amount} onChange={setAmount} className={inputCls} />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-bold">التاريخ</span>
            <input data-testid="expense-date" type="date" dir="ltr" value={date}
              onChange={e => setDate(e.target.value)} className={inputCls} />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-bold">ملاحظة</span>
            <input data-testid="expense-note" type="text" value={note}
              onChange={e => setNote(e.target.value)} className={inputCls} />
          </label>
        </div>
        <div className="flex gap-2">
          <button type="button" data-testid="expense-save" onClick={submit}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-secondary text-white text-sm font-bold">
            <Plus className="w-4 h-4" />
            {editing ? 'حفظ التعديل' : 'إضافة مصروف'}
          </button>
          {editing && (
            <button type="button" onClick={reset}
              className="px-4 py-2.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-sm">
              إلغاء
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1">
          <span className="text-xs font-bold">من</span>
          <input type="date" dir="ltr" value={from} onChange={e => setFrom(e.target.value)} className={inputCls} />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-bold">إلى</span>
          <input type="date" dir="ltr" value={to} onChange={e => setTo(e.target.value)} className={inputCls} />
        </label>
        <p className="text-sm font-extrabold pb-2">الإجمالي: {formatCurrency(total)}</p>
      </div>

      {byCategory.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {byCategory.map(r => (
            <span key={r.category}
              className="text-xs bg-slate-100 dark:bg-slate-800 rounded-full px-3 py-1.5">
              {r.category}: {formatCurrency(r.total)}
            </span>
          ))}
        </div>
      )}

      <div className="bg-surface border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden">
        {shown.length === 0 && (
          <p className="px-4 py-8 text-sm text-slate-500 dark:text-slate-400 text-center">لا مصروفات</p>
        )}
        {shown.map(e => (
          <div key={e.id}
            className="flex items-center gap-3 px-4 py-3 border-b border-slate-100 dark:border-slate-700 last:border-b-0">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold">{e.category} — {formatCurrency(e.amount)}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {e.date}{e.note ? ` · ${e.note}` : ''}
              </p>
            </div>
            <button type="button" title="تعديل" onClick={() => startEdit(e)}
              className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
              <Pencil className="w-4 h-4" />
            </button>
            <button type="button" title="حذف" onClick={() => deleteExpense(e.id)}
              className="p-2 rounded-xl hover:bg-red-50 dark:hover:bg-red-900/30 text-red-500">
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
