/**
 * E78 (E40): نسخة SheetJS الرسمية المضمَّنة (0.20.3) بتطلّع ملف Excel حقيقي،
 * ومفيش اعتماد على حزمة npm القديمة (0.18.5) اللي مالهاش إصلاح.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');

// 1) الحزمة القديمة اتشالت من الاعتمادات، والنسخة الرسمية موجودة ومعلَّمة
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
assert.ok(!pkg.dependencies.xlsx, 'حزمة xlsx القديمة اتشالت من dependencies');
const vendorPath = path.join(root, 'src/vendor/xlsx.mjs');
assert.ok(fs.existsSync(vendorPath), 'نسخة SheetJS مضمَّنة في src/vendor');
const vendorHead = fs.readFileSync(vendorPath, 'utf8').slice(0, 200);
assert.ok(vendorHead.includes('SheetJS'), 'الملف هو نسخة SheetJS الرسمية');
const reports = fs.readFileSync(path.join(root, 'src/pages/Reports.tsx'), 'utf8');
assert.ok(reports.includes("from '../vendor/xlsx.mjs'") || reports.includes("'../vendor/xlsx.mjs'"), 'التصدير بيستخدم النسخة المضمَّنة');

// 2) ملف Excel حقيقي: كتابة ورقة وقراءتها تاني
const XLSX: any = await import('../../src/vendor/xlsx.mjs');
const rows = [['العميل', 'المبلغ'], ['أحمد', 100], ['محمد', 250]];
const ws = XLSX.utils.aoa_to_sheet(rows);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, 'تقرير');
const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
const buf = Buffer.from(out);
assert.ok(buf.length > 1000, 'الملف مش فاضي: ' + buf.length);
assert.strictEqual(buf.slice(0, 2).toString('latin1'), 'PK', 'ملف xlsx حقيقي (zip)');

const back = XLSX.read(out, { type: 'array' });
const sheet = back.Sheets[back.SheetNames[0]];
const cells = XLSX.utils.sheet_to_json(sheet, { header: 1 });
assert.strictEqual(cells[1][0], 'أحمد', 'البيانات العربية رجعت زي ما هي');
assert.strictEqual(cells[2][1], 250, 'والأرقام كذلك');
console.log('PASS E78: Excel بيطلع من نسخة SheetJS المضمَّنة والبيانات بترجع سليمة');
