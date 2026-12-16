/** E242 (R24): جملة المساعد للرصيد السالب = اتجاه الشاشة · مفيش ملف تنفيذي مزيف في الشجرة. */
import assert from 'node:assert';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { repBalance } from '../../src/lib/repBalance';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// ── ١) رصيد سالب من دفعة زيادة: الرقم والجملة في نفس الاتجاه ──
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }], paidAmount: 300 } as any);
});
await app.act(async () => {
  store.addPayment({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-02', amount: 50, notes: 'دفعة زيادة' } as any);
});
const d = savedData();
const bal = repBalance(d, 'r1');
assert.strictEqual(bal.balance, -50, `الرصيد ٣٠٠ − ٣٠٠ − ٥٠ = −٥٠ — طلع ${bal.balance}`);

// الكود: الحالة السالبة ليها جملة «مدين للمحل» مش جملة الحياد
const ai = read('src/lib/aiEngine.ts');
// R38b (تصحيح المالك ٨:٤٧ م): المندوب دائن للمحل — السالب = المستحق للمحل على المندوب
assert.ok(/balance < 0 \? `المستحق للمحل على المندوب \$\{repFound\.name\}/.test(ai), 'الحالة السالبة بتقول «المستحق للمندوب على المحل»');
assert.ok(/دفع أكتر مما استلم/.test(ai), 'وبتوضّح السبب زي الشاشة');
const stmt = read('src/pages/RepresentativeStatement.tsx');
assert.ok(/المستحق للمحل على المندوب \(دفع أكتر مما استلم\)/.test(stmt), 'ونفس صياغة الشاشة موجودة عندها كمرجع');
// ومفيش حالة بتخلط: الحياد بس عند الصفر
assert.ok(!/balance >= 0 \?/.test(ai), 'مفيش شرط بيخلط السالب مع الصفر');

// ── ٢) مفيش ملف تنفيذي مزيف في الشجرة ──
const fake = new URL('../../build/whisper-bin/whisper-cli.exe', import.meta.url);
assert.ok(!existsSync(fake), 'whisper-cli.exe المزيف اتشال من الشجرة');
const dir = new URL('../../build/whisper-bin/', import.meta.url);
assert.ok(existsSync(new URL('README-whisper.md', dir)), 'ومكانه إيداع موثَّق بدل الملف المزيف');
// ومفيش أي ملف صغير بيوهم إنه محرك (أي .exe تحت ١٠ كيلوبايت)
for (const name of ['whisper-cli.exe', 'whisper.exe']) {
  const u = new URL('../../build/whisper-bin/' + name, import.meta.url);
  if (existsSync(u)) assert.ok(statSync(u).size > 10240, `${name} لو موجود لازم يكون حجمه محرك حقيقي مش سكربت`);
}
console.log('PASS E242: رصيد سالب −٥٠ وجملة «المندوب مدين للمحل» في نفس الاتجاه، ومفيش whisper-cli.exe مزيف');
