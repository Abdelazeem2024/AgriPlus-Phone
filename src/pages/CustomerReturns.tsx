import { activeReturns, cancelledReturnLabel } from '../lib/returns';
import { matchesSearch } from '../lib/searchNormalize';
import { useState, useRef } from 'react';
import { Plus, Search, Trash2, RotateCcw } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { formatCurrency, formatDate , localDateString, MIN_QUANTITY, getDisplayCurrency} from '../lib/utils';
import type { InvoiceItem } from '../types';
import { appAlert, appConfirm } from '../lib/dialogs';
import { buildReturnSave, availableRoomForLine, returnedByLine, lastCustomerSalePrice, unlinkReturnItems, unlinkedReturnCaps } from '../lib/returnPricing';
import { moneyOverLimit, qtyOverLimit, moneyLimitMessage, MAX_QUANTITY } from '../lib/limits';
import SearchSelect from '../components/SearchSelect';
import NumberInput, { invalidMoneyText } from '../components/NumberInput';
import { activeProducts, activeCustomers } from '../lib/activeLists';
import { useProfitGateLocked, PROFIT_MASKED_VALUE } from '../lib/profitGate';

/**
 * مرتجعات العملاء:
 * عند إرجاع جزء من فاتورة بيع، يتم:
 * - إعادة الكمية إلى المخزون
 * - خصم قيمة المرتجع من رصيد العميل (المبيعات - التحصيلات - المرتجعات)
 */
