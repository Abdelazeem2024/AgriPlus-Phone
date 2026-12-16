/**
 * E04: معرّف جهاز الهاتف يبقى بعد إعادة التثبيت، فلا يضيع الترخيص.
 */
import assert from 'node:assert';
import { setupDom } from './lib/harness';

const files: Record<string, string> = {};
let deviceRaw = 'device-one';
(globalThis as any).__stubDevice = async () => ({ identifier: deviceRaw });

const dom = setupDom({});
const { getMobileDeviceId, mobileDeviceIo } = await import('../../src/lib/mobileDeviceId');
mobileDeviceIo.readFile = async (o: any) => {
  if (!(o.path in files)) throw new Error('not found');
  return { data: files[o.path] };
};
mobileDeviceIo.writeFile = async (o: any) => { files[o.path] = String(o.data); return { uri: 'x' }; };
mobileDeviceIo.getId = async () => ({ identifier: deviceRaw });
const first = await getMobileDeviceId();
assert.ok(files['agri-plus-device-id.txt'], 'المعرّف لازم يتكتب في ملف المستندات');

// إعادة تثبيت: التخزين المحلي اتمسح، والجهاز بيرجع معرّفاً مختلفاً
dom.window.localStorage.clear();
deviceRaw = 'device-two-after-reinstall';
const second = await getMobileDeviceId();
assert.strictEqual(second, first, 'نفس المعرّف بعد إعادة التثبيت');
console.log('PASS E04: معرّف الجهاز يبقى بعد إعادة التثبيت');
