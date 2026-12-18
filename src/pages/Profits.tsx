import React from 'react';
import { activeReturns } from '../lib/returns';
import { useState, useMemo, useEffect } from 'react';
import { Lock, KeyRound } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { formatCurrency, formatDate } from '../lib/utils';
import { summarizeCost } from '../lib/costs';
import { computeProfit, profitValueLabel } from '../lib/profit';
import { totalExpenses, applyExpensesToProfit } from '../lib/expenses';
import { appAlert, appConfirm } from '../lib/dialogs';
import { hashPassword, verifyPassword, isDefaultPassword } from '../lib/password';
import { unlockProfit, lockProfit, isProfitUnlocked, profitUnlockRemainingMs } from '../lib/profitGate';
import { itemCostDetail } from '../lib/costs';
import { invoiceLineNetsByIndex } from '../lib/returnPricing';

export default function Profits() {
  const { data, updateSettings } = useApp();
  // M-002: فتح واحد لكل الأسطح بمهلة إعادة قفل
  const [unlocked, setUnlocked] = useState(() => isProfitUnlocked());
  useEffect(() => {
    if (!unlocked) return;
    // E998: المهلة من لحظة الفتح — فتح الشاشة تاني ما يمدّش الجلسة
    const remaining = profitUnlockRemainingMs();
    if (remaining <= 0) { lockProfit(); setUnlocked(false); return; }
    const timer = setTimeout(() => { lockProfit(); setUnlocked(false); }, remaining + 50);
    (timer as any)?.unref?.();
    return () => clearTimeout(timer);
  }, [unlocked]);
  const [visibleCount, setVisibleCount] = useState(50);
  // تنبيه لو الكلمة لسه الافتراضية 1234 (E16)
  const [usingDefault, setUsingDefault] = useState(false);
  useEffect(() => {
    let alive = true;
    isDefaultPassword(data.settings.profitPassword).then(v => { if (alive) setUsingDefault(v); }).catch(() => {});
    return () => { alive = false; };
  }, [data.settings.profitPassword]);
  const [password, setPassword] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  useEffect(() => { setVisibleCount(50); }, [fromDate, toDate]);
  // M-016: فلتر مقلوب رسالته صريحة بدل أصفار صامتة
  const invertedFilter = !!(fromDate && toDate && fromDate > toDate);

  // إعداد كلمة المرور لأول مرة
  // E-05 (R34): «لسه معيّنش» = فاضي **أو** الكلمة الافتراضية القديمة (1234 نصاً أو hash).
  // العميل القديم اللي عنده الافتراضية بيتعامل كأنه لسه معيّنش، فبيتعرض عليه تعيين
  // كلمة جديدة أول ما يفتح الصفحة — مفيش كلمة معروفة تفتح الأرباح.
  const needsSetup = !data.settings.profitPassword || data.settings.profitPassword === '' || usingDefault;
  const [setupPass, setSetupPass] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  // تغيير كلمة المرور
  const [showChange, setShowChange] = useState(false);
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newConfirm, setNewConfirm] = useState('');

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (setupPass.length < 4) {
      appAlert('كلمة المرور يجب أن تكون 4 أحرف على الأقل');
      return;
    }
    if (setupPass !== setupConfirm) {
      appAlert('كلمتا المرور غير متطابقتين');
      return;
    }
    // نخزّن hash مع salt — مفيش نص صريح في الملف ولا في قاعدة البيانات (E16)
    updateSettings({ profitPassword: await hashPassword(setupPass) });
    unlockProfit();
    setUnlocked(true);
    setSetupPass('');
    setSetupConfirm('');
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await verifyPassword(password, data.settings.profitPassword);
    if (res.ok) {
      // ترقية صامتة: لو المخزَّن كان نصاً صريحاً قديماً، نحوّله لـhash فوراً
      if (res.migratedHash) updateSettings({ profitPassword: res.migratedHash });
      unlockProfit();
      setUnlocked(true);
      setPassword('');
    } else {
      appAlert('كلمة المرور غير صحيحة');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const oldCheck = await verifyPassword(oldPass, data.settings.profitPassword);
    if (!oldCheck.ok) {
      appAlert('كلمة المرور الحالية غير صحيحة');
      return;
    }
    if (newPass.length < 4) {
      appAlert('كلمة المرور الجديدة يجب أن تكون 4 أحرف على الأقل');
      return;
    }
    if (newPass !== newConfirm) {
      appAlert('تأكيد كلمة المرور غير متطابق');
      return;
    }
    updateSettings({ profitPassword: await hashPassword(newPass) });
    appAlert('تم تغيير كلمة المرور بنجاح');
    setShowChange(false);
    setOldPass('');
    setNewPass('');
    setNewConfirm('');
  };

  const filteredInvoices = data.invoices.filter(inv => {
    if (fromDate && inv.date < fromDate) return false;
    if (toDate && inv.date > toDate) return false;
    return true;
  });

  const filteredReturns = activeReturns(data.returns).filter(r => (!fromDate || r.date >= fromDate) && (!toDate || r.date <= toDate));
  // مصدر واحد لكل أرقام الربح — نفس الدالة اللي المساعد وصفحة التقارير بيستخدموها
  const expensesTotal = totalExpenses(data.expenses, fromDate || undefined, toDate || undefined);
  const profit = applyExpensesToProfit(
    computeProfit(filteredInvoices, filteredReturns, data.products), expensesTotal);
  const sales = profit.sales;
  const cost = profit.cost;
  const discounts = filteredInvoices.reduce((s, i) => s + (i.discount || 0), 0);
  const returnsTotal = profit.returnsTotal;
  const returnsCost = profit.returnsCost;
  const unknownCostItemsTotal = profit.unknownItems;
  const costIsKnown = profit.known;
  const netProfit = profit.netProfit;
  // R31: كل عرض لصافي الربح من دالة واحدة — الجزء المعروف بيتحسب والمجهول بالوحدات
  const profitLabel = profitValueLabel(profit, formatCurrency);

  // إعداد أول مرة
  if (needsSetup) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <form onSubmit={handleSetup} className="bg-surface rounded-2xl p-8 shadow-soft border border-slate-100 dark:border-slate-700 w-full max-w-md space-y-4">
          <div className="text-center">
            <KeyRound className="w-12 h-12 text-secondary mx-auto mb-3" />
            <h2 className="text-xl font-bold">تعيين كلمة مرور الأرباح</h2>
            <p className="text-sm text-slate-500 mt-2">لأول مرة — اختر كلمة مرور لحماية صفحة الأرباح</p>
          </div>
          <input type="password" value={setupPass} onChange={e => setSetupPass(e.target.value)}
            placeholder="كلمة المرور الجديدة" required
            className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
          <input type="password" value={setupConfirm} onChange={e => setSetupConfirm(e.target.value)}
            placeholder="تأكيد كلمة المرور" required
            className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
          <button type="submit" className="w-full bg-secondary text-white py-2.5 rounded-xl font-medium">حفظ</button>
        </form>
      </div>
    );
  }

  if (!unlocked) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <form onSubmit={handleUnlock} className="bg-surface rounded-2xl p-8 shadow-soft border border-slate-100 dark:border-slate-700 w-full max-w-sm space-y-4">
          <div className="text-center">
            <Lock className="w-12 h-12 text-secondary mx-auto mb-3" />
            <h2 className="text-xl font-bold">صفحة الأرباح</h2>
            <p className="text-sm text-slate-500 mt-1">أدخل كلمة المرور للمتابعة</p>
          </div>
          <input type="password" value={password} onChange={e => setPassword(e.target.value)}
            placeholder="كلمة المرور" required autoFocus
            className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
          <button type="submit" className="w-full bg-secondary text-white py-2.5 rounded-xl font-medium">دخول</button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-2xl font-bold">الأرباح</h2>
          <p className="text-sm text-slate-500">الأقدم أولًا</p>
        </div>
        <button onClick={() => setShowChange(true)} className="text-sm px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800">
          تغيير كلمة المرور
        </button>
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
          <button onClick={() => { setFromDate(''); setToDate(''); }} className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-sm">مسح</button>
        )}
      </div>

      {invertedFilter && (
        <div data-testid="profits-inverted-filter" className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 text-sm text-amber-800 dark:text-amber-200">
          تاريخ «من» بعد «إلى»: الأرقام مش نتيجة — صحّح التواريخ.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[
          { label: 'إجمالي المبيعات', value: formatCurrency(sales), color: 'text-green-600 dark:text-green-400' },
          { label: 'تكلفة المبيعات', value: cost > 0 ? `${formatCurrency(cost)} (المعروف)` : 'غير معروف', color: 'text-orange-600 dark:text-orange-400' },
          { label: 'الخصومات', value: formatCurrency(discounts), color: 'text-slate-600 dark:text-slate-300' },
          { label: 'قيمة المرتجعات', value: formatCurrency(returnsTotal), color: 'text-red-500 dark:text-red-400' },
          { label: 'تكلفة المرتجعات (معكوسة)', value: returnsCost > 0 ? `${formatCurrency(returnsCost)} (المعروف)` : 'غير معروف', color: 'text-blue-600 dark:text-blue-400' },
          { label: 'المصروفات', value: formatCurrency(expensesTotal), color: 'text-red-500 dark:text-red-400' },
          { label: 'صافي الربح', value: profitLabel, color: netProfit >= 0 ? 'text-secondary' : 'text-red-500 dark:text-red-400' }
        ].map((c, i) => (
          <div key={i} className="bg-surface rounded-2xl p-5 shadow-soft border border-slate-100 dark:border-slate-700">
            <p className="text-sm text-slate-500">{c.label}</p>
            <p className={`text-xl font-bold mt-1 ${c.color}`}>{c.value}</p>
          </div>
        ))}
      </div>

      {!costIsKnown && (
        <div data-testid="profit-unknown-note" className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 text-sm text-amber-800 dark:text-amber-200">
          <p className="font-semibold mb-1">تكلفة غير معروفة</p>
          <p>فواتير قبل التحديث بلا تكلفة — الربح غير معروف، مش صفر.</p>
          <p className="mt-1 text-xs opacity-80">عدد البنود المتأثرة في الفترة دي: {unknownCostItemsTotal} — والوحدات مجهولة التكلفة: {profit.unknownQty} وحدة</p>
        </div>
      )}

      <div className="bg-surface rounded-2xl shadow-soft border border-slate-100 dark:border-slate-700 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800">
            <tr>
              <th className="text-right p-3">الفاتورة</th>
              <th className="text-right p-3">العميل</th>
              <th className="text-right p-3">التاريخ</th>
              <th className="text-right p-3">المبيعات</th>
              <th className="text-right p-3">التكلفة</th>
              <th className="text-right p-3">الربح</th>
            </tr>
          </thead>
          <tbody>
            {filteredInvoices.length === 0 ? (
              <tr><td colSpan={6} className="p-8 text-center text-slate-400">لا توجد فواتير في الفترة</td></tr>
            ) : filteredInvoices.slice(0, visibleCount).map(inv => {
              const costSummary = summarizeCost(inv.items, data.products);
              const invCost = costSummary.cost;
              const rowCostKnown = costSummary.unknownItems === 0;
              const invProfit = inv.total - invCost;
              return (
                <tr key={inv.id} className="border-t border-slate-100 dark:border-slate-700">
                  <td className="p-3 font-mono text-xs">{inv.number}</td>
                  <td className="p-3">{inv.customerName}</td>
                  <td className="p-3">{formatDate(inv.date)}</td>
                  <td className="p-3">{formatCurrency(inv.total)}</td>
                  <td className="p-3">{rowCostKnown ? formatCurrency(invCost) : (invCost > 0 ? `${formatCurrency(invCost)} (المعروف)` : 'غير معروف')}</td>
                  <td className={`p-3 font-bold ${!rowCostKnown ? 'text-slate-500' : invProfit >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500 dark:text-red-400'}`}>
                    {rowCostKnown ? formatCurrency(invProfit) : (() => {
                      // M-016: الجزء المعروف من ربح السطر بيتقال، مش «غير معروف» على الكل
                      const nets = invoiceLineNetsByIndex(inv as any);
                      let knownSalesRow = 0;
                      (inv.items || []).forEach((it: any, idx: number) => {
                        const d = itemCostDetail(it, data.products);
                        const qty = Number(it.quantity) || 0;
                        if (qty > 0) knownSalesRow += (nets.get(idx)?.net ?? (Number(it.total) || 0)) * Math.min(1, d.knownQty / qty);
                      });
                      return costSummary.knownQty > 0
                        ? `غير معروف (المعروف ${formatCurrency(Math.round((knownSalesRow - invCost) * 100) / 100)})`
                        : 'غير معروف';
                    })()}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-300 dark:border-slate-600 font-bold">
              <td className="p-3" colSpan={3}>إجمالي ربح المبيعات (قبل المرتجعات)</td>
              {/* M-016: المبيعات المعروفة ما تتخفيش ورا جهل التكلفة */}
              <td className="p-3">{formatCurrency(profit.sales)}</td>
              <td className="p-3">{costIsKnown ? formatCurrency(profit.cost) : (profit.cost > 0 ? `${formatCurrency(profit.cost)} (المعروف)` : 'غير معروف')}</td>
              <td className="p-3">{costIsKnown ? formatCurrency(profit.salesProfit) : (profit.hasKnownPart ? `غير معروف (المعروف ${formatCurrency(Math.round((profit.knownSales - profit.cost) * 100) / 100)})` : 'غير معروف')}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {filteredInvoices.length > visibleCount && (
        <div className="text-center">
          <button onClick={() => setVisibleCount(v => v + 50)} className="text-sm text-secondary font-medium hover:underline">
            تحميل المزيد ({filteredInvoices.length - visibleCount} متبقٍ)
          </button>
        </div>
      )}

      {/* سطر المصالحة ظاهر دائماً — لو التكلفة مجهولة يقول «غير معروف» وحجم الفجوة */}
      <div data-testid="profit-reconcile" className="bg-surface rounded-2xl p-4 shadow-soft border border-slate-100 dark:border-slate-700 text-sm text-slate-600 dark:text-slate-300">
        ربح المبيعات قبل المرتجعات: {costIsKnown ? formatCurrency(profit.salesProfit) : 'غير معروف'}
        {' — '}أثر المرتجعات: {costIsKnown ? formatCurrency(profit.returnsNet) : 'غير معروف'}
        {' — '}صافي الربح: {profitValueLabel(profit, formatCurrency)}{profit.known ? '' : ` — ${profit.unknownItems} صنف بلا تكلفة${profit.unknownInvoiceNumbers.length ? ' — في الفاتورة ' + profit.unknownInvoiceNumbers.join('، ') : ''}`}
      </div>

      {showChange && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <form onClick={e => e.stopPropagation()} onSubmit={handleChangePassword}
            className="bg-surface rounded-2xl p-6 w-full max-w-md shadow-xl space-y-4 border border-slate-200 dark:border-slate-600 my-6">
            <h3 className="text-lg font-bold">تغيير كلمة مرور الأرباح</h3>
            <input type="password" value={oldPass} onChange={e => setOldPass(e.target.value)}
              placeholder="كلمة المرور الحالية" required
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <input type="password" value={newPass} onChange={e => setNewPass(e.target.value)}
              placeholder="كلمة المرور الجديدة" required
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <input type="password" value={newConfirm} onChange={e => setNewConfirm(e.target.value)}
              placeholder="تأكيد كلمة المرور الجديدة" required
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <div className="flex gap-3">
              <button type="submit" className="flex-1 bg-secondary text-white py-2.5 rounded-xl font-medium">حفظ</button>
              <button type="button" onClick={() => setShowChange(false)} className="flex-1 bg-slate-100 dark:bg-slate-700 py-2.5 rounded-xl">إلغاء</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
