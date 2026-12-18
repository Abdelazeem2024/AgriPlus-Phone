#!/usr/bin/env node
/**
 * توقيع ملف إعلانات الشركة — يُشغَّل على جهاز صاحب الشركة فقط.
 * المفتاح الخاص لا يغادر جهازه أبداً (لا GitHub ولا غيره).
 *
 * الاستعمال:
 *   node tools/sign-announcements.mjs <announcements-input.json> <private-key-hex.txt> <out.json>
 *
 * ملف الإدخال: { "items": [{ "id": "...", "title": "...", "body": "...", "date": "2026-12-17", "imageUrl": "https://..." }] }
 * imageUrl اختياري، ولازم https، وبيتدخل الحمولة الموقّعة (تبديله بيكسر التوقيع).
 * المخرجات ملف موقّع يُرفع كما هو إلى مستودع الشركة العام.
 * توليد زوج مفاتيح مرة واحدة: node tools/sign-announcements.mjs --keygen
 */
import fs from 'node:fs';
import crypto from 'node:crypto';

const PRODUCT = 'com.agriplus.app';
const EXPIRES_DAYS = 90;

function keypairFromSeed(seedHex) {
  const seed = Buffer.from(seedHex.trim(), 'hex');
  if (seed.length !== 32) throw new Error('المفتاح الخاص لازم 64 حرف hex');
  const der = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]);
  const priv = crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
  const pubDer = crypto.createPublicKey(priv).export({ format: 'der', type: 'spki' });
  const pubHex = Buffer.from(pubDer).subarray(-32).toString('hex');
  return { priv, pubHex };
}

if (process.argv[2] === '--keygen') {
  const seed = crypto.randomBytes(32).toString('hex');
  const { pubHex } = keypairFromSeed(seed);
  console.log('المفتاح الخاص (احفظه عندك في مكانين آمنين، لا يُرفع أبداً):');
  console.log(seed);
  console.log('المفتاح العام (يُعطى لعبد العظيم لمتغير AGRI_ANNOUNCE_PUBKEY_HEX):');
  console.log(pubHex);
  process.exit(0);
}

const [inputPath, keyPath, outPath] = process.argv.slice(2);
if (!inputPath || !keyPath || !outPath) {
  console.error('الاستعمال: node tools/sign-announcements.mjs <input.json> <private-key.txt> <out.json>');
  process.exit(2);
}
const input = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
const seenIds = new Set();
const items = (input.items || []).map(i => {
  const item = {
    id: String(i.id ?? ''), title: String(i.title ?? ''), body: String(i.body || ''), date: String(i.date || '')
  };
  // E998: نفس قواعد التطبيق — | في أي حقل بيخلي الحمولة الموقّعة تتقرا
  // بحدود تانية، فالأداة ترفضه قبل التوقيع بدل ما توقّع ملف التطبيق يرفضه.
  if (!item.id || item.id.length > 80) throw new Error('id الإعلان لازم يكون موجود وأقل من 80 حرف');
  if (!item.title || item.title.length > 200) throw new Error('عنوان الإعلان لازم يكون موجود وأقل من 200 حرف');
  if (item.body.length > 2000) throw new Error('نص الإعلان أطول من 2000 حرف');
  if (item.date.length > 40) throw new Error('تاريخ الإعلان أطول من 40 حرف');
  if ([item.id, item.title, item.body, item.date].some(v => v.includes('|'))) {
    throw new Error('ممنوع حرف | في حقول الإعلان (بيكسر حدود الحمولة الموقّعة): ' + item.id);
  }
  if (/[\u0000-\u001f\u007f]/.test(item.id + item.title + item.date)
      || /[\u0000-\u0009\u000b-\u001f\u007f]/.test(item.body)) {
    throw new Error('حروف تحكم ممنوعة في حقول الإعلان: ' + item.id);
  }
  if (seenIds.has(item.id)) throw new Error('id إعلان مكرر: ' + item.id);
  seenIds.add(item.id);
  if (i.imageUrl) {
    const imageUrl = String(i.imageUrl);
    if (!/^https:\/\/[^\s|]+$/i.test(imageUrl) || imageUrl.length > 500) {
      throw new Error('imageUrl لازم رابط https صالح: ' + imageUrl);
    }
    item.imageUrl = imageUrl;
  }
  return item;
});
const publishedAt = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const expiresAt = new Date(Date.now() + EXPIRES_DAYS * 24 * 60 * 60 * 1000)
  .toISOString().replace(/\.\d+Z$/, 'Z');
const payload = [PRODUCT, publishedAt, expiresAt,
  items.map(i => {
    const parts = [i.id, i.title, i.body, i.date];
    if (i.imageUrl) parts.push(i.imageUrl);
    return parts.join('|');
  }).join('\n')].join('\n');
const { priv, pubHex } = keypairFromSeed(fs.readFileSync(keyPath, 'utf8'));
const signature = crypto.sign(null, Buffer.from(payload, 'utf8'), priv).toString('base64');
fs.writeFileSync(outPath, JSON.stringify(
  { product: PRODUCT, publishedAt, expiresAt, items, signature }, null, 2) + '\n');
console.log('اتكتب: ' + outPath);
console.log('المفتاح العام المقابل: ' + pubHex);
console.log('صلاحية الملف حتى: ' + expiresAt + ' — جدّد التوقيع قبلها.');
