/** E243 (R26): تقييم المخزون حتمي — طبقتين بنفس التاريخ ⇒ نفس القيمة كل تشغيل (مش id عشوائي). */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { consumeLayers, sortLayersFifo } from '../../src/lib/layerCost';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// نفس شكل سيناريو المشرف: طبقة استلام ١٠@٦٠ وطبقة أول المدة ٤@٥٠ في **نفس اليوم**،
// والمعرّفات عشوائية كل تشغيل — الترتيب لازم يمشي على ترتيب الإدخال مش على id.
function runOnce(): { cost: number; fingerprint: string } {
  const rnd = () => 'lay-' + Math.random().toString(36).slice(2, 10);
  const layers: any[] = [
    { id: rnd(), productId: 'p1', date: '2026-12-01', unitCost: 60, quantity: 10, receiptId: 's1' },
    { id: rnd(), productId: 'p1', date: '2026-12-01', unitCost: 50, quantity: 4, receiptId: 'doc1' },
    { id: rnd(), productId: 'p1', date: '2026-12-05', unitCost: 55, quantity: 2, receiptId: 's2' }
  ];
  const copy = layers.map(l => ({ ...l }));
  const { cost } = consumeLayers(copy, 'p1', 6);
  const fingerprint = copy.filter(l => l.quantity > 0).map(l => `${l.quantity}@${l.unitCost}`).sort().join('+');
  return { cost, fingerprint };
}

const runs = Array.from({ length: 5 }, () => runOnce());
const costs = new Set(runs.map(r => r.cost));
assert.strictEqual(costs.size, 1, '٥ تشغيلات ⇒ نفس التكلفة بالقرش — طلعت: ' + [...costs].join(' / '));
const fps = new Set(runs.map(r => r.fingerprint));
assert.strictEqual(fps.size, 1, 'ونفس تركيبة الطبقات الباقية — طلعت: ' + [...fps].join(' / '));
// الترتيب على الإدخال: ٦ من الطبقة الأولى (١٠@٦٠) ⇒ ٣٦٠، والباقي ٤@٦٠ + ٤@٥٠ + ٢@٥٥
assert.strictEqual(runs[0].cost, 360, `٦×٦٠ = ٣٦٠ — طلع ${runs[0].cost}`);
assert.strictEqual(runs[0].fingerprint, '2@55+4@50+4@60', `الباقي ٤@٦٠ + ٤@٥٠ + ٢@٥٥ — طلع ${runs[0].fingerprint}`);

// الترتيب بيحترم التاريخ الأول: طبقة أقدم بتتاخد الأول حتى لو إدخالها متأخر
const dated: any[] = [
  { id: 'z', productId: 'p1', date: '2026-12-05', unitCost: 55, quantity: 2 },
  { id: 'a', productId: 'p1', date: '2026-12-01', unitCost: 60, quantity: 10 }
];
assert.deepStrictEqual(sortLayersFifo(dated).map((l: any) => l.id), ['a', 'z'], 'الأقدم تاريخًا الأول');

// الكود: المتجر بيستخدم نفس الدالة، ومفيش ترتيب بـid عشوائي فاضل
const app = read('src/store/AppContext.tsx');
assert.strictEqual((app.match(/sortLayersFifo\(/g) || []).length, 2, 'المتجر بيستخدم الترتيب الحتمي في المكانين');
assert.ok(!/localeCompare\(b\.id\)/.test(app), 'ومفيش ترتيب بـid عشوائي فاضل في المتجر');
assert.ok(!/localeCompare\(b\.id\)/.test(read('src/lib/layerCost.ts')), 'ولا في حساب الطبقات');
console.log(`PASS E243: ٥ تشغيلات ⇒ نفس التكلفة (${runs[0].cost}) ونفس الباقي (${runs[0].fingerprint})، والترتيب على الإدخال مش id عشوائي`);