export default function CustomerReturns() {
  const { data, addReturn, updateReturn, deleteReturn, cancelReturn, resolveCancelledReturnCash } = useApp();
  // U-04 (فئة كل أسطح التكلفة): تكلفة المرتجع على بوابة الأرباح
  const profitLocked = useProfitGateLocked(data.settings);
  const [search, setSearch] = useState('');
  // إلغاء المرتجع: بناخد السبب قبل التنفيذ، والصف بيفضل في السجل موسوم
  const [cancelDraft, setCancelDraft] = useState<{ id: string; reason: string; cashReturned?: boolean; cashReturnedAmount?: number } | null>(null);
  const [reviewDraft, setReviewDraft] = useState<{ id: string; returnedAmount: number } | null>(null);
  const [showForm, setShowForm] = useState(false);
  // 1.7.48: تعديل مرتجع قائم بنفس النموذج معبّأ — السقوف/المعاينة بلا القديم
  const [editingId, setEditingId] = useState<string | null>(null);
  const effectiveReturns = data.returns.filter((r: any) => r.id !== editingId);
  // مفتاح واحد للنموذج: دوسة مزدوجة على الحفظ ما تعملش مرتجعين (E24)
  const requestIdRef = useRef<string>(crypto.randomUUID());

  const [customerId, setCustomerId] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [date, setDate] = useState(localDateString());
  const [notes, setNotes] = useState('');
  // المبلغ اللي اتدفع نقداً للعميل مع المرتجع (E24)
  const [refundAmount, setRefundAmount] = useState(0);
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [showProductList, setShowProductList] = useState(false);
  const [qty, setQty] = useState(1);
  // 1.7.46 (قاعدة المالك): سعر وحدة غير المرتبط من آخر فاتورة بيع للعميل
  // معروضًا في خانة قابلة للتعديل مع مصدره، وبلا فاتورة سابقة قيمة يدوية
  // إجبارية — لا سعر بيع اليوم ولا حفظ بصفر.
  const [unitPrice, setUnitPrice] = useState(0);
  const [priceSource, setPriceSource] = useState('');
  const [priceSourceInvoice, setPriceSourceInvoice] = useState<{ number: string; date: string } | null>(null);
  const [suggestedPrice, setSuggestedPrice] = useState(0);
  const [priceEdited, setPriceEdited] = useState(false);
  const clearPriceSuggestion = () => { setUnitPrice(0); setPriceSource(''); setPriceSourceInvoice(null); setSuggestedPrice(0); setPriceEdited(false); };
  const suggestPrice = (custId: string, productId: string, asOf: string = date) => {
    if (!custId) {
      clearPriceSuggestion();
      setPriceSource('اختر العميل أولًا ليأتي السعر من آخر فاتورة بيع له، أو اكتبه يدويًا — لن يُحفظ بسعر فارغ أو صفر.');
      return;
    }
    // حدّ تاريخ المرتجع: فاتورة بعده لا تُقترح
    const last = lastCustomerSalePrice(data.invoices as any, custId, productId, asOf);
    if (last) {
      // السقف الباقي بعد مرتجعات سابقة: الاقتراح قابل للحفظ أو منبّهًا به
      const caps = unlinkedReturnCaps(
        data.invoices.filter((i: any) => i.customerId === custId && i.dataDamaged !== true) as any,
        effectiveReturns.filter((r: any) => r.customerId === custId && !r.cancelledAt && r.dataDamaged !== true) as any,
        [{ productId, productName: '', quantity: qty, unitPrice: last.unitPrice, total: qty * last.unitPrice } as any], asOf);
      const cap = caps[0];
      let shown = last.unitPrice;
      let capNote = '';
      if (cap && qty > 0 && last.unitPrice * qty > cap.maxValue + 0.005) {
        shown = Math.floor((cap.maxValue / qty) * 100) / 100;
        capNote = ` تنبيه: آخر فاتورة مستنفدة جزئيًا بالمرتجعات — السقف الباقي للكمية ${cap.maxValue.toFixed(2)} ${getDisplayCurrency()}، فالسعر المعروض ${shown.toFixed(2)} قابل للحفظ (المقترح الأصلي ${last.unitPrice.toFixed(2)} كان هيترفض).`;
      }
      setUnitPrice(shown);
      setSuggestedPrice(shown);
      setPriceEdited(shown !== last.unitPrice);
      setPriceSourceInvoice({ number: last.invoiceNumber, date: last.date });
      setPriceSource(`سعر الوحدة من آخر فاتورة بيع للعميل (${last.invoiceNumber}${last.date ? ` — ${formatDate(last.date)}` : ''}) — أكّده أو عدّله قبل الحفظ.${capNote}`);
    } else {
      clearPriceSuggestion();
      setPriceSource('لا توجد فاتورة بيع سابقة لهذا العميل لهذا الصنف — اكتب سعر الوحدة يدويًا، ولن يُحفظ المرتجع من دونه.');
    }
  };

  const returnsList = data.returns.filter(r =>
    matchesSearch(search, r.customerName, r.notes)
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const customerInvoices = data.invoices.filter(i => i.customerId === customerId);
  const selectedInvoice = data.invoices.find(i => i.id === invoiceId);

  const filteredProducts = activeProducts(data).filter(p =>
    matchesSearch(productSearch, p.name, p.tradeName)
  ).slice(0, 8);

  const addItem = () => {
    // نص غير رقمي فوق الاقتراح لا يُبتلع: الإضافة ترفض وتبقي الخطأ ظاهرًا
    const badText = invalidMoneyText();
    if (badText) { appAlert(`«${badText}» مش رقم — صحّح خانة السعر/الكمية قبل الإضافة.`); return; }
    if (qtyInvalid) { appAlert(`«${qtyInvalid}» مش رقم — اكتب الكمية بالأرقام.`); return; }
    const product = data.products.find(p => p.id === selectedProductId);
    if (!product) { appAlert('اختر صنفاً من نتائج البحث'); return; }
    if (!(qty > 0)) { appAlert('أدخل كمية أكبر من صفر.'); return; }
    // AGP-190 (r53): الشاشة كانت بتدمج بنفس `productId` وتاخد سعر **أول** سطر
    // وسقفه. فاتورة بسطرين لنفس الصنف (5@100 و3@90) كانت بتتحوّل لسطر واحد
    // «× 1 — 100.00» وسقف ٥ بدل ٨. البند بقى مربوط بسطر الفاتورة (lineIndex):
    // الدمج بس لما يكون نفس السطر، والسعر والسقف من السطر نفسه.
    const invLines = (selectedInvoice?.items || []) as any[];
    // AGP-127 (P-076 / B-15): «المتاح» بقى من دالة واحدة قابلة للاختبار:
    // كمية السطر − بنود النموذج − المرتجعات السارية المحفوظة على نفس السطر.
    const takenOn = (idx: number) => (Number(invLines[idx]?.quantity) || 0)
      - availableRoomForLine(Number(invLines[idx]?.quantity) || 0, items as any, effectiveReturns as any, selectedInvoice?.id, idx, selectedInvoice as any);
    let lineIndex: number | undefined;
    let invItem: any = null;
    let addQty = qty;
    for (let i = 0; i < invLines.length; i++) {
      const line = invLines[i];
      if (line.productId !== product.id) continue;
      const room = (Number(line.quantity) || 0) - takenOn(i);
      if (room <= 0.00001) continue;
      lineIndex = i; invItem = line;
      if (addQty > room + 0.00001) {
        // الكمية أكبر من المتاح في السطر ده — بناخد المتاح بس ونقول للمستخدم
        appAlert(`السطر ده من الفاتورة فيه ${room} وحدة متاحة للإرجاع — هنضيف ${room}، ولو عايز ترجّع أكتر ضيف تاني (بيتوزّع على السطر التالي).`);
        addQty = room;
      }
      break;
    }

    // AGP-127 (P-076 / B-15): الدمج كان بيضيف **الكمية المطلوبة كاملة** مش
    // المقصوصة على المتاح. سطر فاتورة ٥ وفيه بند ٤ وإضافة ٣ ⇒ التنبيه يقول
    // «هنضيف ١» والبند يصير ٧ (أكبر من سطر الفاتورة). الدمج بقى بـaddQty.
    // 1.7.46: غير المرتبط بلا سعر مؤكد/يدوي أكبر من صفر لا يُضاف أصلًا
    if (!selectedInvoice && !(unitPrice > 0)) {
      appAlert('اكتب سعر وحدة المرتجع أولًا — من آخر فاتورة بيع للعميل أو يدويًا. لن يُحفظ بسعر فارغ أو صفر.');
      return;
    }
    if (qtyOverLimit(qty)) { appAlert(`الكمية (${qty}) أكبر من الحد المسموح (${MAX_QUANTITY}).`); return; }
    if (!selectedInvoice && (moneyOverLimit(unitPrice) || moneyOverLimit(unitPrice * qty))) {
      appAlert(moneyLimitMessage('سعر/قيمة المرتجع', moneyOverLimit(unitPrice) ? unitPrice : unitPrice * qty));
      return;
    }
    // سقف باقٍ قبل الإضافة (كمية تغيّرت بعد الاقتراح مثلًا)
    if (!selectedInvoice && customerId) {
      const caps = unlinkedReturnCaps(
        data.invoices.filter((i: any) => i.customerId === customerId && i.dataDamaged !== true) as any,
        effectiveReturns.filter((r: any) => r.customerId === customerId && !r.cancelledAt && r.dataDamaged !== true) as any,
        [...items.filter((i: any) => i.productId === product.id),
         { productId: product.id, productName: product.name, quantity: qty, unitPrice, total: qty * unitPrice } as any], date);
      const cap = caps[0];
      const hasHistory = data.invoices.some((i: any) => i.customerId === customerId && i.dataDamaged !== true
        && String(i.date || '').slice(0, 10) <= date && (i.items || []).some((ii: any) => ii.productId === product.id));
      if (hasHistory && cap && (cap.requestedQty > cap.availableQty + 0.00001 || cap.requestedValue > cap.maxValue + 0.005)) {
        appAlert(`السقف الباقي لـ«${product.name}»: كمية ${cap.availableQty} وقيمة ${cap.maxValue.toFixed(2)} ${getDisplayCurrency()} بعد المرتجعات السابقة — عدّل الكمية أو السعر ضمن السقف قبل الإضافة.`);
        return;
      }
    }
    const itemPrice = invItem ? invItem.unitPrice : unitPrice;
    const sameLine = (i: any) => i.productId === product.id && i.lineIndex === lineIndex
      && (lineIndex != null || Math.abs((Number(i.unitPrice) || 0) - itemPrice) < 0.005);
    const existing = items.find(sameLine);
    if (existing) {
      setItems(items.map(i => sameLine(i)
        ? { ...i, quantity: i.quantity + addQty, total: (i.quantity + addQty) * i.unitPrice }
        : i));
    } else {
      setItems([...items, {
        productId: product.id,
        productName: product.name,
        quantity: addQty,
        unitPrice: itemPrice,
        total: addQty * itemPrice,
        ...(lineIndex != null ? { lineIndex } : {}),
        ...(!selectedInvoice && priceSourceInvoice
          ? { priceSourceInvoiceNumber: priceSourceInvoice.number, priceSourceDate: priceSourceInvoice.date,
              ...(priceEdited ? { priceManual: true } : {}) }
          : !selectedInvoice ? { priceManual: true } : {})
      } as any]);
    }
    setSelectedProductId('');
    setProductSearch('');
    setShowProductList(false);
    setQty(1);
    clearPriceSuggestion();
  };

  // نفس تسعير الحفظ بالظبط: البند المربوط بفاتورة بيتسعّر بسعر الفاتورة (E26)
  // B-15: التسعير من الاختيار الحالي، والمعروض والمحفوظ = نفس السطور المسعّرة
  // B-13: اللي اترجع قبل كده من نفس الفاتورة — عشان المعروض = المحفوظ
  // B2: السابق المجمّع لكل سطر شامل القديم بلا lineIndex — المعاينة = الحفظ
  const returned = selectedInvoice ? returnedByLine(selectedInvoice as any, effectiveReturns as any) : new Map();
  const alreadyReturnedByLine = new Map<number, number>([...returned.entries()].map(([idx, v]: any) => [idx, v.value]));
  const alreadyReturnedQtyByLine = new Map<number, number>([...returned.entries()].map(([idx, v]: any) => [idx, v.qty]));
  const priced = buildReturnSave(items, selectedInvoice, data.products, {
    alreadyReturnedByLine, alreadyReturnedQtyByLine,
    ...(!selectedInvoice ? {
      customerInvoices: data.invoices.filter((i: any) => i.customerId === customerId && i.dataDamaged !== true),
      priorReturns: effectiveReturns.filter((r: any) => r.customerId === customerId && !r.cancelledAt && r.dataDamaged !== true),
      asOfDate: date
    } : {})
  });
  const displayItems = priced.pricedItems;
  const total = priced.total;

  const [refundInvalid, setRefundInvalid] = useState<string | null>(null);
  // E204: خانة الكمية كانت من غير onInvalid ⇒ نص غلط بيتعرض رسالة والصنف بيتضاف
  const [qtyInvalid, setQtyInvalid] = useState<string | null>(null);
  const resetForm = () => {
    setEditingId(null);
    setCustomerId(''); setInvoiceId(''); setItems([]); setNotes('');
    setRefundAmount(0); setDate(localDateString());
    setSelectedProductId(''); setProductSearch(''); clearPriceSuggestion();
  };
  const openEdit = (r: any) => {
    requestIdRef.current = crypto.randomUUID();
    setEditingId(r.id);
    setCustomerId(r.customerId);
    setInvoiceId(r.invoiceId || '');
    setDate(String(r.date || '').slice(0, 10) || localDateString());
    setNotes(r.notes || '');
    setRefundAmount(Number(r.refundAmount) || 0);
    setItems((r.items || []).map((i: any) => ({ ...i })));
    setSelectedProductId(''); setProductSearch(''); clearPriceSuggestion();
    setShowForm(true);
  };
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // خانة «المبلغ المسترد» فيها نص مش رقم: بنرفض الحفظ بدل ما نحفظ صفر بصمت
    if (refundInvalid) {
      appAlert(`«${refundInvalid}» مش رقم — اكتب المبلغ المسترد بالأرقام (عربي أو إنجليزي) أو سيب الخانة فاضية.`);
      return;
    }
    // E204: نفس الفحص على الكمية وعلى أي خانة رقم في الصفحة — الحفظ كان بيكمّل
    // بالقيمة القديمة بصمت لما الخانة فيها نص مش رقم.
    if (qtyInvalid) {
      appAlert(`«${qtyInvalid}» مش رقم — اكتب الكمية بالأرقام (عربي أو إنجليزي).`);
      return;
    }
    const strayInvalid = invalidMoneyText();
    if (strayInvalid) {
      appAlert(`«${strayInvalid}» مش رقم — فيه خانة رقمية في الصفحة فيها نص مش رقم. صحّحها قبل الحفظ.`);
      return;
    }
    const customer = data.customers.find(c => c.id === customerId);
    if (!customer || items.length === 0) {
      appAlert('اختر العميل وأضف أصنافاً');
      return;
    }
    // 1.7.46: الشاشة والمتجر معًا — غير المرتبط بسعر صفر/فارغ لا يُحفظ
    if (!invoiceId) {
      const noPrice = displayItems.find((i: any) => !(Number(i.unitPrice) > 0));
      if (noPrice) {
        appAlert(`اكتب سعر وحدة «${noPrice.productName}» يدويًا قبل الحفظ — لن يُحفظ المرتجع بسعر فارغ أو صفر.`);
        return;
      }
    }

    // B2 (U-018/U-022): سقف الشاشة مجمّع لكل سطر: السابق كله (شامل القديم
    // بلا فهرس) + بنود النموذج الشقيقة — لا أول بند مطابق من كل مرتجع سابق.
    if (invoiceId) {
      const invoice = data.invoices.find(i => i.id === invoiceId);
      if (invoice) {
        const prevByLine = returnedByLine(invoice as any, effectiveReturns as any);
        const wantedByLine = new Map<number, { qty: number; name: string }>();
        for (const item of displayItems as any[]) {
          if (item.lineIndex == null) continue;
          const prev = wantedByLine.get(item.lineIndex) || { qty: 0, name: item.productName };
          prev.qty += Number(item.quantity) || 0;
          wantedByLine.set(item.lineIndex, prev);
        }
        for (const [idx, want] of wantedByLine) {
          const sold = Number(invoice.items[idx]?.quantity) || 0;
          const alreadyReturned = prevByLine.get(idx)?.qty || 0;
          const available = Math.max(0, sold - alreadyReturned);
          if (want.qty > available + 0.00001) {
            appAlert(`لا يمكن إرجاع ${want.qty} من "${want.name}". المتاح للإرجاع من سطر هذه الفاتورة: ${available}`);
            return;
          }
        }
      }
    }

    if (!Number.isFinite(refundAmount) || refundAmount < 0 || refundAmount > total) {
      const inv: any = invoiceId ? data.invoices.find(i => i.id === invoiceId) : null;
      const discountNote = inv && Number(inv.discount) > 0
        ? ` الفاتورة عليها خصم ${inv.discount}، فالمرتجع بيتحسب بسعر الوحدة بعد الخصم: إجماليه الصح ${total}، والفرق ${Math.round((refundAmount - total) * 100) / 100}. اكتب ${total} أو أقل.`
        : '';
      appAlert(`المبلغ المسترد (${refundAmount}) لازم يكون بين صفر وإجمالي المرتجع (${total}).${discountNote}`);
      return;
    }

    // B-11 (R37): الحفظ المرفوض مايقفلش النموذج ولا يستهلك مفتاح الطلب
    const payload = {
      invoiceId: invoiceId || '',
      customerId,
      customerName: customer.name,
      items: displayItems,
      total,
      refundAmount,
      date,
      notes,
      requestId: requestIdRef.current
    };
    const saved = editingId
      ? updateReturn(editingId, payload) === true
      : addReturn(payload, { requestId: requestIdRef.current });
    if (!saved) return;
    // E1033: التوكن ما يتجددش بعد النجاح — الضغطة التانية المُنتظرة كانت
    // بتاخد توكن جديد وتسجّل مرتجعًا تانيًا. التجديد عند فتح نموذج جديد.
    setShowForm(false);
    resetForm();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">مرتجعات العملاء</h2>
        </div>
        <button onClick={() => { requestIdRef.current = crypto.randomUUID(); resetForm(); setShowForm(true); }} className="flex items-center gap-2 bg-secondary text-white px-4 py-2.5 rounded-xl font-medium hover:bg-emerald-600">
          <Plus className="w-4 h-4" /> تسجيل مرتجع عميل
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="بحث باسم العميل..."
          className="w-full pr-10 pl-4 py-2.5 rounded-xl bg-surface border border-slate-200 dark:border-slate-700 outline-none focus:ring-2 focus:ring-secondary text-sm" />
      </div>

      <div className="bg-surface rounded-2xl shadow-soft border border-slate-100 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800">
            <tr>
              <th className="text-right p-4 font-medium">العميل</th>
              <th className="text-right p-4 font-medium">التاريخ</th>
              <th className="text-right p-4 font-medium">الأصناف</th>
              <th className="text-right p-4 font-medium">القيمة</th>
              <th className="text-right p-4 font-medium">ملاحظات</th>
              <th className="text-right p-4 font-medium">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {returnsList.length === 0 ? (
              <tr><td colSpan={6} className="p-8 text-center text-slate-400">لا توجد مرتجعات عملاء بعد</td></tr>
            ) : returnsList.map(r => (
              <tr key={r.id} className="border-t border-slate-100 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <td className="p-4 font-medium flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-blue-500" />
                  {r.customerName}
                </td>
                <td className="p-4">{formatDate(r.date)}</td>
                <td className="p-4 text-xs">
                  {r.items.map(i => `${i.productName} (${i.quantity})`).join('، ')}
                </td>
                <td className="p-4 font-bold text-blue-600">
                  {formatCurrency(r.total)}
                  {/* R20b: تكلفة المرتجع بتتحسب ومحدش كان بيعرضها — مكانها مرتجع العميل */}
                  {(r as any).totalCost != null && (
                    <span className="block text-xs font-normal text-slate-500">
                      تكلفة المرتجع المعروفة: {profitLocked ? PROFIT_MASKED_VALUE : formatCurrency(Number((r as any).totalCost))}
                      {(r.items || []).some((it: any) => Number(it.costShortfallQty) > 0) &&
                        ` + غير معروف (${(r.items || []).reduce((sum: number, it: any) => sum + (Number(it.costShortfallQty) || 0), 0)} وحدة)`}
                    </span>
                  )}
                  {Number(r.refundAmount || 0) > 0 && (
                    <span className="block text-xs font-normal text-slate-500">مسترد نقدي: {formatCurrency(Number(r.refundAmount))}</span>
                  )}
                  {Number((r as any).cashRefundOutstanding || 0) > 0 && (
                    <span className="block text-xs font-medium text-danger">كاش ملغي غير مردود مستحق: {formatCurrency(Number((r as any).cashRefundOutstanding))}</span>
                  )}
                  {(r as any).cashRefundReviewNeeded === true && (
                    <span className="block text-xs font-medium text-amber-700 dark:text-amber-300">
                      كاش مرتجع ملغي قديم ({formatCurrency(Number(r.refundAmount || 0))}) يحتاج مراجعة: العميل رجّع كام منه؟
                    </span>
                  )}
                </td>
                <td className="p-4 text-slate-500">
                  {r.notes || '—'}
                  {r.cancelledAt && (
                    <span className="block mt-1 text-xs font-medium text-danger">{cancelledReturnLabel(r)}</span>
                  )}
                </td>
                <td className="p-4">
                  {r.cancelledAt ? (
                    <span className="flex flex-col gap-1">
                      <span className="text-xs text-slate-400">ملغي — مابيتحسبش</span>
                      <button type="button" onClick={() => deleteReturn(r.id)}
                        className="px-2 py-1 text-xs rounded-lg bg-red-50 text-danger font-medium">حذف السجل</button>
                      {(r as any).cashRefundReviewNeeded === true && (
                        reviewDraft?.id === r.id ? (
                          <span className="flex flex-col gap-1">
                            <NumberInput min={0} step={0.01} value={reviewDraft.returnedAmount}
                              onChange={v => setReviewDraft({ id: r.id, returnedAmount: v })}
                              placeholder="اللي رجّعه العميل فعلًا"
                              className="w-40 px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />
                            <span className="flex gap-1">
                              <button type="button" className="px-2 py-1 text-xs rounded-lg bg-secondary text-white"
                                onClick={() => { if (resolveCancelledReturnCash(r.id, reviewDraft.returnedAmount) === true) setReviewDraft(null); }}>
                                حفظ الحسم
                              </button>
                              <button type="button" className="px-2 py-1 text-xs rounded-lg bg-slate-200 dark:bg-slate-700"
                                onClick={() => setReviewDraft(null)}>رجوع</button>
                            </span>
                          </span>
                        ) : (
                          <button type="button" className="px-2 py-1 text-xs rounded-lg bg-amber-100 text-amber-800 font-medium"
                            onClick={() => setReviewDraft({ id: r.id, returnedAmount: 0 })}>
                            مراجعة الكاش الملغي
                          </button>
                        )
                      )}
                    </span>
                  ) : cancelDraft?.id === r.id ? (
                    <div className="flex flex-col gap-1">
                      <input
                        autoFocus
                        value={cancelDraft.reason}
                        onChange={e => setCancelDraft({ id: r.id, reason: e.target.value })}
                        placeholder="سبب الإلغاء (مطلوب)"
                        className="w-40 px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent outline-none"
                      />
                      {Number(r.refundAmount || 0) > 0 ? (
                        <div className="text-[11px] rounded-lg bg-amber-50 dark:bg-amber-900/30 p-2 space-y-1">
                          <div className="font-medium">اتدفع في المرتجع ده {Number(r.refundAmount).toLocaleString('ar-EG')} كاش — العميل رجّع المبلغ؟</div>
                          <div className="flex gap-1">
                            <button type="button" onClick={() => setCancelDraft({ ...cancelDraft, cashReturned: true, cashReturnedAmount: Number(r.refundAmount) })}
                              className={`px-2 py-1 rounded-lg ${cancelDraft.cashReturned === true ? 'bg-secondary text-white' : 'bg-white dark:bg-slate-700'}`}>أيوه، رجّع الكاش كله</button>
                            <button type="button" onClick={() => setCancelDraft({ ...cancelDraft, cashReturned: false, cashReturnedAmount: 0 })}
                              className={`px-2 py-1 rounded-lg ${cancelDraft.cashReturned === false ? 'bg-danger text-white' : 'bg-white dark:bg-slate-700'}`}>لأ، ما رجّعوش (يفضل مديونية)</button>
                          </div>
                          <label className="block">أو رجّع جزءًا — المبلغ المردود فعلًا:
                            <NumberInput min={0} step={0.01} value={cancelDraft.cashReturnedAmount ?? 0}
                              onChange={v => setCancelDraft({ ...cancelDraft, cashReturnedAmount: v, cashReturned: v > 0 })}
                              className="mt-1 w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />
                          </label>
                        </div>
                      ) : null}
                      <div className="flex gap-1">
                        <button
                          onClick={() => {
                            if (!cancelDraft.reason.trim()) { appAlert('اكتب سبب الإلغاء'); return; }
                            if (Number(r.refundAmount || 0) > 0 && cancelDraft.cashReturnedAmount === undefined) {
                              appAlert('حدّد الأول: العميل رجّع كام من المبلغ الكاش؟');
                              return;
                            }
                            const ok = cancelReturn(r.id, cancelDraft.reason, { cashReturnedAmount: cancelDraft.cashReturnedAmount });
                            if (ok === true) setCancelDraft(null);
                          }}
                          className="px-2 py-1 text-xs rounded-lg bg-danger text-white">تأكيد الإلغاء</button>
                        <button onClick={() => setCancelDraft(null)}
                          className="px-2 py-1 text-xs rounded-lg bg-slate-200 dark:bg-slate-700">رجوع</button>
                      </div>
                    </div>
                  ) : (
                    <span className="flex flex-wrap gap-1">
                      <button onClick={() => openEdit(r)}
                        className="px-2 py-1 text-xs rounded-lg bg-blue-50 text-blue-700 dark:text-blue-300 font-medium">
                        تعديل
                      </button>
                      <button onClick={() => deleteReturn(r.id)}
                        className="px-2 py-1 text-xs rounded-lg bg-red-50 text-danger font-medium">
                        حذف
                      </button>
                      <button onClick={() => setCancelDraft({ id: r.id, reason: '' })}
                        className="px-2 py-1 text-xs rounded-lg bg-amber-50 text-amber-800 dark:text-amber-300 font-medium">
                        إلغاء المرتجع
                      </button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {showForm && (
        <div className="fixed inset-0 bg-black/40 z-40 flex items-center justify-center p-4 overflow-y-auto" >
          <form onClick={e => e.stopPropagation()} onSubmit={handleSubmit}
            className="bg-surface rounded-2xl p-6 w-full max-w-lg shadow-xl space-y-4 my-8">
            <h3 className="text-lg font-bold">{editingId ? 'تعديل مرتجع عميل' : 'تسجيل مرتجع من عميل'}</h3>

            <div>
              <label className="text-sm font-medium mb-1 block">العميل *</label>
              <select required value={customerId} onChange={e => {
                setCustomerId(e.target.value);
                // AGP-127 (r53): تغيير العميل كان بيصفّر الفاتورة بس ويسيب
                // المسترد ٥٠ في الخانة ⇒ مرتجع لعميل تاني بكاش محسوب من عميله.
                setInvoiceId('');
                setItems([]);
                setRefundAmount(0);
                setRefundInvalid?.(null);
                // 1.7.46: تغيير العميل يصفّر الاقتراح حتى لا يتسرب سعر عميل سابق
                setSelectedProductId('');
                setProductSearch('');
                clearPriceSuggestion();
              }}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary">
                <option value="">اختر العميل</option>
                {activeCustomers(data).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                {customerId && !activeCustomers(data).some(c => c.id === customerId) && (
                  <option value={customerId}>{data.customers.find(c => c.id === customerId)?.name || customerId}</option>
                )}
              </select>
            </div>

            {customerId && (
              <div>
                <label className="text-sm font-medium mb-1 block">ربط بفاتورة (اختياري)</label>
                <select value={invoiceId} onChange={e => {
                  const next = e.target.value;
                  // B2 (U-077) + 1.7.46: فك الربط لا يعيد التسعير بسعر اليوم —
                  // يقترح من آخر فاتورة بيع سابقة للعميل أو يطلب قيمة يدوية،
                  // بتأكيد يسمّي القيمتين قبل التنفيذ، والإلغاء يبقي الربط.
                  if (!next && items.length) {
                    const unlinked = unlinkReturnItems(items as any,
                      data.invoices.filter((i: any) => i.customerId === customerId) as any, customerId, date);
                    const newTotal = unlinked.reduce((sum: number, it: any) => sum + (Number(it.total) || 0), 0);
                    const needsManual = unlinked.filter((it: any) => !(Number(it.unitPrice) > 0));
                    if (!appConfirm(
                      `فك الربط بالفاتورة: السعر هييجي من آخر فاتورة بيع سابقة للعميل (مش سعر اليوم): القيمة من ${total.toFixed(2)} إلى ${newTotal.toFixed(2)} ${getDisplayCurrency()}` +
                      (needsManual.length ? `، و${needsManual.map((i: any) => `«${i.productName}»`).join('، ')} بلا فاتورة سابقة — هتكتب سعرها يدويًا في البند قبل الحفظ ولن يُحفظ بصفر` : '') +
                      (refundAmount > 0 ? `، والمبلغ المسترد النقدي هيفضل ${refundAmount.toFixed(2)} ${getDisplayCurrency()} (هيتفحص سقفه عند الحفظ)` : '') +
                      `.\n\nموافق يعني فك الربط بالسعر ده.`
                    )) return;
                    setInvoiceId(next);
                    setItems(unlinked as any);
                    clearPriceSuggestion();
                    return;
                  }
                  setInvoiceId(next);
                  if (next && next !== invoiceId) { setItems([]); setRefundAmount(0); setRefundInvalid?.(null); }
                }}
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary">
                  <option value="">بدون ربط</option>
                  {customerInvoices.map(inv => (
                    <option key={inv.id} value={inv.id}>{inv.number} — {formatCurrency(inv.total)}</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="text-sm font-medium mb-1 block">التاريخ</label>
              <input type="date" value={date} onChange={e => { setDate(e.target.value); if (!invoiceId && selectedProductId) suggestPrice(customerId, selectedProductId, e.target.value); }}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />
            </div>

            <div className="border-t border-slate-100 dark:border-slate-700 pt-3">
              <label className="text-sm font-medium mb-2 block">الأصناف المرجعة</label>
              <div className="flex flex-wrap gap-2 items-end">
                <SearchSelect
                  value={selectedProductId}
                  display={productSearch}
                  placeholder="ابحث عن صنف..."
                  options={activeProducts(data).map(p => ({ id: p.id, label: p.name, sub: `مخزون: ${p.currentStock}` }))}
                  onQueryChange={q => { setProductSearch(q); setSelectedProductId(''); clearPriceSuggestion(); }}
                  onPick={(id, label) => {
                    setSelectedProductId(id); setProductSearch(label);
                    if (!invoiceId) suggestPrice(customerId, id); else clearPriceSuggestion();
                  }}
                />
                <NumberInput value={qty} onChange={setQty} onInvalid={setQtyInvalid} min={MIN_QUANTITY} placeholder="الكمية" className="w-24 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-center text-sm outline-none" />
                <button type="button" onClick={addItem} className="bg-secondary text-white px-3 py-2 rounded-xl text-sm">إضافة</button>
              </div>
              {!invoiceId && (
                <div className="mt-2">
                  <label className="text-sm font-medium mb-1 block">سعر الوحدة *</label>
                  <NumberInput value={unitPrice} onChange={v => { setUnitPrice(v); setPriceEdited(Math.abs(v - suggestedPrice) > 0.005); }}
                    placeholder="سعر الوحدة" className="w-36 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-center text-sm outline-none" />
                  {priceSource && <p className="text-xs text-slate-500 mt-1">{priceSource}</p>}
                </div>
              )}

              {items.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm">
                  {displayItems.map((i: any, itemIdx: number) => (
                    <li key={`${i.productId}-${i.lineIndex ?? 'x'}-${itemIdx}`} className="flex justify-between items-center gap-2 bg-slate-50 dark:bg-slate-800 rounded-lg px-3 py-2">
                      <span>{i.productName} ×
                        <NumberInput value={Number(items[itemIdx]?.quantity) || 0}
                          onChange={v => setItems(items.map((it: any, j: number) => j === itemIdx
                            ? { ...it, quantity: v, total: v * (Number(it.unitPrice) || 0) } : it))}
                          min={MIN_QUANTITY} placeholder="الكمية"
                          className="w-20 mx-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-center text-sm outline-none" />
                        {!invoiceId && i.priceSourceInvoiceNumber && (
                          <span className="block text-xs text-slate-500">{i.priceManual ? 'معدّل من سعر آخر فاتورة بيع للعميل' : 'من آخر فاتورة بيع للعميل'} ({i.priceSourceInvoiceNumber}{i.priceSourceDate ? ` — ${formatDate(i.priceSourceDate)}` : ''})</span>
                        )}
                        {!invoiceId && !i.priceSourceInvoiceNumber && (
                          <span className="block text-xs text-slate-500">قيمة يدوية من صاحب المحل</span>
                        )}
                      </span>
                      {!invoiceId && (
                        <NumberInput value={Number(items[itemIdx]?.unitPrice) || 0}
                          onChange={v => setItems(items.map((it: any, j: number) => j === itemIdx
                            ? { ...it, unitPrice: v, total: v * (Number(it.quantity) || 0),
                                ...(Math.abs(v - (Number(it.unitPrice) || 0)) > 0.005 ? { priceManual: true } : {}) }
                            : it))}
                          placeholder="سعر الوحدة" className="w-24 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-center text-sm outline-none" />
                      )}
                      <span className="font-medium">{formatCurrency(i.total)}</span>
                      <button type="button" aria-label="حذف البند"
                        onClick={() => setItems(items.filter((_: any, j: number) => j !== itemIdx))}
                        className="text-danger text-xs font-medium">حذف</button>
                    </li>
                  ))}
                  <li className="flex justify-between font-bold pt-2 border-t border-slate-200 dark:border-slate-600">
                    <span>إجمالي المرتجع</span>
                    <span className="text-blue-600">{formatCurrency(total)}</span>
                  </li>
                  <li className="flex justify-between text-xs text-slate-500">
                    <span>تكلفة المرتجع المعروفة</span>
                    <span>{profitLocked ? PROFIT_MASKED_VALUE : formatCurrency(priced.totalCost)}
                      {displayItems.some((i: any) => Number(i.costShortfallQty) > 0) &&
                        ` + غير معروف (${displayItems.reduce((sum: number, i: any) => sum + (Number(i.costShortfallQty) || 0), 0)} وحدة)`}
                    </span>
                  </li>
                </ul>
              )}
            </div>

            <div>
              <label className="text-sm font-medium mb-1 block">المبلغ المسترد نقداً للعميل</label>
              <NumberInput value={refundAmount} onChange={setRefundAmount} onInvalid={setRefundInvalid} min={0}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />
              <p className="text-xs text-slate-500 mt-1">الكاش المرجّع للعميل.</p>
            </div>

            <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="ملاحظات"
              rows={2} className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />

            <div className="flex gap-3">
              <button type="submit" className="flex-1 bg-secondary text-white py-2.5 rounded-xl font-medium">{editingId ? 'حفظ التعديل' : 'حفظ المرتجع'}</button>
              <button type="button" onClick={() => { setShowForm(false); resetForm(); }} className="flex-1 bg-slate-100 dark:bg-slate-700 py-2.5 rounded-xl font-medium">إلغاء</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
