/**
 * E140: الضغط المتكرر — سجل واحد لكل مسار كتابة (باتش ٠٨ بالمعنى).
 *
 * العيب المقيس (مراجعة مستقلة ١٣ ديسمبر): نداءان متطابقان في نفس اللحظة بيسجّلوا
 * سجلين — استلام ٢٠ بدل ١٥، تحصيل ٢٠٠ بدل ١٠٠، دفعة/عميل/صنف/مندوب/مرتجع مندوب.
 * الحماية في الشاشة بتنهار لو الحفظ بطيء أو المستخدم دبل كليك، فالحارس هنا في
 * المتجر نفسه (نفس النداء بنفس المدخلات داخل نافذة قصيرة = سجل واحد).
 *
 * والضابط: نداءان **مختلفان** لازم يتسجّلوا الاتنين — عشان الحماية ما تقفلش
 * عمليتين مشروعتين.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{
    id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now
  }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;

const app = await renderApp();
const ctx = () => app.ctx();

async function twice(fn: () => void) {
  await app.act(async () => { fn(); fn(); });
}

// ── الاستلام ───────────────────────────────────────────────────────────
const receipt = {
  representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-12', notes: '',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 15, unitCost: 10 }]
};
await twice(() => ctx().addStockReceipt({ ...receipt, items: [...receipt.items] } as any));
assert.strictEqual(savedData().stockReceipts.length, 1, 'استلام مرتين بنفس المدخلات = استلام واحد، العدد: ' + savedData().stockReceipts.length);
assert.strictEqual(savedData().products[0].currentStock, 15, 'والمخزون ١٥ مش ٣٠');

// ── التحصيل ────────────────────────────────────────────────────────────
const coll = { customerId: 'c1', customerName: 'عميل', amount: 100, date: '2026-12-12', notes: 'دفعة' };
await twice(() => ctx().addCollection({ ...coll } as any, { asAdvance: true }));
assert.strictEqual(savedData().collections.length, 1, 'تحصيل مرتين = واحد، العدد: ' + savedData().collections.length);

// ── الدفعة ─────────────────────────────────────────────────────────────
const pay = { representativeId: 'rep1', representativeName: 'مندوب', amount: 50, date: '2026-12-12', notes: 'دفعة' };
await twice(() => ctx().addPayment({ ...pay } as any));
assert.strictEqual(savedData().payments.length, 1, 'دفعة مرتين = واحدة، العدد: ' + savedData().payments.length);

// ── العميل ─────────────────────────────────────────────────────────────
const cust = { name: 'عميل جديد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0 };
await twice(() => ctx().addCustomer({ ...cust } as any));
assert.strictEqual(savedData().customers.length, 2, 'عميل مرتين = عميل واحد جديد، العدد: ' + savedData().customers.length);

// ── الصنف ──────────────────────────────────────────────────────────────
const prod = { name: 'صنف جديد', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, category: 'insecticide', notes: '' };
await twice(() => ctx().addProduct({ ...prod } as any));
assert.strictEqual(savedData().products.length, 2, 'صنف مرتين = صنف واحد جديد، العدد: ' + savedData().products.length);

// ── المندوب ────────────────────────────────────────────────────────────
const rep = { name: 'مندوب جديد', phone: '', company: '', region: '', notes: '' };
await twice(() => ctx().addRepresentative({ ...rep } as any));
assert.strictEqual(savedData().representatives.length, 2, 'مندوب مرتين = مندوب واحد جديد، العدد: ' + savedData().representatives.length);

// ── مرتجع المندوب ──────────────────────────────────────────────────────
const repRet = { representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-12', notes: '', items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 20, total: 40 }] };
await twice(() => ctx().addRepresentativeReturn({ ...repRet, items: [...repRet.items] } as any));
assert.strictEqual((savedData().representativeReturns || []).length, 1, 'مرتجع مندوب مرتين = واحد، العدد: ' + (savedData().representativeReturns || []).length);

// ── الضابط: نداءان مختلفان لازم يتسجّلوا الاتنين ────────────────────────
await app.act(async () => {
  ctx().addCollection({ customerId: 'c1', customerName: 'عميل', amount: 100, date: '2026-12-12', notes: 'دفعة' } as any, { asAdvance: true });
  ctx().addCollection({ customerId: 'c1', customerName: 'عميل', amount: 200, date: '2026-12-12', notes: 'دفعة' } as any, { asAdvance: true });
});
const amounts = savedData().collections.map((c: any) => Number(c.amount)).sort((a: number, b: number) => a - b);
assert.strictEqual(savedData().collections.length, 2, 'تحصيل بمبلغين مختلفين = سجلين، العدد: ' + savedData().collections.length);
assert.deepStrictEqual(amounts, [100, 200], 'والمبالغ ١٠٠ و٢٠٠ محفوظة');

await app.unmount();
console.log('PASS E140: كل مسارات الكتابة (استلام، تحصيل، دفعة، عميل، صنف، مندوب، مرتجع مندوب) بتسجّل سجل واحد للضغط المكرر، ونداءان مختلفان بيتسجّلوا الاتنين');
