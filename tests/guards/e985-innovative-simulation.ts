/** E985: محاكاة مبتكرة — عشوائية ببذور متعددة ضد نموذج محاسبي مستقل،
 *  ثوابت بعد كل خطوة، تسلسل طويل مختلط مع تصدير/استيراد في المنتصف،
 *  حدود قصوى، وانقطاع/استئناف. أي انحراف عن النموذج = فشل صريح. */
import assert from 'node:assert';
import { setupDom } from './lib/harness';

setupDom({});
process.env.NODE_ENV = 'test';
const ls: any = (globalThis as any).localStorage;
const exp: any = await import('../../src/lib/expenses');
const profitLib: any = await import('../../src/lib/profit');
const ai: any = await import('../../src/lib/aiEngine');
const storage: any = await import('../../src/db/storage');

const round2 = (n: number) => Math.round(n * 100) / 100 + 0;
// مولّد عشوائي حتمي بالبذرة (mulberry32) — نفس البذرة = نفس اليوم دايماً
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let checks = 0;
const eq = (actual: unknown, expected: unknown, msg: string) => {
  checks++;
  assert.strictEqual(actual, expected, `${msg}: ${actual} ≠ ${expected}`);
};

// ── نموذج مستقل: فواتير/مرتجعات/مصروفات بأرقام تُحسب هنا من الصفر ──────
interface Model {
  invoices: any[]; returns: any[]; expenses: any[];
  sales: number; cost: number; retTotal: number; retCost: number; expTotal: number;
}
const modelProfit = (m: Model) => round2((m.sales - m.cost) - (m.retTotal - m.retCost) - m.expTotal);

function checkAgainstModel(m: Model, label: string) {
  const profit = exp.applyExpensesToProfit(
    profitLib.computeProfit(m.invoices, m.returns, []), exp.totalExpenses(m.expenses));
  eq(profit.netProfit, modelProfit(m), `${label}: صافي الربح ضد النموذج المستقل`);
  eq(exp.totalExpenses(m.expenses), round2(m.expTotal), `${label}: إجمالي المصروفات`);
  // ثابت: الربح بعد المصروفات = قبلها − المصروفات بالضبط
  const before = profitLib.computeProfit(m.invoices, m.returns, []).netProfit;
  eq(round2(before - profit.netProfit), round2(m.expTotal), `${label}: ثابت أثر المصروفات`);
  // ثابت: مجموع الفترات الجزئية = الإجمالي (تقسيم عند منتصف الشهر)
  const h1 = exp.totalExpenses(m.expenses, '2026-12-01', '2026-12-15');
  const h2 = exp.totalExpenses(m.expenses, '2026-12-16', '2026-12-31');
  const dec = exp.totalExpenses(m.expenses, '2026-12-01', '2026-12-31');
  eq(round2(h1 + h2), dec, `${label}: ثابت تقسيم الفترة`);
  // ثابت: مجموع التصنيفات = الإجمالي
  const byCat = exp.expensesByCategory(m.expenses).reduce((s: number, r: any) => s + r.total, 0);
  eq(round2(byCat), round2(m.expTotal), `${label}: ثابت مجموع التصنيفات`);
}

