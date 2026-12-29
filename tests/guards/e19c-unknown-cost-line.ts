/**
 * E19 (تكملة): لما التكلفة مجهولة، سطر المصالحة يفضل ظاهر ويقول «غير معروف»
 * وحجم الفجوة — مش يختفي وقت الحاجة الأكبر له.
 */
import assert from 'node:assert';
import { setupDom, renderApp } from './lib/harness';
import Profits from '../../src/pages/Profits';

const now = '2026-12-12T00:00:00.000Z';
const data: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 100, salePrice: 20, minStock: 0, currentStock: 100, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'i9', number: 'INV-i9', customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 150, total: 150, costAtSale: null }],
    subtotal: 150, discount: 0, total: 150, paid: 150, notes: '', date: '2026-12-05', createdAt: now, updatedAt: now }],
  returns: [], collections: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [], payments: [],
  stockMovements: [], auditLogs: [],
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '9977', profitRecoveryHash: 'pbkdf2$seed' },
  license: { activated: false, type: 'trial', machineId: '' }, trialStart: now
};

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
await app.act(async () => {
  (input.closest('form') as any).dispatchEvent(new (globalThis as any).window.Event('submit', { bubbles: true, cancelable: true }));
});
// المراجع (r54): ١٢٠ مللي ثابتة كانت بتفشل تحت الحمل (PBKDF2 async).
// استنى الشرط نفسه بمهلة حقيقية بدل النوم الثابت.
{
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline && !doc.querySelector('[data-testid="profit-reconcile"]')) {
    await app.act(async () => { await new Promise(r => setTimeout(r, 25)); });
  }
}
const line = doc.querySelector('[data-testid="profit-reconcile"]') as any;
assert.ok(line, 'سطر المصالحة ظاهر برضه لما التكلفة مجهولة');
const t: string = line.textContent || '';
assert.ok(t.includes('غير معروف'), 'بيقول غير معروف: ' + t);
// R31: الجزء المجهول بقى بيتقال بالوحدات كمان (قرار المالك ١٤ ديسمبر)
assert.ok(/1 صنف بلا تكلفة/.test(t), 'وبيقول حجم الفجوة: ' + t);
assert.ok(/ناقص 1 وحدة/.test(t), 'وبيقول عدد الوحدات المجهولة: ' + t);
assert.ok(t.includes('INV-i9'), 'وبيسمّي الفاتورة اللي فيها البند المجهول: ' + t);
assert.ok(!t.includes('100'), 'مافيش رقم من سعر الشراء اتسرّب');
await app.unmount();
console.log('PASS E19: المجهول بيقول حجمه على الشاشة');
