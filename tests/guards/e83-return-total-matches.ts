/**
 * E26: المجموع اللي بتعرضه شاشة المرتجع هو نفسه اللي بيتحفظ — البند المربوط
 * بفاتورة بيتسعّر بسعر الفاتورة في الاتنين، مش سعر اليوم في الشاشة والفاتورة في الحفظ.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { priceReturnItems } from '../../src/lib/returnPricing';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{
    id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 30, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now
  }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 10, receiptId: 'r1', date: '2026-01-01' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

// فاتورة اتباعت بسعر 20 (وسعر اليوم بقى 30)
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 20, total: 100 }],
    subtotal: 100, discount: 0, total: 100, notes: '', date: '2026-12-01'
  }, 0);
});
const invoice = savedData().invoices[0];

// البند اللي الشاشة هتضيفه (بسعر اليوم 30) — التسعير للعرض بيصححه لسعر الفاتورة
const screenItems = [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 30, total: 60 }] as any;
const displayed = priceReturnItems(screenItems, invoice, savedData().products);
assert.strictEqual(displayed.total, 40, 'المعروض على الشاشة = 2 × سعر الفاتورة 20 = 40');

// الحفظ: نفس البنود
await app.act(async () => {
  app.ctx().addReturn({
    invoiceId: invoice.id, customerId: 'c1', customerName: 'عميل',
    items: screenItems, total: 60, refundAmount: 0, date: '2026-12-02', notes: ''
  } as any);
});
const saved = savedData().returns[0];
assert.strictEqual(saved.total, displayed.total, 'المحفوظ = المعروض (40)');
assert.strictEqual(saved.total, 40, 'والمحفوظ 40 مش 60');
assert.strictEqual(saved.items[0].unitPrice, 20, 'وسعر البند المحفوظ سعر الفاتورة');
await app.unmount();
console.log('PASS E26: مجموع المرتجع المعروض = المحفوظ (سعر الفاتورة في الاتنين)');
