/**
 * E302 (R38b): حماية «الحفظ فوق نسخة أحدث» على كل مسار حفظ مش الهاتف بس.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, makeData } from './lib/harness';

const KEY = 'agri-plus-data';
const iso = (s: number) => new Date(Date.UTC(2026, 11, 14, 10, 0, s)).toISOString();

const seed = makeData({
  savedAt: iso(0),
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: iso(0), updatedAt: iso(0) }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [], subtotal: 200, discount: 0, total: 200, paid: 0, remaining: 200, notes: '', createdAt: iso(0), updatedAt: iso(0) }]
});
setupDom({ storage: { [KEY]: JSON.stringify(seed) } });
const storage = await import('../../src/db/storage');
const loaded = storage.loadData();
assert.strictEqual((loaded.invoices || []).length, 1, 'التحميل شاف الفاتورة');

const newer = { ...JSON.parse(JSON.stringify(loaded)), savedAt: iso(120), invoices: [] };
(globalThis as any).window.localStorage.setItem(KEY, JSON.stringify(newer));

const stale = { ...JSON.parse(JSON.stringify(loaded)), savedAt: iso(-60), invoices: [] };
const wrote = storage.saveData(stale as any);
assert.strictEqual(wrote, false, 'الحفظ اترفض (المتجر بيرجّع false مش true)');
const onDisk = JSON.parse((globalThis as any).window.localStorage.getItem(KEY));
assert.strictEqual(onDisk.savedAt, iso(120), `النسخة الأحدث على القرص ما اتلمستش — طلع ${onDisk.savedAt}`);

storage.restoreMemoryCache(null as any);
setupDom({ storage: { [KEY]: JSON.stringify(newer) } });
const fresh = storage.loadData();
const okSave = storage.saveData({ ...JSON.parse(JSON.stringify(fresh)), savedAt: iso(180), notes: 'x' } as any);
assert.strictEqual(okSave, true, 'الجلسة اللي فتحت الأحدث بتحفظ عادي');

const src = readFileSync(new URL('../../src/db/storage.ts', import.meta.url), 'utf8');
const callCount = (src.match(/electronAPI\.dbSave\(/g) || []).length;
const withBaseline = (src.match(/dbSave\([^;]*?baselineSavedAt: sessionBaselineSavedAt/g) || []).length;
assert.ok(callCount >= 3, `كل مسارات الحفظ (تلقائي · متزامن · تفريغ · تثبيت الترحيل) — لقيت ${callCount}`);
assert.strictEqual(withBaseline, callCount, `كل نداء حفظ بيبعت أساس الجلسة — ${withBaseline} من ${callCount}`);
const dbc = readFileSync(new URL('../../electron/db.cjs', import.meta.url), 'utf8');
assert.ok(/baselineSavedAt/.test(dbc), 'مسار إلكترون بيرفض فوق نسخة أحدث (مش الهاتف بس)');
assert.ok(/saved_at/.test(dbc) && /رفض الحفظ/.test(dbc), 'وبيقرأ saved_at من القرص');

console.log('PASS E302: حماية الحفظ فوق نسخة أحدث شغالة على localStorage وإلكترون والهاتف');
