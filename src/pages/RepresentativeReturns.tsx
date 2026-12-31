import { useState } from 'react';
import { matchesSearch } from '../lib/searchNormalize';
import { Plus, Search, Trash2, RotateCcw } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { formatCurrency, formatDate , localDateString, MIN_QUANTITY} from '../lib/utils';
import { appAlert, appConfirm } from '../lib/dialogs';
import SearchSelect from '../components/SearchSelect';
import NumberInput, { invalidMoneyText } from '../components/NumberInput';
import { previewLayerCost } from '../lib/layerCost';
import { repReturnUnvaluedUnknownQty, legacyAssumedUnknownQty, repSourceReceiptIds } from '../lib/repBalance';
import { activeProducts, activeRepresentatives } from '../lib/activeLists';
import { moneyOverLimit, qtyOverLimit, moneyLimitMessage, MAX_QUANTITY } from '../lib/limits';

/**
 * مرتجعات المندوبين:
 * عند إرجاع جزء من البضاعة المستلمة من مندوب الشركة،
 * يتم خصم الكمية من المخزون وخصم القيمة من رصيد المندوب.
 */
export default function RepresentativeReturns() {
  const { data, addRepresentativeReturn, updateRepresentativeReturn, deleteRepresentativeReturn } = useApp();
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  // 1.7.48: تعديل مرتجع مندوب قائم بنفس النموذج معبّأ
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form state
  const [repId, setRepId] = useState('');
  const [date, setDate] = useState(localDateString());
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<{ productId: string; productName: string; quantity: number; unitPrice: number; manualUnitValue?: number }[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [showProductList, setShowProductList] = useState(false);
  const [qty, setQty] = useState(1);
  // E1033: مفتاح نموذج الإضافة — يتولّد عند فتح النموذج ولا يتجدد بعد النجاح،
  // فالضغطة التانية المُنتظرة بنفس المفتاح ما تسجّلش سجلًا تانيًا.
  const [formRequestId, setFormRequestId] = useState(() => crypto.randomUUID());


  const returnsList = (data.representativeReturns || []).filter(r =>
    matchesSearch(search, r.representativeName, r.notes)
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const filteredProducts = activeProducts(data).filter(p =>
    matchesSearch(productSearch, p.name, p.tradeName)
  ).slice(0, 8);

  const addItem = () => {
    const badAdd = invalidMoneyText();
    if (badAdd) { appAlert(`«${badAdd}» مش رقم — صحّح الخانة قبل الإضافة.`); return; }
    const product = data.products.find(p => p.id === selectedProductId);
    if (!product || qty <= 0) return;
    const existing = items.find(i => i.productId === product.id);
    if (existing) {
      setItems(items.map(i => i.productId === product.id
        ? { ...i, quantity: i.quantity + qty }
        : i));
    } else {
      setItems([...items, {
        productId: product.id,
        productName: product.name,
        quantity: qty,
        unitPrice: product.purchasePrice // نستخدم سعر الشراء لحساب قيمة الرصيد
      }]);
    }
    setSelectedProductId('');
    setProductSearch('');
    setShowProductList(false);
    setQty(1);
  };

  // R9: المعروض = اللي المتجر هيحفظه بالظبط: تكلفة الطبقات (FIFO) مش آخر سعر شراء.
  // كان 6×70 = 420 على الشاشة و370 في الدفاتر لنفس المرتجع.
  const editingReturn = editingId ? (data.representativeReturns || []).find((r: any) => r.id === editingId) : null;
  const previewLayers = editingReturn
    ? [...(data.inventoryLayers || []), ...(editingReturn.items || []).flatMap((it: any) => {
        const slices = Array.isArray(it.costSlices) && it.costSlices.length ? it.costSlices : null;
        if (slices) return slices.map((sl: any) => ({
          id: 'edit-preview-' + it.productId + '-' + sl.quantity, productId: it.productId,
          quantity: Number(sl.quantity) || 0, unitCost: Number(sl.unitCost) || 0,
          costUnknown: sl.costUnknown, costZeroKnown: sl.costZeroKnown,
          receiptId: sl.receiptId || 'edit-preview', date: sl.date || editingReturn.date
        }));
        const unknown = Number(it.costUnknownQty) || 0;
        const known = Math.max(0, (Number(it.quantity) || 0) - unknown);
        const layers: any[] = [];
        if (known > 0) layers.push({ id: 'edit-preview-k-' + it.productId, productId: it.productId,
          quantity: known, unitCost: known > 0 ? (Number(it.knownCostTotal ?? (Number(it.unitPrice) || 0) * known)) / known : 0,
          receiptId: 'edit-preview', date: editingReturn.date });
        if (unknown > 0) layers.push({ id: 'edit-preview-u-' + it.productId, productId: it.productId,
          quantity: unknown, unitCost: 0, costUnknown: true, receiptId: 'edit-preview', date: editingReturn.date });
        return layers;
      })]
    : data.inventoryLayers;
  const previewRep: any = data.representatives.find(r => r.id === repId) || { id: repId };
  const preview = previewLayerCost(previewLayers as any, items, date, { preferReceiptIds: repSourceReceiptIds(data, previewRep) });
  // 1.7.46: قيمة الوحدات بلا طبقة يدوية إجبارية قبل الحفظ — تدخل الإجمالي
  // ورصيد المندوب، والتكلفة تفضل مجهولة موسومة بلا اختراع.
  const manualTotal = items.reduce((sum, i, idx) =>
    sum + (Number(i.manualUnitValue) > 0 ? Number(i.manualUnitValue) * (preview.itemUnknownQty[idx] || 0) : 0), 0);
  const totalValue = Math.round((preview.total + manualTotal) * 100) / 100;
  // E-08b: المجهول ما يتكتبش صفر — وسم ظاهر على السطر وفي الإجمالي
  const unknownQty = Number(preview.unknownQty) || 0;
  // B2: قيمة البند المعروضة = قيمة الحفظ بالظبط، لا سعر وحدة مقرّب × كمية
  const displayTotal = (_i: { productId: string; quantity: number; unitPrice: number }, idx: number) =>
    preview.itemTotals[idx] ?? 0;

  const resetForm = () => {
    setFormRequestId(crypto.randomUUID());
    setEditingId(null); setRepId(''); setItems([]); setNotes('');
    setDate(localDateString()); setSelectedProductId(''); setProductSearch('');
  };
  const openEdit = (r: any) => {
    setFormRequestId(crypto.randomUUID());
    setEditingId(r.id);
    setRepId(r.representativeId);
    setDate(String(r.date || '').slice(0, 10) || localDateString());
    setNotes(r.notes || '');
    setItems((r.items || []).map((i: any) => ({
      productId: i.productId, productName: i.productName,
      quantity: Number(i.quantity) || 0, unitPrice: Number(i.unitPrice) || 0,
      manualUnitValue: i.manualUnitValue
    })));
    setSelectedProductId(''); setProductSearch('');
    setShowForm(true);
  };
  const handleSubmit = (e: React.FormEvent) => {
    // E194: خانة فلوس فيها نص مش رقم ⇒ الحفظ يترفض بدل ما يكمّل بالقيمة القديمة بصمت
    const badMoney = invalidMoneyText();
    if (badMoney) { appAlert(`«${badMoney}» مش رقم — صحّح الخانة قبل الحفظ.`); return; }
    e.preventDefault();
    const rep = data.representatives.find(r => r.id === repId);
    if (!rep || items.length === 0) {
      appAlert('اختر المندوب وأضف أصنافاً');
      return;
    }
    // 1.7.46: الشاشة والمتجر معًا — بلا طبقة وبلا قيمة يدوية لا حفظ
    for (let idx = 0; idx < items.length; idx++) {
      if (qtyOverLimit(items[idx].quantity)) { appAlert(`الكمية أكبر من الحد المسموح (${MAX_QUANTITY}).`); return; }
      const manual = Number(items[idx].manualUnitValue) || 0;
      if (manual > 0 && (moneyOverLimit(manual) || moneyOverLimit(manual * (preview.itemUnknownQty[idx] || 0)))) {
        appAlert(moneyLimitMessage('القيمة اليدوية', manual)); return;
      }
      if ((preview.itemUnknownQty[idx] || 0) > 0 && !(Number(items[idx].manualUnitValue) > 0)) {
        appAlert(`«${items[idx].productName}»: ${preview.itemUnknownQty[idx]} وحدة مالهاش طبقة تكلفة — اكتب قيمة الوحدة يدويًا قبل الحفظ.`);
        return;
      }
    }
    if (moneyOverLimit(totalValue)) { appAlert(moneyLimitMessage('إجمالي مرتجع المندوب', totalValue)); return; }
    // B-11 (R37): ما نقفلش النموذج غير لما المتجر يقول إنه حفظ
    const payload = {
      representativeId: repId,
      representativeName: rep.name,
      items: items.map(i => ({ productId: i.productId, productName: i.productName, quantity: i.quantity, unitPrice: i.unitPrice, manualUnitValue: i.manualUnitValue })),
      totalValue,
      costUnknownQty: unknownQty,
      date,
      notes,
      requestId: formRequestId
    };
    const saved = editingId ? updateRepresentativeReturn(editingId, payload) : addRepresentativeReturn(payload);
    if (saved !== true) return; // M-006: duplicate يفضل النموذج مفتوحًا
    setShowForm(false);
    resetForm();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">مرتجعات المندوبين</h2>
        </div>
        <button onClick={() => { resetForm(); setShowForm(true); }} className="flex items-center gap-2 bg-secondary text-white px-4 py-2.5 rounded-xl font-medium hover:bg-emerald-600">
          <Plus className="w-4 h-4" /> تسجيل مرتجع مندوب
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="بحث باسم المندوب..."
          className="w-full pr-10 pl-4 py-2.5 rounded-xl bg-surface border border-slate-200 dark:border-slate-700 outline-none focus:ring-2 focus:ring-secondary text-sm" />
      </div>

      <div className="bg-surface rounded-2xl shadow-soft border border-slate-100 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800">
            <tr>
              <th className="text-right p-4 font-medium">المندوب</th>
              <th className="text-right p-4 font-medium">التاريخ</th>
              <th className="text-right p-4 font-medium">الأصناف</th>
              <th className="text-right p-4 font-medium">القيمة</th>
              <th className="text-right p-4 font-medium">ملاحظات</th>
              <th className="text-right p-4 font-medium">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {returnsList.length === 0 ? (
              <tr><td colSpan={6} className="p-8 text-center text-slate-400">لا توجد مرتجعات مندوبين بعد</td></tr>
            ) : returnsList.map(r => (
              <tr key={r.id} className="border-t border-slate-100 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <td className="p-4 font-medium flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-orange-500" />
                  {r.representativeName}
                </td>
                <td className="p-4">{formatDate(r.date)}</td>
                <td className="p-4 text-xs">
                  {r.items.map(i => `${i.productName} (${i.quantity})`).join('، ')}
                </td>
                <td className="p-4 font-bold text-orange-600">
                  {formatCurrency(r.totalValue)}
                  {repReturnUnvaluedUnknownQty(data, r) > 0 && (
                    <span className="block text-xs font-medium text-amber-700">
                      {legacyAssumedUnknownQty(data, r) > 0
                        ? `+ قيمة غير مؤكدة بافتراض آمن (${Math.round(legacyAssumedUnknownQty(data, r) * 100) / 100} وحدة مكافئة) — مش محسوبة؛ السعر تحت أدنى تكلفة وقد يكون خصمًا متفقًا عليه`
                        : `+ قيمة غير معروفة (${repReturnUnvaluedUnknownQty(data, r)} وحدة) — مش محسوبة`}
                    </span>
                  )}
                  {(r.items || []).some((i: any) => Number(i.manualValueTotal) > 0) && (
                    <span className="block text-xs font-normal text-slate-500">
                      منها قيمة يدوية محسوبة: {formatCurrency((r.items || []).reduce((sum: number, i: any) => sum + (Number(i.manualValueTotal) || 0), 0))} (التكلفة غير معروفة)
                    </span>
                  )}
                </td>
                <td className="p-4 text-slate-500">{r.notes || '—'}</td>
                <td className="p-4">
                  <span className="flex flex-wrap gap-1">
                    <button onClick={() => openEdit(r)}
                      className="px-2 py-1 text-xs rounded-lg bg-blue-50 text-blue-700 dark:text-blue-300 font-medium">
                      تعديل
                    </button>
                    <button onClick={() => deleteRepresentativeReturn(r.id)}
                      className="px-2 py-1 text-xs rounded-lg bg-red-50 text-danger font-medium inline-flex items-center gap-1">
                      <Trash2 className="w-3.5 h-3.5" /> حذف
                    </button>
                  </span>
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
            <h3 className="text-lg font-bold">{editingId ? 'تعديل مرتجع مندوب' : 'تسجيل مرتجع إلى مندوب'}</h3>

            <div>
              <label className="text-sm font-medium mb-1 block">المندوب *</label>
              <select required value={repId} onChange={e => { setRepId(e.target.value); setItems([]); }}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary">
                <option value="">اختر المندوب</option>
                {activeRepresentatives(data).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                {repId && !activeRepresentatives(data).some(r => r.id === repId) && (
                  <option value={repId}>{data.representatives.find(r => r.id === repId)?.name || repId}</option>
                )}
              </select>
            </div>

            <div>
              <label className="text-sm font-medium mb-1 block">التاريخ</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />
            </div>

            {/* Add items */}
            <div className="border-t border-slate-100 dark:border-slate-700 pt-3">
              <label className="text-sm font-medium mb-2 block">الأصناف المرجعة</label>
              <div className="flex flex-wrap gap-2 items-end">
                <div className="flex-1 min-w-[180px]">
                  <input value={productSearch} onChange={e => { setProductSearch(e.target.value); setSelectedProductId(''); setShowProductList(true); }}
                    placeholder="ابحث عن صنف..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none focus:ring-2 focus:ring-secondary" />
                  {showProductList && productSearch && !selectedProductId && filteredProducts.length > 0 && (
                    <div className="mt-1 bg-surface border border-slate-200 dark:border-slate-600 rounded-xl shadow-lg max-h-36 overflow-y-auto">
                      {filteredProducts.map(p => (
                        <button key={p.id} type="button"
                          onMouseDown={e => { e.preventDefault(); setSelectedProductId(p.id); setProductSearch(p.name); setShowProductList(false); }}
                          className="w-full text-right px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm">
                          {p.name} (مخزون: {p.currentStock})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <NumberInput min={MIN_QUANTITY} value={qty} onChange={setQty}
                  className="w-20 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-center" />
                <button type="button" onClick={addItem} className="bg-secondary text-white px-3 py-2 rounded-xl text-sm">
                  إضافة
                </button>
              </div>

              {items.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm">
                  {items.map((i, idx) => (
                    <li key={`${i.productId}-${idx}`} className="flex justify-between items-center bg-slate-50 dark:bg-slate-800 rounded-lg px-3 py-2">
                      <span>{i.productName} ×
                        <NumberInput value={Number(i.quantity) || 0}
                          onChange={v => setItems(items.map((it, j) => j === idx ? { ...it, quantity: v } : it))}
                          min={MIN_QUANTITY} placeholder="الكمية"
                          className="w-20 mx-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-center text-sm outline-none" />
                        {preview.itemUnknownQty[idx] > 0 && (
                          <span className="block text-xs text-amber-700">
                            {preview.itemUnknownQty[idx]} وحدة بلا طبقة تكلفة — اكتب قيمة الوحدة يدويًا *
                          </span>
                        )}
                      </span>
                      {preview.itemUnknownQty[idx] > 0 && (
                        <NumberInput value={Number(i.manualUnitValue) || 0}
                          onChange={v => setItems(items.map((it, j) => j === idx ? { ...it, manualUnitValue: v } : it))}
                          placeholder="قيمة الوحدة" className="w-24 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-center text-sm outline-none" />
                      )}
                      <span className="font-medium">{formatCurrency(displayTotal(i, idx) + (Number(i.manualUnitValue) > 0 ? Number(i.manualUnitValue) * (preview.itemUnknownQty[idx] || 0) : 0))}</span>
                      <button type="button" aria-label="حذف البند"
                        onClick={() => setItems(items.filter((_, j) => j !== idx))}
                        className="text-danger text-xs font-medium">حذف</button>
                    </li>
                  ))}
                  <li className="flex justify-between font-bold pt-2 border-t border-slate-200 dark:border-slate-600">
                    <span>إجمالي القيمة</span>
                    <span className="text-orange-600">{formatCurrency(totalValue)}</span>
                    {unknownQty > 0 && (
                      <span data-testid="rep-return-unknown-cost" className="block text-xs font-normal text-amber-700">
                        {unknownQty} وحدة بتكلفة غير معروفة — قيمتها اليدوية محسوبة في الإجمالي ورصيد المندوب
                      </span>
                    )}
                  </li>
                </ul>
              )}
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
