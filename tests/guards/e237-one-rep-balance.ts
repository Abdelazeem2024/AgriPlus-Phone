/** E237 (R19): رصيد المندوب من دالة واحدة — القايمة والكشف ما يختلفوش (٠٫٠٠ مقابل −١٤٠). */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { repBalance } from '../../src/lib/repBalance';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 70, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 70 }], paidAmount: 350 } as any);
});
const rec = savedData().stockReceipts[0];
await app.act(async () => {
  store.updateStockReceipt(rec.id, { representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitCost: 70 }], paidAmount: 350 } as any);
});
const d = savedData();
assert.strictEqual(Number((d.stockReceipts[0] as any).overpaidGap), 140, 'الفرق 140 مسجَّل');
const bal = repBalance(d, 'r1');
assert.strictEqual(bal.balance, -140, `رصيد المندوب −140 — طلع ${bal.balance}`);
// الكود: القايمة بتستخدم نفس الدالة، ومفيش معادلة محلية
const list = readFileSync(new URL('../../src/pages/Representatives.tsx', import.meta.url), 'utf8');
assert.ok(/from '\.\.\/lib\/repBalance'/.test(list), 'قايمة المندوبين بتستورد دالة الرصيد المشتركة');
assert.ok(/const getRepBalance = \(repId: string\) => repBalance\(data, repId\)/.test(list), 'وبتناديها بدل معادلة محلية');
assert.ok(!/receivedValue - returnedValue - paid/.test(list), 'مفيش معادلة رصيد تانية في الشاشة');
const statement = readFileSync(new URL('../../src/pages/RepresentativeStatement.tsx', import.meta.url), 'utf8');
assert.ok(/overpaidGap/.test(statement), 'والكشف بياخد فرق الدفع في الحساب');
console.log('PASS E237: رصيد المندوب −140 من دالة واحدة، والقايمة ما بتحسبش لوحدها');
