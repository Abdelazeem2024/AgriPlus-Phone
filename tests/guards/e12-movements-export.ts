/**
 * E12: تصدير حركة المخزون يصدّر كل الحركات (الأحدث أولاً)، ويطبع العدد.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { movementsForExport } from '../../src/lib/movements';

// نفس ترتيب قاعدة البيانات: الأحدث أولاً، وحركتان في نفس اليوم
const movements = [
  { id: 'm2', productId: 'p1', productName: 'صنف', type: 'out' as const, quantity: 1, reference: 'r2', date: '2026-01-03', notes: '', createdAt: '2026-01-03T10:00:00.000Z' },
  { id: 'm1', productId: 'p1', productName: 'صنف', type: 'in' as const, quantity: 1, reference: 'r1', date: '2026-01-03', notes: '', createdAt: '2026-01-03T09:00:00.000Z' },
  { id: 'm0', productId: 'p1', productName: 'صنف', type: 'in' as const, quantity: 1, reference: 'r0', date: '2026-01-01', notes: '', createdAt: '2026-01-01T09:00:00.000Z' }
];
for (let i = 3; i < 600; i++) {
  movements.push({ id: 'm' + i, productId: 'p1', productName: 'صنف', type: 'in' as const, quantity: 1, reference: 'r' + i, date: '2026-01-02', notes: '', createdAt: '2026-01-02T09:00:00.000Z' });
}
const result = movementsForExport(movements);
assert.strictEqual(result.rows.length, 600, 'كل الحركات لازم تتصدّر');
assert.strictEqual(result.exported, 600);
assert.strictEqual(result.total, 600);
assert.strictEqual(result.rows[0][5], 'r2', 'الأحدث أولاً حتى لو المصفوفة جاية بترتيب القاعدة');
assert.strictEqual(result.rows[1][5], 'r1', 'نفس اليوم: الأحدث إنشاءً أولاً');
assert.strictEqual(result.rows[0][2], 'إخراج', 'نوع الحركة بالعربي على الورقة');
assert.ok(result.summary.includes('600'), 'العدد لازم يظهر');
// r53: عمود «الرصيد بعد الحركة» اتضاف قبل المرجع — الرصيد الجاري بآخر حركة = مجموع الحركات
assert.strictEqual(typeof result.rows[0][4], 'number', 'عمود الرصيد بعد الحركة رقم');
const signedSum = result.rows.reduce((sum: number, r: any) => sum + Number(r[3] || 0), 0);
assert.strictEqual(result.rows[0][4], signedSum, 'آخر رصيد جارٍ = مجموع الحركات الموقّعة');

const here = path.dirname(fileURLToPath(import.meta.url));
const reports = fs.readFileSync(path.join(here, '../../src/pages/Reports.tsx'), 'utf8');
assert.ok(!reports.includes('slice(0, 500)'), 'ممنوع قصّ أول 500 حركة');
assert.ok(reports.includes('movementsForExport'), 'التقرير لازم يستخدم دالة التصدير الكاملة');
console.log('PASS E12: تصدير كل الحركات مع العدد');
