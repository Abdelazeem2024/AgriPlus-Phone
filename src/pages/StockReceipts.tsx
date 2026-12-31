import { useState } from 'react';
import { matchesSearch } from '../lib/searchNormalize';
import { Plus, Search, Trash2, PackagePlus, ClipboardList, Pencil } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useApp } from '../store/AppContext';
import { formatCurrency, formatDate , localDateString, MIN_QUANTITY} from '../lib/utils';
import { appAlert, appConfirm } from '../lib/dialogs';
import NumberInput, { invalidMoneyText } from '../components/NumberInput';
import { activeProducts, activeRepresentatives } from '../lib/activeLists';
import { useProfitGateLocked, PROFIT_MASKED_VALUE } from '../lib/profitGate';

type Line = { productId: string; productName: string; quantity: number; unitCost: number; costZeroKnown?: boolean };

export default function StockReceipts() {
  const { data, addStockReceipt, deleteStockReceipt, updateStockReceipt } = useApp();
  // E999/M-002: تكلفة الشراء (وحدة/سطر/إجمالي فاتورة) على نفس بوابة
  // الأرباح — مقنّعة طول ما الجلسة مقفولة، والإدخال نفسه شغال (خانة
  // سعر الشراء مقنّعة بس قابلة للكتابة، والتعبئة من سعر الصنف ما بتبانش).
  const profitLocked = useProfitGateLocked(data.settings);
  const cost = (v: number) => (profitLocked ? PROFIT_MASKED_VALUE : formatCurrency(v));
  const [search, setSearch] = useState('');
  const [show, setShow] = useState(false);
  const [repId, setRepId] = useState('');
  const [date, setDate] = useState(localDateString());
  const [notes, setNotes] = useState('');
  const [paidAmount, setPaidAmount] = useState(0);
  const [items, setItems] = useState<Line[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [qty, setQty] = useState(1);
  const [unitCost, setUnitCost] = useState(0);
  const [giftZero, setGiftZero] = useState(false);
  const [showProductList, setShowProductList] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  // E1033: مفتاح نموذج الإضافة — يتولّد عند فتح النموذج ولا يتجدد بعد النجاح،
  // فالضغطة التانية المُنتظرة بنفس المفتاح ما تسجّلش سجلًا تانيًا.
  const [formRequestId, setFormRequestId] = useState(() => crypto.randomUUID());


  const list = (data.stockReceipts || [])
    .filter(r => matchesSearch(search, r.representativeName, r.notes))
    .sort((a, b) => b.date.localeCompare(a.date));

  // B-16: الموقوف مايظهرش في قائمة الاختيار
  const filteredProducts = activeProducts(data).filter(p =>
    matchesSearch(productSearch, p.name, p.tradeName, p.company)
  ).slice(0, 8);

  const linesTotal = items.reduce((s, i) => s + i.quantity * i.unitCost, 0);

  const addLine = () => {
    const badAdd = invalidMoneyText();
    if (badAdd) { appAlert(`«${badAdd}» مش رقم — صحّح الخانة قبل الإضافة.`); return; }
    const product = data.products.find(p => p.id === selectedProductId);
    if (!product) {
      appAlert('اختر صنفاً من نتائج البحث');
      return;
    }
    if (qty <= 0) {
      appAlert('أدخل عدد العبوات');
      return;
    }
    if (unitCost < 0) {
      appAlert('أدخل سعر الشراء');
      return;
    }
    const gift = unitCost === 0 && giftZero;
    const existing = items.find(i => i.productId === product.id && i.unitCost === unitCost && !!i.costZeroKnown === gift);
    if (existing) {
      setItems(items.map(i =>
        i.productId === product.id && i.unitCost === unitCost && !!i.costZeroKnown === gift
          ? { ...i, quantity: i.quantity + qty }
          : i
      ));
    } else {
      setItems([...items, { productId: product.id, productName: product.name, quantity: qty, unitCost, ...(gift ? { costZeroKnown: true } : {}) }]);
    }
    setSelectedProductId('');
    setProductSearch('');
    setShowProductList(false);
    setQty(1);
    setUnitCost(0);
    setGiftZero(false);
  };

  const reset = () => {
    setFormRequestId(crypto.randomUUID());
    setEditingId(null);
    setRepId('');
    setDate(localDateString());
    setNotes('');
    setPaidAmount(0);
    setItems([]);
    setProductSearch('');
    setSelectedProductId('');
    setQty(1);
    setUnitCost(0);
  };

  // B4/U-076: تعديل الاستلام من الواجهة — نفس النموذج، والمتجر يزامن
  // الطبقات والفرق والدفعة والمندوب والتاريخ.
  const openEdit = (r: any) => {
    setFormRequestId(crypto.randomUUID());
    setEditingId(r.id);
    setRepId(r.representativeId || '');
    setDate(r.date || localDateString());
    setNotes(r.notes || '');
    setPaidAmount(Number(r.paidAmount) || 0);
    setItems((r.items || []).map((i: any) => ({ productId: i.productId, productName: i.productName, quantity: i.quantity, unitCost: i.unitCost || 0, ...(i.costZeroKnown ? { costZeroKnown: true } : {}) })));
    setShow(true);
  };

  const submit = (e: React.FormEvent) => {
    // E194: خانة فلوس فيها نص مش رقم ⇒ الحفظ يترفض بدل ما يكمّل بالقيمة القديمة بصمت
    const badMoney = invalidMoneyText();
    if (badMoney) { appAlert(`«${badMoney}» مش رقم — صحّح الخانة قبل الحفظ.`); return; }
    e.preventDefault();
    const rep = data.representatives.find(r => r.id === repId);
    if (!rep) {
      appAlert('اختر المندوب');
      return;
    }
    if (items.length === 0 && paidAmount <= 0) {
      appAlert('أدخل أصنافاً أو مبلغاً مسدداً على الأقل');
      return;
    }
    if (items.length === 0 && paidAmount > 0) {
      if (!appConfirm('أنت تقوم بالحفظ دون إدخال أصناف.\nهل تريد الاستمرار؟')) return;
    }
    if (items.length > 0 && paidAmount <= 0) {
      if (!appConfirm('أنت لم تدخل مبلغاً مسدداً.\nهل تريد الاستمرار؟')) return;
    }
    // B-11 (R37): النموذج كان بيقفل ويقول نجاح من غير ما يبص على نتيجة المتجر.
    const payload = {
      representativeId: repId,
      representativeName: rep.name,
      items,
      date,
      notes,
      paidAmount,
      requestId: formRequestId
    } as any;
    const saved = editingId ? updateStockReceipt(editingId, payload) : addStockReceipt(payload);
    if (saved !== true) return; // M-006: duplicate يفضل النموذج مفتوحًا // المتجر رفض (تكلفة/تاريخ/مبلغ) ورسالته ظاهرة
    setShow(false);
    reset();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">فواتير الشراء (استلام ودفع)</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* زر دائم: بضاعة أول المدة مستند منفصل، وموجود هنا لأن رسالة نقص
              المخزون في شاشة البيع بتوجّه المستخدم لنفس المكان ده */}
          <Link to="/opening-stock" className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-medium border border-secondary text-secondary hover:bg-emerald-50 dark:hover:bg-emerald-900/20">
            <ClipboardList className="w-4 h-4" /> بضاعة أول المدة
          </Link>
          <button onClick={() => { reset(); setShow(true); }} className="flex items-center gap-2 bg-secondary text-white px-4 py-2.5 rounded-xl font-medium hover:bg-emerald-600">
            <Plus className="w-4 h-4" /> فاتورة شراء جديدة
          </button>
        </div>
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
              <th className="text-right p-4">المندوب</th>
              <th className="text-right p-4">التاريخ</th>
              <th className="text-right p-4">الأصناف</th>
              <th className="text-right p-4">إجمالي الفاتورة</th>
              <th className="text-right p-4">المسدد</th>
              <th className="text-right p-4">تنبيهات</th>
              <th className="text-right p-4">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr><td colSpan={7} className="p-8 text-center text-slate-400">لا توجد فواتير شراء</td></tr>
            ) : list.map(r => (
              <tr key={r.id} className="border-t border-slate-100 dark:border-slate-700">
                <td className="p-4 font-medium"><span className="flex items-center gap-2"><PackagePlus className="w-4 h-4 text-secondary" />{r.representativeName}</span></td>
                <td className="p-4">{formatDate(r.date)}</td>
                <td className="p-4 text-xs max-w-[220px]">{r.items.map(i => `${i.productName} (${i.quantity}×${profitLocked ? PROFIT_MASKED_VALUE : (i.unitCost || 0)}${(i as any).costZeroKnown ? ' هدية' : ''})`).join('، ')}</td>
                <td className="p-4 font-bold">{cost(r.totalValue || 0)}</td>
                <td className="p-4 text-green-600">{formatCurrency(r.paidAmount || 0)}</td>
                <td className="p-4 text-xs">
                  {/* R17: حقول التنبيه لازم تظهر — حقل محدش بيقراه = فلوس مش ظاهرة */}
                  {Number((r as any).overpaidGap) > 0.005 && (
                    <div className="text-amber-600">دفعة زيادة {cost(Number((r as any).overpaidGap))}</div>
                  )}
                  {Number((r as any).costUnknownQty) > 0.005 && (
                    <div className="text-orange-600">تكلفة غير معروفة: {Number((r as any).costUnknownQty)} وحدة</div>
                  )}
                  {(r as any).paymentAboveKnownTotal && (
                    <div className="text-red-600">المدفوع أكبر من المعروف</div>
                  )}
                </td>
                <td className="p-4">
                  <button onClick={() => openEdit(r)} title="تعديل الاستلام (تصحيح تكلفة/كمية/مندوب/تاريخ)" className="p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"><Pencil className="w-4 h-4" /></button>
                  <button onClick={() => deleteStockReceipt(r.id)} className="p-2.5 ms-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-red-50"><Trash2 className="w-4 h-4 text-danger" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {show && (
        <div className="fixed inset-0 bg-black/40 z-40 flex items-center justify-center p-4 overflow-y-auto" >
          <form onClick={e => e.stopPropagation()} onSubmit={submit} className="bg-surface rounded-2xl p-6 w-full max-w-2xl shadow-xl space-y-4 my-6">
            <h3 className="text-lg font-bold">{editingId ? 'تعديل فاتورة شراء (تصحيح تكلفة/كمية)' : 'فاتورة شراء جديدة (استلام + دفع)'}</h3>

            <select required value={repId} onChange={e => setRepId(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary">
              <option value="">اختر اسم المندوب</option>
              {activeRepresentatives(data).map(r => (
                <option key={r.id} value={r.id}>{r.name}{r.company ? ` — ${r.company}` : ''}</option>
              ))}
            </select>

            <input type="date" required value={date} onChange={e => setDate(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />

            <div className="border border-slate-200 dark:border-slate-600 rounded-xl p-4 space-y-3">
              <p className="text-sm font-medium">إضافة أصناف للفاتورة</p>
              <div className="relative">
                <input value={productSearch}
                  onChange={e => { setProductSearch(e.target.value); setSelectedProductId(''); setShowProductList(true); }}
                  onFocus={() => setShowProductList(true)}
                  placeholder="ابحث عن اسم الصنف..."
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary text-sm" />
                {showProductList && productSearch && !selectedProductId && filteredProducts.length > 0 && (
                  <div className="absolute z-20 mt-1 w-full bg-surface border border-slate-200 dark:border-slate-600 rounded-xl shadow-lg max-h-40 overflow-y-auto">
                    {filteredProducts.map(p => (
                      <button key={p.id} type="button"
                        onClick={() => {
                          setSelectedProductId(p.id);
                          setProductSearch(p.name);
                          setUnitCost(p.purchasePrice || 0);
                          setShowProductList(false);
                        }}
                        className="w-full text-right px-4 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm">
                        {p.name} {p.company ? `— ${p.company}` : ''}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <NumberInput min={MIN_QUANTITY} value={qty} onChange={setQty}
                  placeholder="عدد العبوات" className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none" />
                <NumberInput min={0} step={0.01} value={unitCost} onChange={setUnitCost} masked={profitLocked}
                  placeholder="سعر شراء العبوة" className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none" />
                <button type="button" onClick={addLine} className="bg-secondary text-white rounded-xl text-sm font-medium flex items-center justify-center gap-1">
                  <Plus className="w-4 h-4" /> إضافة
                </button>
              </div>
              {unitCost === 0 && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={giftZero} onChange={e => setGiftZero(e.target.checked)} />
                  هدية / تكلفة صفر مؤكدة (مش تكلفة غير معروفة)
                </label>
              )}

              {items.length > 0 && (
                <div className="overflow-x-auto">
                <table className="w-full text-sm mt-2">
                  <thead className="bg-slate-50 dark:bg-slate-800">
                    <tr>
                      <th className="text-right p-2">الصنف</th>
                      <th className="text-right p-2">العدد</th>
                      <th className="text-right p-2">سعر الشراء</th>
                      <th className="text-right p-2">الإجمالي</th>
                      <th className="p-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i, idx) => (
                      <tr key={`${i.productId}-${idx}`} className="border-t border-slate-100 dark:border-slate-700">
                        <td className="p-2">{i.productName}{i.costZeroKnown ? ' (هدية صفر مؤكدة)' : ''}</td>
                        <td className="p-2">{i.quantity}</td>
                        <td className="p-2">{cost(i.unitCost)}</td>
                        <td className="p-2 font-medium">{cost(i.quantity * i.unitCost)}</td>
                        <td className="p-2">
                          <button type="button" onClick={() => setItems(items.filter((_, j) => j !== idx))} className="text-danger text-xs">حذف</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="font-bold border-t">
                      <td className="p-2" colSpan={3}>إجمالي الأصناف</td>
                      <td className="p-2 text-secondary">{cost(linesTotal)}</td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
                </div>
              )}
            </div>

            <NumberInput min={0} step={0.01} value={paidAmount} onChange={setPaidAmount}
              placeholder="المبلغ المسدد للمندوب (اختياري)"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />

            <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="ملاحظات"
              rows={2} className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none" />

            <div className="flex gap-3">
              <button type="submit" className="flex-1 bg-secondary text-white py-2.5 rounded-xl font-medium">{editingId ? 'حفظ التعديل' : 'حفظ الفاتورة'}</button>
              <button type="button" onClick={() => setShow(false)} className="flex-1 bg-slate-100 dark:bg-slate-700 py-2.5 rounded-xl">إلغاء</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
