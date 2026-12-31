/**
 * E57: كل نسخة تُقرأ بعد كتابتها وتُتحقق، والنسخة التالفة تُرفض.
 */
import assert from 'node:assert';
import { setupDom } from './lib/harness';

setupDom({});
const { verifyBackupJson } = await import('../../src/lib/backupVerify');
// D-17 (r40): التحقق بقى صارم، فالبذرة بقت بيانات حقيقية الشكل.
const now = '2026-12-14T00:00:00.000Z';
const valid = JSON.stringify({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, status: 'active', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: []
});
assert.strictEqual(verifyBackupJson(valid).ok, true);
assert.strictEqual(verifyBackupJson('{"customers":[1]').ok, false, 'JSON مقطوع يُرفض');
assert.strictEqual(verifyBackupJson('{"customers":[]}').ok, false, 'نسخة بدون أصناف/فواتير تُرفض');

const { mobileBackupFs, autoBackupMobileIfNeeded } = await import('../../src/lib/mobileExport');
let stored = '';
const fsStore = new Map<string, string>();
mobileBackupFs.writeFile = async (o: any) => { fsStore.set(o.path, String(o.data)); return { uri: 'x' }; };
mobileBackupFs.appendFile = async (o: any) => { fsStore.set(o.path, (fsStore.get(o.path) || '') + String(o.data)); };
mobileBackupFs.rename = async (o: any) => { stored = fsStore.get(o.from) || ''; fsStore.set(o.to, stored); fsStore.delete(o.from); };
mobileBackupFs.deleteFile = async (o: any) => { fsStore.delete(o.path); };
mobileBackupFs.readFile = async (o: any) => ({ data: fsStore.get(o.path) ?? stored });
mobileBackupFs.readdir = async () => ({ files: [...fsStore.keys()].map(name => ({ name: name.split('/').pop() })) });

// Band B/U-06+U-24 + قرار المالك 2026-12-31: بكلمة سر مشفرة بيها؛
// بلا كلمة سر تُحفظ عادية كاملة مع تنبيه صريح، وبكلمة سر تنجح
// وتتقرأ راجعة وتتحقق سلامتها.
const { hashPassword } = await import('../../src/lib/password');
const profitHash = await hashPassword('سر-المحل-12345');
const noPw = await autoBackupMobileIfNeeded(valid, '2026-12-12', undefined);
assert.strictEqual(noPw.ok, true, 'بلا كلمة سر: عادية بقرار المالك');
assert.strictEqual(noPw.plainWithoutPassword, true, 'ومعلّمة عادية بلا كلمة');
assert.ok(String(noPw.message).includes('من غير كلمة مرور'), 'وتنبيه صريح للعميل');
const { decodeBackupEnvelope } = await import('../../src/lib/backupEnvelope');
assert.ok(JSON.parse((await decodeBackupEnvelope(stored)).innerJson).customers[0].name === 'عميل',
  'والعادية كاملة حرفيًا بعد فك الغلاف');
const okRes = await autoBackupMobileIfNeeded(valid, '2026-12-12', profitHash);
assert.strictEqual(okRes.ok, true, 'نسخة سليمة مشفرة تنجح');
assert.ok(stored.includes('agri-plus-backup') && !stored.includes('عميل'), 'الملف غلاف مشفر مش صريح');
mobileBackupFs.writeFile = async () => ({ uri: 'x' });
mobileBackupFs.readFile = async () => ({ data: '{}' });
const badRes = await autoBackupMobileIfNeeded(valid, '2026-12-13', profitHash);
assert.strictEqual(badRes.ok, false, 'نسخة ما ترجعش تُقرأ تفشل');
console.log('PASS E57: النسخة تُقرأ بعد كتابتها والتالفة تُرفض');
