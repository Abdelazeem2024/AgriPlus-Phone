/**
 * E50 + E51: ما يقوله الوثيقة لازم يطابق ما في الكود — الإصدار، وخوارزمية
 * التوقيع، والمنصات المدعومة. الأرقام المتضاربة والادعاءات غير المنفَّذة
 * بتخلّي العميل يبني قراراً على وصف مش موجود.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');

// 1) الإصدار: نفس الرقم في الحزمة والوثيقة واسم ملف التثبيت
const declared = (readme.match(/الإصدار:\s*\*\*([0-9.]+)\*\*/) || [])[1];
assert.strictEqual(declared, pkg.version, 'إصدار الوثيقة = إصدار الحزمة (' + pkg.version + ')');
assert.ok(!/1\.6\.[0-9]/.test(readme), 'مافيش رقم إصدار قديم في الوثيقة');
assert.ok(readme.includes(pkg.version), 'الرقم الظاهر في اسم ملف التثبيت مطابق');

// 2) خوارزمية التوقيع: الكود بيستخدم Ed25519، فالوثيقة ما تقولش HMAC
const licenseSrc = fs.readFileSync(path.join(root, 'electron/license.cjs'), 'utf8');
assert.ok(/Ed25519/.test(licenseSrc) || /ed25519/.test(licenseSrc), 'الكود بيستخدم Ed25519');
assert.ok(!/HMAC/i.test(readme), 'الوثيقة ما بتقولش HMAC');
assert.ok(/Ed25519/.test(readme), 'والوثيقة بتقول Ed25519');

// 3) المنصات: فيه نسخة أندرويد في المشروع، فالوثيقة ما تحصرهاش في سطح المكتب
assert.ok(fs.existsSync(path.join(root, 'capacitor.config.ts')) || fs.existsSync(path.join(root, 'capacitor.config.json')), 'فيه إعداد Capacitor');
assert.ok(!/لسطح المكتب فقط|سطح المكتب — مخصص/.test(readme), 'الوثيقة ما بتحصر البرنامج في سطح المكتب');
assert.ok(/أندرويد|Android/.test(readme), 'والوثيقة بتذكر نسخة أندرويد');

// 4) إصدار التطبيق المعروض من الحزمة نفسها (مش رقم مكتوب بيد)
const errorLog = fs.readFileSync(path.join(root, 'src/lib/errorLog.ts'), 'utf8');
assert.ok(/version as appVersion/.test(errorLog), 'ملف التشخيص بياخد الإصدار من package.json');
console.log('PASS E50/E51: الوثيقة تطابق الكود في الإصدار والتوقيع والمنصات');
