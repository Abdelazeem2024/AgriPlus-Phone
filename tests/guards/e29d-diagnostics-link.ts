/**
 * E29: نتيجة ربط الصفوف القديمة لازم تظهر للعميل — في ملف التشخيص
 * وعلى شاشة الإعدادات — مش تتطبع في الكونسول وخلاص.
 */
import assert from 'node:assert';
import { setupDom, renderApp } from './lib/harness';
import { normalizeData } from '../../src/db/storage';
import { buildDiagnostics } from '../../src/lib/errorLog';
import Settings from '../../src/pages/Settings';

const now = '2026-12-12T00:00:00.000Z';
const receipt = {
  id: 'rcpt-abcdef12-0000', representativeId: 'rep1', representativeName: 'مندوب',
  items: [], totalValue: 0, paidAmount: 10, date: '2026-12-01', notes: '', createdAt: now
};
const rawData: any = {
  customers: [], representatives: [], products: [], stockMovements: [], auditLogs: [], representativeReturns: [],
  invoices: [
    { id: 'inv1', number: 'INV-261201-0001', customerId: 'c1', customerName: 'عميل', items: [], subtotal: 20, discount: 0, total: 20, notes: '', date: '2026-12-01', createdAt: now, updatedAt: now },
    { id: 'inv2', number: 'INV-261201-0002', customerId: 'c1', customerName: 'عميل', items: [], subtotal: 20, discount: 0, total: 20, notes: '', date: '2026-12-01', createdAt: now, updatedAt: now },
    { id: 'inv3', number: 'INV-261201-0003', customerId: 'c1', customerName: 'عميل', items: [], subtotal: 20, discount: 0, total: 20, notes: '', date: '2026-12-01', createdAt: now, updatedAt: now },
    { id: 'inv4', number: 'INV-261201-0003', customerId: 'c1', customerName: 'عميل', items: [], subtotal: 20, discount: 0, total: 20, notes: '', date: '2026-12-01', createdAt: now, updatedAt: now }
  ],
  collections: [
    { id: 'c-ok', customerId: 'c1', customerName: 'عميل', amount: 10, date: '2026-12-01', notes: 'تحصيل  مع فاتورة البيع INV-261201-0001', createdAt: now },
    { id: 'c-amb', customerId: 'c1', customerName: 'عميل', amount: 10, date: '2026-12-01', notes: 'تحصيل مع فاتورة البيع INV-261201-0003', createdAt: now }
  ],
  returns: [], stockReceipts: [receipt],
  inventoryLayers: [],
  payments: [{ id: 'pay1', representativeId: 'rep1', representativeName: 'مندوب', amount: 10, date: '2026-12-01', notes: 'سداد مع فاتورة استلام rcpt-abc', createdAt: now }],
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '1234' },
  license: { activated: false, type: 'trial', machineId: '' }, trialStart: now
};
// التشخيص من نسخة مطبَّعة، والشاشة من الخام: التطبيع المسبق كان بيستهلك
// الربط فالشاشة تشوف «٠ اتربطوا» — في الحقيقي تحميل التطبيق هو اللي بيربط.
const data: any = normalizeData(JSON.parse(JSON.stringify(rawData)));

// ملف التشخيص بيحمل النتيجة
const json = JSON.parse(buildDiagnostics(data, { storageMode: 'test' }));
assert.ok(json.legacyLink, 'ملف التشخيص فيه نتيجة الربط');
assert.strictEqual(json.legacyLink.paymentsLinked, 1, 'ملف التشخيص: دفعة اتربطت');
assert.strictEqual(json.legacyLink.collectionsLinked, 1, 'ملف التشخيص: تحصيل اتربط');
assert.strictEqual(json.legacyLink.collectionsAmbiguous, 1, 'ملف التشخيص: تحصيل غامض (رقم مكرر)');
assert.strictEqual(json.legacyLink.collectionsLinked, 1, 'الغامض مااتربطش');

// وشاشة الإعدادات بتعرضها
setupDom({ storage: { 'agri-plus-data': JSON.stringify(rawData) } });
const app = await renderApp(Settings);
const doc = (globalThis as any).document;
const note = doc.querySelector('[data-testid="legacy-link-note"]') as any;
assert.ok(note, 'شاشة الإعدادات بتعرض نتيجة الربط');
const t: string = note.textContent || '';
assert.ok(/2\s*اتربطوا/.test(t), 'بتقول كام اتربط: ' + t);
assert.ok(/1\s*فضلوا غير مرتبطين/.test(t), 'وبتقول كام فضل غامض: ' + t);
await app.unmount();
console.log('PASS E29: نتيجة الربط ظاهرة في التشخيص وعلى الشاشة');
