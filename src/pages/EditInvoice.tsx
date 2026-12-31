import React from 'react';
import { matchesSearch } from '../lib/searchNormalize';
import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../store/AppContext';
import { formatCurrency, normalizeDateStr, localDateString, MIN_QUANTITY} from '../lib/utils';
import { setLineQuantity, removeLine, findMergeTarget } from '../lib/invoiceLines';
import type { InvoiceItem } from '../types';
import { Plus, Trash2, ArrowRight } from 'lucide-react';
import { appAlert, appConfirm } from '../lib/dialogs';
import { customerBalance } from '../lib/statement';
import { invoicePaidTotal, invoiceOverpaid } from '../lib/invoicePayments';
import { priceReturnItems } from '../lib/returnPricing';
import NumberInput, { invalidMoneyText } from '../components/NumberInput';
import { activeProducts, activeCustomers } from '../lib/activeLists';

export default function EditInvoice() {
  const { id } = useParams<{ id: string }>();
  const { data, updateInvoice } = useApp();
  const navigate = useNavigate();
  const invoice = data.invoices.find(i => i.id === id);

  const [customerId, setCustomerId] = useState('');
  const [discount, setDiscount] = useState(0);
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState('');
  // R31 (A-02): الشاشة كانت بتفتكر السطور بمعرّف **الصنف**، ففاتورة فيها سطرين
  // لنفس الصنف بسعرين كان تعديل سطر واحد بيغيّر الاتنين، وحذف واحد بيحذف الاتنين.
  // بقى لكل سطر معرّف داخلي خاص بيه.
  const [items, setItems] = useState<(InvoiceItem & { lineId: string })[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [qty, setQty] = useState(1);
  // M-011: سعر إضافة سطر قابل للتعديل، وبيبدأ بسعر الفاتورة للصنف لو موجود
  const [addUnitPrice, setAddUnitPrice] = useState(0);
  // «مسدد الآن» — نفس الخانة اللي في نسخة الكمبيوتر (تكافؤ، مش ميزة جديدة).
  // التحصيل بيتحفظ في نفس حفظة التعديل، مش نداء منفصل.
  const [paidNow, setPaidNow] = useState(0);
  // E1033: مفتاح نموذج التعديل — «مسدد الآن» بضغطة مزدوجة تحصيل واحد
  const [formRequestId] = useState(() => crypto.randomUUID());
  const [paidDate, setPaidDate] = useState(localDateString());

  useEffect(() => {
    if (invoice) {
      setCustomerId(invoice.customerId);
      setDiscount(invoice.discount);
      setNotes(invoice.notes);
      setDate(invoice.date);
      setItems(invoice.items.map((i, idx) => ({ ...i, lineId: 'ln-' + idx + '-' + (i.productId || '') })));
    }
  }, [invoice]);

  if (!invoice) {
    return (
      <div className="text-center py-20">
        <p className="text-slate-500">الفاتورة غير موجودة</p>
        <button onClick={() => navigate('/invoices')} className="text-secondary mt-4">العودة</button>
      </div>
    );
  }

  const customer = data.customers.find(c => c.id === customerId);
  // المسدَّد الحقيقي = مجموع التحصيلات المرتبطة (مش الحقل المخزَّن)
  const paidSoFar = invoicePaidTotal(invoice, data.collections);
  // R10: المتبقي قبل التحصيل لازم ينقص المرتجعات السارية كمان — فاتورة 1000
  // ومرتجع 200 كانت بتقول «المتبقي 1000» والصح 800.
  const returnedOnInvoice = (data.returns || [])
    .filter((r: any) => r && !r.cancelledAt && r.invoiceId === invoice.id)
    .reduce((sum: number, r: any) => sum + (Number(r.total) || 0), 0);
  const settledOnInvoice = (data.customerSettlements || [])
    .filter((s: any) => s && s.invoiceId === invoice.id)
    .reduce((sum: number, s: any) => sum + (Number(s.amount) || 0), 0);
  const remainingBefore = Math.max(0, (Number(invoice.total) || 0) - returnedOnInvoice - settledOnInvoice - paidSoFar);
  const subtotal = items.reduce((s, i) => s + i.total, 0);
  const total = Math.max(0, subtotal - discount);
  // U-019/U-020: سقف «مسدد الآن» على المرتجعات بعد إعادة تسعيرها على
  // الصافي الجديد — كان total − المسدد بس، فيقبل فوق المتبقي الحقيقي.
  const draftInvoice: any = { ...invoice, items, subtotal, discount, total };
  const returnedAfterEdit = Math.round((data.returns || [])
    .filter((r: any) => r && !r.cancelledAt && r.invoiceId === invoice.id)
    .reduce((sum: number, r: any) => sum + priceReturnItems(r.items, draftInvoice, data.products).total, 0) * 100) / 100;
  const roomAfterEdit = Math.max(0, Math.round((total - returnedAfterEdit - settledOnInvoice - paidSoFar) * 100) / 100);
  const overpaidAfterEdit = invoiceOverpaid(draftInvoice, data.collections,
    (data.returns || []).map((r: any) => r && !r.cancelledAt && r.invoiceId === invoice.id
      ? { ...r, total: priceReturnItems(r.items, draftInvoice, data.products).total } : r),
    data.customerSettlements as any);
  // رصيد دائن = العميل دفع أكتر من اللي عليه (الرصيد بالسالب). يظهر لما فيه
  // زيادة فعلية بس، مش صفر دايماً.
  const customerBal = customer ? customerBalance(customer.id, data) : 0;
  const creditBalance = Math.max(0, -Number(customerBal || 0));
  const filteredProducts = activeProducts(data).filter(p =>
    matchesSearch(productSearch, p.name, p.tradeName)
  ).slice(0, 8);

  const addItem = () => {
    const badAdd = invalidMoneyText();
    if (badAdd) { appAlert(`«${badAdd}» مش رقم — صحّح الخانة قبل الإضافة.`); return; }
    const product = data.products.find(p => p.id === selectedProductId);
    if (!product || qty <= 0) { appAlert('اختر صنفاً وكمية أكبر من صفر.'); return; }
    if (!(addUnitPrice > 0)) { appAlert('أدخل سعر بيع أكبر من صفر — مفيش سطر بسعر صفر.'); return; }
    // R31: بنضمّ للسطر الموجود بس لو **نفس الصنف ونفس السعر** — غير كده سطر جديد
    // (فاتورة فيها نفس الصنف بسعرين لازم تفضل سطرين).
    const existing = findMergeTarget(items, product.id, addUnitPrice);
    if (existing) {
      setItems(items.map(i => i.lineId === existing.lineId
        ? { ...i, quantity: i.quantity + qty, total: (i.quantity + qty) * i.unitPrice }
        : i));
    } else {
      setItems([...items, {
        lineId: 'new-' + Date.now() + '-' + product.id,
        productId: product.id,
        productName: product.name,
        quantity: qty,
        unitPrice: addUnitPrice,
        total: qty * addUnitPrice,
        costAtSale: product.purchasePrice > 0 ? product.purchasePrice : null // E92: صفر هنا معناه مش مسجَّلة
      }]);
    }
    setSelectedProductId('');
    setProductSearch('');
    setQty(1);
    setAddUnitPrice(0);
  };

  const handleSave = () => {
    // R31 (A-06): تاريخ فاضي أو غير صالح كان بيتحفظ ويكسر ترتيب القوائم
    const safeDate = normalizeDateStr(date);
    if (!safeDate) { appAlert('التاريخ مش صالح. اختار تاريخ صحيح قبل الحفظ.'); return; }
    // E194: خانة فلوس فيها نص مش رقم ⇒ الحفظ يترفض بدل ما يكمّل بالقيمة القديمة بصمت
    const badMoney = invalidMoneyText();
    if (badMoney) { appAlert(`«${badMoney}» مش رقم — صحّح الخانة قبل الحفظ.`); return; }
    if (!customerId || items.length === 0) {
      appAlert('اختر عميلاً وأضف أصنافاً');
      return;
    }
    // M-012/M-013: نفس تحذير/رفض الفاتورة الجديدة وقت التعديل
    if (discount > subtotal + 0.005) {
      appAlert(`الخصم (${discount}) أكبر من مجموع الفاتورة (${subtotal}) — صحّح الخصم قبل الحفظ.`);
      return;
    }
    const zeroLine = items.find(i => !(Number(i.unitPrice) > 0));
    if (zeroLine) {
      appAlert(`السطر «${zeroLine.productName}» سعره صفر — أدخل سعرًا أكبر من صفر أو احذف السطر.`);
      return;
    }
    const paid = Number(paidNow) || 0;
    if (paid < 0) { appAlert('المبلغ المسدد لازم يكون صفر أو أكبر.'); return; }
    if (paid > roomAfterEdit + 0.00001) {
      appAlert(`المبلغ المسدد (${paid}) أكبر من المتبقي على الفاتورة بعد التعديل والمرتجعات (${roomAfterEdit}).`);
      return;
    }
    // التحصيل جوّه نفس حفظة التعديل (opts.paidNow) — مش نداءين منفصلين
    // R31: `lineId` معرّف داخلي للشاشة — مش بيتحفظ في الفاتورة
    const savedItems = items.map(({ lineId, ...rest }) => rest);
    // R31 (A-04): الرفض كان بيغادر الشاشة كأنه نجح. بقى التنقل بعد نجاح الحفظ بس،
    // والرسالة بتفضل في مكانها على الشاشة.
    const saved = updateInvoice(invoice.id, {
      customerId,
      customerName: customer?.name || invoice.customerName,
      items: savedItems,
      subtotal,
      discount,
      total,
      notes,
      date: safeDate
    }, { paidNow: paid, paidDate: paid > 0 ? paidDate : undefined, requestId: formRequestId } as any);
    if (saved !== true) return; // M-006: duplicate يفضل النموذج مفتوحًا
    navigate('/invoices');
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center gap-3">
        <button onClick={() => navigate('/invoices')} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
          <ArrowRight className="w-5 h-5" />
        </button>
        <div>
          <h2 className="text-2xl font-bold">تعديل فاتورة</h2>
          <p className="text-sm text-slate-500">{invoice.number}</p>
        </div>
      </div>

      <div className="bg-surface rounded-2xl p-6 shadow-soft border border-slate-100 dark:border-slate-700 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="text-sm font-medium mb-1 block">العميل</label>
            <select value={customerId} onChange={e => setCustomerId(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary">
              {activeCustomers(data).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              {customer && !activeCustomers(data).some((c: any) => c.id === customer.id) && (
                <option value={customer.id}>{customer.name} (موقوف — عميل الفاتورة الحالي)</option>
              )}
            </select>
          </div>
          <div>
            <label className="text-sm font-medium mb-1 block">التاريخ</label>
            <input type="date" value={date} onChange={e => setDate(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />
          </div>
        </div>

        <div className="border-t border-slate-100 dark:border-slate-700 pt-4">
          <label className="text-sm font-medium mb-2 block">الأصناف</label>
          <div className="flex flex-wrap gap-2 items-end">
            <div className="flex-1 min-w-[200px]">
              <input value={productSearch} onChange={e => setProductSearch(e.target.value)} placeholder="ابحث عن صنف..."
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary text-sm" />
              {productSearch && filteredProducts.length > 0 && (
                <div className="mt-1 bg-surface border border-slate-200 dark:border-slate-600 rounded-xl shadow-lg max-h-40 overflow-y-auto">
                  {filteredProducts.map(p => (
                    <button key={p.id} type="button" onClick={() => { setSelectedProductId(p.id); setProductSearch(p.name); setAddUnitPrice(items.find(i => i.productId === p.id)?.unitPrice ?? p.salePrice); }}
                      className="w-full text-right px-4 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm">
                      {p.name} — {formatCurrency(p.salePrice)} (مخزون: {p.currentStock})
                    </button>
                  ))}
                </div>
              )}
            </div>
            <NumberInput min={MIN_QUANTITY} value={qty} onChange={setQty}
              className="w-20 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-center" />
            <NumberInput min={0} step={0.01} value={addUnitPrice} onChange={setAddUnitPrice}
              placeholder="سعر البيع"
              className="w-28 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-center" />
            <button type="button" onClick={addItem} className="bg-secondary text-white px-4 py-2.5 rounded-xl flex items-center gap-1">
              <Plus className="w-4 h-4" /> إضافة
            </button>
          </div>
        </div>

        {items.length > 0 && (
          <div className="overflow-x-auto">
          <table className="w-full text-sm mt-4">
            <thead className="bg-slate-50 dark:bg-slate-800">
              <tr>
                <th className="text-right p-3">الصنف</th>
                <th className="text-right p-3">الكمية</th>
                <th className="text-right p-3">السعر</th>
                <th className="text-right p-3">الإجمالي</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {items.map(item => (
                <tr key={item.lineId} className="border-t border-slate-100 dark:border-slate-700">
                  <td className="p-3">{item.productName}</td>
                  <td className="p-3">
                    <NumberInput min={MIN_QUANTITY} value={item.quantity}
                      onChange={(q: number) => setItems(setLineQuantity(items, item.lineId, q))}
                      className="w-20 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-center" />
                  </td>
                  <td className="p-3">
                    {/* M-011: سعر السطر نفسه قابل للتعديل — الحفظ بيعيد تسعير
                        المرتجعات والخصم وسقوف التحصيل في نفس الحفظة */}
                    <NumberInput min={0} step={0.01} value={item.unitPrice}
                      onChange={(price: number) => setItems(items.map(i => i.lineId === item.lineId
                        ? { ...i, unitPrice: price, total: Math.round(i.quantity * price * 100) / 100 } : i))}
                      className="w-24 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-center" />
                  </td>
                  <td className="p-3 font-medium">{formatCurrency(item.total)}</td>
                  <td className="p-3">
                    <button onClick={() => setItems(removeLine(items, item.lineId))} className="p-1 hover:bg-red-50 rounded">
                      <Trash2 className="w-4 h-4 text-danger" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}

        <div className="flex flex-wrap gap-4 items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-700">
          <div className="flex items-center gap-2">
            <label className="text-sm">الخصم:</label>
            <NumberInput min={0} value={discount} onChange={setDiscount}
              className="w-28 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-sm">مسدد الآن:</label>
            <NumberInput min={0} value={paidNow} onChange={setPaidNow}
              className="w-28 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />
            {paidNow > 0 && (
              <label className="text-xs text-slate-500">تاريخ الدفع
                <input type="date" value={paidDate} onChange={e => setPaidDate(e.target.value)}
                  className="ml-1 px-2 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none text-sm" />
              </label>
            )}
            <span className="text-xs text-slate-500">المتبقي قبل التحصيل: {formatCurrency(remainingBefore)} — وبعد التعديل: {formatCurrency(roomAfterEdit)}</span>
          </div>
          <div className="text-left space-y-1">
            <div className="text-sm text-slate-500">المجموع: {formatCurrency(subtotal)}</div>
            {discount > subtotal + 0.005 && (
              <div data-testid="discount-over-subtotal" className="text-sm font-bold text-red-600 dark:text-red-400">
                الخصم أكبر من المجموع — الصافي مش صفر، صحّح الخصم قبل الحفظ.
              </div>
            )}
            <div className="text-xl font-bold text-secondary">الصافي: {formatCurrency(total)}</div>
            {creditBalance > 0 && (
              <div className="text-sm text-amber-600 dark:text-amber-400">رصيد دائن للعميل: {formatCurrency(creditBalance)}</div>
            )}
            {overpaidAfterEdit > 0.005 && (
              <div className="text-sm text-amber-600 dark:text-amber-400">دفعة زيادة على الفاتورة بعد التعديل: {formatCurrency(overpaidAfterEdit)} (هتطلب تأكيد قبل الحفظ)</div>
            )}
            {(() => {
              // M-022: محسوبة من المصدر الواحد مش الحقل المخزن
              const gap = invoiceOverpaid(invoice as any, data.collections, data.returns as any, data.customerSettlements as any);
              return gap > 0.005 ? (
                <div className="text-sm text-amber-600 dark:text-amber-400">دفعة زيادة مسجلة: {formatCurrency(gap)}</div>
              ) : null;
            })()}
          </div>
        </div>

        <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="ملاحظات"
          rows={2} className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />

        <div className="flex gap-3">
          <button onClick={handleSave} className="flex-1 bg-secondary text-white py-3 rounded-xl font-medium hover:bg-emerald-600">
            حفظ التعديلات
          </button>
          <button onClick={() => navigate('/invoices')} className="px-6 bg-slate-100 dark:bg-slate-700 py-3 rounded-xl font-medium">
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}
