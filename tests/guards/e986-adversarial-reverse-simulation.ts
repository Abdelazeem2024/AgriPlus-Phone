/** E986: محاكاة عكسية عدائية — موظف أول يوم عمل يفعل كل شيء خطأ.
 *  أكثر من 1000 افتراض منفّذ فعليًا ضد الكود الحقيقي 1.7.42:
 *  عمليات متجر خاطئة ببذور متعددة، طفرات ملف استيراد، فصل كهرباء أثناء
 *  الكتابة/الاستيراد، نقرات مزدوجة وتكرار، تشويش على المحللات (مساعد/ترخيص/
 *  إعلانات/مصروفات)، وملفات تصدير مقطوعة/محرّفة. بعد كل سيناريو ثوابت:
 *  لا انهيار، لا أرقام مستحيلة/غير منتهية، لا ازدواج صامت، لا فقد صامت،
 *  والاستيراد الفاشل لا يمسّ البيانات الحية.
 *  وضع التقرير: ADV_REPORT=1 يطبع الانتهاكات دون إفشال (للاستكشاف). */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const REPORT = process.env.ADV_REPORT === '1';
const now = '2026-12-14T00:00:00.000Z';
const counts: Record<string, number> = {};
const violations: { cat: string; msg: string }[] = [];
const soft: Record<string, number> = {};
let checks = 0;
function scenario(cat: string) { counts[cat] = (counts[cat] || 0) + 1; }
const violSeen = new Map<string, number>();
function viol(cat: string, msg: string) {
  const sig = cat + '|' + msg.replace(/[0-9٠-٩]+(\.[0-9]+)?/g, '#').replace(/بذرة # خطوة #/g, '').slice(0, 140);
  violSeen.set(sig, (violSeen.get(sig) || 0) + 1);
  if ((violSeen.get(sig) || 0) === 1 && violations.length < 400) violations.push({ cat, msg });
}
function softNote(k: string) { soft[k] = (soft[k] || 0) + 1; }
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clone = (x: any) => JSON.parse(JSON.stringify(x));

function walkFinite(x: any, path: string, cat: string, depth = 0): void {
  checks++;
  if (depth > 8 || x === null || x === undefined) return;
  if (typeof x === 'number') {
    if (!Number.isFinite(x)) viol(cat, `رقم غير منتهٍ عند ${path}: ${x}`);
    return;
  }
  if (Array.isArray(x)) { x.forEach((v, i) => walkFinite(v, `${path}[${i}]`, cat, depth + 1)); return; }
  if (typeof x === 'object') for (const [k, v] of Object.entries(x)) walkFinite(v, `${path}.${k}`, cat, depth + 1);
}
const SECTIONS = ['customers', 'representatives', 'products', 'invoices', 'collections', 'returns',
  'stockReceipts', 'inventoryLayers', 'representativeReturns', 'payments', 'stockMovements',
  'expenses', 'openingStockDocs', 'auditLogs'];
function saneData(d: any, cat: string, label: string) {
  if (!d || typeof d !== 'object') { viol(cat, `${label}: البيانات ليست كائنًا`); return; }
  for (const s of SECTIONS) {
    checks++;
    if (!Array.isArray(d[s])) { viol(cat, `${label}: قسم ${s} ليس قائمة (${typeof d[s]})`); continue; }
    const ids = new Set<string>();
    for (const r of d[s]) {
      if (r && typeof r === 'object' && r.id !== undefined) {
        if (ids.has(String(r.id))) viol(cat, `${label}: معرّف مكرر في ${s}: ${r.id}`);
        ids.add(String(r.id));
      }
    }
  }
  walkFinite(d, 'data', cat);
  const bad = (cond: boolean, msg: string) => { checks++; if (!cond) viol(cat, `${label}: ${msg}`); };
  for (const c of d.customers || []) bad(typeof c.name === 'string' && c.name.trim().length > 0, `عميل بلا اسم (${c.id})`);
  for (const r of d.representatives || []) bad(typeof r.name === 'string' && r.name.trim().length > 0, `مندوب بلا اسم (${r.id})`);
  for (const p of d.products || []) {
    bad(typeof p.name === 'string' && p.name.trim().length > 0, `صنف بلا اسم (${p.id})`);
    bad(!(p.salePrice < 0) && !(p.purchasePrice < 0), `صنف بسعر سالب ${p.name}: بيع ${p.salePrice} شراء ${p.purchasePrice}`);
    if (p.currentStock < 0) softNote('مخزون سالب بقرار مالك مع تحذير'); // قرار مالك ١١ ديسمبر: بيع فوق المخزون مسموح بتحذير وتدقيق
  }
  for (const inv of d.invoices || []) {
    bad(!(inv.total < 0), `فاتورة بإجمالي سالب ${inv.number}: ${inv.total}`);
    bad(!(inv.discount < 0), `فاتورة بخصم سالب ${inv.number}: ${inv.discount}`);
    for (const it of inv.items || []) {
      bad(it.quantity > 0, `بند فاتورة بكمية غير موجبة ${inv.number}: ${it.quantity}`);
      bad(!(it.unitPrice < 0), `بند فاتورة بسعر سالب ${inv.number}: ${it.unitPrice}`);
    }
  }
  for (const c of d.collections || []) bad(c.amount > 0, `تحصيل بمبلغ غير موجب: ${c.amount}`);
  for (const p of d.payments || []) bad(p.amount > 0, `مدفوع بمبلغ غير موجب: ${p.amount}`);
  for (const e of d.expenses || []) bad(e.amount > 0, `مصروف بمبلغ غير موجب: ${e.amount}`);
  for (const r of d.returns || []) {
    bad(!(r.total < 0), `مرتجع بإجمالي سالب: ${r.total}`);
    for (const it of r.items || []) bad(it.quantity > 0, `بند مرتجع بكمية غير موجبة: ${it.quantity}`);
  }
  for (const s of d.stockReceipts || []) for (const it of s.items || []) {
    bad(it.quantity > 0, `بند استلام بكمية غير موجبة: ${it.quantity}`);
    bad(!(it.unitCost < 0), `بند استلام بتكلفة سالبة: ${it.unitCost}`);
  }
  for (const l of d.inventoryLayers || []) bad(!(l.quantity < 0), `طبقة مخزون بكمية سالبة: ${l.quantity}`);
  for (const rr of d.representativeReturns || []) for (const it of rr.items || []) {
    bad(it.quantity > 0, `بند مرتجع مندوب بكمية غير موجبة: ${it.quantity}`);
  }
}

function richSeed(): any {
  const cust = (id: string, name: string, openingBalance = 0) => ({
    id, name, phone: '01000000000', address: '', region: '', notes: '', status: 'active',
    openingBalance, createdAt: now, updatedAt: now });
  const prod = (id: string, name: string, stock: number, sale = 100, buy = 60) => ({
    id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: buy, salePrice: sale, minStock: 0, currentStock: stock, category: 'pesticide',
    notes: '', createdAt: now, updatedAt: now });
  return makeData({
    customers: [cust('c1', 'أحمد', 500), cust('c2', 'محمود', -200), cust('c3', 'سارة')],
    representatives: [
      { id: 'r1', name: 'مندوب أول', phone: '', company: 'شركة', region: '', notes: '', createdAt: now, updatedAt: now },
      { id: 'r2', name: 'مندوب ثانٍ', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
    products: [prod('p1', 'مبيد أ', 20), prod('p2', 'سماد ب', 5, 50, 30), prod('p3', 'بذور ج', 0, 200, 120)],
    inventoryLayers: [
      { id: 'l1', productId: 'p1', quantity: 20, unitCost: 60, receiptId: 's1', date: '2026-12-01' },
      { id: 'l2', productId: 'p2', quantity: 5, unitCost: 30, receiptId: 's1', date: '2026-12-01' }],
    stockReceipts: [{ id: 's1', representativeId: 'r1', representativeName: 'مندوب أول', date: '2026-12-01',
      items: [{ productId: 'p1', productName: 'مبيد أ', quantity: 20, unitCost: 60 },
              { productId: 'p2', productName: 'سماد ب', quantity: 5, unitCost: 30 }],
      totalValue: 1350, paidAmount: 350, notes: '', createdAt: now }],
    expenses: [{ id: 'x1', category: 'إيجار', amount: 300, date: '2026-12-05', note: '', createdAt: now }],
    openingStockDocs: []
  });
}

setupDom({ storage: { 'agri-plus-data': JSON.stringify(richSeed()) } });
process.env.NODE_ENV = 'test';
const ls: any = (globalThis as any).localStorage;
const storage: any = await import('../../src/db/storage');
const profitLib: any = await import('../../src/lib/profit');
const statementLib: any = await import('../../src/lib/statement');
storage.restoreMemoryCache(richSeed());
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => alerts.push(String(m));
(globalThis as any).window.confirm = () => true;

// ═══ ١) عمليات متجر خاطئة عبر الواجهة الحقيقية ═══
const app = await renderApp();
const ctx = () => app.ctx() as any;
async function act(fn: () => any) {
  let r: any; let err: any = null;
  await app.act(async () => { try { r = fn(); } catch (e) { err = e; } });
  return { r, err };
}
const BAD_NUMS = [0, -1, -999.99, NaN, Infinity, -Infinity, 1e15, 0.001, 1e-9, 999999999.99];
const BAD_DATES = ['', 'x', '2026-13-40', '2023-02-29', '0000-00-00', '9999-12-31', '2026/12/01', '01-12-2026', '2026-12-01T99:99'];
const BAD_NAMES = ['', '   ', 'أ'.repeat(5000), '<script>alert(1)</script>', "'; DROP TABLE--", '😀😀', '\n\r\t', '0', 'null', 'undefined'];
const pick = (rand: () => number, arr: any[]) => arr[Math.floor(rand() * arr.length)];

function wrongOp(rand: () => number, i: number): { label: string; run: (c: any) => any } {
  const d = ctx().data;
  const custId = pick(rand, [...d.customers.map((c: any) => c.id), 'ghost', '', null, undefined]);
  const prodId = pick(rand, [...d.products.map((p: any) => p.id), 'ghost', '']);
  const repId = pick(rand, [...d.representatives.map((r: any) => r.id), 'ghost', '']);
  const invId = d.invoices.length ? pick(rand, [...d.invoices.map((x: any) => x.id), 'ghost']) : 'ghost';
  const bn = () => pick(rand, BAD_NUMS);
  const bd = () => pick(rand, BAD_DATES);
  const bname = () => pick(rand, BAD_NAMES);
  const qty = () => pick(rand, [0, -3, 0.5, 1e6, NaN, Infinity, 2, 7]);
  const price = () => pick(rand, [0, -50, NaN, Infinity, 1e12, 33.333, 100]);
  const ops: { label: string; run: (c: any) => any }[] = [
    { label: 'عميل باسم فاسد/رصيد فاسد', run: c => c.addCustomer({ name: bname(), phone: bname(), address: '', region: '', notes: '', status: 'active', openingBalance: bn() }) },
    { label: 'عميل مكرر الاسم', run: c => c.addCustomer({ name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0 }) },
    { label: 'تعديل عميل شبح/قيم فاسدة', run: c => c.updateCustomer(custId, { name: bname(), openingBalance: bn() }) },
    { label: 'حذف عميل مرتبط/شبح', run: c => c.deleteCustomer(custId) },
    { label: 'مندوب باسم فاسد', run: c => c.addRepresentative({ name: bname(), phone: '', company: '', region: '', notes: '' }) },
    { label: 'حذف مندوب مرتبط/شبح', run: c => c.deleteRepresentative(repId) },
    { label: 'صنف بأسعار فاسدة', run: c => c.addProduct({ name: bname(), tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: price(), salePrice: price(), minStock: bn(), category: 'pesticide', notes: '' }) },
    { label: 'تعديل صنف لأسعار سالبة', run: c => c.updateProduct(prodId, { salePrice: price(), purchasePrice: price(), name: bname() }) },
    { label: 'حذف صنف مرتبط/شبح', run: c => c.deleteProduct(prodId) },
    { label: 'فاتورة بكمية/سعر/خصم/مدفوع فاسد', run: c => {
        const q = qty(), pr = price();
        return c.addInvoice({ customerId: custId, customerName: 'x', date: bd(),
          items: [{ productId: prodId, productName: 'x', quantity: q, unitPrice: pr, total: q * pr }],
          subtotal: q * pr, discount: bn(), total: bn(), notes: bname() }, bn(), { requestId: `adv-${i}-${Math.floor(rand() * 3)}` });
      } },
    { label: 'فاتورة بلا بنود/بنود مكررة ضخمة', run: c => c.addInvoice({ customerId: custId, customerName: 'x', date: '2026-12-10',
        items: rand() < 0.5 ? [] : Array.from({ length: 50 }, () => ({ productId: prodId, productName: 'x', quantity: 3, unitPrice: 10, total: 30 })),
        subtotal: 4500, discount: 0, total: 4500, notes: '' }, 0) },
    { label: 'فاتورة بيع فوق المخزون بكثير', run: c => c.addInvoice({ customerId: custId, customerName: 'x', date: '2026-12-10',
        items: [{ productId: prodId, productName: 'x', quantity: 100000, unitPrice: 10, total: 1000000 }],
        subtotal: 1000000, discount: 0, total: 1000000, notes: '' }, 0) },
    { label: 'تعديل فاتورة لقيم فاسدة', run: c => c.updateInvoice(invId, { total: bn(), discount: bn(), date: bd() }, { paidNow: bn() }) },
    { label: 'حذف فاتورة مرتبطة/شبح', run: c => c.deleteInvoice(invId) },
    { label: 'تحصيل فاسد/زائد/لشبح', run: c => c.addCollection({ customerId: custId, customerName: 'x', amount: bn(), date: bd(), notes: '' }) },
    { label: 'تحصيل أكبر من كل الديون', run: c => c.addCollection({ customerId: custId, customerName: 'x', amount: 1e9, date: '2026-12-10', notes: '' }) },
    { label: 'حذف تحصيل شبح/مرتين', run: c => c.deleteCollection(pick(rand, [...c.data.collections.map((x: any) => x.id), 'ghost'])) },
    { label: 'مصروف فاسد', run: c => c.addExpense({ category: bname(), amount: bn(), date: bd(), note: bname() }) },
    { label: 'تعديل/حذف مصروف شبح', run: c => rand() < 0.5
        ? c.updateExpense('ghost', { category: 'إيجار', amount: bn(), date: bd(), note: '' })
        : c.deleteExpense(pick(rand, [...c.data.expenses.map((x: any) => x.id), 'ghost'])) },
    { label: 'مرتجع بكمية زائدة/فاسدة', run: c => c.addReturn({ invoiceId: invId, customerId: custId, customerName: 'x', date: bd(),
        items: [{ productId: prodId, productName: 'x', quantity: qty(), unitPrice: price(), total: bn() }],
        total: bn(), refundAmount: bn(), notes: '' }, { requestId: `advr-${i}-${Math.floor(rand() * 3)}` }) },
    { label: 'حذف/إلغاء مرتجع شبح/مرتين', run: c => {
        const id = pick(rand, [...c.data.returns.map((x: any) => x.id), 'ghost']);
        return rand() < 0.5 ? c.deleteReturn(id) : c.cancelReturn(id, bname(), { cashReturned: rand() < 0.5 });
      } },
    { label: 'استلام مخزون فاسد', run: c => c.addStockReceipt({ representativeId: repId, representativeName: 'x', date: bd(),
        items: [{ productId: prodId, productName: 'x', quantity: qty(), unitCost: price() }], paidAmount: bn(), notes: '' }) },
    { label: 'حذف/تعديل استلام مرتبط', run: c => {
        const id = pick(rand, [...c.data.stockReceipts.map((x: any) => x.id), 'ghost']);
        return rand() < 0.5 ? c.deleteStockReceipt(id) : c.updateStockReceipt(id, { representativeId: repId, representativeName: 'x', date: bd(),
          items: [{ productId: prodId, productName: 'x', quantity: qty(), unitCost: price() }], paidAmount: bn(), notes: '' });
      } },
    { label: 'مدفوع لمندوب فاسد/زائد', run: c => c.addPayment({ representativeId: repId, representativeName: 'x', amount: bn(), date: bd(), notes: '' }) },
    { label: 'حذف/تعديل مدفوع شبح', run: c => {
        const id = pick(rand, [...c.data.payments.map((x: any) => x.id), 'ghost']);
        return rand() < 0.5 ? c.deletePayment(id) : c.updatePayment(id, { representativeId: repId, representativeName: 'x', amount: bn(), date: bd(), notes: '' });
      } },
    { label: 'مرتجع مندوب فاسد/زائد', run: c => c.addRepresentativeReturn({ representativeId: repId, representativeName: 'x', date: bd(),
        items: [{ productId: prodId, productName: 'x', quantity: qty(), unitPrice: price(), total: bn() }], total: bn(), notes: '' }) },
    { label: 'حذف مرتجع مندوب شبح/مرتين', run: c => c.deleteRepresentativeReturn(pick(rand, [...c.data.representativeReturns.map((x: any) => x.id), 'ghost'])) },
    { label: 'إعدادات فاسدة', run: c => { c.updateSettings({ name: bname(), phone: bname(), currency: bname() }); return true; } },
    { label: 'إيقاف/تشغيل كيانات شبح', run: c => { c.setCustomerActive(custId, rand() < 0.5); c.setProductActive(prodId, rand() < 0.5); c.setRepresentativeActive(repId, rand() < 0.5); return true; } },
  ];
  return ops[Math.floor(rand() * ops.length)];
}

for (let seed = 1; seed <= 30; seed++) {
  const rand = rng(seed * 7919);
  for (let step = 0; step < 25; step++) {
    scenario('عمليات متجر خاطئة');
    const op = wrongOp(rand, seed * 100 + step);
    const alertsBefore = alerts.length;
    const { r, err } = await act(() => op.run(ctx()));
    if (err) viol('عمليات متجر خاطئة', `انهيار في «${op.label}» بذرة ${seed} خطوة ${step}: ${err?.message || err}`);
    if (r === false && alerts.length === alertsBefore) softNote('رفض صامت: ' + op.label);
    saneData(ctx().data, 'عمليات متجر خاطئة', `بذرة ${seed} خطوة ${step} ${op.label}`);
    // أرقام الصفحات لا تنهار ولا تخرج غير منتهية
    try {
      const d = ctx().data;
      const p = profitLib.computeProfit(d.invoices, d.returns, d.representativeReturns);
      checks++; if (!Number.isFinite(p.netProfit)) viol('عمليات متجر خاطئة', `ربح غير منتهٍ بذرة ${seed} خطوة ${step}`);
      for (const c of d.customers.slice(0, 3)) {
        const b = statementLib.customerBalance(c.id, d);
        checks++; if (!Number.isFinite(b)) viol('عمليات متجر خاطئة', `رصيد عميل غير منتهٍ ${c.name}`);
      }
    } catch (e: any) { viol('عمليات متجر خاطئة', `انهيار حساب صفحات بذرة ${seed} خطوة ${step}: ${e?.message}`); }
  }
}

// ═══ ٢) نقرات مزدوجة وتكرار نفس العملية ═══
{
  const inv = () => ({ customerId: 'c1', customerName: 'أحمد', date: '2026-12-10',
    items: [{ productId: 'p1', productName: 'مبيد أ', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100, notes: '' });
  for (let k = 0; k < 20; k++) {
    scenario('نقرات مزدوجة وتكرار');
    const before = ctx().data.invoices.length;
    await act(() => ctx().addInvoice(inv(), 0, { requestId: `dbl-${k}` }));
    await act(() => ctx().addInvoice(inv(), 0, { requestId: `dbl-${k}` }));
    await act(() => ctx().addInvoice(inv(), 0, { requestId: `dbl-${k}` }));
    checks++;
    if (ctx().data.invoices.length !== before + 1) {
      // قد تُرفض أصلًا لنقص مخزون/ترخيص — المهم ألا تتضاعف
      if (ctx().data.invoices.length > before + 1) viol('نقرات مزدوجة وتكرار', `فاتورة requestId=dbl-${k} تكررت ${ctx().data.invoices.length - before} مرات`);
      else softNote('فاتورة مكررة الطلب رُفضت أصلًا');
    }
    saneData(ctx().data, 'نقرات مزدوجة وتكرار', `dbl-${k}`);
  }
  for (let k = 0; k < 40; k++) {
    scenario('نقرات مزدوجة وتكرار');
    const d = ctx().data;
    const targets: [string, (c: any, id: string) => any, any[]][] = [
      ['حذف عميل مرتين', (c, id) => c.deleteCustomer(id), d.customers],
      ['حذف صنف مرتين', (c, id) => c.deleteProduct(id), d.products],
      ['حذف فاتورة مرتين', (c, id) => c.deleteInvoice(id), d.invoices],
      ['إلغاء مرتجع مرتين', (c, id) => c.cancelReturn(id, 'خطأ', { cashReturned: true }), d.returns],
      ['حذف مصروف مرتين', (c, id) => c.deleteExpense(id), d.expenses],
      ['حذف تحصيل مرتين', (c, id) => c.deleteCollection(id), d.collections],
    ];
    const [label, fn, list] = targets[k % targets.length];
    const id = list.length ? list[k % list.length].id : 'ghost';
    const a = await act(() => fn(ctx(), id));
    const b = await act(() => fn(ctx(), id));
    if (a.err || b.err) viol('نقرات مزدوجة وتكرار', `انهيار ${label}: ${a.err?.message || b.err?.message}`);
    saneData(ctx().data, 'نقرات مزدوجة وتكرار', label);
  }
}
await app.unmount();

// ═══ ٣) طفرات ملف الاستيراد فوق بيانات حية ═══
const liveSeed = richSeed();
async function resetLive() {
  ls.clear();
  storage.restoreMemoryCache(clone(liveSeed));
  storage.saveData(clone(liveSeed), { allowEmpty: true, allowStaleWrite: true });
}
await resetLive();
const baseExport = storage.exportToJSON();
const baseObj = JSON.parse(baseExport);
const liveFingerprint = () => {
  const d = storage.loadData();
  return SECTIONS.map(s => `${s}:${(d[s] || []).length}`).join('|') +
    `|cust:${(d.customers || []).map((c: any) => c.id + '=' + c.openingBalance).join(',')}`;
};
const MUTATIONS: [string, (o: any, section: string) => void][] = [
  ['حذف القسم', (o, s) => { delete o[s]; }],
  ['القسم null', (o, s) => { o[s] = null; }],
  ['القسم كائن', (o, s) => { o[s] = { x: 1 }; }],
  ['القسم نص', (o, s) => { o[s] = 'نص'; }],
  ['القسم رقم', (o, s) => { o[s] = 42; }],
  ['القسم فارغ []', (o, s) => { o[s] = []; }],
  ['عناصر null', (o, s) => { o[s] = [null, null]; }],
  ['عناصر فارغة {}', (o, s) => { o[s] = [{}, {}]; }],
  ['عناصر نصوص/أرقام', (o, s) => { o[s] = ['x', 7, true]; }],
  ['معرّفات مكررة', (o, s) => { if (Array.isArray(o[s]) && o[s].length) o[s] = [o[s][0], clone(o[s][0]), clone(o[s][0])]; else o[s] = [{ id: 'dup' }, { id: 'dup' }]; }],
  ['مبالغ سالبة', (o, s) => { for (const r of o[s] || []) if (r && typeof r === 'object') for (const k of ['amount', 'total', 'openingBalance', 'salePrice', 'purchasePrice', 'currentStock', 'quantity', 'unitPrice', 'unitCost', 'discount', 'paidAmount', 'totalValue']) if (k in r) r[k] = -Math.abs(Number(r[k]) || 1) - 5; }],
  ['مبالغ نصية', (o, s) => { for (const r of o[s] || []) if (r && typeof r === 'object') for (const k of ['amount', 'total', 'openingBalance', 'salePrice']) if (k in r) r[k] = '١٢٣abc'; }],
  ['مبالغ ضخمة', (o, s) => { for (const r of o[s] || []) if (r && typeof r === 'object') for (const k of ['amount', 'total', 'openingBalance']) if (k in r) r[k] = 1e15; }],
  ['تواريخ فاسدة', (o, s) => { for (const r of o[s] || []) if (r && typeof r === 'object' && 'date' in r) r.date = '2026-99-99'; }],
  ['أسماء فارغة/ضخمة', (o, s) => { for (const r of o[s] || []) if (r && typeof r === 'object' && 'name' in r) r.name = ''; }],
  ['روابط شبح', (o, s) => { for (const r of o[s] || []) if (r && typeof r === 'object') for (const k of ['customerId', 'productId', 'representativeId', 'invoiceId']) if (k in r) r[k] = 'ghost-' + k; }],
  ['حقول إضافية غريبة', (o, s) => { for (const r of o[s] || []) if (r && typeof r === 'object') { r.__proto__ = { polluted: 1 }; r.extra = { deep: [1, 2, 3] }; } }],
  ['بنود فاسدة', (o, s) => { for (const r of o[s] || []) if (r && Array.isArray(r.items)) r.items = [{ productId: 'p1', quantity: -5, unitPrice: -10, total: -50 }, null, {}]; }],
];
for (const section of Object.keys(storage.IMPORT_SECTION_LABELS)) {
  for (const [mLabel, mutate] of MUTATIONS) {
    scenario('طفرات استيراد');
    await resetLive();
    const before = liveFingerprint();
    const obj = clone(baseObj);
    delete obj.integrityHash; // ملف قديم/أجنبي بلا بصمة: نختبر طبقة التحقق نفسها
    try { mutate(obj, section); } catch { continue; }
    let imp: any; let err: any = null;
    try { imp = await storage.importFromJSON(JSON.stringify(obj)); } catch (e) { err = e; }
    if (err) { viol('طفرات استيراد', `انهيار استيراد ${section}/${mLabel}: ${err?.message}`); continue; }
    checks++;
    if (!imp || typeof imp.success !== 'boolean' || typeof imp.message !== 'string' || !imp.message) {
      viol('طفرات استيراد', `نتيجة استيراد بلا رسالة مفهومة ${section}/${mLabel}`); continue;
    }
    if (imp.success) {
      saneData(storage.loadData(), 'طفرات استيراد', `${section}/${mLabel} (قُبل)`);
      if ((globalThis as any).polluted !== undefined || ({} as any).polluted !== undefined) {
        viol('طفرات استيراد', `تلوث prototype من ${section}/${mLabel}`);
      }
    } else {
      checks++;
      if (liveFingerprint() !== before) viol('طفرات استيراد', `استيراد فاشل مسّ البيانات الحية ${section}/${mLabel}`);
    }
  }
}
// ملفات ليست من البرنامج أصلًا / أشكال عليا فاسدة
const FOREIGN = ['', ' ', 'null', '[]', '{}', '"نص"', '42', 'true', '{', '{"customers":',
  JSON.stringify({ app: 'other', data: [1, 2] }), JSON.stringify({ customers: [{ id: 'x', name: 'y' }] }),
  'AGRI2.xxx.yyy', '<html>404</html>', '\uFEFF' + baseExport, baseExport + 'garbage',
  JSON.stringify({ ...baseObj, schemaVersion: 999 }), JSON.stringify({ ...baseObj, schemaVersion: -1 }),
  JSON.stringify({ ...baseObj, settings: null }), JSON.stringify({ ...baseObj, license: 'x' }),
  JSON.stringify({ ...baseObj, license: { activated: true, code: 'AGRI2.fake.fake' } }),
  JSON.stringify({ ...baseObj, trialStart: '2999-01-01' }), JSON.stringify({ ...baseObj, trialStart: '1970-01-01' })];
for (let i = 0; i < FOREIGN.length; i++) {
  scenario('طفرات استيراد');
  await resetLive();
  const before = liveFingerprint();
  let imp: any; let err: any = null;
  try { imp = await storage.importFromJSON(FOREIGN[i]); } catch (e) { err = e; }
  if (err) { viol('طفرات استيراد', `انهيار ملف أجنبي ${i}: ${err?.message}`); continue; }
  if (imp?.success) saneData(storage.loadData(), 'طفرات استيراد', `ملف أجنبي ${i} (قُبل)`);
  else if (liveFingerprint() !== before) viol('طفرات استيراد', `ملف أجنبي فاشل ${i} مسّ البيانات الحية`);
}

// ═══ ٤) ملف تصدير مقطوع/محرّف (فصل كهرباء أثناء التصدير/النقل) ═══
for (let i = 0; i < 120; i++) {
  scenario('تصدير مقطوع/محرّف');
  await resetLive();
  const before = liveFingerprint();
  let text: string;
  if (i < 80) {
    const cut = Math.floor((baseExport.length * i) / 80);
    text = baseExport.slice(0, cut);
  } else {
    const pos = Math.floor(((i - 80) / 40) * baseExport.length);
    text = baseExport.slice(0, pos) + (baseExport[pos] === '9' ? 'x' : '9') + baseExport.slice(pos + 1);
  }
  let imp: any; let err: any = null;
  try { imp = await storage.importFromJSON(text); } catch (e) { err = e; }
  if (err) { viol('تصدير مقطوع/محرّف', `انهيار عند ${i}: ${err?.message}`); continue; }
  if (imp?.success) saneData(storage.loadData(), 'تصدير مقطوع/محرّف', `قطع/تحريف ${i} (قُبل)`);
  else if (liveFingerprint() !== before) viol('تصدير مقطوع/محرّف', `فاشل ${i} مسّ البيانات الحية`);
}

// ═══ ٥) فصل كهرباء أثناء الحفظ/الاستيراد (كتابة تفشل/تتقطع في المنتصف) ═══
const realSet = ls.setItem.bind(ls);
for (let mode = 0; mode < 3; mode++) {
  for (let k = 1; k <= 40; k++) {
    scenario('فصل كهرباء أثناء الكتابة');
    await resetLive();
    let writes = 0;
    ls.setItem = (key: string, value: string) => {
      writes++;
      if (writes === k) {
        if (mode === 0) throw new Error('QuotaExceededError: مساحة ممتلئة');
        if (mode === 1) { realSet(key, String(value).slice(0, Math.floor(String(value).length / 2))); throw new Error('انقطاع كهرباء'); }
        realSet(key, '###garbage###'); throw new Error('انقطاع كهرباء');
      }
      return realSet(key, value);
    };
    const modified = clone(liveSeed);
    modified.customers.push({ id: 'c-new', name: 'عميل جديد', phone: '', address: '', region: '', notes: '',
      status: 'active', openingBalance: 123, createdAt: now, updatedAt: now });
    let saveResult: any; let err: any = null;
    try {
      if (k % 2 === 0) saveResult = storage.saveData(modified, { allowEmpty: true, allowStaleWrite: true });
      else { const o: any = { ...baseObj, customers: modified.customers }; delete o.integrityHash; saveResult = await storage.importFromJSON(JSON.stringify(o)); }
    } catch (e) { err = e; }
    ls.setItem = realSet;
    if (err) viol('فصل كهرباء أثناء الكتابة', `انهيار وضع ${mode} كتابة ${k}: ${err?.message}`);
    // إعادة تشغيل بعد الانقطاع
    let loaded: any; err = null;
    try { storage.restoreMemoryCache(null); loaded = storage.loadData(); } catch (e) { err = e; }
    if (err) { viol('فصل كهرباء أثناء الكتابة', `انهيار تحميل بعد انقطاع وضع ${mode} كتابة ${k}: ${err?.message}`); continue; }
    saneData(loaded, 'فصل كهرباء أثناء الكتابة', `وضع ${mode} كتابة ${k} بعد إعادة التشغيل`);
    checks++;
    const names = (loaded.customers || []).map((c: any) => c.name);
    if (!names.includes('أحمد')) viol('فصل كهرباء أثناء الكتابة', `فقد صامت لعميل قائم وضع ${mode} كتابة ${k} (الحفظ قال: ${JSON.stringify(saveResult)?.slice(0, 80)})`);
  }
}
ls.setItem = realSet;

// ═══ ٦) تشويش على المحللات: مساعد/ترخيص/إعلانات/مصروفات/أسماء ═══
const ai: any = await import('../../src/lib/aiEngine');
const expLib: any = await import('../../src/lib/expenses');
const entLib: any = await import('../../src/lib/entityValidation');
const licLib: any = await import('../../src/lib/mobileLicense');
const annLib: any = await import('../../src/lib/announcements');
const emptyData = { customers: [], representatives: [], products: [], invoices: [], returns: [], collections: [], expenses: [] };
const GARBAGE = ['', ' ', '؟؟؟', '😀'.repeat(100), 'أ'.repeat(10000), '<b>ربح</b>', 'ربح; DROP', '123456',
  'السلام', 'كم ربحي؟؟؟؟', '\u0000\u0001', 'a'.repeat(5000), 'مبيعات اليوم أمس غدًا', 'احذف كل شيء',
  'حوّل 1000 جنيه', 'كلمة السر', 'فعّل البرنامج', 'AGRI2.x.y', 'صباح', 'مساء', 'ازيك يا معلم',
  'مين مديون؟؟', 'مخزون', 'صنف غير موجود أبدًا xyz', 'ربح شهر 13', 'ربح سنة 9999'];
for (let i = 0; i < 150; i++) {
  scenario('تشويش محللات');
  const rand = rng(i * 31 + 7);
  const text = GARBAGE[i % GARBAGE.length] + (rand() < 0.5 ? ' ' + Math.floor(rand() * 1e6) : '');
  try {
    const r = ai.understandAndExecute(text, emptyData);
    checks++;
    if (!r || typeof r.understood !== 'boolean' || typeof r.title !== 'string' || !r.title) {
      viol('تشويش محللات', `رد مساعد بلا شكل سليم لمدخل ${i}`);
    }
  } catch (e: any) { viol('تشويش محللات', `انهيار مساعد مدخل ${i}: ${e?.message}`); }
}
for (let i = 0; i < 100; i++) {
  scenario('تشويش محللات');
  const rand = rng(i * 17 + 3);
  const code = ['AGRI2', 'AGRI2..', 'AGRI2.' + 'A'.repeat(i), 'x'.repeat(i * 3), '',
    `AGRI2.${Buffer.from(`PROD-002|${'A'.repeat(32)}|DAYS${i}|${i}|20260101|0|20260101`).toString('base64url')}.fake`,
    `AGRI2.${Buffer.from(`PROD-999|${'B'.repeat(32)}|PERM|PERM|20260101|0|20260101`).toString('base64url')}.${'C'.repeat(88)}`,
    'AGRI2.' + Math.floor(rand() * 1e9) + '.' + Math.floor(rand() * 1e9)][i % 8];
  try {
    const r = await licLib.verifyMobileLicenseCode(code, 'A'.repeat(32));
    checks++;
    if (r?.valid) viol('تشويش محللات', `كود ترخيص مزيف قُبل: ${code.slice(0, 60)}`);
  } catch (e: any) { viol('تشويش محللات', `انهيار تحقق ترخيص ${i}: ${e?.message}`); }
  try {
    const days = licLib.parseDaysType(`DAYS${i - 50}`, String(i - 50));
    checks++;
    if (days !== null && !(days >= 1 && days <= 3650)) viol('تشويش محللات', `parseDaysType خارج النطاق: ${days}`);
  } catch (e: any) { viol('تشويش محللات', `انهيار parseDaysType ${i}: ${e?.message}`); }
}
for (let i = 0; i < 80; i++) {
  scenario('تشويش محللات');
  const rand = rng(i * 13 + 5);
  const feed: any = [null, {}, { product: 'x' }, { product: 'com.agriplus.app', issuedAt: 'x', items: 'y', signature: 'z' },
    { product: 'com.agriplus.app', issuedAt: new Date().toISOString(), items: [{ id: 'a', title: 't', body: 'b', date: '2026-12-17' }], signature: 'AAAA' },
    { product: 'com.agriplus.app', issuedAt: '2999-01-01T00:00:00Z', items: [], signature: '' }][i % 6];
  try {
    const r = await annLib.verifyAnnouncementFeed(feed, '00'.repeat(32));
    checks++;
    if (r?.ok) viol('تشويش محللات', `إعلانات بتوقيع مزيف قُبلت ${i}`);
  } catch (e: any) { viol('تشويش محللات', `انهيار تحقق إعلانات ${i}: ${e?.message}`); }
  try {
    const v = expLib.validateExpense({ category: GARBAGE[i % GARBAGE.length],
      amount: pick(rand, BAD_NUMS), date: pick(rand, BAD_DATES) });
    checks++;
    if (typeof v?.ok !== 'boolean') viol('تشويش محللات', `validateExpense بلا ok ${i}`);
  } catch (e: any) { viol('تشويش محللات', `انهيار validateExpense ${i}: ${e?.message}`); }
  try {
    entLib.normalizeEntityName(GARBAGE[i % GARBAGE.length]);
    entLib.entityNameKey(null); entLib.entityNameKey(undefined); entLib.entityNameKey(42);
    const e1 = entLib.productNumbersError({ purchasePrice: pick(rand, BAD_NUMS), salePrice: pick(rand, BAD_NUMS), minStock: pick(rand, BAD_NUMS) });
    checks++;
    if (e1 !== null && typeof e1 !== 'string') viol('تشويش محللات', `productNumbersError شكل غريب ${i}`);
  } catch (e: any) { viol('تشويش محللات', `انهيار تحقق كيانات ${i}: ${e?.message}`); }
}

// ═══ ٧) ساعة/تاريخ الجهاز خاطئان (تراجع/قفز) ═══
for (let i = 0; i < 60; i++) {
  scenario('ساعة/تاريخ خاطئان');
  const rand = rng(i * 41 + 11);
  const trialStart = Date.UTC(2026, 11, 1);
  const jump = pick(rand, [-365, -30, -1, 0, 1, 30, 365, 3650]) * 86400000;
  try {
    const mark = storage.noteClockObservation(trialStart, trialStart + jump + Math.floor(rand() * 86400000));
    const left = storage.getTrialDaysLeft();
    checks += 2;
    if (!mark || !Number.isFinite(mark.consumedDays) || mark.consumedDays < 0) {
      viol('ساعة/تاريخ خاطئان', `علامة ساعة فاسدة ${i}: ${JSON.stringify(mark)}`);
    }
    if (!Number.isFinite(left) || left < 0 || left > 366) {
      viol('ساعة/تاريخ خاطئان', `أيام تجربة مستحيلة ${i}: ${left}`);
    }
  } catch (e: any) { viol('ساعة/تاريخ خاطئان', `انهيار ساعة ${i}: ${e?.message}`); }
}


// ═══ ٨) مسح الكل واسترجاع نسخ الأمان وبيانات قديمة فوق حية ═══
{
  // استيراد نفس الملف مرتين: استبدال لا مضاعفة
  for (let i = 0; i < 10; i++) {
    scenario('مسح/استرجاع/قديم فوق حي');
    await resetLive();
    const a = await storage.importFromJSON(baseExport);
    const fp1 = liveFingerprint();
    const b = await storage.importFromJSON(baseExport);
    checks++;
    if (!a.success || !b.success) viol('مسح/استرجاع/قديم فوق حي', `استيراد نفس الملف مرتين فشل ${i}: ${a.message} / ${b.message}`);
    else if (liveFingerprint() !== fp1) viol('مسح/استرجاع/قديم فوق حي', `استيراد نفس الملف مرتين غيّر الأعداد ${i}`);
  }
  // ملف فارغ الأقسام فوق بيانات حية بلا إقرار: لا مسح صامت
  for (let i = 0; i < 10; i++) {
    scenario('مسح/استرجاع/قديم فوق حي');
    await resetLive();
    const before = liveFingerprint();
    const emptyObj: any = clone(baseObj); delete emptyObj.integrityHash;
    for (const s of Object.keys(storage.IMPORT_SECTION_LABELS)) emptyObj[s] = [];
    emptyObj.expenses = [];
    const imp = await storage.importFromJSON(JSON.stringify(emptyObj));
    checks++;
    if (imp.success && liveFingerprint() !== before) {
      viol('مسح/استرجاع/قديم فوق حي', `ملف فارغ مسح البيانات الحية بلا إقرار ${i}`);
    }
    if (!imp.success && liveFingerprint() !== before) {
      viol('مسح/استرجاع/قديم فوق حي', `ملف فارغ فاشل مسّ البيانات ${i}`);
    }
  }
  // نسخة أمان قبل الاستيراد موجودة وقابلة للاسترجاع، ومفاتيح غريبة تُرفض بأمان
  for (let i = 0; i < 15; i++) {
    scenario('مسح/استرجاع/قديم فوق حي');
    await resetLive();
    const before = liveFingerprint();
    const changed: any = clone(baseObj); delete changed.integrityHash;
    changed.customers = [{ id: 'only', name: 'وحيد', phone: '', address: '', region: '', notes: '',
      status: 'active', openingBalance: 7, createdAt: now, updatedAt: now }];
    const imp = await storage.importFromJSON(JSON.stringify(changed), { acknowledgeMissing: true });
    checks++;
    if (!imp.success) { softNote('استيراد بإقرار رُفض: ' + String(imp.message).slice(0, 40)); continue; }
    const backups = storage.listSafetyBackups();
    if (!backups.length) { viol('مسح/استرجاع/قديم فوق حي', `لا نسخة أمان قبل الاستيراد ${i}`); continue; }
    const bad = await storage.restoreSafetyBackup('مفتاح-غريب-' + i);
    checks++;
    if (bad.success) viol('مسح/استرجاع/قديم فوق حي', `استرجاع بمفتاح غريب نجح ${i}`);
    const good = await storage.restoreSafetyBackup(backups[0].key);
    checks++;
    if (!good.success) viol('مسح/استرجاع/قديم فوق حي', `استرجاع نسخة الأمان فشل ${i}: ${good.message}`);
    else if (liveFingerprint() !== before) softNote('استرجاع نسخة أمان بأعداد مختلفة عن قبل الاستيراد');
  }
  // كاتب قديم (تبويب ثانٍ) يحفظ فوق أحدث: لا فقد صامت
  for (let i = 0; i < 15; i++) {
    scenario('مسح/استرجاع/قديم فوق حي');
    await resetLive();
    const stale = clone(liveSeed);
    const newer = clone(liveSeed);
    newer.customers.push({ id: 'c-newer', name: 'أحدث', phone: '', address: '', region: '', notes: '',
      status: 'active', openingBalance: 1, createdAt: now, updatedAt: now });
    // تبويب آخر كتب على القرص بعد تحميلنا (revision أعلى) دون علم جلستنا
    const diskObj: any = clone(newer); diskObj.revision = 999999; diskObj.savedAt = new Date(Date.now() + 60000).toISOString();
    ls.setItem('agri-plus-data', JSON.stringify(diskObj));
    const r = storage.saveData(stale, { allowEmpty: true });
    const loaded = storage.loadData();
    checks++;
    if (r === true && !(loaded.customers || []).some((c: any) => c.id === 'c-newer')) {
      viol('مسح/استرجاع/قديم فوق حي', `حفظ قديم دهس الأحدث بصمت ${i}`);
    }
  }
}

// ═══ ٩) تخزين رئيسي تالف عند الإقلاع ═══
const CORRUPT = ['###', '{"customers":[', '[]', 'null', '42', '"x"', '{"customers":"x"}',
  '{"customers":[{"id":"c1"}]}', baseExport.slice(0, 500), '{"__proto__":{"polluted":1}}',
  '{"customers":[{"id":"c1","name":"أ","openingBalance":1e999}]}'];
for (let i = 0; i < CORRUPT.length * 4; i++) {
  scenario('تخزين تالف عند الإقلاع');
  ls.clear();
  ls.setItem('agri-plus-data', CORRUPT[i % CORRUPT.length]);
  storage.restoreMemoryCache(null);
  let loaded: any; let err: any = null;
  try { loaded = storage.loadData(); } catch (e) { err = e; }
  if (err) { viol('تخزين تالف عند الإقلاع', `انهيار تحميل تالف ${i % CORRUPT.length}: ${err?.message}`); continue; }
  saneData(loaded, 'تخزين تالف عند الإقلاع', `تالف ${i % CORRUPT.length}`);
  if ((globalThis as any).polluted !== undefined) viol('تخزين تالف عند الإقلاع', 'تلوث prototype عند الإقلاع');
}

// ═══ ١٠) جلب إعلانات/تحديث من شبكة فاسدة ═══
const realFetch = (globalThis as any).fetch;
for (let i = 0; i < 40; i++) {
  scenario('شبكة فاسدة');
  const mode = i % 5;
  (globalThis as any).fetch = async () => {
    if (mode === 0) throw new Error('لا إنترنت');
    if (mode === 1) return { ok: false, status: 404, text: async () => 'not found', json: async () => { throw new Error('x'); } };
    if (mode === 2) return { ok: true, status: 200, text: async () => '###', json: async () => { throw new Error('x'); } };
    if (mode === 3) return { ok: true, status: 200, text: async () => 'x'.repeat(500000), json: async () => ({}) };
    return { ok: true, status: 200, text: async () => JSON.stringify({ product: 'com.agriplus.app', items: [{ id: 'a', title: 'مزيف', body: 'b', date: '2026-12-17' }], signature: 'AAAA' }), json: async () => ({}) };
  };
  try {
    const items = await annLib.refreshAnnouncements(true);
    checks++;
    if (!Array.isArray(items)) viol('شبكة فاسدة', `إعلانات ليست قائمة وضع ${mode}`);
    else if (items.some((x: any) => x.title === 'مزيف')) viol('شبكة فاسدة', 'إعلان مزيف التوقيع ظهر من الشبكة');
  } catch (e: any) { viol('شبكة فاسدة', `انهيار جلب إعلانات وضع ${mode}: ${e?.message}`); }
}
(globalThis as any).fetch = realFetch;

// ═══ ١١) بيانات ضخمة/أسماء طويلة: تصدير-استيراد دائري ═══
for (let i = 0; i < 12; i++) {
  scenario('بيانات ضخمة');
  await resetLive();
  const big: any = clone(baseObj); delete big.integrityHash;
  const n = 200 * (i + 1);
  big.customers = Array.from({ length: n }, (_, k) => ({ id: 'bc' + k, name: 'عميل ' + k + ' ' + 'أ'.repeat(i * 10),
    phone: '', address: '', region: '', notes: 'ملاحظة '.repeat(i), status: 'active', openingBalance: k,
    createdAt: now, updatedAt: now }));
  big.expenses = Array.from({ length: n }, (_, k) => ({ id: 'bx' + k, category: 'أخرى', amount: 1.01,
    date: '2026-12-01', note: '', createdAt: now }));
  let imp: any; let err: any = null;
  try { imp = await storage.importFromJSON(JSON.stringify(big), { acknowledgeMissing: true }); } catch (e) { err = e; }
  if (err) { viol('بيانات ضخمة', `انهيار استيراد ضخم ${n}: ${err?.message}`); continue; }
  checks++;
  if (!imp.success) { softNote('استيراد ضخم رُفض برسالة'); continue; }
  const loaded = storage.loadData();
  if ((loaded.customers || []).length !== n) viol('بيانات ضخمة', `عدد عملاء بعد استيراد ضخم ${n}: ${(loaded.customers || []).length}`);
  if ((loaded.expenses || []).length !== n) viol('بيانات ضخمة', `مصروفات ضخمة ضاعت ${n}: ${(loaded.expenses || []).length}`);
  saneData(loaded, 'بيانات ضخمة', `ضخم ${n}`);
}


// ═══ ١٢) قائمة يدوية مصنفة: مسح الكل/أول مدة/مساحة ممتلئة/حذف مرتبط ═══
{
  await resetLive();
  storage.restoreMemoryCache(clone(liveSeed));
  const app2 = await renderApp();
  const ctx2 = () => app2.ctx() as any;
  const act2 = async (fn: () => any) => {
    let r: any; let err: any = null;
    await app2.act(async () => { try { r = await fn(); } catch (e) { err = e; } });
    return { r, err };
  };
  // مسح الكل بكل الطرق الخاطئة: لا يمسح
  for (const [pw, word] of [['', 'حذف'], ['1234', 'حذف'], ['غلط', 'حذف'], ['', ''], ['x', 'امسح'], ['حذف', 'حذف']] as const) {
    scenario('يدوي مصنف');
    const before = ctx2().data.customers.length;
    const { r, err } = await act2(() => ctx2().clearAllData(pw, word));
    checks++;
    if (err) viol('يدوي مصنف', `انهيار مسح الكل (${pw}/${word}): ${err?.message}`);
    else if (r === true || ctx2().data.customers.length !== before) {
      viol('يدوي مصنف', `مسح الكل نجح بكلمة خاطئة (${pw}/${word})`);
    }
  }
  // مستند أول مدة: اعتماد مرتين/إلغاء بعد اعتماد/جرد سالب/سطور شبح
  const docOps: [string, (c: any) => any][] = [
    ['إنشاء مستند أول مدة بسطور فاسدة', c => c.createOpeningDoc({ date: '2026-99-99', lines: [{ productId: 'ghost', quantity: -5, unitCost: -1 }] })],
    ['اعتماد مستند شبح', c => c.approveOpeningDoc('ghost')],
    ['إلغاء مستند شبح', c => c.cancelOpeningDoc('ghost')],
    ['حذف مستند شبح', c => c.deleteOpeningDoc('ghost')],
    ['جرد بسالب على مستند شبح', c => c.addOpeningStocktake('ghost', [{ productId: 'p1', newQty: -10 }])],
    ['دفعة إضافية شبح', c => c.addOpeningExtraLot('ghost', [{ productId: 'p1', quantity: 5, unitCost: 10 }])],
  ];
  for (const [label, fn] of docOps) {
    scenario('يدوي مصنف');
    const { err } = await act2(() => fn(ctx2()));
    if (err) viol('يدوي مصنف', `انهيار ${label}: ${err?.message}`);
    saneData(ctx2().data, 'يدوي مصنف', label);
  }
  // فاتورة ثم تحصيل ثم مرتجع ثم حذف الفاتورة/نقل العميل/إلغاء المرتجع بكاش
  scenario('يدوي مصنف');
  await act2(() => ctx2().addInvoice({ customerId: 'c1', customerName: 'أحمد', date: '2026-12-10',
    items: [{ productId: 'p1', productName: 'مبيد أ', quantity: 4, unitPrice: 100, total: 400 }],
    subtotal: 400, discount: 0, total: 400, notes: '' }, 150, { requestId: 'manual-1' }));
  const invId = ctx2().data.invoices[ctx2().data.invoices.length - 1]?.id;
  const seq: [string, (c: any) => any][] = [
    ['مرتجع جزئي مرتبط', c => c.addReturn({ invoiceId: invId, customerId: 'c1', customerName: 'أحمد', date: '2026-12-11',
      items: [{ productId: 'p1', productName: 'مبيد أ', quantity: 1, unitPrice: 100, total: 100, lineIndex: 0 }],
      total: 100, refundAmount: 100, notes: '' }, { requestId: 'manual-r1' })],
    ['حذف فاتورة لها تحصيل ومرتجع', c => c.deleteInvoice(invId)],
    ['نقل فاتورة لعميل آخر مع تحصيلها', c => c.updateInvoice(invId, { customerId: 'c2', customerName: 'محمود' })],
    ['تحصيل فوق المتبقي بعد النقل', c => c.addCollection({ customerId: 'c2', customerName: 'محمود', amount: 99999, date: '2026-12-12', notes: '' })],
    ['حذف عميل له مستندات', c => c.deleteCustomer('c1')],
    ['حذف صنف له طبقات وبيع', c => c.deleteProduct('p1')],
    ['حذف استلام مستهلك جزئيًا', c => c.deleteStockReceipt('s1')],
  ];
  for (const [label, fn] of seq) {
    scenario('يدوي مصنف');
    const { err } = await act2(() => fn(ctx2()));
    if (err) viol('يدوي مصنف', `انهيار ${label}: ${err?.message}`);
    saneData(ctx2().data, 'يدوي مصنف', label);
    try {
      const d = ctx2().data;
      for (const cust of d.customers) {
        const b = statementLib.customerBalance(cust.id, d);
        checks++;
        if (!Number.isFinite(b)) viol('يدوي مصنف', `رصيد غير منتهٍ بعد ${label}`);
      }
    } catch (e: any) { viol('يدوي مصنف', `انهيار أرصدة بعد ${label}: ${e?.message}`); }
  }
  // مساحة ممتلئة أثناء عمليات المتجر: لا نجاح كاذب ولا نصف عملية
  const quotaOps: [string, (c: any) => any][] = [
    ['إضافة عميل والمساحة ممتلئة', c => c.addCustomer({ name: 'عميل حصة', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0 })],
    ['إضافة مصروف والمساحة ممتلئة', c => c.addExpense({ category: 'أخرى', amount: 10, date: '2026-12-10', note: '' })],
    ['فاتورة والمساحة ممتلئة', c => c.addInvoice({ customerId: 'c1', customerName: 'أحمد', date: '2026-12-10',
      items: [{ productId: 'p2', productName: 'سماد ب', quantity: 1, unitPrice: 50, total: 50 }],
      subtotal: 50, discount: 0, total: 50, notes: '' }, 0, { requestId: 'quota-1' })],
    ['تحصيل والمساحة ممتلئة', c => c.addCollection({ customerId: 'c1', customerName: 'أحمد', amount: 10, date: '2026-12-10', notes: '' })],
  ];
  for (const [label, fn] of quotaOps) {
    scenario('يدوي مصنف');
    const beforeJson = JSON.stringify(ctx2().data.customers.length + ctx2().data.expenses.length +
      ctx2().data.invoices.length + ctx2().data.collections.length);
    ls.setItem = () => { throw new Error('QuotaExceededError'); };
    const { r, err } = await act2(() => fn(ctx2()));
    ls.setItem = realSet;
    if (err) viol('يدوي مصنف', `انهيار ${label}: ${err?.message}`);
    const afterJson = JSON.stringify(ctx2().data.customers.length + ctx2().data.expenses.length +
      ctx2().data.invoices.length + ctx2().data.collections.length);
    checks++;
    if (r === true && beforeJson === afterJson) softNote('نجاح بلا أثر عند امتلاء المساحة: ' + label);
    if (r === false && beforeJson !== afterJson) {
      viol('يدوي مصنف', `${label}: قال فشل لكن البيانات تغيّرت (نصف عملية)`);
    }
    saneData(ctx2().data, 'يدوي مصنف', label);
  }
  await app2.unmount();
}

const totalScenarios = Object.values(counts).reduce((s, n) => s + n, 0);
console.log('ADV-COUNTS ' + JSON.stringify(counts));
console.log('ADV-SOFT ' + JSON.stringify(soft));
const violTotal = [...violSeen.values()].reduce((a, b) => a + b, 0);
console.log(`ADV-TOTAL scenarios=${totalScenarios} checks=${checks} violations=${violTotal} distinct=${violations.length}`);
for (const v of violations.slice(0, 80)) console.log(`ADV-VIOL [${v.cat}] ${v.msg}`);
if (!REPORT) {
  assert.ok(totalScenarios > 1000, `الافتراضات المنفذة ${totalScenarios} لا تتجاوز 1000`);
  assert.strictEqual(violations.length, 0,
    `انتهاكات ثوابت (${violations.length}):\n` + violations.slice(0, 20).map(v => `[${v.cat}] ${v.msg}`).join('\n'));
}
console.log(`PASS E986: محاكاة عكسية عدائية — ${totalScenarios} افتراضًا منفّذًا، ${checks} فحص ثابت، ${violations.length} انتهاكًا`);
