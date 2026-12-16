/**
 * E128: الشاشة نفسها — اللي صاحب المحل بيشوفه.
 *
 * الحارس بيرسم شاشة بضاعة أول المدة الحقيقية في DOM وهمي وبيتحقق من:
 * - كشف السياق ظاهر بالكلام اللي بيفرّق بين أول استخدام ومحل شغّال.
 * - المستند الجديد بيظهر في القائمة بحالته «مسودة».
 * - اعتماد مستند فاضي بيطلع رسالة «أضف صنفاً واحداً على الأقل»، مش صمت.
 * - المستند المعتمد بيظهر بسطوره وقيمته، والمجهول مكتوب عليه.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const now = '2026-12-01T00:00:00.000Z';
const product = (id: string, name: string) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0,
  category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now
});

const seeded = makeData({
  products: [product('p1', 'مبيد حشري')],
  representatives: [{ id: 'r1', name: 'مندوب 1', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  stockReceipts: [{
    id: 's1', representativeId: 'r1', representativeName: 'مندوب 1',
    items: [{ productId: 'p1', productName: 'مبيد حشري', quantity: 5, unitCost: 10 }],
    totalValue: 50, paidAmount: 0, date: '2026-01-01', notes: '', createdAt: now
  }]
});
const dom = setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const alerts: string[] = [];
(dom.window as any).alert = (m: string) => { alerts.push(String(m)); };
(dom.window as any).confirm = () => true;

const { default: OpeningStock } = await import('../../src/pages/OpeningStock');
const app = await renderApp(OpeningStock);
const text = () => (globalThis as any).document.body.textContent as string;

// ── 1) العنوان وكشف السياق ──
assert.ok(text().includes('بضاعة أول المدة'), 'عنوان الشاشة ظاهر');
assert.ok(text().includes('المحل شغّال قبل كده'), 'كشف السياق بيعرف إن فيه نشاط مسجّل: ' + text().slice(0, 200));
assert.ok(text().includes('حركة مخزون'), 'وبيقول السبب بالأرقام');

// ── 2) مستند جديد يظهر في القائمة ──
await app.act(async () => { app.ctx().createOpeningDoc({ date: '2026-02-01' }); });
assert.ok(text().includes('مسودة'), 'المستند الجديد ظاهر بحالة «مسودة»');
assert.ok(/OPN-20260201-\d{4}/.test(text()), 'ورقمه بالشكل المطلوب');

// ── 3) اعتماد مستند فاضي بيطلع رسالة، مش صمت ──
const buttons = Array.from((globalThis as any).document.querySelectorAll('button')) as any[];
const openBtn = buttons.find(b => (b.textContent || '').trim() === 'فتح');
assert.ok(openBtn, 'زر فتح المستند موجود في القائمة');
await app.act(async () => { openBtn.click(); });
const afterOpen = Array.from((globalThis as any).document.querySelectorAll('button')) as any[];
assert.ok(afterOpen.some(b => (b.textContent || '').includes('اعتماد المستند')), 'وزر الاعتماد ظاهر جوه المستند المفتوح');
await app.act(async () => {
  const btn = (Array.from((globalThis as any).document.querySelectorAll('button')) as any[])
    .find(b => (b.textContent || '').includes('اعتماد المستند'));
  btn.click();
});
assert.ok(alerts.some(a => a.includes('أضف صنفاً واحداً على الأقل قبل اعتماد بضاعة أول المدة')),
  'رسالة المستند الفاضي ظهرت للمستخدم: ' + JSON.stringify(alerts));

// ── 4) مستند معتمد بيسطوره وقيمته والمجهول مكتوب عليه ──
let docId = '';
await app.act(async () => { docId = app.ctx().createOpeningDoc({ date: '2026-03-01' }).id; });
await app.act(async () => {
  app.ctx().updateOpeningDoc(docId, {
    lines: [
      { id: 'a', productId: 'p1', productName: 'مبيد حشري', unit: 'عبوة', quantity: 10, unitCost: 12, costKnown: true,
        supplierCompany: 'شركة أ', representativeId: 'r1', representativeName: 'مندوب 1', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي' },
      { id: 'b', productId: 'p1', productName: 'مبيد حشري', unit: 'عبوة', quantity: 4, unitCost: null, costKnown: false,
        supplierCompany: '', representativeId: '', representativeName: '', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي' }
    ]
  });
});
await app.act(async () => { app.ctx().approveOpeningDoc(docId); });
await app.act(async () => { app.ctx().refresh?.(); });
const after = text();
assert.ok(after.includes('معتمد'), 'المستند ظاهر بحالة «معتمد»');
assert.ok(after.includes('تكلفة غير معروفة'), 'والسطر المجهول مكتوب عليه نصاً في الشاشة');

// ── 5) الحالة «ملغي» بتتشاف ──
let draftId = '';
await app.act(async () => { draftId = app.ctx().createOpeningDoc({ date: '2026-04-01' }).id; });
await app.act(async () => { app.ctx().cancelOpeningDoc(draftId); });
assert.ok(text().includes('ملغي'), 'المستند الملغي ظاهر بحالته في القائمة');

await app.unmount();
console.log('PASS E128: الشاشة بتعرض كشف السياق، والقائمة بحالاتها (مسودة/معتمد/ملغي)، ورسالة المستند الفاضي، والمجهول مكتوب عليه');
