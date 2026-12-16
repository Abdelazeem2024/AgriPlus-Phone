/**
 * E913 (AGP-189): التجربة ما تتصفّرش بمسح بيانات التطبيق.
 *
 * العيب المقاس على r56/r57: التجربة بتتحسب من `data.trialStart` + علامة ساعة في
 * تخزين التطبيق ⇒ مسح كل التخزين بيرجّع التجربة ٣٠ يوم (مقاس: ٢٠ يوم مستهلكة
 * ⇒ بعد المسح ٣٠ تاني). الترخيص الكامل ما بيتأثرش (ملف الهوية في Documents).
 *
 * الحل: أنكور في `Directory.Documents` (`agri-plus-trial-anchor.json`) —
 * `firstSeenAt` بينزل بس، `lastSeenAt` بيطلع بس.
 *
 * ⚠️ التصنيف الصادق: الأنكور والحراس في الشجرة، و**الوصلة النهائية سطرين في
 * `src/db/storage.ts` (`getTrialDaysLeft` + `hydrateTrialAnchor`)** عند باني
 * التخزين. لحد ما الوصلة تدخل، البند «مقفول في الشجرة — الوصلة ناقصة»، مش
 * «مقفول على البناء». الحارس بيطبع حالة الوصلة في آخر سطر.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import { setupDom } from './lib/harness';

setupDom({});
const anchorMod: any = await import('../../src/lib/trialAnchor');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-15T10:00:00Z');

const files = new Map<string, string>();
anchorMod.trialAnchorIo.readFile = async () => files.get('agri-plus-trial-anchor.json') ?? null;
anchorMod.trialAnchorIo.writeFile = async (data: string) => { files.set('agri-plus-trial-anchor.json', data); };

// ── ١) البقاء بعد «مسح بيانات التطبيق» ────────────────────────────────
// جهاز بدأ التجربة قبل ٢٠ يوم، والملف في المستندات فيه البداية دي
const oldStart = NOW - 20 * DAY;
files.set('agri-plus-trial-anchor.json', JSON.stringify({ firstSeenAt: oldStart, lastSeenAt: NOW - DAY }));
(globalThis as any).localStorage.clear(); // «مسح بيانات التطبيق»

// بعد المسح: بيانات التطبيق فيها trialStart جديد = النهارده
const freshStart = NOW;
const effective = await anchorMod.effectiveTrialStartMs(freshStart, NOW);
assert.strictEqual(effective, oldStart,
  'بداية التجربة الفعلية لازم تفضل الأقدم (٢٠ يوم) مش النهارده — طلعت: ' + new Date(effective).toISOString());
const daysLeft = Math.floor((NOW - effective) / DAY);
assert.strictEqual(daysLeft, 20, 'يعني ٢٠ يوم مستهلكة مش صفر (كان بيرجع ٣٠ يوم متاحة)');

// ── ٢) أول تشغيل حقيقي: بيتكتب أنكور في المستندات ──────────────────────
files.clear();
(globalThis as any).localStorage.clear();
const first = await anchorMod.ensureTrialAnchor(NOW, NOW);
assert.strictEqual(first.firstSeenAt, NOW, 'أول تشغيل: البداية = النهارده');
assert.ok(files.has('agri-plus-trial-anchor.json'), 'والأنكور بيتكتب في ملف المستندات');
const written = JSON.parse(files.get('agri-plus-trial-anchor.json')!);
assert.strictEqual(written.firstSeenAt, NOW, 'ومحتواه فيه البداية');

// ── ٣) الرجوع لورا: ما بينزلش ولا بيطلع غلط ────────────────────────────
const earlier = await anchorMod.ensureTrialAnchor(NOW - 5 * DAY, NOW + DAY);
assert.strictEqual(earlier.firstSeenAt, NOW - 5 * DAY, 'البداية بتنزل للأقدم (min)');
assert.strictEqual(earlier.lastSeenAt, NOW + DAY, 'وآخر مشاهدة بتطلع (max)');
const later = await anchorMod.ensureTrialAnchor(NOW + 3 * DAY, NOW + 2 * DAY);
assert.strictEqual(later.firstSeenAt, NOW - 5 * DAY,
  'محاولة تقديم البداية (تطويل التجربة) ما بترفعش firstSeenAt — فضلت الأقدم');

// ── ٤) النسخة المتزامنة (اللي `getTrialDaysLeft` هيستخدمها) ───────────
const sync = anchorMod.trialAnchorStartMs();
assert.strictEqual(sync, NOW - 5 * DAY, 'القراءة المتزامنة من الكاش بترجّع نفس البداية');

// ── ٥) الكاش بيتعمر من الملف بعد مسح التخزين ───────────────────────────
(globalThis as any).localStorage.clear();
assert.strictEqual(anchorMod.trialAnchorStartMs(), null, 'قبل الهيدريشن: الكاش فاضي');
await anchorMod.hydrateTrialAnchor(NOW, NOW);
assert.strictEqual(anchorMod.trialAnchorStartMs(), NOW - 5 * DAY,
  'وبعد الهيدريشن: البداية القديمة رجعت من ملف المستندات');

// ── ٦) حالة الوصلة في storage.ts ───────────────────────────────────────
const storageSrc = fs.readFileSync(new URL('../../src/db/storage.ts', import.meta.url), 'utf8');
const wired = /trialAnchorStartMs/.test(storageSrc) && /hydrateTrialAnchor/.test(storageSrc);
console.log(`PASS E913: أنكور التجربة في Documents — البقاء بعد مسح البيانات مقاس (٢٠ يوم مش ٣٠)، والبداية ما بتترفعش`);
console.log(wired
  ? 'الوصلة: موجودة في src/db/storage.ts (getTrialDaysLeft + hydrateTrialAnchor) — البند مقفول على البناء.'
  : 'الوصلة: **ناقصة** — سطرين في src/db/storage.ts عند باني التخزين (trialAnchorStartMs في getTrialDaysLeft + hydrateTrialAnchor عند التحميل). البند «مقفول في الشجرة» مش «مقفول على البناء».');
