import React, { useState, useMemo } from 'react';
import { matchesSearch } from '../lib/searchNormalize';
import { Plus, Search, Trash2, Wallet } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { formatCurrency, formatDate , localDateString, formatBalance } from '../lib/utils';
import { appAlert, appConfirm } from '../lib/dialogs';
import NumberInput, { invalidMoneyText } from '../components/NumberInput';
import { customerBalance } from '../lib/statement';
import { buildInvoicePaymentIndex } from '../lib/invoicePayments';
import { openingBalanceRemaining } from '../lib/collectionAllocation';
import { activeCustomers } from '../lib/activeLists';

export default function Collections() {
  const { data, addCollection, deleteCollection } = useApp();
  // M-083: تحويل من فاتورة بلا أصناف — النموذج مفتوح معبأ
  // (من حالة التنقل مباشرة عشان الشاشة تشتغل بره Router في الحراس)
  const prefill = (() => { try { return (window.history.state as any)?.usr?.prefillCollection; } catch { return undefined; } })();
  const [search, setSearch] = useState('');
  const [show, setShow] = useState(!!prefill);
  const [customerId, setCustomerId] = useState(prefill?.customerId || '');
  // M-017: بحث منتقي العميل مطبّع (همزات/ة/ى/أرقام هاتف)
  const [customerSearch, setCustomerSearch] = useState(() => data.customers.find(c => c.id === prefill?.customerId)?.name || '');
  const [amount, setAmount] = useState(Number(prefill?.amount) || 0);
  const [date, setDate] = useState(prefill?.date || localDateString());
  const [notes, setNotes] = useState('');
  // R28: اختيار صريح — توزيع تلقائي على الفواتير، ولا دفعة مقدمة (رصيد دائن)
  const [mode, setMode] = useState<'auto' | 'advance' | 'invoice'>('auto');
  const [invoiceId, setInvoiceId] = useState('');
  // E1033: مفتاح نموذج الإضافة — يتولّد عند فتح النموذج ولا يتجدد بعد النجاح،
  // فالضغطة التانية المُنتظرة بنفس المفتاح ما تسجّلش سجلًا تانيًا.
  const [formRequestId, setFormRequestId] = useState(() => crypto.randomUUID());


  const list = data.collections
    .filter(c => matchesSearch(search, c.customerName, c.notes))
    .sort((a, b) => b.date.localeCompare(a.date));
  // U-12/U-28: فهرس متبقي واحد لخيارات الفواتير لا مسح لكل فاتورة
  const payIndex = useMemo(
    () => buildInvoicePaymentIndex(data.collections, data.returns as any, data.customerSettlements as any),
    [data.collections, data.returns, data.customerSettlements]);

  const submit = (e: React.FormEvent) => {
    // E194: خانة فلوس فيها نص مش رقم ⇒ الحفظ يترفض بدل ما يكمّل بالقيمة القديمة بصمت
    const badMoney = invalidMoneyText();
    if (badMoney) { appAlert(`«${badMoney}» مش رقم — صحّح الخانة قبل الحفظ.`); return; }
    e.preventDefault();
    const customer = data.customers.find(c => c.id === customerId);
    if (!customer || amount <= 0) {
      appAlert('اختر عميلاً وأدخل مبلغاً صحيحاً');
      return;
    }
    // B-11 (R38): المتجر بيرفض (خانتين عشريتين، مبلغ أكبر من المتبقي، تاريخ)
    // والشاشة كانت بتقفل النموذج وتفضّي الخانات على أي حال ⇒ الرسالة تظهر
    // والمبلغ اللي كتبه الموظف يضيع. القفل والتفريغ بعد نجاح الحفظ بس.
    if (mode === 'invoice' && !invoiceId) { appAlert('اختار الفاتورة اللي التحصيل عليها.'); return; }
    // E976 (E19): الدفعة المقدمة اختيار صريح، بس اللي بيخلق/يكبّر رصيدًا
    // دائنًا لازم تأكيد بيسمّي الأرقام — مش رصيد دائن صامت من دوسة غلط.
    // (التحصيل الحر بلا مقدمة فوق القابل للتوزيع المتجر بيرفضه أصلًا.)
    if (mode === 'advance') {
      const balBefore = customerBalance(customerId, data);
      const creditAfter = amount - balBefore;
      if (creditAfter > 0.005 && !appConfirm(
        `دفعة مقدمة ${formatCurrency(amount)} للعميل «${customer.name}».\n\n`
        + (balBefore > 0.005
          ? `مديونيته الحالية ${formatCurrency(balBefore)}، فالزيادة ${formatCurrency(creditAfter)} هتبقى رصيدًا دائنًا له والفواتير هتفضل مفتوحة.`
          : balBefore < -0.005
            ? `له رصيد دائن قائم ${formatCurrency(-balBefore)}، وهيبقى ${formatCurrency(creditAfter)} بعد الدفعة دي.`
            : `ماعليهوش مديونية، فالمبلغ كله هيبقى رصيدًا دائنًا له.`)
        + '\n\nتحب تكمل؟')) return;
    }
    const saved = addCollection(
      { customerId, customerName: customer.name, amount, date, notes, requestId: formRequestId, ...(mode === 'invoice' ? { invoiceId } : {}) } as any,
      { asAdvance: mode === 'advance' });
    if (saved !== true) return; // M-006: duplicate يفضل النموذج مفتوحًا
    setShow(false);
    setCustomerId('');
    setAmount(0);
    setNotes('');
    setInvoiceId('');
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">التحصيلات</h2>
          <p className="text-sm text-slate-500">{data.collections.length} تحصيل — الإجمالي {formatCurrency(data.collections.reduce((s, c) => s + c.amount, 0))}</p>
        </div>
        <button onClick={() => { setFormRequestId(crypto.randomUUID()); setShow(true); }} className="flex items-center gap-2 bg-secondary text-white px-4 py-2.5 rounded-xl font-medium hover:bg-emerald-600">
          <Plus className="w-4 h-4" /> تسجيل تحصيل
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="بحث..."
          className="w-full pr-10 pl-4 py-2.5 rounded-xl bg-surface border border-slate-200 dark:border-slate-700 outline-none focus:ring-2 focus:ring-secondary text-sm" />
      </div>

      <div className="bg-surface rounded-2xl shadow-soft border border-slate-100 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800">
            <tr>
              <th className="text-right p-4">العميل</th>
              <th className="text-right p-4">الفاتورة / الدفعة</th>
              <th className="text-right p-4">التاريخ</th>
              <th className="text-right p-4">المبلغ</th>
              <th className="text-right p-4">ملاحظات</th>
              <th className="text-right p-4">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr><td colSpan={6} className="p-8 text-center text-slate-400">لا توجد تحصيلات</td></tr>
            ) : list.map(c => (
              <tr key={c.id} className="border-t border-slate-100 dark:border-slate-700">
                <td className="p-4 font-medium flex items-center gap-2"><Wallet className="w-4 h-4 text-secondary" />{c.customerName}</td>
                <td className="p-4 text-slate-500">{(() => {
                  const inv = (c as any).invoiceId ? data.invoices.find(i => i.id === (c as any).invoiceId) : null;
                  if (inv) return `فاتورة ${inv.number}`;
                  if ((c as any).openingSettlement) return 'سداد رصيد افتتاحي';
                  if ((c as any).batchId) return `دفعة موزعة (${String((c as any).batchId).slice(0, 8)})`;
                  return 'دفعة مقدمة/على الحساب';
                })()}</td>
                <td className="p-4">{formatDate(c.date)}</td>
                <td className="p-4 font-bold text-secondary">{formatCurrency(c.amount)}</td>
                <td className="p-4 text-slate-500">{c.notes || '—'}</td>
                <td className="p-4">
                  <button onClick={() => deleteCollection(c.id)} className="p-2.5 ms-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-red-50">
                    <Trash2 className="w-4 h-4 text-danger" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {show && (
        <div className="fixed inset-0 bg-black/40 z-40 flex items-center justify-center p-4 overflow-y-auto" >
          <form onClick={e => e.stopPropagation()} onSubmit={submit} className="bg-surface rounded-2xl p-6 w-full max-w-md shadow-xl space-y-4 my-6">
            <h3 className="text-lg font-bold">تسجيل تحصيل</h3>
            <input value={customerSearch} onChange={e => setCustomerSearch(e.target.value)}
              placeholder="ابحث عن العميل بالاسم أو الهاتف..."
              data-testid="collections-customer-search"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <select required value={customerId} onChange={e => setCustomerId(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary">
              <option value="">اختر العميل</option>
              {activeCustomers(data)
                .filter(c => matchesSearch(customerSearch, c.name, c.phone))
                .map(c => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` — ${c.phone}` : ''}</option>)}
            </select>
            <NumberInput min={0.01} step={0.01} required value={amount} onChange={setAmount}
              placeholder="المبلغ" className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <input type="date" value={date} onChange={e => setDate(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />
            {/* R28: اختيار صريح بدل التخمين — تحصيل على الفواتير ولا دفعة مقدمة */}
            <label className="block text-sm">
              <span className="text-slate-500 mb-1 block">نوع التحصيل</span>
              <select value={mode} onChange={e => setMode(e.target.value as 'auto' | 'advance' | 'invoice')}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary">
                <option value="auto">على الافتتاحي والفواتير (الأقدم أولاً)</option>
                <option value="invoice">على فاتورة بعينها</option>
                <option value="advance">دفعة مقدمة (رصيد دائن للعميل)</option>
              </select>
            </label>
            {mode === 'invoice' && (
              <select required value={invoiceId} onChange={e => setInvoiceId(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary">
                <option value="">اختار الفاتورة</option>
                {data.invoices.filter(i => i.customerId === customerId)
                  .map(i => ({ i, rem: payIndex.remaining(i as any) }))
                  .filter(x => x.rem > 0.005)
                  .map(({ i, rem }) => <option key={i.id} value={i.id}>{i.number} — {formatDate(i.date)} — متبقي {formatCurrency(rem)}</option>)}
              </select>
            )}
            {customerId && (() => {
              const cust = data.customers.find(c => c.id === customerId);
              const bal = customerBalance(customerId, data);
              const openingRem = openingBalanceRemaining(cust as any, data.collections);
              return (
                <p className="text-xs text-slate-500">
                  {/* M-010/M-017: رصيد قبل/بعد من نفس دالة الرصيد، بتسمية صريحة */}
                  رصيد العميل قبل الدفعة: {formatBalance(bal, { debit: 'مديونية عليه', credit: 'رصيد دائن له', zero: 'مسدد' })}
                  {amount > 0 ? ` — وبعد الدفعة: ${formatBalance(Math.round((bal - amount) * 100) / 100, { debit: 'مديونية عليه', credit: 'رصيد دائن له', zero: 'مسدد' })}` : ''}
                  {openingRem > 0.005 ? ` — منها افتتاحي متبقي ${formatCurrency(openingRem)}` : ''}
                  {bal < -0.005 && mode !== 'advance' ? ' — التحصيل على الفواتير هيكبّر الرصيد الدائن وهيطلب تأكيد.' : ''}
                </p>
              );
            })()}
            {mode === 'advance' && (() => {
              // R30: الرصيد الافتتاحي مش رصيد دائن — التنبيه يفرّق بين الحالتين
              const cust = data.customers.find(c => c.id === customerId);
              const hasOpenInvoices = data.invoices.some(i => i.customerId === customerId);
              const opening = openingBalanceRemaining(cust as any, data.collections);
              return (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  {!hasOpenInvoices && opening > 0
                    ? `المبلغ هيتسدد من الرصيد الافتتاحي للعميل (${opening}) — مش هيتحول رصيد دائن إلا لو زاد عليه.`
                    : 'الفواتير هتفضل مفتوحة، والمبلغ هيتسجل رصيد دائن للعميل.'}
                </p>
              );
            })()}
            <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="ملاحظات" rows={2}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />
            <div className="flex gap-3">
              <button type="submit" className="flex-1 bg-secondary text-white py-2.5 rounded-xl font-medium">حفظ</button>
              <button type="button" onClick={() => setShow(false)} className="flex-1 bg-slate-100 dark:bg-slate-700 py-2.5 rounded-xl">إلغاء</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
