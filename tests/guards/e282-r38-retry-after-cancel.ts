/**
 * E282 (R38): «حفظ ⇒ إلغاء على التحذير ⇒ حفظ تاني» لازم يعدّي.
 *
 * العيب المقاس: حارس التكرار (`guarded`) كان بيحفظ **نتيجة** النداء حتى لو
 * كانت رفض، وبيرجّعها للنداء المتطابق اللي بعده خلال ١٢٠٠ مللي. في شاشة
 * تعديل الفاتورة: حفظ ⇒ «إلغاء» على تحذير الخسارة (false) ⇒ الموظف يصلّح
 * ويدوس حفظ تاني بنفس البنود ⇒ المتجر بيرجّع false من الذاكرة والرسالة بتقول
 * «العملية دي اتسجلت مرة واحدة بالفعل» — يعني التعديل مقفول وهو مااتسجلش أصلاً.
 *
 * الإصلاح: (أ) الرفض مش كتابة فمش بيتحفظ في خريطة التكرار، (ب) التعديلات
 * مفتاحها فيه بصمة حالة، فتعديل متطابق بعد تغيّر الحالة بيتنفّذ.
 * وحماية الدوسة المزدوجة على الإضافة زي ما هي — الحارس بيثبت الاتنين.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const seed = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'مانكوزيب', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-13',
    items: [{ productId: 'p1', productName: 'مانكوزيب', quantity: 1, unitPrice: 10, total: 10, costAtSale: 60 }],
    subtotal: 10, discount: 0, total: 10, paid: 0, remaining: 10, notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 9, unitCost: 60, receiptId: 'r1', date: '2026-11-01' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
const confirms: string[] = [];
const alerts: string[] = [];
let answer = false;
(globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return answer; };
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
const app = await renderApp();
const store = app.ctx() as any;

const edit = () => store.updateInvoice('inv1', {
  items: [{ productId: 'p1', productName: 'مانكوزيب', quantity: 2, unitPrice: 10, total: 20 }],
  subtotal: 20, discount: 0, total: 20
});

// ١) حفظ ⇒ إلغاء على التحذير
let first: any;
await app.act(async () => { first = edit(); });
assert.strictEqual(first, false, 'الإلغاء على التحذير مايحفظش');
assert.ok(confirms.some(c => /أقل من التكلفة/.test(c)), 'والتحذير ظهر');

// ٢) نفس الدوسة بعد التأكيد — لازم تعدّي، مش ترجّع الرفض القديم من الذاكرة
confirms.length = 0;
alerts.length = 0;
answer = true;
let second: any;
await app.act(async () => { second = edit(); });
assert.strictEqual(second, true, `الدوسة التانية بعد التأكيد عدّت — رجعت ${second} · تنبيهات: ${alerts.join(' | ').slice(0, 160)}`);
assert.strictEqual(Number(savedData().invoices[0].items[0].quantity), 2, 'والكمية بقت ٢ فعلاً');
assert.ok(!alerts.some(a => /اتسجلت مرة واحدة بالفعل/.test(a)), 'ومفيش رسالة «اتسجلت مرة واحدة بالفعل» على تعديل مااتسجلش');

// ٣) وحماية الدوسة المزدوجة على الإضافة زي ما هي
alerts.length = 0;
let a1: any, a2: any;
await app.act(async () => { a1 = store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 5, date: '2026-12-14', notes: '' }); });
await app.act(async () => { a2 = store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 5, date: '2026-12-14', notes: '' }); });
assert.strictEqual(a1, true, 'التحصيل الأول اتسجل');
assert.strictEqual((savedData().collections || []).length, 1, 'والدوسة المزدوجة المتطابقة ما عملتش تحصيل تاني');
assert.ok(alerts.some(a => /اتسجلت مرة واحدة بالفعل/.test(a)), 'وبتقول للموظف إن التانية مااتسجلتش');
await app.unmount();
console.log('PASS E282: الرفض مش بيمنع إعادة المحاولة، والتعديل المتطابق بعد تغيّر الحالة بيتنفّذ، والدوسة المزدوجة على الإضافة لسه محجوبة');
