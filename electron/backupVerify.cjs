/**
 * التحقق من نسخة احتياطية بعد كتابتها (نسخة العملية الرئيسية)
 * نفس فحص src/lib/backupVerify.ts بالضبط.
 */
'use strict';

// D-17 (r46): نفس قواعد الهاتف بالحرف. الملف المولَّد من `src/db/importValidation.ts`
// بـ`tools/build-import-rules.mjs` — نسخة واحدة، والحارس e356 بيقارن البايتات.
let importRules = null;
try {
  importRules = require('../shared/importRules.cjs');
} catch (err) {
  console.error('shared/importRules.cjs مش موجود — التحقق الكامل مش متاح:', err && err.message);
}

function verifyBackupJson(json) {
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, message: 'النسخة غير قابلة للقراءة (JSON تالف)' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, message: 'النسخة ليس فيها كائن بيانات' };
  }
  for (const field of ['customers', 'products', 'invoices']) {
    if (!Array.isArray(parsed[field])) {
      return { ok: false, message: `النسخة ناقصة: ${field} غير موجود` };
    }
  }
  // نفس الفحص الكامل اللي الهاتف بيعمله (روابط يتيمة، مبالغ سالبة، تواريخ، بنود…)
  // E1040: صنف محذوف مستنداته باقية يُصلَح عند الاستيراد، فالفحص
  // هنا يحكم على الشكل بعد الإصلاح زي الهاتف بالحرف.
  let effective = parsed;
  let repaired = [];
  if (importRules && typeof importRules.repairOrphanProducts === 'function') {
    const repair = importRules.repairOrphanProducts(parsed);
    effective = repair.data;
    repaired = repair.repaired || [];
  }
  if (importRules && typeof importRules.validateImportData === 'function') {
    const problems = importRules.validateImportData(effective);
    if (problems && problems.length) {
      const message = importRules.describeImportProblems
        ? importRules.describeImportProblems(problems)
        : (problems[0] && problems[0].message) || 'النسخة مش صالحة';
      return { ok: false, message, problems };
    }
  }
  return {
    ok: true,
    message: 'النسخة تُقرأ' + (repaired.length && importRules.describeRepairedProducts
      ? ' — ' + importRules.describeRepairedProducts(repaired) : ''),
    counts: {
      customers: parsed.customers.length,
      products: effective.products.length,
      invoices: parsed.invoices.length
    }
  };
}

module.exports = { verifyBackupJson };
