/**
 * E307 (R38b / A-22): كود الدعوة — فضاء واسع + فحص تصادم حقيقي.
 *
 * العيب المقاس (المراجع على r38): `AGP-(1000+hash%9000)-(حرفين)` فضاءه ٥٬١٨٤٬٠٠٠،
 * و٢٠٠ ألف بصمة مختلفة طلّعت **٦٦٬٨٠٩ كود فريد** بس (٦٦٪ تكرار)، وأول تصادم
 * `machine-262-74772` و`machine-405-207186` الاتنين `AGP-3080-SW`.
 */
import assert from 'node:assert';
import { generateInviteCode, generateUniqueInviteCode, getOrCreateInviteCode } from '../../src/pages/Rewards';

const seeds = Array.from({ length: 20000 }, (_, i) => `machine-${i + 1}-${(i + 1) * 7919 % 300000}`);
const codes = seeds.map(s => generateInviteCode(s));
const unique = new Set(codes);
assert.strictEqual(unique.size, codes.length,
  `كل الأكواد مختلفة — ${codes.length} بصمة طلّعت ${unique.size} كود فريد`);

// الصيغة: AGP-XXXX-XXXX بحروف بلا التباس
for (const c of codes.slice(0, 200)) {
  // r49: الصيغة بقت ٥+٥ من أبجدية ٣٢ (كانت ٤+٤ والبصمة المقتطعة بتتصادم)
  assert.ok(/^AGP-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/.test(c), `صيغة الكود — ${c}`);
}
// r49: الثبات بقى من **التخزين** مش من البصمة — الكود بيتولّد عشوائي مرة
// واحدة ويتخزّن، فكل تشغيل بيرجّع نفس الكود (والبصمة لوحدها ما بتحكمش)
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() { return store.size; },
  clear: () => store.clear()
};
const firstCode = getOrCreateInviteCode('machine-1');
assert.strictEqual(getOrCreateInviteCode('machine-1'), firstCode, 'نفس الجهاز ⇒ نفس الكود (من التخزين)');
assert.ok(/^AGP-[A-Z0-9]{4,5}-[A-Z0-9]{4,5}$/.test(firstCode), 'الكود المتخزّن بصيغة صالحة: ' + firstCode);
// كود قديم (٤+٤) متخزّن على جهاز = ما يتكسرش وما يتولّدش من جديد
store.set('agp-invite-code', 'AGP-GJST-FZUZ');
assert.strictEqual(getOrCreateInviteCode('machine-1'), 'AGP-GJST-FZUZ', 'الكود القديم على الجهاز بيفضل زي ما هو');
assert.notStrictEqual(generateInviteCode('machine-1'), generateInviteCode('machine-2'), 'بصمتين مختلفتين = كودين مختلفين');

// فحص التصادم: الكود الطبيعي مأخوذ ⇒ بيرجّع كود تاني مش موجود
const natural = generateInviteCode('machine-1');
const alt = generateUniqueInviteCode('machine-1', [natural, 'AGP-ZZZZ-ZZZZ']);
assert.notStrictEqual(alt, natural, 'لما الكود مأخوذ بيرجّع واحد تاني');
assert.ok(!['AGP-ZZZZ-ZZZZ'].includes(alt), 'ومش بيرجّع كود مأخوذ');
// r49: التوليد عشوائي مش مشتق من البصمة، فالمقاس هنا إن الكود صالح ومش مأخوذ
// (التفرد على ٢٠٠ ألف كود متقاس في e370)
const free = generateUniqueInviteCode('machine-1', []);
assert.ok(/^AGP-[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(free), 'من غير تصادم بيرجّع كود صالح: ' + free);

console.log(`PASS E307: كود الدعوة فريد على ${codes.length} بصمة (كان ٦٦٪ تكرار في الصيغة القديمة)، وبيفحص التصادم فعلًا`);