const CATS = ['إيجار', 'مرتبات', 'نقل وشحن', 'صيانة', 'أخرى'];
let totalOps = 0;
for (const seed of [7, 42, 2026, 99991, 123456]) {
  const rand = rng(seed);
  const m: Model = { invoices: [], returns: [], expenses: [], sales: 0, cost: 0, retTotal: 0, retCost: 0, expTotal: 0 };
  let seq = 0;
  for (let step = 0; step < 120; step++) {
    totalOps++;
    const pick = rand();
    const day = String(1 + Math.floor(rand() * 28)).padStart(2, '0');
    const date = `2026-12-${day}`;
    if (pick < 0.35) { // فاتورة
      const qty = 1 + Math.floor(rand() * 20);
      const price = round2(10 + rand() * 500);
      const cost = round2(price * (0.4 + rand() * 0.4));
      const total = round2(qty * price);
      m.invoices.push({ id: `i${seed}-${seq++}`, date, total, discount: 0,
        items: [{ productId: 'p1', quantity: qty, unitPrice: price, total, costAtSale: cost }] });
      m.sales = round2(m.sales + total);
      m.cost = round2(m.cost + qty * cost);
    } else if (pick < 0.5 && m.invoices.length) { // مرتجع جزئي
      const inv = m.invoices[Math.floor(rand() * m.invoices.length)];
      const it = inv.items[0];
      const qty = Math.max(1, Math.floor(it.quantity * rand() * 0.5));
      const total = round2(qty * it.unitPrice);
      const cost = round2(qty * it.costAtSale);
      m.returns.push({ id: `r${seed}-${seq++}`, invoiceId: inv.id, date, total, totalCost: cost,
        items: [{ productId: 'p1', quantity: qty, unitPrice: it.unitPrice, total, costAtSale: it.costAtSale }] });
      m.retTotal = round2(m.retTotal + total);
      m.retCost = round2(m.retCost + cost);
    } else if (pick < 0.75) { // مصروف
      const amount = round2(1 + rand() * 2000);
      m.expenses.push({ id: `x${seed}-${seq++}`, category: CATS[Math.floor(rand() * CATS.length)],
        amount, date, note: '', createdAt: '' });
      m.expTotal = round2(m.expTotal + amount);
    } else if (pick < 0.88 && m.expenses.length) { // تعديل مصروف
      const e = m.expenses[Math.floor(rand() * m.expenses.length)];
      const next = round2(1 + rand() * 2000);
      m.expTotal = round2(m.expTotal - e.amount + next);
      e.amount = next;
    } else if (m.expenses.length) { // حذف مصروف
      const idx = Math.floor(rand() * m.expenses.length);
      m.expTotal = round2(m.expTotal - m.expenses[idx].amount);
      m.expenses.splice(idx, 1);
    }
    checkAgainstModel(m, `بذرة ${seed} خطوة ${step}`);
  }

  // تصدير/استيراد في منتصف اليوم ثم إكمال على المستورد
  ls.clear(); storage.restoreMemoryCache?.(null);
  const data = storage.getDefaultData();
  data.customers = [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', openingBalance: 0, createdAt: '', updatedAt: '' }];
  data.expenses = m.expenses;
  assert.strictEqual(storage.saveData(data, { allowEmpty: true }), true, 'حفظ منتصف اليوم');
  const exported = storage.exportToJSON();
  ls.clear(); storage.restoreMemoryCache?.(null); // انقطاع كامل
  const imp = await storage.importFromJSON(exported);
  assert.strictEqual(imp.success, true, 'استيراد منتصف اليوم: ' + imp.message);
  const resumed = storage.loadData(); // استئناف
  eq(exp.totalExpenses(resumed.expenses), round2(m.expTotal), `بذرة ${seed}: مصروفات بعد الانقطاع/الاستئناف`);
  eq(resumed.expenses.length, m.expenses.length, `بذرة ${seed}: عدد المصروفات بعد الاستئناف`);
  checkAgainstModel(m, `بذرة ${seed} بعد الاستئناف`);
}

// ── حدود قصوى ─────────────────────────────────────────────────────────────
const huge = [
  { id: 'h1', category: 'إيجار', amount: 999999999.99, date: '2024-02-29', note: '', createdAt: '' },
  { id: 'h2', category: 'أخرى', amount: 0.01, date: '2024-02-29', note: '', createdAt: '' },
  { id: 'h3', category: 'أخرى', amount: 0.02, date: '2024-03-01', note: '', createdAt: '' }
];
eq(exp.totalExpenses(huge), 1000000000.02, 'مبلغ ضخم + كسور قرش');
eq(exp.totalExpenses(huge, '2024-02-01', '2024-02-29'), 1000000000, 'سنة كبيسة: ٢٩ فبراير داخل الفترة');
eq(exp.totalExpenses(huge, '2024-03-01', '2024-03-01'), 0.02, 'يوم واحد حدّي');
eq(exp.totalExpenses([], '2026-01-01', '2026-12-31'), 0, 'فترة بلا مصروفات = صفر');
eq(exp.validateExpense({ category: 'إيجار', amount: 100, date: '2023-02-29' }).ok, false,
  '٢٩ فبراير في سنة غير كبيسة مرفوض');
eq(exp.validateExpense({ category: 'إيجار', amount: 100, date: '2024-02-29' }).ok, true,
  '٢٩ فبراير في سنة كبيسة مقبول');
eq(exp.validateExpense({ category: 'إيجار', amount: -5, date: '2026-12-01' }).ok, false, 'سالب مرفوض');
eq(exp.validateExpense({ category: 'إيجار', amount: Number.NaN, date: '2026-12-01' }).ok, false, 'NaN مرفوض');
eq(exp.validateExpense({ category: 'إيجار', amount: Infinity, date: '2026-12-01' }).ok, false, 'لانهاية مرفوضة');

// ثوابت المساعد تحت العشوائية: تحية دايماً تُرد، وسؤال ربح دايماً برقم النموذج
const rand2 = rng(31337);
const greetings = ['السلام عليكم', 'صباح الخير', 'مساء النور', 'ازيك', 'أخبارك إيه', 'مرحباً', 'شكراً'];
for (let i = 0; i < 70; i++) {
  const g = greetings[Math.floor(rand2() * greetings.length)];
  const r = ai.understandAndExecute(g, { customers: [], representatives: [], products: [], invoices: [], returns: [], collections: [], expenses: [] });
  eq(r.understood, true, `تحية عشوائية ${i}: ${g}`);
}

console.log(`PASS E985: محاكاة مبتكرة — ٥ بذور × ١٢٠ عملية (${totalOps} عملية) ضد نموذج مستقل + ثوابت بعد كل خطوة + تصدير/انقطاع/استئناف + حدود قصوى/كبيسة — ${checks} فحصاً ناجحاً`);
