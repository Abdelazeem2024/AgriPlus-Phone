/**
 * E421 (AGP-181 · D-NEW-06 · P-008): مسارات التحميل بلا تطبيع وبلا إنقاذ.
 *
 * (أ) مرآة قديمة **ناقصة أقسام** كانت بترجع نص-شكل من `loadData` (مفيش payments/
 *     inventoryLayers/auditLogs/stockMovements) ⇒ أي شاشة بتقرا القسم ده بتقع.
 * (ب) مرآة JSON **صالحة لكن مش كائن** (`[]` · `null` · نص · رقم) كانت بترجع
 *     افتراضي فاضي **بصامت وبلا مفتاح إنقاذ**، وأول حفظة بتمسح الأصل للأبد.
 *
 * الحارس بيقيس: التحميل بيرجّع الشكل الكامل في الحالتين، والشكل الغلط بيتحفظ
 * في مفتاح إنقاذ قبل أي كتابة.
 */
import assert from 'node:assert';
import { setupDom, makeData, STORAGE_KEY } from './lib/harness';

const ARRAYS = ['customers', 'representatives', 'products', 'invoices', 'collections', 'returns',
  'stockReceipts', 'representativeReturns', 'payments', 'stockMovements', 'openingStockDocs',
  'inventoryLayers', 'auditLogs'];

// ── (أ) مرآة قديمة ناقصة أقسام ──
const legacy: any = makeData({});
for (const k of ['payments', 'openingStockDocs', 'inventoryLayers', 'auditLogs', 'stockMovements']) delete legacy[k];
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(legacy) } });
const storage: any = await import('../../src/db/storage');
const loaded = storage.loadData();
const missing = ARRAYS.filter(k => !Array.isArray((loaded as any)[k]));
assert.deepStrictEqual(missing, [],
  'التحميل لازم يرجّع كل الأقسام كمصفوفات — الناقص: ' + JSON.stringify(missing));

// ── (ب) JSON صالح لكن مش كائن: إنقاذ + شكل كامل ──
for (const bad of ['[]', 'null', '"نص"', '42']) {
  setupDom({ storage: { [STORAGE_KEY]: bad } });
  const s2: any = await import('../../src/db/storage');
  // الكاش في الذاكرة بيفضل من الحالة اللي قبلها — بنصفّره عشان كل حالة تتحمّل من
  // القرص فعلاً (ده استخدام للدالة العامة اللي البرنامج بيستخدمها في الـrollback)
  s2.restoreMemoryCache(undefined);
  const d = s2.loadData();
  const missing2 = ARRAYS.filter(k => !Array.isArray((d as any)[k]));
  assert.deepStrictEqual(missing2, [], `مرآة=${bad}: لازم ترجع شكلاً كاملاً — الناقص ${JSON.stringify(missing2)}`);
  const keys: string[] = [];
  for (let i = 0; i < (globalThis as any).localStorage.length; i++) {
    const k = (globalThis as any).localStorage.key(i);
    if (k && /corrupt|إنقاذ|rescue/i.test(k)) keys.push(k);
  }
  assert.ok(keys.length > 0, `مرآة=${bad}: لازم تتحفظ نسخة إنقاذ قبل أي كتابة (مفيش أي مفتاح إنقاذ)`);
  assert.strictEqual((globalThis as any).localStorage.getItem(keys[0]), bad,
    `مرآة=${bad}: ومفتاح الإنقاذ شايل النص الأصلي بالحرف`);
}

console.log('PASS e421: التحميل بيطبّع الشكل القديم، والشكل الغلط بيتحفظ في نسخة إنقاذ قبل أي كتابة');
