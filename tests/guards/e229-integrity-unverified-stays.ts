/** E229 (PH-12): بيانات معدَّلة تفضل «unverified» بعد الحفظ، والتحذير لافتة مش بوابة. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { withIntegrity, verifyIntegrity } from '../../src/lib/dataIntegrity';
import * as storage from '../../src/db/storage';
const now = '2026-12-14T00:00:00.000Z';
// ١) العلامة: بيانات معدَّلة ⇒ unverified، ومش بتتحول لـok بمجرد الحفظ
const base: any = { customers: [{ id: 'c1', name: 'عميل', openingBalance: 0 }], invoices: [], products: [] };
const sealed: any = withIntegrity(base);
assert.strictEqual(verifyIntegrity(sealed), 'ok', 'السليمة ok');
const tampered: any = JSON.parse(JSON.stringify(sealed));
tampered.customers[0].openingBalance = 999;
assert.strictEqual(verifyIntegrity(tampered), 'tampered', 'التعديل مكشوف');
assert.strictEqual(verifyIntegrity({ ...tampered, integrityHash: 'unverified' }), 'unverified', 'العلامة بتفضل');
// ٢) الكود: الحفظ بيحترم العلامة، والتحقق بيتنادى بعد التطبيع
const src = readFileSync(new URL('../../src/db/storage.ts', import.meta.url), 'utf8');
assert.ok(/integrityUnverified \? \{ \.\.\.(?:\(data as any\)|payload), integrityHash: 'unverified' \}/.test(src),
  'الحفظ على بيانات معدَّلة بيسيبها unverified مش بيختمها');
assert.ok(/isIntegrityUnverified\(\)/.test(src), 'وفيه استعلام عن حالة عدم التحقق');
// ٣) لافتة مش بوابة
const app = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8');
assert.ok(/integrityBanner/.test(app), 'فيه لافتة للتحذير');
assert.ok(/إخفاء التحذير/.test(app), 'واللافتة قابلة للتجاهل');
assert.ok(/استرجاع نسخة احتياطية/.test(app), 'وفيها زرار استرجاع من نفس اللافتة');
assert.ok(/navigate\('\/settings'\)/.test(app), 'والزرار بيودّي على الاستيراد في الإعدادات');
assert.ok(!/if \(integrityNotice\) \{\s*return/.test(app), 'التحذير مش بوابة تمنع الفتح');
console.log('PASS E229: التعديل بيفضل unverified بعد الحفظ، والتحذير لافتة قابلة للتجاهل');
