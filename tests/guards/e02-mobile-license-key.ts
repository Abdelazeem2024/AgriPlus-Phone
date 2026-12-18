/**
 * E02: مفتاح ومنتج ترخيص الهاتف يجب أن يطابقا سطح المكتب، وإلا كل كود من
 * أداة البائع يُرفض على الهاتف.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as mobileLicense from '../../src/lib/mobileLicense';
const { PRODUCT_ID, ACCEPTED_PRODUCTS } = mobileLicense;

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = fs.readFileSync(path.join(here, '../../electron/license.cjs'), 'utf8');
const pemMatch = desktop.match(/PUBLIC_KEY_PEM\s*=\s*`-----BEGIN PUBLIC KEY-----([\s\S]*?)-----END PUBLIC KEY-----`/);
assert.ok(pemMatch, 'لم أجد المفتاح العام في electron/license.cjs');
const raw = Buffer.from(pemMatch[1].replace(/\s+/g, ''), 'base64');
const desktopKeyHex = raw.subarray(raw.length - 32).toString('hex');
const desktopProduct = desktop.match(/PRODUCT_ID\s*=\s*'([^']+)'/)?.[1];

assert.strictEqual(PRODUCT_ID, desktopProduct, 'معرّف منتج الهاتف يجب أن يطابق معرّف سطح المكتب');
// B3/M-073: ثابت مفتاح الحاسوب الميت اتشال من ملف الهاتف — مصدر واحد treeProducts/licenseKeys
assert.strictEqual('PUBLIC_KEY_HEX' in mobileLicense, false, 'مفيش ثابت مفتاح حاسوب مضلل في mobileLicense');
// E115: من 2026-12-12 مفتاح سطح المكتب بقى **مش** مقبول على الهاتف: على تثبيت
// جديد بلا هوية، التبنّي (adoptMachineId) كان بيسمح لكود PROD-002 يفعّل الهاتف
// وياخد معرّف جهاز الحاسوب. الحارس ده بيثبت إن المفتاح مش في القايمة المقبولة.
assert.ok(!ACCEPTED_PRODUCTS.some(p => p.publicKeyHex.toLowerCase() === desktopKeyHex.toLowerCase()),
  'مفتاح سطح المكتب مش مقبول على الهاتف');
// E115: الهاتف بقى مربوط بـPROD-002 نفسه، بس بمفتاح الهاتف المعتمد — فالفاصل
// الوحيد بين كود الحاسوب وكود الهاتف هو المفتاح، مش معرّف المنتج.
const phoneEntry = ACCEPTED_PRODUCTS.find(p => p.productId === 'PROD-002');
assert.ok(phoneEntry, 'الهاتف بيقبل منتج PROD-002');
assert.notStrictEqual(phoneEntry!.publicKeyHex.toLowerCase(), desktopKeyHex.toLowerCase(),
  'لكن بمفتاح مختلف عن مفتاح سطح المكتب — المفتاح هو الفاصل');
console.log('PASS E02: ثابت المنتج', PRODUCT_ID, '— والهاتف بيقبل PROD-002 بمفتاحه المعتمد بس، ومفيش ثابت مفتاح حاسوب');
