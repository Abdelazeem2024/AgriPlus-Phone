/**
 * E11 (الجزء الخاص بالواجهة): سجل التدقيق لا يُقص عند 500 في الذاكرة أيضاً.
 */
import assert from 'node:assert';
import { setupDom, savedData, makeData } from './lib/harness';

const logs = Array.from({ length: 500 }, (_, i) => ({
  id: 'a' + i, action: 'create', entity: 'x', entityId: 'x', details: '', timestamp: '2026-01-01T00:00:00.000Z'
}));
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({ auditLogs: logs })) } });
const { addAudit } = await import('../../src/db/storage');
addAudit('create', 'customer', 'c1', 'اختبار');
assert.strictEqual(savedData().auditLogs.length, 501, 'السجل الجديد يجب أن يُضاف فوق 500 قديم');
console.log('PASS E11: سجل التدقيق يتجاوز 500');
