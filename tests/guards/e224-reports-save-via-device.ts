/** E224: تصدير JSON وExcel بيمرّ على مسار الحفظ الموحّد (Filesystem+Share على الهاتف). */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const reports = readFileSync(new URL('../../src/pages/Reports.tsx', import.meta.url), 'utf8');
const helper = readFileSync(new URL('../../src/lib/saveFile.ts', import.meta.url), 'utf8');
const shareIo = readFileSync(new URL('../../src/lib/shareIo.ts', import.meta.url), 'utf8');
assert.ok(/from '\.\.\/lib\/saveFile'/.test(reports), 'التقارير بتستخدم مساعد الحفظ الموحّد');
assert.ok(/saveFileOnDevice\(/.test(reports), 'وبتنادي عليه');
assert.ok(!/XLSX\.writeFile/.test(reports), 'ممنوع XLSX.writeFile (تنزيل متصفح)');
assert.ok(!/a\.download\s*=/.test(reports), 'ممنوع تنزيل بالـanchor في التقارير');
// E974: الكتابة والمشاركة بقوا مركزيين في shareIo.writeAndShareExportFile
// (تعقيم الاسم + سقوط Documents→shared/) وsaveFile بيفوّض له.
assert.ok(/writeAndShareExportFile\(/.test(helper), 'المساعد بيفوّض للمسار المركزي في shareIo');
assert.ok(/shareIo\.writeFile\(/.test(shareIo) && /shareIo\.share\(/.test(shareIo), 'والمسار المركزي بيكتب ملف حقيقي ويشاركه على الهاتف');
assert.ok(/recursive: true/.test(shareIo) && /EXPORT_CACHE_DIR/.test(shareIo), 'والكتابة في مجلد فرعي معلَن بـrecursive');
assert.ok(/isCapacitorNative\(\)/.test(helper), 'وبيفرّق بين الهاتف والكمبيوتر');
console.log('PASS E224: تصدير JSON وExcel بيمرّوا على saveFileOnDevice (Filesystem+Share على الهاتف)');
