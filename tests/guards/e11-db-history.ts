/**
 * E11: حركات المخزون وسجل التدقيق لا تُقص عند القراءة أو الحفظ.
 */
import assert from 'node:assert';
import { loadDb, emptyData } from './lib/dbload';

const { db } = loadDb();
const movements = Array.from({ length: 2100 }, (_, i) => ({
  id: 'm' + i, productId: 'p1', productName: 'صنف', type: 'in', quantity: 1,
  reference: 'r', date: '2026-01-01', notes: ''
}));
const auditLogs = Array.from({ length: 600 }, (_, i) => ({
  id: 'a' + i, action: 'create', entity: 'invoice', entityId: 'x', details: '', timestamp: '2026-01-01T00:00:00.000Z'
}));
const res = db.saveAllData(emptyData({ stockMovements: movements, auditLogs }));
assert.strictEqual(res.success, true);
let loaded = db.loadAllData();
assert.strictEqual(loaded.stockMovements.length, 2100, 'كل حركات المخزون يجب أن تعود');
assert.strictEqual(loaded.auditLogs.length, 600, 'كل سجلات التدقيق يجب أن تعود');
// حفظ مرة ثانية لا يقصّ شيئاً
db.saveAllData(loaded);
loaded = db.loadAllData();
assert.strictEqual(loaded.stockMovements.length, 2100, 'الحفظ التالي يجب ألا يمسح الأقدم');
assert.strictEqual(loaded.auditLogs.length, 600);
console.log('PASS E11: 2100 حركة و600 سجل تدقيق محفوظة كاملة');
