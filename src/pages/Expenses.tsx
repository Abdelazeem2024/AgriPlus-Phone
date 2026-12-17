import { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { EXPENSE_CATEGORIES, totalExpenses, expensesByCategory } from '../lib/expenses';
import { formatCurrency, localDateString } from '../lib/utils';
import type { Expense } from '../types';

export default function Expenses() {
  const { data, addExpense, updateExpense, deleteExpense } = useApp();
  const expenses = useMemo(
    () => [...(data.expenses || [])].sort((a, b) => b.date.localeCompare(a.date)),
    [data.expenses]
  );
  const [editing, setEditing] = useState<Expense | null>(null);
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(localDateString());
  const [note, setNote] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const shown = expenses.filter(e => (!from || e.date >= from) && (!to || e.date <= to));
  const total = totalExpenses(shown);
  const byCategory = expensesByCategory(shown);

  const reset = () => {
    setEditing(null);
    setCategory(EXPENSE_CATEGORIES[0]);
    setAmount('');
    setDate(localDateString());
    setNote('');
  };

  const submit = () => {
    const input = { category, amount: Number(amount), date, note };
    const ok = editing ? updateExpense(editing.id, input) : addExpense(input);
    if (ok) reset();
  };

  const startEdit = (e: Expense) => {
    setEditing(e);
    setCategory(e.category);
    setAmount(String(e.amount));
    setDate(e.date);
    setNote(e.note || '');
  };

  const inputCls = 'w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none focus:ring-2 focus:ring-secondary';

  return (
    <div className="space-y-4 max-w-3xl">
      <h1 className="text-2xl font-extrabold">المصروفات</h1>

      <div className="bg-surface border border-slate-200 dark:border-slate-700 rounded-2xl p-4 space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-xs font-bold">التصنيف</span>
            <select data-testid="expense-category" value={category}
              onChange={e => setCategory(e.target.value)} className={inputCls}>
              {EXPENSE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              {!EXPENSE_CATEGORIES.includes(category as any) && (
                <option value={category}>{category}</option>
              )}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-xs font-bold">المبلغ</span>
            <input data-testid="expense-amount" type="number" inputMode="decimal" min="0" step="0.01"
              value={amount} onChange={e => setAmount(e.target.value)} className={inputCls} />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-bold">التاريخ</span>
            <input data-testid="expense-date" type="date" value={date}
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
          <input type="date" value={from} onChange={e => setFrom(e.target.value)} className={inputCls} />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-bold">إلى</span>
          <input type="date" value={to} onChange={e => setTo(e.target.value)} className={inputCls} />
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
