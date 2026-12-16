/**
 * E397 (r52 / AGP-178): الترحيل بيكتب على القرص بلا إعادة ختم ⇒ الحفظ يتقفل.
 *
 * المقاس على r51: بيانات سليمة (`verifyIntegrity=ok`) فيها مرتجع بملاحظة قديمة
 * «[ملغي …]» ⇒ `loadData()` رحّل ووسم `cancelledAt` وكتب **بنفس البصمة** ⇒
 * `verifyIntegrity` بقى `tampered` ⇒ البانر «اتعدّلت من بره» و`saveData` رجّع
 * false (الحفظ مقفول) على محل شغال بمجرد تحديث.
 */
import assert from 'node:assert';
import { setupDom, makeData } from './lib/harness';
import { withIntegrity, verifyIntegrity } from '../../src/lib/dataIntegrity';
import * as storage from '../../src/db/storage';

const now = '2026-12-15T00:00:00.000Z';
const raw: any = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-11-20',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100, paid: 100, remaining: 0, notes: '', createdAt: now, updatedAt: now }],
  returns: [{ id: 'r1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-11-25',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, total: 100, refundAmount: 100, notes: '[ملغي 2026-12-02] العميل رجّع البضاعة', createdAt: now }]
});
const sealed = withIntegrity(raw);
assert.strictEqual(verifyIntegrity(sealed), 'ok', 'البيانات المزروعة سليمة قبل أي حاجة');

setupDom({ storage: { 'agri-plus-data': JSON.stringify(sealed) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;

const loaded: any = await storage.loadData();
assert.ok((loaded.returns || [])[0]?.cancelledAt, 'الترحيل وسم المرتجع الملغي (cancelledAt)');
await storage.flushMigrationToDisk();

const onDisk = JSON.parse(W().localStorage.getItem('agri-plus-data'));
assert.ok(onDisk.returns?.[0]?.cancelledAt, 'النسخة المكتوبة على القرص مترحّلة');
assert.strictEqual(verifyIntegrity(onDisk), 'ok',
  `البصمة على القرص لازم تعاد بعد الترحيل — طلعت ${verifyIntegrity(onDisk)}`);

// الحفظ مش مقفول بعد الترحيل
const saved = await storage.saveData(onDisk);
assert.notStrictEqual(saved, false, 'الحفظ بعد الترحيل مايتقفلش');
const afterSave = JSON.parse(W().localStorage.getItem('agri-plus-data'));
assert.strictEqual(verifyIntegrity(afterSave), 'ok', 'والملف بعد الحفظ سليم');
console.log('PASS e397: الترحيل بيعيد ختم البصمة، والحفظ بيفضل شغال');
