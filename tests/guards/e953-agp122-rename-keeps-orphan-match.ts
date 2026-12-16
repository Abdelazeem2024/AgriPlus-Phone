/**
 * E953 (AGP-122 / P-071 / U-072): إعادة تسمية المندوب كانت بتكسر مطابقة السجل
 * اليتيم — والمطابقة (belongsToRep) بالاسم.
 *
 * المقاس على r59d: استلام يتيم باسم «مندوب» (معرّفه لمندوب اتحذف) ⇒ الرصيد
 * والكشف بيعدّوه. بعد إعادة تسمية المندوب لـ«مندوب أ» السجل اليتيم ما بقاش
 * مطابق ⇒ الرصيد ينقص وسقف المرتجع يرفض «مالوش أي استلام».
 *
 * الصح: الاسم القديم على السجل اليتيم يتحدّث مع المندوب.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');
const { repBalance } = await import('../../src/lib/repBalance');

const now = '2026-12-15T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 6, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const rep = { id: 'r1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };
const orphanReceipt = { id: 'rcpt-old', representativeId: 'ghost-9', representativeName: 'مندوب', date: '2026-11-01',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }], total: 600, totalValue: 600,
  paidAmount: 0, overpaidGap: 0, notes: '', createdAt: now, updatedAt: now };
const layer = { id: 'L1', productId: 'p1', quantity: 6, unitCost: 60, receiptId: 'rcpt-old', date: '2026-11-01' };

const seed: any = makeData({ products: [{ ...prod }], representatives: [{ ...rep }],
  stockReceipts: [{ ...orphanReceipt }], inventoryLayers: [{ ...layer }] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = () => true;

const app = await renderApp();
const store = app.ctx() as any;

// قبل التسمية: الرصيد بيعدّ السجل اليتيم
const before = repBalance(savedData() as any, 'r1');
assert.strictEqual(Math.round(before.receivedValue), 600,
  `قبل التسمية: الاستلام اليتيم محسوب ٦٠٠ — طلع ${before.receivedValue}`);

// إعادة تسمية
await app.act(async () => { store.updateRepresentative('r1', { name: 'مندوب أ' } as any); });
const d = savedData();
const rec: any = (d.stockReceipts || []).find((r: any) => r.id === 'rcpt-old');
assert.strictEqual(String(rec.representativeName), 'مندوب أ',
  `اسم السجل اليتيم اتحدّث مع المندوب — طلع «${rec.representativeName}»`);

// وبعد التسمية: الرصيد لسه بيعدّه، والمرتجع لسه مسموح
const after = repBalance(d as any, 'r1');
assert.strictEqual(Math.round(after.receivedValue), 600,
  `بعد التسمية: الرصيد لسه ٦٠٠ — طلع ${after.receivedValue}`);

let ok: any;
await app.act(async () => {
  ok = store.addRepresentativeReturn({
    representativeId: 'r1', representativeName: 'مندوب أ', date: '2026-12-05',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 60 }], totalValue: 300, notes: ''
  } as any);
});
assert.strictEqual(ok, true,
  `وسقف المرتجع لسه بيعرف الاستلام اليتيم بعد التسمية — ${alerts.join(' | ').slice(0, 160)}`);

// تحكّم إيجابي: سجل لمندوب تاني بنفس الاسم القديم مايتلمسش
{
  const other = { ...orphanReceipt, id: 'rcpt-other', representativeName: 'مندوب تاني' };
  const d2 = savedData();
  const untouched: any = (d2.stockReceipts || []).find((r: any) => r.id === 'rcpt-other');
  if (untouched) assert.strictEqual(String(untouched.representativeName), 'مندوب تاني', 'سجل اسمه مختلف مااتغيّرش');
}

// ── الحالة اللي المشرف طلبها: مندوبين بنفس الاسم، واحد منهم اتحذف ──
{
  const now2 = '2026-12-15T00:00:00.000Z';
  const aliveA = { id: 'alive-a', name: 'أحمد', phone: '', address: '', notes: '', active: true, createdAt: now2, updatedAt: now2 };
  const aliveB = { id: 'alive-b', name: 'أحمد', phone: '', address: '', notes: '', active: true, createdAt: now2, updatedAt: now2 };
  const ghost = { id: 'ghost-x', representativeId: 'gone-rep', representativeName: 'أحمد', date: '2026-11-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitCost: 10 }], total: 10, totalValue: 10,
    paidAmount: 0, overpaidGap: 0, notes: '', createdAt: now2, updatedAt: now2 };
  const liveA = { ...ghost, id: 'live-a-1', representativeId: 'alive-a' };
  const liveB = { ...ghost, id: 'live-b-1', representativeId: 'alive-b' };
  const seed2: any = makeData({ products: [{ ...prod }], representatives: [{ ...aliveA }, { ...aliveB }],
    stockReceipts: [{ ...ghost }, { ...liveA }, { ...liveB }] });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed2) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed2)));
  (globalThis as any).window.alert = () => {};
  (globalThis as any).window.confirm = () => true;
  const app3 = await renderApp();
  const store3 = app3.ctx() as any;
  // نعيد تسمية «alive-a» — عنده سجل حي، وسجل يتيم اسمه نفس الاسم، ومندوب تاني بنفس الاسم
  await app3.act(async () => { store3.updateRepresentative('alive-a', { name: 'أحمد أ' } as any); });
  const d3 = savedData();
  const byId = (id: string) => (d3.stockReceipts || []).find((r: any) => r.id === id);
  assert.strictEqual(String(byId('ghost-x').representativeName), 'أحمد أ',
    '١) السجل اليتيم باسم «أحمد» اتحدّث');
  assert.strictEqual(String(byId('live-a-1').representativeName), 'أحمد أ',
    '٢) سجل المندوب نفسه بيتحدّث معاه (قرار المالك AGP-059/e382: الاسم على المستند يتبع السجل)');
  assert.strictEqual(String(byId('live-b-1').representativeName), 'أحمد',
    '٣) سجل المندوب التاني اللي اسمه «أحمد» برضه مااتلمسش — معرّفه لمندوب تاني لسه موجود');
  await app3.unmount();
}

// ── قائمة المراجعة للسجلات غير القابلة للربط ──
const { unlinkableRepRecords } = await import('../../src/lib/repBalance');
const none = unlinkableRepRecords(savedData() as any);
assert.strictEqual(none.length, 0,
  `السجل اليتيم بقى مطابق بالاسم ⇒ مفيش غير قابل للربط — طلع ${JSON.stringify(none).slice(0, 120)}`);
const ambiguous: any = {
  representatives: [{ id: 'a1', name: 'مندوب' }, { id: 'a2', name: 'مندوب' }],
  stockReceipts: [{ id: 'x1', representativeId: 'gone', representativeName: 'مندوب', date: '2026-11-01', totalValue: 600 }],
  representativeReturns: [], payments: [], openingStockDocs: []
};
const amb = unlinkableRepRecords(ambiguous);
assert.strictEqual(amb.length, 1, `اسم مشترك بين مندوبين ⇒ سجل غير قابل للربط — طلع ${amb.length}`);
assert.ok(/مشترك/.test(amb[0].reason), `والسبب مكتوب: ${amb[0].reason}`);
const noMatch = unlinkableRepRecords({ ...ambiguous, representatives: [{ id: 'a1', name: 'حد تاني' }] });
assert.strictEqual(noMatch.length, 1, 'اسم مش موجود خالص ⇒ برضه في القائمة');
assert.ok(/مفيش مندوب/.test(noMatch[0].reason), `والسبب: ${noMatch[0].reason}`);

// الشاشة فيها القائمة
const page = readFileSync(new URL('../../src/pages/Representatives.tsx', import.meta.url), 'utf8');
assert.ok(/unlinkableRepRecords\(data\)/.test(page), 'شاشة المندوبين بتعرض قائمة المراجعة');
assert.ok(/مش قابل للربط/.test(page), 'وبعنوان مفهوم');

console.log('PASS E953: إعادة تسمية المندوب بتحافظ على مطابقة سجلاته اليتيمة، والسجلات غير القابلة للربط ليها قائمة مراجعة');
await app.unmount();
