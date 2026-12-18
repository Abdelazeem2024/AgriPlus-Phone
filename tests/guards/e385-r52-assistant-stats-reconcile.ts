/**
 * E385 (r52 / AGP-084): إحصاءات المساعد لازم تجمع على الرصيد المعروض.
 *
 * المقاس على r51: عميل افتتاحي ١٠٠٠ + فاتورة ٥٠٠ + مرتجع ٢٠٠ + تحصيل ١٠٠ ⇒
 * المساعد بيعرض «إجمالي المشتريات 500» و«إجمالي المدفوع 100» و«الرصيد 1200» —
 * والافتتاحي والمرتجع مالهمش بند، فالأرقام ما بتجمعش على ١٢٠٠.
 */
import assert from 'node:assert';
import { assistantTurn, emptyAssistantContext } from '../../src/lib/assistantContext';
import { customerBalance } from '../../src/lib/statement';
const stMod: any = await import('../../src/lib/statement');
assert.strictEqual(typeof stMod.customerLedger, 'function',
  'r51: مفيش دالة بنود كشف واحدة — المساعد بيحسب من مصدرين مختلفين فالأرقام ما بتجمعش');
const customerLedger = stMod.customerLedger;

const now = '2026-12-15T00:00:00.000Z';
const data: any = {
  customers: [{ id: 'c1', name: 'أحمد علي', phone: '0100', openingBalance: 1000 }],
  representatives: [],
  products: [{ id: 'p1', name: 'صنف', purchasePrice: 10, salePrice: 20, currentStock: 100, minStock: 0 }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد علي', date: '2026-12-05',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 500, total: 500 }],
    subtotal: 500, discount: 0, total: 500, paid: 0, remaining: 500, notes: '', createdAt: now, updatedAt: now }],
  returns: [{ id: 'r1', invoiceId: 'inv1', customerId: 'c1', customerName: 'أحمد علي', date: '2026-12-06',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 200, total: 200 }],
    subtotal: 200, total: 200, refundAmount: 0, notes: '', createdAt: now }],
  collections: [{ id: 'col1', customerId: 'c1', customerName: 'أحمد علي', invoiceId: 'inv1', amount: 100, date: '2026-12-07', createdAt: now }],
  stockReceipts: [], inventoryLayers: [], representativeReturns: [], payments: [], stockMovements: [], auditLogs: [],
  settings: {}, license: {}, trialStart: ''
};

const balance = customerBalance('c1', data);
assert.strictEqual(balance, 1200, `الرصيد المتوقع ١٠٠٠ + ٥٠٠ − ٢٠٠ − ١٠٠ = ١٢٠٠ — طلع ${balance}`);

// بنود الكشف نفسها بتجمع على الرصيد
const led = customerLedger(data.customers[0], data);
assert.strictEqual(led.reconciles, true, `بنود الكشف بتجمع على الرصيد — فرق ${led.gap}`);
assert.strictEqual(led.opening, 1000, `الافتتاحي ١٠٠٠ — طلع ${led.opening}`);
assert.strictEqual(led.invoices, 500, `الفواتير ٥٠٠ — طلع ${led.invoices}`);
assert.strictEqual(led.returns, 200, `المرتجعات ٢٠٠ — طلع ${led.returns}`);
assert.strictEqual(led.collections, 100, `التحصيلات ١٠٠ — طلع ${led.collections}`);

// المساعد: البنود المعروضة لازم تجمع على الرصيد
const turn = assistantTurn('كشف حساب أحمد علي', emptyAssistantContext(), data);
const reply: any = turn.reply;
assert.strictEqual(reply.understood, true, 'المساعد فهم السؤال: ' + JSON.stringify(reply.title));
const stats: any[] = reply.stats || [];
const labels = stats.map(s => s.label);
assert.ok(labels.includes('رصيد افتتاحي'), 'فيه بند للرصيد الافتتاحي: ' + labels.join(' · '));
assert.ok(labels.includes('مرتجعات'), 'وفيه بند للمرتجعات: ' + labels.join(' · '));
// الأرقام بتطلع بأرقام عربية (١٢٠٠٫٠٠) — بنطبّعها قبل القراءة
const num = (s: string) => {
  const ascii = String(s).replace(/ج\.م/g, '')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/٫/g, '.')
    .replace(/[^0-9.-]/g, '');
  return Number(ascii) || 0;
};
const byLabel = (l: string) => num((stats.find(s => s.label === l) || {}).value || '0');
const shownBalance = byLabel('الرصيد الحالي');
assert.strictEqual(shownBalance, 1200, `الرصيد المعروض ١٢٠٠ — طلع ${shownBalance}`);
const sum = byLabel('رصيد افتتاحي') + byLabel('فواتير البيع') + byLabel('مسترد نقدي')
  - byLabel('مرتجعات') - byLabel('المدفوع (تحصيلات)');
assert.strictEqual(sum, shownBalance, `مجموع البنود (${sum}) لازم يساوي الرصيد المعروض (${shownBalance})`);

console.log('PASS E385: المساعد بيعرض افتتاحي/فواتير/مرتجعات/مسترد/مدفوع، ومجموعهم = الرصيد ١٢٠٠');
