/** E228 (PH-12): التحقق من البصمة على كل مسارات التحميل — محلي وSQLite وهاتف. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { withIntegrity, verifyIntegrity } from '../../src/lib/dataIntegrity';
import * as storage from '../../src/db/storage';
const src = readFileSync(new URL('../../src/db/storage.ts', import.meta.url), 'utf8');
assert.strictEqual(typeof (storage as any).noteIntegrityIfTampered, 'function', 'دالة فحص البصمة المشتركة لازم تكون موجودة (كل مسارات التحميل)');
const noteIntegrityIfTampered = (storage as any).noteIntegrityIfTampered as (raw: any) => boolean;
const getIntegrityNotice = (storage as any).getIntegrityNotice as () => string | null;
// ١) الكود: الفحص موجود في فرعي SQLite وCapacitor
const sqliteBranch = src.slice(src.indexOf('dbLoad()'), src.indexOf('dbLoad()') + 2500);
assert.ok(/noteIntegrityIfTampered\(res\.data\)/.test(sqliteBranch), 'فرع SQLite بيتحقق من البصمة');
const capBranch = src.slice(src.indexOf('loadFromCapacitor()'), src.indexOf('loadFromCapacitor()') + 2500);
assert.ok(/noteIntegrityIfTampered\(parsedRaw\)/.test(capBranch), 'فرع الهاتف بيتحقق من البصمة (تحليل مرة واحدة)');
// U-26: تحليل واحد للحمولة — parseStoredJson مرة واحدة في الفرع، والبصمة
// والتطبيع على نفس الكائن parsedRaw (مش تحليل منفصل لكل خطوة)
assert.strictEqual((capBranch.match(/parseStoredJson\(raw\)/g) || []).length, 1,
  'فرع الهاتف بيحلّل الحمولة مرة واحدة بس');
assert.ok(/normalizeData\(parsedRaw\)/.test(capBranch),
  'والتطبيع على نفس الكائن المحلَّل مرة واحدة');
assert.ok(/noteIntegrityIfTampered\(parsed\)/.test(src), 'والمسار المحلي بيستخدم نفس الدالة');
// ٢) السلوك: تعديل في القاعدة (كأنه من مسار SQLite) بيترصد ويطلع تحذير
const base: any = { customers: [{ id: 'c1', name: 'عميل' }], invoices: [] };
const sealed: any = withIntegrity(base);
assert.strictEqual(noteIntegrityIfTampered(sealed), false, 'السليمة ما بتطلعش تحذير');
const tampered: any = JSON.parse(JSON.stringify(sealed));
tampered.customers[0].name = 'معدَّل من بره';
assert.strictEqual(verifyIntegrity(tampered), 'tampered', 'التعديل مكشوف');
assert.strictEqual(noteIntegrityIfTampered(tampered), true, 'وبيرفع التحذير');
assert.ok(/اتعدّلت من بره/.test(String(getIntegrityNotice() || '')), 'نص التحذير واضح: ' + getIntegrityNotice());
console.log('PASS E228: البصمة بتتحقق على المسار المحلي وSQLite والهاتف، والتعديل بيرفع تحذير');
