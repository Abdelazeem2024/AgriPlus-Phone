/**
 * المصروفات — مصدر واحد للحساب
 * ==============================
 * المصروف ينقص صافي الربح في كل الشاشات بنفس الرقم: لوحة المتابعة،
 * الأرباح، التقارير الفترية، والمساعد الذكي. لا شاشة تحسب بطريقتها.
 */
import type { Expense } from '../types';
import type { ProfitSummary } from './profit';
import { moneyOverLimit, moneyLimitMessage, dateInRange, dateRangeMessage } from './limits';

export const EXPENSE_CATEGORIES = [
  'إيجار', 'مرتبات', 'كهرباء ومياه', 'نقل وشحن', 'صيانة', 'دعاية', 'أخرى'
] as const;

const round2 = (n: number) => Math.round(n * 100) / 100 + 0;

export function validateExpense(input: {
  category?: unknown; amount?: unknown; date?: unknown; note?: unknown;
}): { ok: true; value: { category: string; amount: number; date: string; note: string } }
  | { ok: false; error: string } {
  const category = String(input.category ?? '').trim();
  if (!category) return { ok: false, error: 'اختر تصنيف المصروف.' };
  if (category.length > 60) return { ok: false, error: 'تصنيف المصروف طويل.' };
  const amount = typeof input.amount === 'string'
    ? Number(input.amount.replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x660))
        .replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x6F0))
        .replace(/٬/g, '').replace(/٫/g, '.').trim())
    : Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'مبلغ المصروف لازم يكون أكبر من صفر.' };
  }
  if (moneyOverLimit(amount)) return { ok: false, error: moneyLimitMessage('مبلغ المصروف', amount) };
  if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-9) {
    return { ok: false, error: 'مبلغ المصروف بخانتين عشريتين بس.' };
  }
  const date = String(input.date ?? '').trim();
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const dt = dm ? new Date(Date.UTC(+dm[1], +dm[2] - 1, +dm[3])) : null;
  if (!dm || !dt || dt.getUTCFullYear() !== +dm[1]
    || dt.getUTCMonth() !== +dm[2] - 1 || dt.getUTCDate() !== +dm[3]) {
    return { ok: false, error: 'تاريخ المصروف غير صالح.' };
  }
  if (!dateInRange(date)) return { ok: false, error: dateRangeMessage('تاريخ المصروف', date) };
  const note = String(input.note ?? '').trim();
  if (note.length > 500) return { ok: false, error: 'ملاحظة المصروف طويلة.' };
  return { ok: true, value: { category, amount: round2(amount), date, note } };
}

/** إجمالي المصروفات، اختيارياً داخل فترة [from, to] بالتاريخ. */
export function totalExpenses(
  expenses: Expense[] | undefined | null,
  from?: string,
  to?: string
): number {
  let sum = 0;
  for (const e of expenses || []) {
    if (!e || !Number.isFinite(Number(e.amount))) continue;
    if (from && String(e.date) < from) continue;
    if (to && String(e.date) > to) continue;
    sum += Number(e.amount);
  }
  return round2(sum);
}

export function expensesByCategory(
  expenses: Expense[] | undefined | null,
  from?: string,
  to?: string
): { category: string; total: number; count: number }[] {
  const map = new Map<string, { category: string; total: number; count: number }>();
  for (const e of expenses || []) {
    if (!e || !Number.isFinite(Number(e.amount))) continue;
    if (from && String(e.date) < from) continue;
    if (to && String(e.date) > to) continue;
    const key = String(e.category || 'أخرى');
    const row = map.get(key) || { category: key, total: 0, count: 0 };
    row.total = round2(row.total + Number(e.amount));
    row.count += 1;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

/**
 * صافي الربح بعد المصروفات.
 * U-20: «المعروف» ربح الوحدات معروفة التكلفة فقط. لو فيه مجهول فالمصروفات
 * تُعرض منفصلة ولا تصنع «معروفًا سالبًا» من مصروف وحده (بيع مجهول 140
 * ومصروف 50 كان يقول المعروف ‎-50). لو الكل معروف فالصافي والمعروف بعد
 * المصروفات رقم واحد كما كان.
 */
export function applyExpensesToProfit(profit: ProfitSummary, expensesTotal: number): ProfitSummary {
  const total = round2(Number(expensesTotal) || 0);
  return {
    ...profit,
    netProfit: round2(profit.netProfit - total),
    knownProfit: profit.known ? round2(profit.knownProfit - total) : profit.knownProfit,
    hasKnownPart: profit.hasKnownPart,
    expensesTotal: total
  };
}
