/**
 * E168: رقم المساعد = رقم الشاشة **المرسومة** — بنفتح صفحة الأرباح فعلاً،
 * بنقرا صافي الربح من سطر المصالحة على الشاشة، وبنسأل المساعد نفس السؤال،
 * وب نقارن الرقمين بعد تحويل الأرقام العربية لأرقام لاتينية.
 * (المقارنة بدالة الحساب وحدها كانت هتعدّي حتى لو الشاشة بتعرض رقم تاني.)
 */
import assert from 'node:assert';
import { setupDom, renderApp } from './lib/harness';
import Profits from '../../src/pages/Profits';
import { assistantTurn, emptyAssistantContext } from '../../src/lib/assistantContext';
import { localDateString } from './lib/localDay';

const now = '2026-12-12T00:00:00.000Z';
const inv = (id: string, total: number, cost: number, day: string) => ({
  id, number: 'INV-' + id, customerId: 'c1', customerName: 'عميل',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: total, total, costAtSale: cost }],
  subtotal: total, discount: 0, total, paid: total, notes: '', date: day, createdAt: now, updatedAt: now
});
const _now = new Date();
const firstOfMonth = localDateString(new Date(_now.getFullYear(), _now.getMonth(), 1));
const base: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 100, salePrice: 20, minStock: 0, currentStock: 100, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  // الشهر ده: 400 مبيعات بتكلفة 100 ⇒ ربح 300 — أول الشهر الحالي نسبياً
  // دائماً (الثابت ديسمبر 2026 انفجر أول يناير 2027: المساعد 0 والشاشة 300)
  invoices: [inv('i1', 250, 60, firstOfMonth), inv('i2', 150, 40, firstOfMonth)],
  returns: [], collections: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [], payments: [],
  stockMovements: [], auditLogs: [],
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '9977', profitRecoveryHash: 'pbkdf2$seed' },
  license: { activated: false, type: 'trial', machineId: '' }, trialStart: now
};

/** بيحوّل أي أرقام عربية/فارسية لأرقام لاتينية ويرجّع أول رقم عشري في النص */
function numberIn(text: string): number | null {
  const latin = text
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٬,]/g, '')
    .replace(/٫/g, '.');
  const m = latin.match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

// ١) الشاشة: بنفتح صفحة الأرباح بكلمة السر وبنقرا سطر المصالحة
setupDom({ storage: { 'agri-plus-data': JSON.stringify(base) } });
const app = await renderApp(Profits);
const doc = (globalThis as any).document;
const input = doc.querySelector('input[type="password"]') as any;
assert.ok(input, 'شاشة الأرباح طلبت كلمة السر');
const setter = Object.getOwnPropertyDescriptor((globalThis as any).window.HTMLInputElement.prototype, 'value')!.set!;
await app.act(async () => {
  setter.call(input, '9977');
  input.dispatchEvent(new (globalThis as any).window.Event('input', { bubbles: true }));
});
const form = input.closest('form') as any;
await app.act(async () => {
  form.dispatchEvent(new (globalThis as any).window.Event('submit', { bubbles: true, cancelable: true }));
});
let line: any = null;
const deadline = Date.now() + 10000;
while (Date.now() < deadline) {
  await app.act(async () => { await new Promise(r => setTimeout(r, 25)); });
  line = doc.querySelector('[data-testid="profit-reconcile"]');
  if (line && (line.textContent || '').trim()) break;
}
assert.ok(line, 'سطر المصالحة ظاهر على الشاشة');
const screenText: string = line.textContent || '';
const netSeg = (screenText.split('—').find(s => s.includes('صافي الربح')) || '').trim();
assert.ok(netSeg, 'الشاشة فيها جزء «صافي الربح»: ' + screenText.slice(0, 120));
const screenNet = numberIn(netSeg);
assert.ok(screenNet !== null, 'الرقم اتقرا من الشاشة: ' + netSeg);

// ٢) المساعد: نفس السؤال على نفس البيانات
const turn = assistantTurn('كام صافي الربح الشهر ده؟', emptyAssistantContext(), base);
assert.ok(turn.reply.understood, 'المساعد جاوب: ' + JSON.stringify(turn.reply));
const assistantNet = numberIn(turn.reply.summary || '');
assert.ok(assistantNet !== null, 'المساعد قال رقم: ' + turn.reply.summary);

// ٣) الرقمين متساويين — والاتنين مش صفر
assert.strictEqual(assistantNet, screenNet,
  `رقم المساعد ${assistantNet} لازم يساوي رقم الشاشة ${screenNet} (${turn.reply.summary})`);
assert.notStrictEqual(screenNet, 0, 'الرقم مش صفر — البيانات فيها ربح فعلي');
await app.unmount();

console.log(`PASS E168: رقم المساعد = رقم الشاشة المرسومة (${screenNet}) — اتقرا من سطر المصالحة على شاشة الأرباح نفسها، مش من دالة الحساب`);
