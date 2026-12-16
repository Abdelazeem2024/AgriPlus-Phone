/** E219: مدة التجربة في README = مدة الكود (30 يوماً). */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import * as storage from '../../src/db/storage';
const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
const days = Number(((storage as any).getDefaultData() as any).trialPeriodDays);
assert.strictEqual(days, 30, `الكود بيقول 30 — طلع ${days}`);
assert.ok(/تجربة 30/.test(readme), 'README بيقول 30');
assert.ok(!/تجربة 3 أيام/.test(readme), 'ممنوع «تجربة 3 أيام»');
console.log('PASS E219: README والكود الاتنين 30 يوماً');
