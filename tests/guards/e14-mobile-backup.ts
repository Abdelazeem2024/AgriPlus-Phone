/**
 * E14: النسخة الاحتياطية اليومية بتشتغل فعلاً عند بدء التطبيق على الهاتف —
 * مش مجرد وجود اسم الدالة في الملف.
 */
import assert from 'node:assert';
import { Capacitor } from '@capacitor/core';
import { mobileBackupFs } from '../../src/lib/mobileExport';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const writes: any[] = [];
let native = false;
(Capacitor as any).isNativePlatform = () => native;
const fsStore = new Map<string, string>();
mobileBackupFs.writeFile = async (o: any) => { writes.push(o); fsStore.set(o.path, String(o.data)); return { uri: 'file:///backup.json' }; };
mobileBackupFs.appendFile = async (o: any) => { fsStore.set(o.path, (fsStore.get(o.path) || '') + String(o.data)); };
mobileBackupFs.readFile = async (o: any) => ({ data: fsStore.get(o.path) ?? '' });
mobileBackupFs.rename = async (o: any) => { fsStore.set(o.to, fsStore.get(o.from) || ''); fsStore.delete(o.from); writes.push({ path: o.to, data: fsStore.get(o.to) }); };
mobileBackupFs.deleteFile = async (o: any) => { fsStore.delete(o.path); };
mobileBackupFs.readdir = async () => ({ files: [...fsStore.keys()].map(name => ({ name: name.split('/').pop() })) });

const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل النسخة', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }]
});
// Band B/U-06: اليومية مشفرة بكلمة سر البرنامج — البذرة بيها
const { hashPassword } = await import('../../src/lib/password');
seeded.settings.profitPassword = await hashPassword('سر-المحل-12345');
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

// نعلن إننا على الهاتف ثم نغيّر إعداداً حتى يعيد التأثير تقييمه
native = true;
await app.act(async () => { app.ctx().updateSettings({ mobileAutoBackupEnabled: true }); });
// Band B: التشفير PBKDF2 بياخد وقت — انتظار لحد الكتابة بحد أقصى
for (let i = 0; i < 100 && !writes.some(w => String(w.path).startsWith('AgriPlus-Backups/backup-') && String(w.path).endsWith('.json')); i++) {
  await app.act(async () => { await new Promise(r => setTimeout(r, 50)); });
}

// تاريخ محلي مش UTC: البرنامج بيكتب اسم الملف بـlocalDateString، وبين ١٢ بالليل
// و٢ الصبح في القاهرة UTC لسه اليوم اللي فات ⇒ الحارس كان بيطلع أحمر كاذب كل ليلة.
const today = new Date().toLocaleDateString('en-CA');
const backup = writes.find(w => String(w.path).startsWith('AgriPlus-Backups/backup-') && String(w.path).endsWith('.json'));
assert.ok(backup, 'يجب كتابة نسخة احتياطية فعلية على الهاتف');
assert.ok(String(backup.path).includes(today), 'اسم الملف يجب أن يحمل تاريخ اليوم');
assert.strictEqual(savedData().settings.lastMobileBackupDate, today, 'تاريخ آخر نسخة يجب أن يُسجَّل');
// الملف غلاف مشفر شامل — الفك بكلمة سر البرنامج يرجّع بيانات المحل
assert.ok(!String(backup.data).includes('عميل النسخة'), 'اليومية مش صريحة');
const { decodeBackupEnvelope } = await import('../../src/lib/backupEnvelope');
const written = JSON.parse((await decodeBackupEnvelope(String(backup.data), 'سر-المحل-12345')).innerJson);
assert.strictEqual(written.customers?.[0]?.name, 'عميل النسخة', 'النسخة يجب أن تحتوي بيانات المحل');
assert.strictEqual(written.settings?.name, seeded.settings.name, 'النسخة يجب أن تحتوي إعدادات المحل');
const before = writes.length;
await app.act(async () => { await new Promise(r => setTimeout(r, 30)); });
assert.strictEqual(writes.length, before, 'لا نسخة ثانية في نفس اليوم');
console.log('PASS E14: النسخة اليومية اتنفذت فعلاً مرة واحدة وسُجّل تاريخها');
native = false; // نوقف مسار Capacitor قبل التفريغ عند الإغلاق
await app.unmount();
