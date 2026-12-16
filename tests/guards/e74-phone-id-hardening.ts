/**
 * E74: معرّف جهاز الهاتف — القيمة المكتوبة بيد في ملفات التطبيق مابتبقاش هوية،
 * والمعرّف المقبول لازم يكون شكله صالح ومسجَّل قبل كده أو مشتقاً من الجهاز.
 * (الاعتراف: ملفات التطبيق نفسها قابلة للتعديل — الحد ده هو اللي المنصة بتسمح بيه)
 */
import assert from 'node:assert';
import { setupDom } from './lib/harness';

const files: Record<string, string> = {};
let deviceRaw = 'device-one';
setupDom({});
const { getMobileDeviceId, mobileDeviceIo } = await import('../../src/lib/mobileDeviceId');
mobileDeviceIo.readFile = async (o: any) => {
  if (!(o.path in files)) throw new Error('not found');
  return { data: files[o.path] };
};
mobileDeviceIo.writeFile = async (o: any) => { files[o.path] = String(o.data); return { uri: 'x' }; };
mobileDeviceIo.getId = async () => ({ identifier: deviceRaw });

// 1) أول تشغيل: معرّف مشتق ومكتوب + سجل
const first = await getMobileDeviceId();
assert.strictEqual(first, first.toUpperCase());
assert.ok(/^[0-9A-F]{32}$/.test(first), 'المعرّف 32 hex: ' + first);
assert.ok(files['agri-plus-device-id.txt'], 'مكتوب في المستندات');
assert.ok((files['agri-plus-device-history.json'] || '').includes(first), 'ومسجَّل في السجل');

// 2) قيمة مكتوبة بيد في ملف الهوية مابتبقاش هوية
files['agri-plus-device-id.txt'] = 'ANYTHING-I-WANT-123';
(globalThis as any).localStorage.clear();
const second = await getMobileDeviceId();
assert.strictEqual(second, first, 'الملف العابث اترفض، ورجع المعرّف المشتق الصح');

// 3) إعادة تثبيت: التخزين المحلي اتمسح و Device.getId اتغير — السجل بيثبت الجهاز
(globalThis as any).localStorage.clear();
files['agri-plus-device-id.txt'] = first; // النسخة الباقية في المستندات
deviceRaw = 'device-two-after-reinstall';
const third = await getMobileDeviceId();
assert.strictEqual(third, first, 'نفس المعرّف بعد إعادة التثبيت (من السجل)');
console.log('PASS E74: معرّف الهاتف لازم يكون مسجَّلاً، والقيمة المكتوبة بيد مابتُقبلش');
