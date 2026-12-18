/**
 * E259 (R31، قرار المالك ١٤ ديسمبر): الربح بيحسب الجزء المعروف من السطر المختلط،
 * والمجهول بيتقال **بالوحدات**، و`known` تفضل false.
 *
 * وده حارس ماشي على **كل** عرض لصافي الربح: أي ملف بيعرض `netProfit` لازم يقرا
 * النص من `profitValueLabel` (مصدر واحد) — شاشة واحدة تنسى = الحارس بيفشل.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupDom, renderApp } from './lib/harness';
import { computeProfit, profitValueLabel } from '../../src/lib/profit';
import { formatCurrency } from '../../src/lib/utils';
import { understandAndExecute } from '../../src/lib/aiEngine';

const now = '2026-12-14T00:00:00.000Z';
// سطر مختلط: ١٠ وحدات، ٥ منهم بتكلفة ٦٠ (٣٠٠ معروف) و٥ مجهولة
const mixedInvoice: any = {
  id: 'i1', number: 'INV-MIX', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000,
    costAtSale: null, knownCostTotal: 300, knownQty: 5, costShortfallQty: 5 }],
  subtotal: 1000, discount: 0, total: 1000, paid: 1000, remaining: 0, paymentMethod: 'cash',
  notes: '', createdAt: now, updatedAt: now
};
const data: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [mixedInvoice], returns: [], collections: [], stockReceipts: [], inventoryLayers: [],
  representativeReturns: [], payments: [], stockMovements: [], auditLogs: [], openingStockDocs: [],
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '9977' },
  license: { activated: false, type: 'trial', machineId: '' }, trialStart: now, savedAt: now
};

// ── ١) الحساب: المعروف بيتحسب، والمجهول بالوحدات، والعلامة مرفوعة ──
const p = computeProfit(data.invoices, data.returns, data.products);
assert.strictEqual(p.known, false, 'لسه فيه جزء مجهول ⇒ known=false');
assert.strictEqual(p.cost, 300, `التكلفة المعروفة ٣٠٠ — طلعت ${p.cost}`);
assert.strictEqual(p.unknownQty, 5, `الوحدات المجهولة ٥ (مش ١٠) — طلعت ${p.unknownQty}`);
assert.strictEqual(p.netProfit, 1000 - 300, `صافي الربح ٧٠٠ — طلع ${p.netProfit}`);
const label = profitValueLabel(p, formatCurrency);
assert.ok(/غير معروف/.test(label), 'النص بيقول «غير معروف»');
assert.ok(/المعروف/.test(label), `وفيه الجزء المعروف — النص: ${label}`);
assert.ok(/ناقص 5 وحدة/.test(label), `والمجهول بالوحدات (٥) — النص: ${label}`);

// ── ٢) المساعد الذكي: نفس الكلام ──
// M-002 (B2): قبل الفتح المساعد مقفول، وبعد فتح الجلسة نفس الكلام
{
  const gate: any = await import('../../src/lib/profitGate');
  gate.lockProfit();
  const lockedRes: any = understandAndExecute('كام صافي الربح كل الفترات', data);
  assert.ok(/مقفول بكلمة مرور/.test(JSON.stringify(lockedRes)), 'قبل الفتح مقفول');
  gate.unlockProfit();
  const res: any = understandAndExecute('كام صافي الربح كل الفترات', data);
  const all = JSON.stringify(res);
  assert.ok(/ناقص 5 وحدة/.test(all), `المساعد بيقول ناقص ٥ وحدة — ردّه: ${all.slice(0, 200)}`);
  assert.ok(/غير معروف/.test(all), 'وبيقول إن الرقم مش كامل');
}

// ── ٣) الشاشات: الأرباح بعد كلمة السر، والتقارير على نفس بوابة الجلسة (M-002) ──
const D = () => (globalThis as any).document;
const setVal = (el: any, v: string) => {
  Object.getOwnPropertyDescriptor((globalThis as any).window.HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new (globalThis as any).window.Event('input', { bubbles: true }));
};
async function screenText(Component: any, unlock: boolean) {
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(data) } });
  const app = await renderApp(Component);
  if (unlock) {
    const input = D().querySelector('input[type="password"]');
    if (input) {
      await app.act(async () => { setVal(input, '9977'); });
      const form = input.closest('form');
      await app.act(async () => { form.dispatchEvent(new (globalThis as any).window.Event('submit', { bubbles: true, cancelable: true })); });
    }
    // بلا خانة = جلسة مفتوحة أصلًا (M-002) — الصفحة مفتوحة على نفس الفتح
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline && !/ناقص 5 وحدة/.test(D().body.textContent || '')) {
      await app.act(async () => { await new Promise(r => setTimeout(r, 25)); });
    }
  }
  const text = D().body.textContent || '';
  await app.unmount();
  return text;
}
const Reports = (await import('../../src/pages/Reports')).default;
const Profits = (await import('../../src/pages/Profits')).default;
// M-002: الأرباح بتتفتح الأول (جلسة واحدة)، وبعدها التقارير على نفس الفتح
for (const [name, text] of [['الأرباح', await screenText(Profits, true)], ['التقارير', await screenText(Reports, false)]] as const) {
  assert.ok(/غير معروف/.test(text), `صفحة ${name} بتقول «غير معروف» على الصافي`);
  assert.ok(/ناقص 5 وحدة/.test(text), `وصفحة ${name} بتقول ناقص ٥ وحدة — نصها: ${text.slice(0, 200)}`);
}

// ── ٤) الحارس الماشي: مفيش استخدام خام لصافي الربح في أي عرض ──
// كان بيفحص وجود `profitValueLabel` في الملف بس: شاشة متظبطة + سطر خام
// `formatCurrency(netProfit)` جوّاها كانت بتعدّي. دلوقتي كل سطر فيه `netProfit`
// لازم يكون واحد من الأشكال المسموحة (تعريف، مقارنة للإشارة، أو تمرير للدالة)،
// وأي استخدام تاني — طباعة، نص، خاصية كارت — بيفشل الحارس.
{
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.join(here, '../..');
  const dirs = ['src/pages', 'src/lib', 'src/components'];
  const displays: string[] = [];
  for (const dir of dirs) {
    for (const f of fs.readdirSync(path.join(root, dir))) {
      if (!/\.(ts|tsx)$/.test(f)) continue;
      const src = fs.readFileSync(path.join(root, dir, f), 'utf8');
      if (!/netProfit/.test(src)) continue;
      if (/lib\/profit\.ts$/.test(dir + '/' + f)) continue; // الحساب نفسه
      displays.push(`${dir}/${f}`);
    }
  }
  assert.ok(displays.length >= 3, `لازم نلاقي عروض الربح — لقينا ${displays.length}`);

  // الأشكال المسموحة لسطر فيه netProfit
  const allowed = [
    /const\s+\{[^}]*\bnetProfit\b[^}]*\}\s*=\s*/,   // تفكيك من profit
    /const\s+netProfit\s*=\s*profit\.netProfit/,        // تعريف من المصدر
    /\bnetProfit\s*:\s*profit\.netProfit\b/,           // حقل في كائن ناتج الحساب
    /\bnetProfit\b\s*(>=|<=|>|<)\s*0/,                  // مقارنة إشارة (لون/توجّه)
    /profitValueLabel\(/,                                  // تمرير للدالة الواحدة
    /\bnetProfit\b\s*===?\s*0/,
    /^\s*netProfit:\s*round2\(profit\.netProfit\s*-\s*total\),?\s*$/ // حساب خصم المصروفات في lib/expenses.ts — مش عرض
  ];
  // (أ) أنماط ممنوعة في الملف كله: أي طباعة/نص/خاصية بتاخد الصافي خام.
  //     الفحص ده مش سطر بسطر — سطر واحد ممكن يشيل مقارنة إشارة مسموحة **و** طباعة
  //     خامة في نفس الوقت (وده بالظبط الكسر اللي عدّى: `value: formatCurrency(
  //     profit.netProfit)` في سطر فيه `color: netProfit >= 0`).
  const forbidden: Array<{ re: RegExp; why: string }> = [
    { re: /(formatCurrency|money|formatNumber|formatMoney)\s*\([^)]*\bnetProfit\b/, why: 'طباعة الصافي خام بدل profitValueLabel' },
    { re: /\$\{[^}]*\bnetProfit\b/, why: 'إدخال الصافي في نص خام' },
    { re: /\{\s*netProfit\s*\}/, why: 'عرض الصافي خام في JSX' },
    { re: /:\s*netProfit\b(?!\s*(>=|<=|>|<|===?))/, why: 'خاصية عرض بتاخد الصافي خام' },
    { re: /\bnetProfit\s*\.\s*to(LocaleString|Fixed)\s*\(/, why: 'تنسيق الصافي خام' }
  ];
  const rawUses: string[] = [];
  for (const rel of displays) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    const noComments = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const { re, why } of forbidden) {
      const hit = noComments.match(re);
      if (hit) rawUses.push(`${rel} → ${why}: ${hit[0].trim().slice(0, 80)}`);
    }
    // (ب) وشبكة تانية: كل سطر فيه netProfit لازم يطابق شكل مسموح
    noComments.split('\n').forEach((line, i) => {
      if (!/netProfit/.test(line)) return;
      if (allowed.some(re => re.test(line))) return;
      rawUses.push(`${rel}:${i + 1} → سطر مش من الأشكال المسموحة: ${line.trim().slice(0, 80)}`);
    });
  }
  assert.deepStrictEqual(rawUses, [],
    `استخدام خام لصافي الربح في عرض (لازم يقرا من profitValueLabel):\n${rawUses.join('\n')}`);
}
console.log('PASS E259: الربح ٧٠٠ بالجزء المعروف، والمجهول «ناقص 5 وحدة» في المساعد والتقارير والأرباح، ومفيش استخدام خام للصافي في أي عرض');
