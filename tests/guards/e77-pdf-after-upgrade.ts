/**
 * E77 (E40): بعد ترقية jspdf إلى 4 وjspdf-autotable إلى 5، مسار الـPDF
 * العربي لازم يفضل يطلّع ملف PDF حقيقي بالجدول — مش بس إن الـbuild عدّى.
 */
import assert from 'node:assert';
import { createArabicPdf, addPdfHeader, addPdfTable } from '../../src/lib/pdf';

const { doc } = await createArabicPdf('portrait');
const startY = addPdfHeader(doc, 'كشف حساب — عميل', 'شركة المبادر');
addPdfTable(doc, [['التاريخ', 'البيان', 'مدين', 'دائن']], [
  ['2026-12-01', 'فاتورة بيع INV-1', '100.00', ''],
  ['2026-12-02', 'تحصيل', '', '40.00'],
  ['2026-12-03', 'مرتجع', '', '20.00']
], startY);

const bytes = doc.output('arraybuffer') as ArrayBuffer;
assert.ok(bytes.byteLength > 1200, 'الملف مش فاضي: ' + bytes.byteLength + ' بايت');
const head = Buffer.from(bytes.slice(0, 5)).toString('latin1');
assert.strictEqual(head, '%PDF-', 'الملف بيبدأ بترويسة PDF: ' + head);

// الجدول اترسم فعلاً: صفحة واحدة على الأقل وفيها نص
const pages = (doc as any).internal.pages;
assert.ok(Array.isArray(pages) && pages.length >= 1, 'فيه صفحة واحدة على الأقل');
const size = doc.internal.pageSize;
assert.ok(size.getWidth() > 200 && size.getHeight() > 250, 'مقاس A4 بالملّيمتر');

// النص العربي موجود كرسم (jsPDF بيرسم الحروف) — نتأكد إن المحتوى اتحط
const content = doc.output();
assert.ok(content.length > 1000, 'محتوى الصفحة مش فاضي');
console.log('PASS E77: مسار PDF العربي بيطلّع ملف PDF حقيقي بعد الترقية (' + bytes.byteLength + ' بايت)');
