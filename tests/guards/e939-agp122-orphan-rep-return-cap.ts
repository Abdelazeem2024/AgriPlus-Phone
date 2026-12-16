/**
 * E939 (AGP-122 / P-071 / U-072): سجلات مندوب يتيمة بالاسم — الرصيد والكشف
 * بيحسبوها، وسقف مرتجع المندوب لأ.
 *
 * المقاس: مندوب "مندوب" عنده استلام قديم مسجّل باسمه لكن بـ`representativeId`
 * لمندوب اتحذف (سجل يتيم). الكشف والرصيد بيستخدموا `belongsToRep` فيعدّوه،
 * لكن سقف المرتجع كان بيفلتر بالمعرّف فقط ⇒ أي مرتجع منه يترفض «مالوش أي
 * استلام مسجّل»، والرصيد في القايمة ١٠٠٠ والمرتجع صفر. المصدر لازم يبقى واحد.
 *
 * تحكّم إيجابي: مندوب بلا أي استلام خالص يفضل مرفوض (e312).
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 6, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const rep = { id: 'rp1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };
// استلام يتيم: اسم المندوب صح، والمعرّف لمندوب مش موجود في القايمة
const orphanReceipt = { id: 'rcpt-old', representativeId: 'ghost-9', representativeName: 'مندوب', date: '2026-11-01',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 20, unitCost: 60 }], total: 1200, totalValue: 1200,
  paidAmount: 0, overpaidGap: 0, notes: '', createdAt: now, updatedAt: now };
const layer = { id: 'L1', productId: 'p1', quantity: 6, unitCost: 60, receiptId: 'rcpt-old', date: '2026-11-01' };

const seed = makeData({ products: [{ ...prod }], representatives: [{ ...rep }],
  stockReceipts: [{ ...orphanReceipt }], inventoryLayers: [{ ...layer }] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = () => true;

const app = await renderApp();
const store = app.ctx() as any;

let ok: any;
await app.act(async () => {
  ok = store.addRepresentativeReturn({
    representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-05',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 60 }],
    totalValue: 300, notes: ''
  } as any);
});

const d = savedData();
const p: any = (d.products || []).find((x: any) => x.id === 'p1');
assert.strictEqual(ok, true,
  `مرتجع مندوب عنده استلام يتيم باسمه لازم يعدي — الرسائل: ${alerts.join(' | ').slice(0, 180)}`);
assert.strictEqual((d.representativeReturns || []).length, 1, 'والمرتجع اتسجل');
assert.strictEqual(Number(p.currentStock), 1, `والرصيد ٦−٥ = ١ — بقى ${p.currentStock}`);

console.log('PASS E939: سقف مرتجع المندوب بيستخدم نفس مصدر الانتماء (belongsToRep) زي الرصيد والكشف');
await app.unmount();
