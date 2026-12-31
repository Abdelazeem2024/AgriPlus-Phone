/**
 * M-009: استلام قديم فيه paidAmount بلا صف دفعة مربوط.
 * رصيد المندوب بيقرا جدول الدفعات بس، فالمدفوع القديم كان بيختفي والرصيد
 * يزيد بقيمته. الترحيل مرة واحدة بمعرّف حتمي (legacy-receipt-payment-<id>)
 * وسطر تدقيق بمعرّف حتمي كمان — إعادة التحميل/الاستيراد ما تكرّرش، وحذف
 * الصف بعد كده بيصفّر paidAmount من مسار الحذف فما بيصحاش تاني.
 * الفرق بس هو اللي بيترحّل: لو فيه دفعات مربوطة جزئيًا، الناقص هو الصف.
 */
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function migrateLegacyReceiptPayments<T extends {
  stockReceipts?: any[]; payments?: any[]; auditLogs?: any[];
}>(input: T): T {
  const receipts = input.stockReceipts || [];
  if (!receipts.length) return input;
  const payments = [...(input.payments || [])];
  const auditLogs = [...(input.auditLogs || [])];
  let changed = false;
  for (const rec of receipts) {
    const paidAmount = round2(Number(rec?.paidAmount) || 0);
    if (!(paidAmount > 0.005) || !rec?.id) continue;
    const legacyId = `legacy-receipt-payment-${rec.id}`;
    if (payments.some(p => p?.id === legacyId)) continue;
    const linkedSum = round2(payments
      .filter(p => p && (p.receiptId === rec.id || p.stockReceiptId === rec.id) && (!p.kind || p.kind === 'cash'))
      .reduce((s, p) => s + (Number(p.amount) || 0), 0));
    const gap = round2(paidAmount - linkedSum);
    if (!(gap > 0.005)) continue;
    // E1037 (يقين أو تأكد): دفعة نقدية غير مربوطة بنفس المندوب
    // والمبلغ والتاريخ ممكن تكون هي مدفوع الاستلام نفسه — خلق صف
    // ترحيل فوقها بيضاعف المدفوع في رصيد المندوب. الغموض ما
    // يتحسمش صامتًا: ما نخلقش صفًا، ورصيد المندوب شايل الدفعة
    // الموجودة أصلًا، والربط الصريح بتأكيد (resolvePaymentReceipt)
    // هو اللي يحسمها عند تعديل الدفعة.
    const ambiguous = payments.some(pay => pay
      && !pay.receiptId && !pay.stockReceiptId
      && (!pay.kind || pay.kind === 'cash')
      && String(pay.representativeId || '') === String(rec.representativeId || '')
      && Math.abs((Number(pay.amount) || 0) - gap) < 0.005
      && String(pay.date || '').slice(0, 10) === String(rec.date || '').slice(0, 10));
    if (ambiguous) continue;
    payments.push({
      id: legacyId,
      receiptId: rec.id,
      representativeId: rec.representativeId || '',
      representativeName: rec.representativeName || '',
      amount: gap,
      date: String(rec.date || ''),
      kind: 'cash',
      notes: 'ترحيل مدفوع استلام قديم بلا صف دفعة (M-009)',
      createdAt: new Date().toISOString()
    });
    const auditId = `legacy-receipt-payment-audit-${rec.id}`;
    if (!auditLogs.some(a => a?.id === auditId)) {
      auditLogs.unshift({
        id: auditId,
        action: 'legacy_receipt_payment_migration',
        entity: 'stockReceipt',
        entityId: rec.id,
        details: `ترحيل مدفوع قديم ${gap} على استلام ${String(rec.id).slice(0, 8)} لصف دفعة مربوط — كان paidAmount بلا صف ورصيد المندوب ناقصه`,
        amount: gap,
        party: rec.representativeName || rec.representativeId || '',
        direction: 'out',
        effectDate: String(rec.date || ''),
        createdAt: new Date().toISOString()
      });
    }
    changed = true;
  }
  if (!changed) return input;
  return { ...input, payments, auditLogs } as T;
}
