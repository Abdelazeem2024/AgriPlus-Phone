import { validateImportData, describeImportProblems } from '../db/importValidation';
import { verifyIntegrity } from './dataIntegrity';
import { repairOrphanProducts, describeRepairedProducts } from './orphanProducts';
/**
 * التحقق من نسخة احتياطية بعد كتابتها
 * ===================================
 * النسخة اللي المحل بيعتمد عليها لازم تتقرأ مرة بعد كتابتها، وإلا يكتشف
 * إنها بايظة في اليوم اللي بيحتاجها. هنا فحص واحد يستخدمه الهاتف والسطح.
 */
export interface BackupCheck {
  ok: boolean;
  message: string;
  /** P-001 (r52): نتيجة فحص البصمة — «مفيش بصمة» مش تعديل */
  hashOk?: boolean;
  counts?: { customers: number; products: number; invoices: number };
}

export function verifyBackupJson(json: string): BackupCheck {
  let parsed: any;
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
  // D-17 (المراجع): الفحص كان سطحي — نسخة فيها صفوف null أو إجمالي "abc" كانت
  // بتعدّي. بنمرّرها على نفس تحقق الاستيراد (D-06) قبل ما نقول إنها سليمة.
  // E1040: نسخة فيها صنف محذوف ومستنداته باقية قابلة للاسترجاع
  // بالإصلاح المعلن عند الاستيراد — فحص النسخة ما يرفضهاش كتالفة.
  const repair = repairOrphanProducts(parsed);
  try {
    const problems = validateImportData(repair.data);
    if (problems.length) {
      return { ok: false, message: `النسخة فيها بيانات غير صالحة: ${describeImportProblems(problems).slice(0, 300)}` };
    }
  } catch (e: any) {
    return { ok: false, message: 'النسخة تعذّر فحصها: ' + String(e && e.message).slice(0, 120) };
  }
  const integrity = verifyIntegrity(parsed);
  if (integrity === 'tampered') {
    return {
      ok: false,
      hashOk: false,
      message: 'النسخة معدَّلة بعد ما اتختمت (بصمتها مش مطابقة لمحتواها) — مش هتستورد. استخدم نسخة أقدم سليمة.'
    };
  }
  return {
    ok: true,
    hashOk: integrity === 'ok',
    message: (integrity === 'ok' ? 'النسخة تُقرأ وبصمتها مطابقة' : 'النسخة تُقرأ (بلا بصمة تحقق)')
      + (repair.repaired.length ? ' — ' + describeRepairedProducts(repair.repaired) : ''),
    counts: {
      customers: parsed.customers.length,
      products: repair.data.products.length,
      invoices: parsed.invoices.length
    }
  };
}
