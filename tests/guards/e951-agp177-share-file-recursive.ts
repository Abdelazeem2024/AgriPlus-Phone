/**
 * E951 (AGP-177 / P-004 / U-005): مشاركة ملف التصدير على الهاتف — الوجه الباقي.
 *
 * المقاس على r59d: `saveFile.ts` بيكتب `shared/${filename}` بلا `recursive: true`،
 * وعلى تثبيت جديد مجلد `shared/` مش موجود في الكاش ⇒ أول مشاركة من التقارير
 * (Excel/JSON) تفشل بـENOENT قبل المشاركة أصلًا. وكل كتابة تانية لمجلد فرعي في
 * الكود بتمرّر `recursive` — دي كانت الوحيدة الناقصة.
 *
 * نوع الحارس: فحص مصدر (زي الحارس المسلَّم e413 لنفس البند) — المشاركة الحقيقية
 * محتاجة جهاز، وده اللي البند نفسه بيسمّيه «يحتاج تأكيد جهاز».
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, forceNativeForTest } from './lib/harness';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const saveFile = read('../../src/lib/saveFile.ts');
const shareIoSrc = read('../../src/lib/shareIo.ts');

// ── ١) الكتابة في مجلد فرعي لازم تمرّر recursive ──
// E974: الكتابة بقت مركزية في shareIo.writeAndShareExportFile — المحاولة
// الأولى Documents/AgriPlus/ (لما preferDocuments) والسقوط التلقائي لكاش
// shared/ عند رفض التخزين، والاتنين مجلدات فرعية معلَنة في FileProvider.
assert.ok(/writeAndShareExportFile\(/.test(saveFile), 'saveFile بيفوّض للمسار المركزي في shareIo');
assert.ok(/EXPORT_DOCUMENTS_DIR = 'AgriPlus'/.test(shareIoSrc)
  && /EXPORT_CACHE_DIR = 'shared'/.test(shareIoSrc),
  'المجلدان المعلَنان: AgriPlus/ في المستندات وshared/ في الكاش (سقوط بديل)');
const centralWrite = shareIoSrc.match(/shareIo\.writeFile\(\{[\s\S]*?\}\)/);
assert.ok(centralWrite, 'فيه نداء writeFile مركزي في shareIo');
assert.ok(/path: attempt\.path/.test(centralWrite![0]) && /recursive:\s*true/.test(centralWrite![0]),
  'الكتابة المركزية بتمرّر recursive: true — وإلا أول مشاركة على تثبيت جديد تفشل بـENOENT');
assert.ok(/preferDocuments/.test(shareIoSrc) && /Directory\.Documents/.test(shareIoSrc)
  && /Directory\.Cache/.test(shareIoSrc),
  'السقوط من Documents إلى كاش shared/ موجود في نفس المسار');

// ── ٢) نفس القاعدة في كل كتابة لمجلد فرعي في الكود (اتساق) ──
for (const file of ['../../src/db/mobileExport.ts', '../../src/lib/updateSafety.ts', '../../src/db/mobileDeviceId.ts', '../../src/lib/shareIo.ts']) {
  let src = '';
  try { src = read(file); } catch { continue; }
  const calls = src.match(/writeFile\(\{[\s\S]*?\}\)/g) || [];
  for (const call of calls) {
    if (!/path:\s*[`'"][^`'"]*\//.test(call)) continue; // كتابة في الجذر — مش محتاجة
    assert.ok(/recursive:\s*true/.test(call), `${file}: كتابة في مجلد فرعي بلا recursive — ${call.slice(0, 80)}`);
  }
}

// ── تحكّم: مسار الكمبيوتر مااتغيّرش (تنزيل عادي بلا Capacitor) ──
assert.ok(/a\.download = safeFilename/.test(saveFile), 'مسار الكمبيوتر تنزيل عادي بالاسم المعقّم مركزيًا (E974)');
assert.ok(/isCapacitorNative\(\)/.test(saveFile), 'والفرع بيتحدد بالـCapacitor مش بجهاز المتصفح');

// ── ٤) سلوكي: النداء الحقيقي من saveFileOnDevice بيوصل لـshareIo بـrecursive ──
// (AGP-266) المشكلة كانت في **مكان النداء**، فالحارس بيمسك الحد الفاصل (shareIo)
// ويشوف اللي بيتبعت فعلاً من دالة الحفظ نفسها — مش نص الكود بس.
{
  setupDom({});
  const G = globalThis as any;
  await forceNativeForTest(true);
  const seen: any[] = [];
  const shared: string[] = [];
  const io: any = await import('../../src/lib/shareIo');
  const realWrite = io.shareIo.writeFile;
  const realShare = io.shareIo.share;
  // نفس عقد الجهاز: كتابة في مجلد فرعي بلا recursive ⇒ ENOENT
  io.shareIo.writeFile = async (o: any) => {
    seen.push(o);
    if (!o.recursive && String(o.path).includes('/')) {
      const e: any = new Error('ENOENT: no such file or directory'); e.code = 'ENOENT'; throw e;
    }
    return { uri: 'file:///cache/' + o.path };
  };
  io.shareIo.share = async (o: any) => { shared.push(o.url); return {}; };
  try {
    const saveFileMod: any = await import('../../src/lib/saveFile');
    const res = await saveFileMod.saveFileOnDevice('تقرير.json', '{}');
    assert.strictEqual(res?.success, true, 'أول مشاركة على تثبيت جديد بتنجح (المجلد بيتعمل) — الرد: ' + JSON.stringify(res));
    assert.strictEqual(seen.length, 1, `النداء الحقيقي وصل لـshareIo مرة واحدة — وصل ${seen.length}`);
    assert.strictEqual(seen[0].path, 'shared/تقرير.json', 'وبيكتب في shared/ باسم الملف — ' + seen[0].path);
    assert.strictEqual(seen[0].recursive, true,
      'وبيمرّر recursive: true من مكان النداء (ده بالظبط اللي كان ناقص ⇒ ENOENT)');
    assert.strictEqual(shared.length, 1, 'وبعد الكتابة بيشارك الملف المكتوب — ' + JSON.stringify(shared));
  } finally {
    io.shareIo.writeFile = realWrite;
    io.shareIo.share = realShare;
  }
}

console.log('PASS E951: كتابة ملف المشاركة بتعمل المجلد لو مش موجود (recursive) زي كل كتابة فرعية تانية');
