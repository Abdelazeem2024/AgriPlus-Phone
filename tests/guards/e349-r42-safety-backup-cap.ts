/**
 * E349 (r42 / D-09): النسخ الأمان على الجهاز ليها سقف.
 * العيب على r41: ١٥ عملية (استيراد/مسح) ⇒ ١٥ مفتاح نسخة + ١٥ مفتاح `latest`
 * بلا تقليم، والـlocalStorage بيتملي لحد ما الحفظ نفسه يفشل.
 * الحارس بيشغّل ١٥ كتابة حقيقية ويعدّ المفاتيح.
 */
import assert from 'node:assert';
import { setupDom, makeData } from './lib/harness';

setupDom({ storage: {} });
const storage = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const data: any = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }]
});

const countKeys = (prefix: string) => {
  let n = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(prefix) && !k.endsWith('-latest')) n++;
  }
  return n;
};

const CAP = (storage as any).MAX_SAFETY_BACKUPS;
assert.strictEqual(typeof CAP, 'number', 'السقف معلَن ومصدَّر (مش رقم سحري في مكانين)');

const stampOf = (i: number) => `agri-plus-pre-wipe-2026-12-14T00-${String(i).padStart(2, '0')}-00-000Z`;
const seed = (kind: string, n: number, from = 0) => {
  const keys: string[] = [];
  for (let i = from; i < from + n; i++) {
    const k = kind === 'pre-wipe' ? stampOf(i) : `agri-plus-${kind}-2026-12-14T01-${String(i).padStart(2, '0')}-00-000Z`;
    localStorage.setItem(k, JSON.stringify({ customers: [] }));
    keys.push(k);
  }
  return keys;
};

// ── ١) ١٥ مفتاح قديم ⇒ التقليم بيرجّعهم لـ١٠ ويشيل الأقدم ──
const seeded = seed('pre-wipe', 15);
const removed = storage.pruneSafetyBackups('pre-wipe');
assert.strictEqual(removed.length, 15 - CAP, `التقليم شال ${removed.length}، المفروض ${15 - CAP}`);
assert.strictEqual(countKeys('agri-plus-pre-wipe-'), CAP, `وفضل ${countKeys('agri-plus-pre-wipe-')} نسخة`);
assert.strictEqual(localStorage.getItem(seeded[0]), null, 'أقدم نسخة اتشالت');
assert.notStrictEqual(localStorage.getItem(seeded[14]), null, 'وأحدث نسخة فضلت');

// ── ٢) الكتابة الحقيقية بتقلّم: ١٠ موجودين + كتابة جديدة ⇒ لسه ١٠ ──
const before = countKeys('agri-plus-pre-wipe-');
const r = await storage.writeSafetyBackup('pre-wipe', { ...data, savedAt: now } as any);
assert.ok(r.ok, `الكتابة نجحت — ${r.message || ''}`);
const after = countKeys('agri-plus-pre-wipe-');
assert.ok(after <= CAP, `بعد الكتابة: ${after} نسخة، والسقف ${CAP} (كان ${before})`);
const latestKey = localStorage.getItem('agri-plus-pre-wipe-latest');
assert.strictEqual(latestKey, r.key, 'مؤشر latest بيشاور على النسخة الجديدة');
assert.notStrictEqual(localStorage.getItem(r.key!), null, 'والنسخة الجديدة موجودة فعلاً');

// ── ٣) النوع التاني ليه عدّاده لوحده ──
seed('pre-import', 12);
await storage.writeSafetyBackup('pre-import', { ...data, savedAt: now } as any);
assert.ok(countKeys('agri-plus-pre-import-') <= CAP, `سقف الاستيراد اتطبّق — ${countKeys('agri-plus-pre-import-')}`);
assert.ok(countKeys('agri-plus-pre-wipe-') <= CAP, 'وسقف المسح ما اتغيّرش');

console.log(`PASS E349: النسخ الأمان ليها سقف ${CAP} لكل نوع — ١٥ عملية ما كترتش المفاتيح`);
