import { useEffect, useRef, useState } from 'react';
import { matchesSearch } from '../lib/searchNormalize';
import { useNavigate } from 'react-router-dom';
import { Plus, Trash2, ArrowRight } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { searchProducts } from '../lib/productSearch';
import activeCustomers from '../lib/customerList';
import { formatCurrency, localDateString, normalizeDateStr, MIN_QUANTITY} from '../lib/utils';
import { stockShortages, stockShortageWarning } from '../lib/stockValue';
import type { InvoiceItem } from '../types';
import { appAlert, appConfirm } from '../lib/dialogs';
import NumberInput, { invalidMoneyText } from '../components/NumberInput';
import {
  loadInvoiceDraft, saveInvoiceDraft, clearInvoiceDraft,
  hasUnsavedInvoiceLines, type InvoiceDraft
} from '../lib/invoiceDraft';
import { installAndroidBackHandler } from '../lib/androidBack';

export default function NewInvoice() {
  const { data, addInvoice, addProduct } = useApp();
  const navigate = useNavigate();

  const [customerSearch, setCustomerSearch] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [date, setDate] = useState(localDateString());
  const [discount, setDiscount] = useState(0);
  const [paidNow, setPaidNow] = useState(0);
  const [paidDate, setPaidDate] = useState(localDateString());
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  // U-10: مسودة دائمة مشفّرة بنفس requestId — بترجع بعد قفل/خلفية/انتهاء
  const [draftReady, setDraftReady] = useState(false);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const restoredRef = useRef(false);
  // معرّف ثابت لهذا النموذج: لو وصلت دوسة ثانية، المتجر يرفضها كتكرار
  const requestIdRef = useRef<string>(crypto.randomUUID());

  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [showProductList, setShowProductList] = useState(false);
  const [showCustomerList, setShowCustomerList] = useState(false);
  const [qty, setQty] = useState(1);
  const [unitPrice, setUnitPrice] = useState(0);

  useEffect(() => {
    let alive = true;
    loadInvoiceDraft().then(d => {
      if (!alive) return;
      if (d && !restoredRef.current) {
        restoredRef.current = true;
        requestIdRef.current = d.requestId;
        setCustomerId(d.customerId); setCustomerName(d.customerName);
        setCustomerSearch(d.customerSearch || d.customerName);
        if (d.date) setDate(d.date);
        setDiscount(d.discount); setPaidNow(d.paidNow);
        if (d.paidDate) setPaidDate(d.paidDate);
        setNotes(d.notes); setItems(d.items);
        setProductSearch(d.productSearch); setSelectedProductId(d.selectedProductId);
        setQty(d.qty); setUnitPrice(d.unitPrice);
        setRestoredDraft(true);
      }
      setDraftReady(true);
    }).catch(() => { if (alive) setDraftReady(true); });
    return () => { alive = false; };
  }, []);

  const currentDraft = (): InvoiceDraft => ({
    v: 1, requestId: requestIdRef.current, savedAt: new Date().toISOString(),
    customerId, customerName, customerSearch, date, discount, paidNow,
    paidDate, notes, items, productSearch, selectedProductId, qty, unitPrice
  });
  const draftRef = useRef(currentDraft);
  draftRef.current = currentDraft;

  // حفظ تلقائي مؤجل قصير — كل تغيير، بلا خطوة من صاحب المحل
  useEffect(() => {
    if (!draftReady) return;
    const timer = setTimeout(() => { void saveInvoiceDraft(draftRef.current()); }, 250);
    (timer as any)?.unref?.();
    return () => clearTimeout(timer);
  }, [draftReady, customerId, customerName, customerSearch, date, discount,
      paidNow, paidDate, notes, items, productSearch, selectedProductId, qty, unitPrice]);

  // U-11: خروج بتأكيد عند سطور غير محفوظة بس؛ فارغ/محفوظ خروج مباشر.
  // التأكيد = إلغاء صريح فالمسودة تتمسح؛ الرفض = البقاء والمسودة محفوظة.
  const leaveInvoice = (): boolean => {
    if (hasUnsavedInvoiceLines(draftRef.current())) {
      if (!appConfirm('فيه سطور فاتورة مش محفوظة.\nتخرج وتلغي المسودة؟')) return true;
      clearInvoiceDraft();
    }
    navigate('/invoices');
    return true;
  };
  const leaveRef = useRef(leaveInvoice);
  leaveRef.current = leaveInvoice;
  useEffect(() => installAndroidBackHandler(() => leaveRef.current()), []);

  const discardDraft = () => {
    if (!appConfirm('مسح المسودة المحفوظة وبدء فاتورة فاضية؟')) return;
    clearInvoiceDraft();
    requestIdRef.current = crypto.randomUUID();
    setCustomerId(''); setCustomerName(''); setCustomerSearch('');
    setDiscount(0); setPaidNow(0); setNotes(''); setItems([]);
    setProductSearch(''); setSelectedProductId(''); setQty(1); setUnitPrice(0);
    setRestoredDraft(false);
  };

  const customersFiltered = activeCustomers(data.customers).filter(c =>
    matchesSearch(customerSearch, c.name, c.phone)
  ).slice(0, 8);

  // E105: الأصناف الموقوفة مايظهرش في فواتير جديدة (تاريخها بيفضل زي ما هو)
  const productsFiltered = searchProducts(data.products, productSearch);
  const [pendingQuickAdd, setPendingQuickAdd] = useState('');
  // E1033: مفتاح إضافة الصنف السريعة — ضغطة مزدوجة = صنف واحد
  const [quickAddRequestId, setQuickAddRequestId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    if (!pendingQuickAdd) return;
    const created = data.products.find(p => p.name.trim() === pendingQuickAdd);
    if (created) {
      setSelectedProductId(created.id);
      setProductSearch(created.name);
      setShowProductList(false);
      setPendingQuickAdd('');
    }
  }, [data.products, pendingQuickAdd]);
  const quickAddProduct = () => {
    const name = productSearch.trim();
    if (!name) return;
    if (!(unitPrice > 0)) { appAlert('أدخل سعر البيع أولاً'); return; }
    const saved = addProduct({
      name, activeIngredient: '', company: '', minStock: 0, tradeName: '',
      concentration: '', unit: 'عبوة', purchasePrice: 0, salePrice: unitPrice,
      category: 'insecticide' as const, notes: '', requestId: quickAddRequestId
    } as any);
    if (saved === true) { setPendingQuickAdd(name); setQuickAddRequestId(crypto.randomUUID()); }
  };

  const subtotal = items.reduce((s, i) => s + i.total, 0);
  const total = Math.max(0, subtotal - discount);

  const pickCustomer = (id: string, name: string) => {
    setCustomerId(id);
    setCustomerName(name);
    setCustomerSearch(name);
    setShowCustomerList(false);
  };

  const pickProduct = (id: string, name: string, salePrice: number) => {
    setSelectedProductId(id);
    setProductSearch(name);
    setUnitPrice(salePrice || 0);
    setShowProductList(false);
  };

  const addLine = () => {
    const badAdd = invalidMoneyText();
    if (badAdd) { appAlert(`«${badAdd}» مش رقم — صحّح الخانة قبل الإضافة.`); return; }
    const product = data.products.find(p => p.id === selectedProductId);
    if (!product) {
      appAlert('اختر صنفاً من نتائج البحث');
      return;
    }
    if (qty <= 0) {
      appAlert('أدخل عدد العبوات المباعة');
      return;
    }
    // M-013: سعر صفر بيترفض وقت الإضافة مش وقت الحفظ
    if (!(unitPrice > 0)) {
      appAlert('أدخل سعر بيع أكبر من صفر — مفيش سطر بسعر صفر.');
      return;
    }
    // البيع أكتر من المخزون مسموح (قرار المالك ١١ ديسمبر، منقول للهاتف ١٣ ديسمبر):
    // كان هنا رفض بلا سؤال، فمحل باع صنف مخزونه في البرنامج أقل من المباع ما كانش
    // يقدر يسجّل البيعة. التحذير بيسأل ويسمّي المتاح والمطلوب والفرق.
    const existing = items.find(i => i.productId === product.id && i.unitPrice === unitPrice);
    const candidate: InvoiceItem[] = existing
      ? items.map(i =>
          i.productId === product.id && i.unitPrice === unitPrice
            ? { ...i, quantity: existing.quantity + qty, total: (existing.quantity + qty) * unitPrice }
            : i
        )
      : [...items, {
          productId: product.id,
          productName: product.name,
          quantity: qty,
          unitPrice,
          total: qty * unitPrice
        }];
    const shortage = stockShortageWarning(stockShortages(candidate, data.products, data.inventoryLayers, normalizeDateStr(date) || undefined));
    if (shortage && !appConfirm(shortage)) return;
    setItems(candidate);
    setSelectedProductId('');
    setProductSearch('');
    setShowProductList(false);
    setQty(1);
    setUnitPrice(0);
  };

  const handleSave = () => {
    // R31 (A-06): تاريخ فاضي أو غير صالح مايتحفظش
    const safeDate = normalizeDateStr(date);
    if (!safeDate) { appAlert('التاريخ مش صالح. اختار تاريخ صحيح قبل الحفظ.'); return; }
    // E194: خانة فلوس فيها نص مش رقم ⇒ الحفظ يترفض بدل ما يكمّل بالقيمة القديمة بصمت
    const badMoney = invalidMoneyText();
    if (badMoney) { appAlert(`«${badMoney}» مش رقم — صحّح الخانة قبل الحفظ.`); return; }
    if (submitting) return;
    if (!customerId) {
      appAlert('اختر العميل');
      return;
    }

    // M-012: خصم أكبر من المجموع بيترفض قبل أي تأكيد/حفظ
    if (discount > subtotal + 0.005) {
      appAlert(`الخصم (${discount}) أكبر من مجموع الفاتورة (${subtotal}) — صحّح الخصم قبل الحفظ.`);
      return;
    }
    if (items.length === 0 && paidNow <= 0) {
      appAlert('أدخل أصنافاً أو مبلغاً مسدداً على الأقل');
      return;
    }

    if (items.length === 0 && paidNow > 0) {
      // M-083: تحويل معبأ بالعميل والمبلغ والتاريخ، مش تأكيد ثم رفض
      if (!appConfirm('مفيش أصناف — المبلغ ده تحصيل من العميل.\nنفتح التحصيلات معبأة بيه؟')) return;
      navigate('/collections', { state: { prefillCollection: { customerId, amount: paidNow, date: paidDate } } });
      return;
    }

    if (items.length > 0 && paidNow <= 0) {
      if (!appConfirm('أنت لم تدخل مبلغاً مسدداً.\nهل تريد الاستمرار؟')) return;
    }

    setSubmitting(true);
    let ok = false;
    try {
      ok = addInvoice({
        customerId,
        customerName,
        items,
        subtotal,
        discount,
        total,
        notes,
        date: safeDate
      }, paidNow > 0 ? paidNow : 0, { requestId: requestIdRef.current, paidDate: paidNow > 0 ? paidDate : undefined });
    } finally {
      // في حالة النجاح ننتقل لصفحة الفواتير؛ في حالة الرفض نعيد الزر ليعمل
      if (!ok) setSubmitting(false);
    }

    if (ok) {
      clearInvoiceDraft();
      // استعادة التركيز قبل التنقل (إلكترون)
      document.body.style.pointerEvents = 'auto';
      navigate('/invoices');
    }
  };

  if (!draftReady) {
    return <p className="p-6 text-center text-slate-500" data-testid="invoice-draft-loading">جاري فتح الفاتورة…</p>;
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center gap-3">
        <button onClick={leaveInvoice} data-testid="invoice-back" className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
          <ArrowRight className="w-5 h-5" />
        </button>
        <div>
          <h2 className="text-2xl font-bold">فاتورة بيع جديدة</h2>
        </div>
      </div>

      {restoredDraft && (
        <div data-testid="invoice-draft-banner" className="rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-900/30 dark:border-amber-700 p-4 flex flex-wrap items-center gap-3 text-sm">
          <span className="flex-1">مسودة فاتورة محفوظة رجعت زي ما كانت ({items.length} سطر) — كمّل وحفظ، أو امسحها وابدأ من جديد.</span>
          <button type="button" onClick={discardDraft} data-testid="invoice-draft-discard"
            className="px-4 py-2 rounded-xl bg-amber-600 text-white font-bold">مسح المسودة</button>
        </div>
      )}

      <div className="bg-surface rounded-2xl p-6 shadow-soft border border-slate-100 dark:border-slate-700 space-y-5">
        <div className="relative">
          <label className="text-sm font-medium mb-1 block">العميل</label>
          <input
            value={customerSearch}
            onChange={e => { setCustomerSearch(e.target.value); setCustomerId(''); setShowCustomerList(true); }}
            onFocus={() => setShowCustomerList(true)}
            placeholder="ابحث باسم العميل أو رقم الهاتف..."
            className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary"
          />
          {showCustomerList && customerSearch && !customerId && customersFiltered.length > 0 && (
            <div className="absolute z-20 mt-1 w-full bg-surface border border-slate-200 dark:border-slate-600 rounded-xl shadow-lg max-h-44 overflow-y-auto">
              {customersFiltered.map(c => (
                <button key={c.id} type="button" onMouseDown={e => { e.preventDefault(); pickCustomer(c.id, c.name); }}
                  className="w-full text-right px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm">
                  {c.name} {c.phone ? `— ${c.phone}` : ''}
                </button>
              ))}
            </div>
          )}
          {customerId && <p className="text-xs text-secondary mt-1">تم اختيار: {customerName}</p>}
        </div>

        <input type="date" value={date} onChange={e => setDate(e.target.value)}
          className="w-full max-w-xs px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />

        <div className="border border-slate-200 dark:border-slate-600 rounded-xl p-4 space-y-3">
          <p className="text-sm font-medium">أصناف الفاتورة</p>
          <div className="relative">
            <input
              value={productSearch}
              onChange={e => { setProductSearch(e.target.value); setSelectedProductId(''); setShowProductList(true); }}
              onFocus={() => setShowProductList(true)}
              placeholder="اكتب أول حرف من اسم الصنف..."
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary text-sm"
            />
            {showProductList && productSearch && !selectedProductId && productsFiltered.length > 0 && (
              <div className="absolute z-20 mt-1 w-full bg-surface border border-slate-200 dark:border-slate-600 rounded-xl shadow-lg max-h-44 overflow-y-auto">
                {productsFiltered.map(p => (
                  <button key={p.id} type="button" onMouseDown={e => { e.preventDefault(); pickProduct(p.id, p.name, p.salePrice); }}
                    className="w-full text-right px-4 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm">
                    {p.name} — {formatCurrency(p.salePrice)} — مخزون: {p.currentStock}
                  </button>
                ))}
              </div>
            )}
            {showProductList && productSearch.trim() && !selectedProductId && productsFiltered.length === 0 && (
              <button type="button" data-testid="invoice-quick-add-product" onMouseDown={e => { e.preventDefault(); quickAddProduct(); }}
                className="absolute z-20 mt-1 w-full text-right px-4 py-2.5 bg-surface border border-slate-200 dark:border-slate-600 rounded-xl shadow-lg text-sm font-bold text-secondary">
                + إضافة «{productSearch.trim()}» صنفًا جديدًا بسعر البيع المدخل
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <NumberInput min={MIN_QUANTITY} value={qty} onChange={setQty}
              placeholder="عدد العبوات" className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none" />
            <NumberInput min={0} step={0.01} value={unitPrice} onChange={setUnitPrice}
              placeholder="سعر البيع للعبوة" className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none" />
            <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 text-sm flex items-center">
              إجمالي السطر: {formatCurrency(qty * unitPrice)}
            </div>
            <button type="button" onClick={addLine} className="bg-secondary text-white rounded-xl text-sm font-medium flex items-center justify-center gap-1">
              <Plus className="w-4 h-4" /> إضافة صنف
            </button>
          </div>

          {items.length > 0 && (
            <div className="overflow-x-auto">
            <table className="w-full text-sm mt-2">
              <thead className="bg-slate-50 dark:bg-slate-800">
                <tr>
                  <th className="text-right p-2">الصنف</th>
                  <th className="text-right p-2">العدد</th>
                  <th className="text-right p-2">سعر البيع</th>
                  <th className="text-right p-2">الإجمالي</th>
                  <th className="p-2"></th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, idx) => (
                  <tr key={`${item.productId}-${idx}`} className="border-t border-slate-100 dark:border-slate-700">
                    <td className="p-2">{item.productName}</td>
                    <td className="p-2">{item.quantity}</td>
                    <td className="p-2">{formatCurrency(item.unitPrice)}</td>
                    <td className="p-2 font-medium">{formatCurrency(item.total)}</td>
                    <td className="p-2">
                      <button type="button" onClick={() => setItems(items.filter((_, i) => i !== idx))} className="p-1 hover:bg-red-50 dark:hover:bg-red-900/30 rounded">
                        <Trash2 className="w-4 h-4 text-danger" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-4 items-end justify-between">
          <div className="space-y-2">
            <NumberInput min={0} step={0.01} value={discount} onChange={setDiscount}
              placeholder="الخصم (إن وجد)" className="w-40 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />
            <NumberInput min={0} step={0.01} value={paidNow} onChange={setPaidNow}
              placeholder="المبلغ المسدد من العميل الآن" className="w-56 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none block" />
            {paidNow > 0 && (
              <label className="block text-xs text-slate-500">تاريخ الدفع
                <input type="date" value={paidDate} onChange={e => setPaidDate(e.target.value)}
                  className="mt-1 w-56 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none block text-sm" />
              </label>
            )}
          </div>
          <div className="text-left space-y-1">
            <div className="text-sm text-slate-500">عدد الأصناف: {items.length}</div>
            <div className="text-sm text-slate-500">المجموع: {formatCurrency(subtotal)}</div>
            {discount > subtotal + 0.005 && (
              <div data-testid="discount-over-subtotal" className="text-sm font-bold text-red-600 dark:text-red-400">
                الخصم أكبر من المجموع — الصافي مش صفر، صحّح الخصم قبل الحفظ.
              </div>
            )}
            <div className="text-xl font-bold text-secondary">الصافي: {formatCurrency(total)}</div>
          </div>
        </div>

        <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="ملاحظات الفاتورة"
          rows={2} className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />

        <div className="flex gap-3">
          <button onClick={handleSave} disabled={submitting} className="flex-1 bg-secondary text-white py-3 rounded-xl font-medium hover:bg-emerald-600 disabled:opacity-60 disabled:cursor-not-allowed">
            {submitting ? 'جاري الحفظ...' : 'حفظ فاتورة البيع'}
          </button>
          <button onClick={leaveInvoice} data-testid="invoice-cancel" className="px-6 bg-slate-100 dark:bg-slate-700 py-3 rounded-xl">إلغاء</button>
        </div>
      </div>
    </div>
  );
}
