/**
 * E31 + E64: زرار التصدير بينادي مسار الـPDF الحقيقي في البرنامج (مش طباعة)،
 * واسم الملف مابيتحولش لنص في تذييل الورقة، والشعار بيتهرّب قبل ما يتحط.
 */
import assert from 'node:assert';
import { setupDom } from './lib/harness';

let captured: { html: string; fileName: string } | null = null;
setupDom({
  electron: {
    dbLoad: async () => ({ success: true, data: null }),
    exportHtmlToPdf: async (html: string, fileName: string) => {
      captured = { html, fileName };
      return { success: true, path: '/home/user/rep-statement.pdf' };
    }
  }
});
(globalThis as any).alert = () => {};

const { exportArabicTablePdf } = await import('../../src/lib/pdf');

// 1) الحاسوب: بينادي مسار الـPDF الحقيقي ويرجّع المسار
const res = await exportArabicTablePdf({
  title: 'كشف حساب مندوب — مندوب',
  headers: ['التاريخ', 'النوع', 'مدين'],
  rows: [['2026-12-01', 'استلام', '100.00']],
  fileName: 'rep-statement.pdf',
  companyName: 'شركة المبيدات',
  companyLogo: 'data:image/png;base64,iVBORw0KGgo='
});
assert.ok(captured, 'اتنادى مسار الـPDF في البرنامج (export-html-to-pdf)');
assert.strictEqual(captured!.fileName, 'rep-statement.pdf', 'اسم الملف المطلوب اتمرر للمسار');
assert.strictEqual(res.success, true, 'التصدير رجع نجاح');
assert.strictEqual(res.path, '/home/user/rep-statement.pdf', 'ورجّع مسار الملف المحفوظ');
const html = captured!.html;
assert.ok(html.includes('data:image/png;base64,iVBORw0KGgo='), 'الشعار الصحيح ظاهر في الورقة');
// اسم الملف مش تذييل
const footer = (html.split('class="footer"')[1] || '').split('</div>')[0];
assert.ok(!footer.includes('rep-statement.pdf'), 'اسم الملف مش بيتطبع في تذييل الورقة: ' + footer);

// 2) E64: شعار فيه رموز/وسم ما يكسرش الصفحة ولا بيتحط زي ما هو
captured = null;
await exportArabicTablePdf({
  title: 'كشف حساب',
  headers: ['أ'],
  rows: [['1']],
  fileName: 'x.pdf',
  companyLogo: '"><script>alert(1)</script><img src=x onerror=alert(2)>'
});
assert.ok(captured, 'التصدير اشتغل حتى بشعار غلط');
const bad: string = (captured as any).html;
assert.ok(!bad.includes('onerror=alert(2)') && !bad.includes('<script>alert(1)'), 'الشعار الغلط ماتحطش في الصفحة');
assert.ok(!bad.includes('<img class="logo" src=""><script'), 'مافيش وسم متكوّن من قيمة الشعار');

// 3) شعار عادي فيه علامة تنصيص بيتهرّب
captured = null;
await exportArabicTablePdf({
  title: 'كشف', headers: ['أ'], rows: [['1']], fileName: 'y.pdf',
  companyLogo: 'https://example.com/logo.png" onload="alert(1)'
});
assert.ok(!(captured as any).html.includes('onload="alert(1)"'), 'علامة التنصيص في الشعار بتهرّب');
console.log('PASS E31/E64: تصدير PDF حقيقي على الحاسوب، واسم الملف والشعار ما بيكسروش الورقة');
