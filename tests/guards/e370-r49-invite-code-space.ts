/**
 * E370 (r49 / D-20): كود الدعوة اللي بيتباع — التصادم معناه جهازين بنفس الكود.
 *
 * المقاس على r48 (٢٠٠٬٠٠٠ بصمة): **١٩ تصادم**، و**كل الأكواد بتنتهي بـ`AA`**.
 * السبب: `inviteHash` بيرجّع رقم أكبر من ٥٣ بت و`Number` بيفقد البتات الصغيرة،
 * فآخر خانتين ثابتين والفضاء الحقيقي ~٢^٣٢ مش ١٫١ تريليون.
 *
 * القاعدة الجديدة: ١٠ خانات عشوائية من `crypto` على أبجدية ٣٢ حرف · الكود
 * بيتولّد مرة ويتخزّن (ثابت بين التشغيلين) · الفضاء 32^10.
 */
import assert from 'node:assert';
// على البناء القديم مفيش getOrCreateInviteCode — الحارس لازم يقيس أرقام التصادم الأول
const rewards: any = await import('../../src/pages/Rewards');
const generateInviteCode: (seed?: string) => string = rewards.generateInviteCode;
const getOrCreateInviteCode: (seed: string, taken?: string[]) => string =
  rewards.getOrCreateInviteCode || ((seed: string) => generateInviteCode(seed));

const N = 200000;
const codes = new Set<string>();
const suffixes = new Map<string, number>();
const seen = new Set<string>();
let duplicates = 0;
let invalid = 0;
for (let i = 0; i < N; i++) {
  const code = generateInviteCode('seed-' + i);
  if (!/^AGP-[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(code)) invalid += 1;
  if (seen.has(code)) duplicates += 1;
  seen.add(code);
  codes.add(code);
  const tail = code.slice(-2);
  suffixes.set(tail, (suffixes.get(tail) || 0) + 1);
}

// الترتيب مقصود: التصادم هو العيب المقاس، فبيتقاس قبل صيغة الكود
assert.strictEqual(duplicates, 0, `صفر تصادم في ${N} كود — طلع ${duplicates} (r48: ١٩)`);
assert.strictEqual(codes.size, N, `كل الأكواد فريدة — ${codes.size} من ${N}`);
assert.strictEqual(invalid, 0, `كل الأكواد بالصيغة AGP-XXXXX-XXXXX — طلع ${invalid} غلط`);

// مفيش خانة ثابتة في الآخر: أكتر لاحقة لازم تكون نسبة طبيعية (~1/1024)
const top = Math.max(...suffixes.values());
assert.ok(top < N / 100,
  `مفيش لاحقة ثابتة — أكتر لاحقة اتكررت ${top} مرة من ${N} (r48: كل الأكواد بـAA)`);
assert.ok(suffixes.size > 300, `تنوّع اللواحق طبيعي — ${suffixes.size} لاحقة مختلفة`);

// الكود ثابت: بيتولّد مرة ويتخزّن، مش بيتغيّر بين تشغيلين
{
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() { return store.size; },
    clear: () => store.clear()
  };
  const first = getOrCreateInviteCode('machine-1');
  const second = getOrCreateInviteCode('machine-1');
  assert.strictEqual(first, second, `نفس الكود في كل تشغيل — ${first} مقابل ${second}`);
  assert.ok(/^AGP-[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(first), `وصيغة الكود صح — ${first}`);
  // جهاز تاني = تخزين تاني (مش نفس المفتاح)
  store.clear();
  const other = getOrCreateInviteCode('machine-2');
  assert.notStrictEqual(first, other, 'وجهاز تاني (تخزين نضيف) بياخد كود مختلف');
}

console.log(`PASS E370: ${N} كود ⇒ صفر تصادم · مفيش لاحقة ثابتة (أكتر لاحقة ${top}/${N}) · الكود ثابت ومتخزَّن · الصيغة AGP-XXXXX-XXXXX`);
