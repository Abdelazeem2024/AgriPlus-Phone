/**
 * E318 (R38b / A-13): رقم الفاتورة مايتعادش استخدامه بعد حذف أعلى فاتورة في اليوم.
 * العيب المقاس: 0001/0002/0003 ⇒ حذف 0003 ⇒ الفاتورة الجديدة خدت **0003** تاني
 * (التوليد = أعلى رقم موجود + ١، والحذف بيحرّر الرقم).
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 50, unitCost: 60, createdAt: now, date: '2026-12-01' }]
})) } });
(globalThis as any).window.confirm = () => true;
(globalThis as any).window.alert = () => {};
const storage = await import('../../src/db/storage');
storage.restoreMemoryCache(null as any);
const app = await renderApp();
const store = app.ctx() as any;

let mkSeq = 0;
const mk = async (date = '2026-12-14') => {
  await app.act(async () => {
    // E1037: كل فاتورة نموذج جديد بمفتاحه — المتطابقة المقصودة تعدّي
    store.addInvoice({ customerId: 'c1', customerName: 'عميل', date,
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
      subtotal: 100, discount: 0, total: 100, notes: '' } as any,
      0, { requestId: 'e318-inv-' + (++mkSeq) });
  });
  const d: any = savedData();
  return d.invoices[d.invoices.length - 1];
};

const i1 = await mk(), i2 = await mk(), i3 = await mk();
assert.deepStrictEqual([i1.number, i2.number, i3.number], ['INV-261214-0001', 'INV-261214-0002', 'INV-261214-0003'], `أول تلات أرقام متسلسلة — طلعت ${[i1.number, i2.number, i3.number].join(', ')}`);

console.log('DBG-AUDIT', JSON.stringify((savedData().auditLogs || []).filter((a: any) => a.entity === 'invoice').map((a: any) => [a.action, a.details])));
// حذف الأعلى (0003) وإضافة جديدة ⇒ لازم 0004 مش 0003
await app.act(async () => { store.deleteInvoice(i3.id, { silent: true } as any); });
const i4 = await mk();
assert.strictEqual(i4.number, 'INV-261214-0004', `بعد حذف 0003 الفاتورة الجديدة 0004 — طلعت ${i4.number}`);

// وبعد «إعادة تشغيل» (تحميل من جديد) نفس القاعدة
storage.restoreMemoryCache(null as any);
storage.loadData();
const i5 = await mk();
assert.strictEqual(i5.number, 'INV-261214-0005', `وبعد إعادة التحميل 0005 — طلعت ${i5.number}`);

// مفيش رقم مكرر في السجل
const nums = ((savedData().invoices || []) as any[]).map(i => i.number);
assert.strictEqual(new Set(nums).size, nums.length, `مفيش رقم مكرر — ${nums.join(', ')}`);

await app.unmount();
console.log('PASS E318: رقم الفاتورة مايتعادش استخدامه بعد الحذف — لا في نفس التشغيل ولا بعد إعادة التحميل');
