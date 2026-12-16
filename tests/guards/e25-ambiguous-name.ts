/**
 * E25: اسم مطابق جزئياً لأكثر من عميل ما يعرضش مديونية أول واحد — يسأل.
 */
import assert from 'node:assert';
import { understandAndExecute } from '../../src/lib/aiEngine';

const inv = (id: string, customerId: string, customerName: string, total: number) => ({
  id, number: 'INV-' + id, customerId, customerName,
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: total, total, costAtSale: 10 }],
  subtotal: total, discount: 0, total, notes: '', date: '2026-12-01', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z'
});
const data: any = {
  customers: [
    { id: 'c1', name: 'أحمد علي', phone: '0100', openingBalance: 0 },
    { id: 'c2', name: 'أحمد محمد', phone: '0101', openingBalance: 0 }
  ],
  representatives: [],
  products: [{ id: 'p1', name: 'صنف', purchasePrice: 10, salePrice: 20, currentStock: 100, minStock: 0 }],
  invoices: [inv('a', 'c1', 'أحمد علي', 400), inv('b', 'c2', 'أحمد محمد', 70)],
  returns: [], collections: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [], payments: [],
  stockMovements: [], auditLogs: [], settings: {}, license: {}, trialStart: ''
};
const money = (n: number) => n.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const ambiguous = understandAndExecute('أحمد عليه كام', data);
assert.strictEqual(ambiguous.understood, false, 'الاسم الجزئي مش إجابة');
assert.ok(ambiguous.needsClarification!.includes('أحمد علي') && ambiguous.needsClarification!.includes('أحمد محمد'),
  'بيعرض الاسمين يختار: ' + ambiguous.needsClarification);
assert.ok(!JSON.stringify(ambiguous).includes(money(400)), 'مافيش رصيد أول واحد في الرد');

const exact = understandAndExecute('أحمد محمد عليه كام', data);
assert.strictEqual(exact.understood, true, 'الاسم الكامل بيتجاوب');
assert.ok(exact.summary!.includes(money(70)), 'ورصيده هو: ' + exact.summary);
assert.ok(!exact.summary!.includes(money(400)), 'مش رصيد التاني');

const unknown = understandAndExecute('محمود عليه كام', data);
assert.strictEqual(unknown.understood, false, 'اسم مش موجود: مافيش تخمين');
console.log('PASS E25: الاسم الغامض بيسأل، والدقيق بيجاوب على صاحبه');
