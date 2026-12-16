/**
 * E310 (R38b / D-03): استيراد نسخة سليمة لازم يرجّع الثقة (علم unverified يتصفّر).
 */
import assert from 'node:assert';
import { setupDom, makeData, savedData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const clean = makeData({
  customers: [{ id: 'c1', name: 'عميل نظيف', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }]
});

setupDom({ storage: { 'agri-plus-data': JSON.stringify({ ...JSON.parse(JSON.stringify(clean)), integrityHash: 'unverified' }) } });
const storage = await import('../../src/db/storage');
storage.restoreMemoryCache(null as any);
storage.loadData();
assert.strictEqual(storage.isIntegrityUnverified(), true, 'البيانات المعلَّمة «unverified» بتترصد عند التحميل');

const exportJson = JSON.stringify({ ...JSON.parse(JSON.stringify(clean)), integrityHash: undefined, savedAt: undefined });
const res = await storage.importFromJSON(exportJson, { allowEmpty: true, acknowledgeMissing: true });
assert.strictEqual(res.success, true, `الاستيراد نجح — ${res.message}`);
assert.strictEqual(storage.isIntegrityUnverified(), false, 'بعد استيراد سليم: العلم اتصفّر');

const onDisk: any = savedData();
assert.ok(onDisk.integrityHash && onDisk.integrityHash !== 'unverified', `الختم اتجدد — طلع ${onDisk.integrityHash}`);
assert.strictEqual(String(onDisk.customers?.[0]?.name), 'عميل نظيف', 'والبيانات المستوردة هي اللي على القرص');

storage.restoreMemoryCache(null as any);
storage.loadData();
assert.strictEqual(storage.isIntegrityUnverified(), false, 'وبعد إعادة التحميل لسه موثوق');

console.log('PASS E310: استيراد نسخة سليمة بيصفّر علم «غير موثوق» ويختم البيانات من جديد — والثقة بتفضل بعد إعادة التحميل');
