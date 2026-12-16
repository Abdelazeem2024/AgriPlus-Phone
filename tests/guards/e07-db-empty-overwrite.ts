/**
 * E07: لا تُكتب حالة فارغة فوق قاعدة بيانات فيها بيانات.
 */
import assert from 'node:assert';
import { loadDb, emptyData } from './lib/dbload';

const { db } = loadDb();
const withData = emptyData({
  customers: [{
    id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active',
    openingBalance: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01'
  }]
});
assert.strictEqual(db.saveAllData(withData).success, true);
const refused = db.saveAllData(emptyData());
assert.strictEqual(refused.success, false, 'الحفظ الفارغ يجب أن يُرفض');
assert.strictEqual(db.loadAllData().customers.length, 1, 'بيانات العميل يجب أن تبقى');
// مسح الكل يستخدم استثناءً صريحاً: لازم ينجح ويترك القاعدة فاضية فعلاً
const wiped = db.saveAllData(emptyData(), { allowEmpty: true });
assert.strictEqual(wiped.success, true, 'الحفظ الفارغ بالاستثناء يجب أن ينجح');
assert.strictEqual(db.loadAllData().customers.length, 0, 'القاعدة يجب أن تكون فاضية بعد مسح الكل');
console.log('PASS E07: الحالة الفارغة مرفوضة بلا استثناء، ومقبولة مع استثناء مسح الكل');
