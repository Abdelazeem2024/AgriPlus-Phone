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
mobileBackupFs.writeFile = async (o: any) => { writes.push(o); return { uri: 'file:///backup.json' }; };
mobileBackupFs.readFile = async (o: any) => ({ data: writes.find(w => w.path === o.path)?.data ?? '' });
mobileBackupFs.readdir = async () => ({ files: [] });

const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل النسخة', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

// نعلن إننا على الهاتف ثم نغيّر إعداداً حتى يعيد التأثير تقييمه
native = true;
await app.act(async () => { app.ctx().updateSettings({ mobileAutoBackupEnabled: true }); });
await app.act(async () => { await new Promise(r => setTimeout(r, 30)); });

// تاريخ محلي مش UTC: البرنامج بيكتب اسم الملف بـlocalDateString، وبين ١٢ بالليل
// و٢ الصبح في القاهرة UTC لسه اليوم اللي فات ⇒ الحارس كان بيطلع أحمر كاذب كل ليلة.
const today = new Date().toLocaleDateString('en-CA');
const backup = writes.find(w => String(w.path).startsWith('AgriPlus-Backups/backup-'));
assert.ok(backup, 'يجب كتابة نسخة احتياطية فعلية على الهاتف');
assert.ok(String(backup.path).includes(today), 'اسم الملف يجب أن يحمل تاريخ اليوم');
assert.strictEqual(savedData().settings.lastMobileBackupDate, today, 'تاريخ آخر نسخة يجب أن يُسجَّل');
// الملف نفسه لازم يحتوي بيانات المحل، لا كائناً فارغاً
const written = JSON.parse(String(backup.data));
assert.strictEqual(written.customers?.[0]?.name, 'عميل النسخة', 'النسخة يجب أن تحتوي بيانات المحل');
assert.strictEqual(written.settings?.name, seeded.settings.name, 'النسخة يجب أن تحتوي إعدادات المحل');
const before = writes.length;
await app.act(async () => { await new Promise(r => setTimeout(r, 30)); });
assert.strictEqual(writes.length, before, 'لا نسخة ثانية في نفس اليوم');
console.log('PASS E14: النسخة اليومية اتنفذت فعلاً مرة واحدة وسُجّل تاريخها');
native = false; // نوقف مسار Capacitor قبل التفريغ عند الإغلاق
await app.unmount();
