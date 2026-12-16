/** E233 (R16): علامة «unverified» بتترصد عند كل تحميل — إعادة تشغيل ما بتمسحش الحماية. */
import assert from 'node:assert';
import { withIntegrity, verifyIntegrity } from '../../src/lib/dataIntegrity';
import * as storage from '../../src/db/storage';
const now = '2026-12-14T00:00:00.000Z';
const note = (storage as any).noteIntegrityIfTampered as (raw: any) => boolean;
const notice = (storage as any).getIntegrityNotice as () => string | null;
const isUnverified = (storage as any).isIntegrityUnverified as () => boolean;
// جلسة ١: تعديل حقيقي ⇒ ترصد + علامة
const sealed: any = withIntegrity({ customers: [{ id: 'c1', name: 'عميل' }], invoices: [] });
assert.strictEqual(note(sealed), false, 'السليمة ما بترفعش تحذير');
const tampered: any = JSON.parse(JSON.stringify(sealed));
tampered.customers[0].name = 'معدَّل';
assert.strictEqual(note(tampered), true, 'التعديل بيترصد');
assert.ok(isUnverified(), 'والعلم اتعلّم');
// جلسة ٢ (إعادة تشغيل): الملف بقى معلَّم unverified من الحفظة
const afterSave: any = { ...tampered, integrityHash: 'unverified' };
(storage as any).dismissIntegrityNotice();
assert.strictEqual(verifyIntegrity(afterSave), 'unverified', 'الملف معلَّم unverified');
assert.strictEqual(note(afterSave), true, 'التحميل الجديد بيرصد العلامة (مش بيسكت)');
assert.ok(/اتعدّلت من بره/.test(String(notice() || '')), 'واللافتة رجعت: ' + notice());
assert.ok(isUnverified(), 'والعلم فضل مرفوع');
console.log('PASS E233: العلامة unverified بتترصد بعد إعادة التشغيل، والحماية ما بتتمسحش');
