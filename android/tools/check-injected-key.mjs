#!/usr/bin/env node
/**
 * يتحقق إن المفتاح العام المحقون وقت البناء هو نفسه اللي في الحزمة بالحرف.
 *
 * السبب: قبل كده الفحص كان بيدوّر على نص المفتاح جوه الحزمة (grep). أي قيمة
 * بتتحقن كـ«نص» بتعدّي الفحص ده — حتى base64 أو PEM — بينما التطبيق بيرفضها
 * في التشغيل لأنها مش 64 حرف hex، فيسقط لمفاتيح الشجرة ويبقى كل كود تفعيل
 * حقيقي «توقيع غير صالح» من غير أي تحذير.
 *
 * الاستخدام:  node android/tools/check-injected-key.mjs <المفتاح> <مجلد أو ملف>
 * كود الخروج: 0 = مطابق، 1 = مش موجود، 2 = صيغة المفتاح نفسها غلط
 */
import fs from 'node:fs';
import path from 'node:path';

const [keyArg, target] = process.argv.slice(2);
const key = String(keyArg || '').trim().toLowerCase();

if (!/^[0-9a-f]{64}$/.test(key)) {
  console.error(
    `صيغة المفتاح غلط: لازم 64 حرف hex (32 بايت خام). اللي وصل: ` +
    (keyArg ? `${keyArg.length} حرف، وأول 8: ${String(keyArg).slice(0, 8)}` : 'فاضي')
  );
  process.exit(2);
}

if (!target || !fs.existsSync(target)) {
  console.error(`المسار مش موجود: ${target}`);
  process.exit(2);
}

const files = [];
if (fs.statSync(target).isDirectory()) {
  for (const f of fs.readdirSync(target)) {
    if (f.endsWith('.js')) files.push(path.join(target, f));
  }
} else {
  files.push(target);
}

let exact = 0;
const otherKeys = new Set();
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  for (const hit of src.match(/[0-9a-fA-F]{64}/g) || []) {
    if (hit.toLowerCase() === key) exact++;
    else otherKeys.add(hit.toLowerCase());
  }
}

if (exact === 0) {
  console.error(
    'المفتاح المحقون مش موجود بالحرف في الحزمة — يعني البناء ده مش هيقبل أكواد المفتاح ده.\n' +
    `المفتاح المطلوب: ${key}\n` +
    `ملفات مفحوصة: ${files.length}\n` +
    `مفاتيح تانية موجودة في الحزمة (أول 8 حروف): ${[...otherKeys].map(k => k.slice(0, 8)).join(', ') || 'مفيش'}`
  );
  process.exit(1);
}

console.log(`تمام: المفتاح المحقون موجود بالحرف في الحزمة (${exact} مرة، ${files.length} ملف مفحوص).`);
