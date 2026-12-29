/**
 * E19: صفوف الأرباح تجمع مع الكارت — وده بيتقاس من الشاشة نفسها:
 * بنفتح صفحة الأرباح، بنفكّها بكلمة السر، وبنقرا الأرقام من سطر المصالحة.
 * (فحص النص في الملف كان بيعدّي حتى لو الرقم المعروض غلط.)
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData } from './lib/harness';
import Profits from '../../src/pages/Profits';
import { computeProfit } from '../../src/lib/profit';
import { formatCurrency } from '../../src/lib/utils';

const now = '2026-12-12T00:00:00.000Z';
const inv = (id: string, total: number, cost: number, day: string) => ({
  id, number: 'INV-' + id, customerId: 'c1', customerName: 'عميل',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: total, total, costAtSale: cost }],
  subtotal: total, discount: 0, total, paid: total, notes: '', date: day, createdAt: now, updatedAt: now
});
const base: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 100, salePrice: 20, minStock: 0, currentStock: 100, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [inv('i1', 200, 50, '2026-12-01'), inv('i2', 100, 40, '2026-12-02'), inv('i3', 100, 40, '2026-12-03')],
  returns: [{ id: 'r1', invoiceId: 'i1', customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 60, total: 60, costAtSale: 10 }],
    total: 60, totalCost: 10, date: '2026-12-04', notes: '', createdAt: now }],
  collections: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [], payments: [],
  stockMovements: [], auditLogs: [],
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '9977', profitRecoveryHash: 'pbkdf2$seed' },
  license: { activated: false, type: 'trial', machineId: '' }, trialStart: now
};

async function openProfits(data: any) {
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(data) } });
  const app = await renderApp(Profits);
  const doc = (globalThis as any).document;
  const input = doc.querySelector('input[type="password"]') as any;
  assert.ok(input, 'شاشة الأرباح طلبت كلمة السر');
  assert.ok(!doc.querySelector('[data-testid="profit-reconcile"]'),
    'U-15: مقفولة الأول — سطر المصالحة مش ظاهر قبل إدخال الكلمة');
  const setter = Object.getOwnPropertyDescriptor((globalThis as any).window.HTMLInputElement.prototype, 'value')!.set!;
  await app.act(async () => {
    setter.call(input, '9977');
    input.dispatchEvent(new (globalThis as any).window.Event('input', { bubbles: true }));
  });
  const form = input.closest('form') as any;
  await app.act(async () => {
    form.dispatchEvent(new (globalThis as any).window.Event('submit', { bubbles: true, cancelable: true }));
  });
  // التحقق من كلمة المرور بقى async (PBKDF2). بدل مدة ثابتة (اللي كانت بتطلع
  // حمراء كاذبة تحت حمل متوازي)، بنستنى لحد ما سطر المصالحة يظهر فعلاً على
  // الشاشة، بسقف زمني واسع.
  let line: any = null;
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    await app.act(async () => { await new Promise(r => setTimeout(r, 25)); });
    line = doc.querySelector('[data-testid="profit-reconcile"]');
    if (line && (line.textContent || '').trim()) break;
  }
  return { app, line };
}

// 1) الحالة المعلومة: الأرقام اللي على الشاشة هي نفسها اللي computeProfit بيحسبها
const { app, line } = await openProfits(base);
assert.ok(line, 'سطر المصالحة ظاهر على الشاشة');
const text: string = line.textContent || '';
const expected = computeProfit(base.invoices, base.returns, base.products);
assert.strictEqual(expected.salesProfit + expected.returnsNet, expected.netProfit, 'الصفوف + المرتجعات = الصافي');
const seg = (label: string) => (text.split('—').find(s => s.includes(label)) || '').trim();
const salesSeg = seg('ربح المبيعات قبل المرتجعات');
const returnsSeg = seg('أثر المرتجعات');
const netSeg = seg('صافي الربح');
assert.ok(salesSeg.includes(formatCurrency(expected.salesProfit)), 'الشاشة بتعرض ربح المبيعات قبل المرتجعات: ' + salesSeg);
assert.ok(returnsSeg.includes(formatCurrency(expected.returnsNet)), 'الشاشة بتعرض أثر المرتجعات: ' + returnsSeg);
assert.ok(netSeg.includes(formatCurrency(expected.netProfit)), 'الشاشة بتعرض صافي الربح: ' + netSeg);
// الرقم اللي في خانة الصافي مش رقم المبيعات (لو اتبدلوا الحارس يفشل)
assert.ok(!netSeg.includes(formatCurrency(expected.salesProfit)), 'خانة الصافي فيها رقم الصافي مش رقم المبيعات');
await app.unmount();

console.log('PASS E19: سطر المصالحة على الشاشة يجمع مع الكارت');
