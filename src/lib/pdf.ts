/**
 * تصدير تقارير عربية واضحة عبر نافذة طباعة HTML (أفضل جودة للعربية)
 * + دعم jsPDF احتياطي
 */
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

import { isCapacitorNative } from '../db/capacitorDb';
import { Encoding } from '@capacitor/filesystem';
import { sanitizeExportFilename, writeAndShareExportFile } from './shareIo';
import { appAlert } from './dialogs';
import { localDateString, formatDate, formatQuantity } from './utils';
import { sanitizeLogoSource } from './imageSources';

export function rtl(text: string | number | null | undefined): string {
  if (text == null) return '';
  return String(text);
}

export interface PrintReportOptions {
  title: string;
  companyName?: string;
  companyPhone?: string;
  /** شعار المحل بصيغة Base64 (data URL كاملة، مثال: "data:image/png;base64,...") — اختياري */
  companyLogo?: string;
  subtitle?: string;
  headers: string[];
  rows: (string | number)[][];
  footerNote?: string;
  orientation?: 'portrait' | 'landscape';
}

/** يبني نص HTML الكامل للتقرير — مستخرَج كدالة مستقلة لإعادة استخدامه في
 * مسار الطباعة (سطح المكتب) ومسار المشاركة (الهاتف) بنفس التصميم بالضبط */
/**
 * الشعار بيتحط في الصفحة كـsrc — لازم يكون صورة معروفة وبعد تهريب الحروف،
 * وإلا قيمة فيها علامة تنصيص أو وسم بتكسر الصفحة اللي بتتطبع (E64).
 */
function safeImageSrc(value: string | undefined): string {
  // القرار كله جوه sanitizeLogoSource — مفيش regex مصادر تاني هنا (E42)
  const v = sanitizeLogoSource(value);
  if (!v) return '';
  return escapeHtml(v).replace(/[\r\n]/g, '');
}

function buildReportHtml(opts: PrintReportOptions, autoPrint: boolean): string {
  const company = opts.companyName || '';
  const phone = opts.companyPhone || '';
  const thead = opts.headers.map(h => `<th>${escapeHtml(String(h))}</th>`).join('');
  const tbody = opts.rows.map(r =>
    `<tr>${r.map(c => `<td>${escapeHtml(String(c ?? ''))}</td>`).join('')}</tr>`
  ).join('');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(opts.title)}</title>
<style>
  @page { margin: 15mm; }
  * { box-sizing: border-box; }
  body {
    font-family: "Segoe UI", Tahoma, "Noto Naskh Arabic", Arial, sans-serif;
    direction: rtl;
    color: #0f172a;
    margin: 0;
    padding: 16px;
    font-size: 13px;
  }
  .header { text-align: center; margin-bottom: 18px; border-bottom: 2px solid #059669; padding-bottom: 12px; }
  .header .logo { max-width: 90px; max-height: 90px; margin: 0 auto 8px; display: block; object-fit: contain; }
  .header h1 { margin: 0 0 4px; font-size: 20px; color: #0f172a; }
  .header .phone { color: #334155; font-size: 13px; margin: 2px 0; }
  .header .title { font-size: 16px; font-weight: 700; color: #059669; margin-top: 8px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: right; }
  th { background: #059669; color: #fff; font-weight: 600; }
  tr:nth-child(even) { background: #f8fafc; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  .footer { margin-top: 16px; font-size: 11px; color: #64748b; text-align: center; }
  @media print {
    body { padding: 0; }
    .no-print { display: none; }
  }
</style>
</head>
<body>
  <div class="header">
    ${safeImageSrc(opts.companyLogo) ? `<img class="logo" src="${safeImageSrc(opts.companyLogo)}" alt="شعار المحل" />` : ''}
    ${company ? `<h1>${escapeHtml(company)}</h1>` : ''}
    ${phone ? `<div class="phone">${escapeHtml(phone.startsWith('هاتف') ? phone : 'هاتف: ' + phone)}</div>` : ''}
    <div class="title">${escapeHtml(opts.title)}</div>
    ${opts.subtitle && opts.subtitle !== phone ? `<div class="phone">${escapeHtml(opts.subtitle)}</div>` : ''}
  </div>
  <table>
    <thead><tr>${thead}</tr></thead>
    <tbody>${tbody || '<tr><td colspan="99">لا توجد بيانات</td></tr>'}</tbody>
  </table>
  <div class="footer">${escapeHtml(opts.footerNote || (company || 'أجري بلس') + ' — ' + new Date().toLocaleString('ar-EG'))}</div>
  ${autoPrint ? `<script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 250);
    };
  </script>` : ''}
</body>
</html>`;
}

/**
 * U-083: PDF عربي حقيقي على الهاتف (مش HTML باسم PDF).
 *
 * jsPDF + الخط العربي المضمَّن أصلًا في المشروع (NotoNaskhArabic). ملحوظتان
 * مقاستين بالتجربة والرسم الفعلي:
 *  1) jspdf-autotable بيكسر العربية (عناوين مشوّهة وترتيب معكوس) — الجدول
 *     بيترسم يدويًا هنا بـdoc.text لكل خلية.
 *  2) خط Noto ده عربي فقط: مفيهوش حروف لاتينية ولا - % ( ) — أي مقطع
 *     لاتيني/رقمي بيترسم بخط Helvetica المدمج، والمقاطع بتتلاين من اليمين
 *     بترتيبها المنطقي، وعلامات الترقيم المحايدة بتتعكس وتتقلب أقواسها.
 *     كده «فاتورة رقم 123 بتاريخ 2026-12-01 بمبلغ 1,250.00 ج.م» بتطلع سليمة.
 */

/** نقطة حقن تحميل الخط — الحارس بيبدّلها بقراءة ملف، زي shareIo بالظبط */
async function loadFontAsset(bold: boolean): Promise<string> {
  const mod: any = bold
    ? await import('../assets/fonts/NotoNaskhArabic-Bold.ttf')
    : await import('../assets/fonts/NotoNaskhArabic-Regular.ttf');
    const url = mod?.default || mod;
    const res = await fetch(url);
    if (!res.ok) throw new Error('تعذّر تحميل خط التقرير');
    const buf = new Uint8Array(await res.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) {
      bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    }
    return btoa(bin);
}

export const pdfFontIo = {
  loadBase64: () => loadFontAsset(false),
  // M-076: وزن عريض حقيقي (Noto Naskh Arabic Bold، OFL، مصغّر ٨٥ك.ب)
  loadBoldBase64: () => loadFontAsset(true)
};

let arabicFontPromise: Promise<string> | null = null;
function loadArabicFontBase64(): Promise<string> {
  if (!arabicFontPromise) {
    arabicFontPromise = pdfFontIo.loadBase64().catch(e => {
      arabicFontPromise = null;
      throw e;
    });
  }
  return arabicFontPromise;
}

let arabicBoldPromise: Promise<string | null> | null = null;
function loadArabicBoldBase64(): Promise<string | null> {
  if (!arabicBoldPromise) {
    // فشل العريض ما يوقفش التقرير — يرجع للعادي
    arabicBoldPromise = pdfFontIo.loadBoldBase64().catch(() => null);
  }
  return arabicBoldPromise;
}

/** خلية فلوس/رقم: عرضها الكامل محمي وما بتتقطعش على سطرين (M-063) */
export function isMoneyCell(text: string): boolean {
  const t = String(text ?? '').trim();
  if (!t) return false;
  if (/ج\.م|ر\.س|د\.ك|جنيه/.test(t) && /[0-9٠-٩]/.test(t)) return true;
  return /^[\u2066\u2069+-]?[0-9٠-٩][0-9٠-٩.,٫٬\s]*$/.test(t);
}

/**
 * M-063: توزيع عروض الأعمدة بحد أدنى محمي — عمود التفاصيل بيضغط،
 * وأعمدة الفلوس ما بتنزلش عن عرض أوسع مبلغ فيها.
 */
export function allocateColumnWidths(desired: number[], mins: number[], availW: number): number[] {
  const n = desired.length;
  if (!n) return [];
  const desiredSum = desired.reduce((a, b) => a + b, 0);
  if (desiredSum <= availW) return desired.map(w => (availW * w) / desiredSum);
  const minSum = mins.reduce((a, b) => a + b, 0);
  if (minSum >= availW) return mins.map(w => (availW * w) / minSum);
  const extra = availW - minSum;
  const flex = desired.map((w, i) => Math.max(0, w - mins[i]));
  const flexSum = flex.reduce((a, b) => a + b, 0) || 1;
  return mins.map((m, i) => m + (extra * flex[i]) / flexSum);
}

type TextSegment = { t: 'ar' | 'ltr' | 'neu'; s: string };
const ARABIC_CHAR = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

function textSegments(s: string): TextSegment[] {
  const runs: TextSegment[] = [];
  for (const ch of String(s)) {
    const t = ARABIC_CHAR.test(ch) ? 'ar' : /[A-Za-z0-9]/.test(ch) ? 'ltr' : 'neu';
    if (runs.length && runs[runs.length - 1].t === t) runs[runs.length - 1].s += ch;
    else runs.push({ t, s: ch });
  }
  // محايد بين مقطعين من نفس النوع بيندمج معاهم (تاريخ/رقم عشري/اسم لاتيني)،
  // لكن علامة ترقيم بين عربيين لازم تفضل مقطع لوحدها: خط Noto مفيهوش
  // الأقواس والتعجب، ودمجها بيخفيها أو يعكس مكانها.
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < runs.length; i++) {
      if (runs[i].t !== 'neu') continue;
      const prev = runs[i - 1];
      const next = runs[i + 1];
      const soft = /^[\s.\u060C\u061B\u061F]+$/.test(runs[i].s);
      const hasArabic = runs.some(r => r.t === 'ar');
      if (prev && next && prev.t === next.t && (prev.t === 'ltr' || soft)) {
        prev.s += runs[i].s + next.s;
        runs.splice(i, 2);
        changed = true;
        break;
      }
      if (!hasArabic && !prev && next) {
        next.s = runs[i].s + next.s;
        runs.splice(i, 1);
        changed = true;
        break;
      }
      if (!hasArabic && prev && !next) {
        prev.s += runs[i].s;
        runs.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return runs;
}

function segmentText(seg: TextSegment): string {
  if (seg.t !== 'neu') return seg.s;
  // مقطع محايد في سطر عربي: ترتيبه البصري معكوس، والأقواس بتتقلب
  return [...seg.s].reverse().join('')
    .replace(/\(/g, '\uE000').replace(/\)/g, '(').replace(/\uE000/g, ')')
    .replace(/\[/g, '\uE001').replace(/\]/g, '[').replace(/\uE001/g, ']');
}

function setSegmentFont(doc: jsPDF, seg: TextSegment, size: number, bold: boolean) {
  doc.setFontSize(size);
  if (seg.t === 'ar') doc.setFont('NotoNaskhArabic', bold ? 'bold' : 'normal');
  else doc.setFont('helvetica', bold ? 'bold' : 'normal');
}

function rtlTextWidth(doc: jsPDF, s: string, size: number, bold = false): number {
  return textSegments(s).reduce((w, seg) => {
    setSegmentFont(doc, seg, size, bold);
    return w + doc.getTextWidth(segmentText(seg));
  }, 0);
}

/** يرسم سطرًا عربيًا مختلطًا محاذيًا لليمين عند rightX، ويرجّع عرضه */
function drawRtlText(
  doc: jsPDF, s: string, rightX: number, y: number,
  size: number, bold = false, color: [number, number, number] = [15, 23, 42]
): number {
  doc.setTextColor(color[0], color[1], color[2]);
  let x = rightX;
  for (const seg of textSegments(s)) {
    setSegmentFont(doc, seg, size, bold);
    const txt = segmentText(seg);
    const w = doc.getTextWidth(txt);
    if (txt.trim()) doc.text(txt, x, y, { align: 'right' });
    x -= w;
  }
  return rightX - x;
}

function drawCenteredRtlText(
  doc: jsPDF, s: string, centerX: number, y: number,
  size: number, bold = false, color: [number, number, number] = [15, 23, 42]
) {
  const w = rtlTextWidth(doc, s, size, bold);
  drawRtlText(doc, s, centerX + w / 2, y, size, bold, color);
}

function wrapRtlText(doc: jsPDF, s: string, maxWidth: number, size: number, bold = false): string[] {
  const lines: string[] = [];
  for (const paragraph of String(s ?? '').split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let line = '';
    for (let word of words) {
      // كلمة أطول من العمود (رقم/اسم بلا مسافات) بتتقصّ حروفًا بدل ما تفيض
      while (rtlTextWidth(doc, word, size, bold) > maxWidth && word.length > 1) {
        let cut = word.length - 1;
        while (cut > 1 && rtlTextWidth(doc, word.slice(0, cut), size, bold) > maxWidth) cut--;
        if (line) { lines.push(line); line = ''; }
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      const candidate = line ? `${line} ${word}` : word;
      if (line && rtlTextWidth(doc, candidate, size, bold) > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : [''];
}

export interface ArabicPdfResult { base64: string; pages: number; orientation: 'portrait' | 'landscape' }

/** يبني ملف PDF حقيقي (base64) من نفس بيانات التقرير — بلا أي مساس بالحسابات */
export async function buildArabicPdfBase64(
  opts: PrintReportOptions & { orientation?: 'portrait' | 'landscape' }
): Promise<ArabicPdfResult> {
  const fontBase64 = await loadArabicFontBase64();
  const boldBase64 = await loadArabicBoldBase64();
  const headers = (opts.headers?.length ? opts.headers : ['']).map(h => String(h ?? ''));
  const rows = (opts.rows || []).map(r => headers.map((_, i) => String(r?.[i] ?? '')));
  const orientation = opts.orientation || (headers.length >= 7 ? 'landscape' : 'portrait');

  const build = (totalPages: number | null): { doc: jsPDF; pages: number } => {
    const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
    doc.addFileToVFS('NotoNaskhArabic-Regular.ttf', fontBase64);
    doc.addFont('NotoNaskhArabic-Regular.ttf', 'NotoNaskhArabic', 'normal');
    // M-076: وزن عريض حقيقي للعناوين؛ لو تحميله فشل، العادي بديل آمن
    if (boldBase64) {
      doc.addFileToVFS('NotoNaskhArabic-Bold.ttf', boldBase64);
      doc.addFont('NotoNaskhArabic-Bold.ttf', 'NotoNaskhArabic', 'bold');
    } else {
      doc.addFont('NotoNaskhArabic-Regular.ttf', 'NotoNaskhArabic', 'bold');
    }

    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 12;
    const availW = pageW - margin * 2;
    const cellPadX = 1.8;
    const cellPadY = 1.4;
    const sample = rows.slice(0, 300);
    // M-063: حد أدنى محمي لأعمدة الفلوس/التاريخ، والتفاصيل هي اللي تضغط.
    // لو الحدود ما وسعتش، الخط بيصغر درجة بدل ما المبلغ يتقطع سطرين.
    const measure = (size: number) => {
      const desired: number[] = [];
      const mins: number[] = [];
      headers.forEach((h, i) => {
        let w = rtlTextWidth(doc, h, size, true);
        let moneyW = 0;
        for (const r of sample) {
          const cw = rtlTextWidth(doc, r[i], size);
          w = Math.max(w, Math.min(cw, 58));
          if (isMoneyCell(r[i])) moneyW = Math.max(moneyW, cw);
        }
        desired.push(Math.max(w + cellPadX * 2 + 1, 13));
        mins.push(moneyW > 0
          ? Math.max(moneyW, rtlTextWidth(doc, h, size, true)) + cellPadX * 2 + 1
          : 13);
      });
      return { desired, mins };
    };
    let tableSize = headers.length >= 7 ? 9.5 : 10.5;
    let { desired, mins } = measure(tableSize);
    while (mins.reduce((a, b) => a + b, 0) > availW && tableSize > 8) {
      tableSize -= 0.5;
      ({ desired, mins } = measure(tableSize));
    }
    const lineH = tableSize * 0.46;
    const colW = allocateColumnWidths(desired, mins, availW);
    // أول عمود في البيانات هو الأيمن في الورقة (RTL)
    const colRight: number[] = [];
    {
      let x = pageW - margin;
      for (let i = 0; i < headers.length; i++) { colRight.push(x); x -= colW[i]; }
    }

    let page = 1;
    const drawFooter = () => {
      // M-075: تذييل عربي — اسم المحل وتاريخ عربي بنفس صيغة التقرير
      const note = opts.footerNote || `${opts.companyName || 'أجري بلس'} — ${formatDate(new Date())}`;
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.2);
      doc.line(margin, pageH - 14, pageW - margin, pageH - 14);
      const noteLines = wrapRtlText(doc, note, availW - 30, 8.5).slice(0, 2);
      noteLines.forEach((l, i) => drawRtlText(doc, l, pageW - margin, pageH - 10 + i * 3.8, 8.5, false, [100, 116, 139]));
      const pageLabel = totalPages ? `صفحة ${formatQuantity(page)} من ${formatQuantity(totalPages)}` : `صفحة ${formatQuantity(page)}`;
      drawRtlText(doc, pageLabel, margin + rtlTextWidth(doc, pageLabel, 8.5), pageH - 10, 8.5, false, [100, 116, 139]);
    };

    let y = margin;
    // M-066: ترويسة في كل صفحة — الأولى كاملة (شعار/محل/عنوان)،
    // واللي بعدها مختصرة باسم المحل والعنوان والفترة عشان أي ورقة
    // لوحدها تتعرف هي بتاعة مين وإيه.
    const drawPageHeader = (first: boolean) => {
      y = margin;
      if (!first) {
        if (opts.companyName) {
          y += 5;
          drawCenteredRtlText(doc, opts.companyName, pageW / 2, y, 12, true);
          y += 1.5;
        }
        for (const l of wrapRtlText(doc, opts.title || 'تقرير', availW, 11, true).slice(0, 2)) {
          y += 5;
          drawCenteredRtlText(doc, l, pageW / 2, y, 11, true, [5, 150, 105]);
        }
        const sub = [opts.companyPhone ? (opts.companyPhone.startsWith('هاتف') ? opts.companyPhone : `هاتف: ${opts.companyPhone}`) : '',
          (opts.subtitle && opts.subtitle !== opts.companyPhone) ? opts.subtitle : ''].filter(Boolean).join(' | ');
        if (sub) {
          for (const l of wrapRtlText(doc, sub, availW, 9.5).slice(0, 2)) {
            y += 4.6;
            drawCenteredRtlText(doc, l, pageW / 2, y, 9.5, false, [51, 65, 85]);
          }
        }
        y += 3;
        doc.setDrawColor(5, 150, 105);
        doc.setLineWidth(0.6);
        doc.line(margin, y, pageW - margin, y);
        y += 4;
        return;
      }
      // ── الترويسة الكاملة (أول صفحة) ──
      const logo = safeImageSrc(opts.companyLogo);
      if (logo && (['png','jpeg','jpg'].some(ext => logo.toLowerCase().startsWith('data:' + 'image/' + ext + ';base64,')))) {
        try {
          const props = doc.getImageProperties(logo);
          const h = Math.min(20, (30 * props.height) / Math.max(props.width, 1));
          const w = (h * props.width) / Math.max(props.height, 1);
          doc.addImage(logo, logo.toLowerCase().includes('png') ? 'PNG' : 'JPEG', (pageW - w) / 2, y, w, h);
          y += h + 3;
        } catch { /* شعار تالف ما يوقفش التقرير */ }
      }
      if (opts.companyName) {
        y += 6;
        drawCenteredRtlText(doc, opts.companyName, pageW / 2, y, 16, true);
        y += 2;
      }
      const subLines: string[] = [];
      if (opts.companyPhone) subLines.push(opts.companyPhone.startsWith('هاتف') ? opts.companyPhone : `هاتف: ${opts.companyPhone}`);
      if (opts.subtitle && opts.subtitle !== opts.companyPhone) subLines.push(opts.subtitle);
      for (const sub of subLines) {
        for (const l of wrapRtlText(doc, sub, availW, 11)) {
          y += 5.2;
          drawCenteredRtlText(doc, l, pageW / 2, y, 11, false, [51, 65, 85]);
        }
      }
      y += 7.5;
      for (const l of wrapRtlText(doc, opts.title || 'تقرير', availW, 14, true)) {
        drawCenteredRtlText(doc, l, pageW / 2, y, 14, true, [5, 150, 105]);
        y += 6.5;
      }
      doc.setDrawColor(5, 150, 105);
      doc.setLineWidth(0.6);
      doc.line(margin, y, pageW - margin, y);
      y += 4;

    };
    drawPageHeader(true);

    const drawHeaderRow = () => {
      const wrapped = headers.map((h, i) => wrapRtlText(doc, h, colW[i] - cellPadX * 2, tableSize, true));
      const h = Math.max(...wrapped.map(l => l.length)) * lineH + cellPadY * 2;
      doc.setFillColor(5, 150, 105);
      doc.rect(margin, y, availW, h, 'F');
      wrapped.forEach((lines, i) => {
        lines.forEach((l, li) => {
          drawRtlText(doc, l, colRight[i] - cellPadX, y + cellPadY + lineH * (li + 0.82), tableSize, true, [255, 255, 255]);
        });
      });
      y += h;
    };

    drawHeaderRow();
    if (!rows.length) {
      // M-074: «لا توجد بيانات» ممتدة على عرض الجدول كله ومتوسطة
      const h = lineH + cellPadY * 2;
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.15);
      doc.rect(margin, y, availW, h, 'S');
      drawCenteredRtlText(doc, 'لا توجد بيانات', pageW / 2, y + cellPadY + lineH * 0.82, tableSize, false, [100, 116, 139]);
      y += h;
    }
    rows.forEach((row, ri) => {
      const wrapped = row.map((c, i) => wrapRtlText(doc, c, colW[i] - cellPadX * 2, tableSize));
      const h = Math.max(...wrapped.map(l => l.length)) * lineH + cellPadY * 2;
      if (y + h > pageH - 17) {
        drawFooter();
        doc.addPage();
        page++;
        drawPageHeader(false);
        drawHeaderRow();
      }
      if (ri % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, availW, h, 'F');
      }
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.15);
      doc.rect(margin, y, availW, h, 'S');
      for (let i = 1; i < headers.length; i++) doc.line(colRight[i], y, colRight[i], y + h);
      wrapped.forEach((lines, i) => {
        lines.forEach((l, li) => {
          drawRtlText(doc, l, colRight[i] - cellPadX, y + cellPadY + lineH * (li + 0.82), tableSize);
        });
      });
      y += h;
    });
    drawFooter();
    return { doc, pages: page };
  };

  // مرور أول لعدّ الصفحات، وتاني لكتابة «صفحة X من Y» صح
  const first = build(null);
  const { doc, pages } = build(first.pages);
  const base64 = doc.output('datauristring').split(',')[1] || '';
  if (!base64) throw new Error('تعذّر إنشاء ملف PDF');
  return { base64, pages, orientation };
}

function reportPdfFilename(opts: PrintReportOptions, fileName?: string): string {
  const raw = fileName || `${(opts.title || 'تقرير').replace(/[^\u0600-\u06FFa-zA-Z0-9]+/g, '-')}-${localDateString()}.pdf`;
  // E974: التعقيم المركزي واحد لكل حفظ/تصدير — اسم فيه ../ أو مسار كامل
  // (زي اسم مندوب داخل اسم الملف) بيبقى اسم ملف بس، وبعدين بنثبّت .pdf.
  const safe = sanitizeExportFilename(raw, 'تقرير.pdf');
  const withExt = /\.pdf$/i.test(safe) ? safe : `${safe.replace(/\.[^.]+$/, '')}.pdf`;
  const chars = Array.from(withExt);
  return chars.length > 90 ? `${chars.slice(0, 86).join('').replace(/[. ]+$/, '')}.pdf` : withExt;
}

/** طباعة / حفظ PDF بوضوح عربي كامل */
export function printRtlReport(opts: PrintReportOptions) {
  if (isCapacitorNative()) {
    // U-083: على الهاتف PDF حقيقي (jsPDF + خط عربي مضمَّن) بيتكتب عبر
    // Filesystem ويتشارك بقائمة أندرويد — window.print() غير موثوقة في
    // WebView، وملف HTML باسم PDF كان وعدًا كاذبًا على الزرار.
    exportReportMobile(opts).then(res => {
      if (!res.success && !res.canceled) {
        appAlert('تعذّر تصدير التقرير: ' + (res.message || 'خطأ غير معروف'));
      }
    }).catch(err => {
      console.error('Mobile report export failed', err);
      appAlert('تعذّر تصدير التقرير: ' + (err?.message || 'خطأ غير معروف'));
    });
    return;
  }

  const html = buildReportHtml(opts, true);
  const w = window.open('', '_blank');
  if (!w) {
    appAlert('اسمح بالنوافذ المنبثقة لتصدير التقرير');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}

/**
 * مسار الهاتف: PDF حقيقي في Documents/AgriPlus/ (جذر FileProvider المعلَن)
 * ثم قائمة المشاركة. لو الكتابة في المستندات العامة اترفضت (قيود تخزين
 * أندرويد الحديث) بنقع على كاش التطبيق shared/ المعلَن هو كمان — من غير ما
 * صاحب المحل يعمل أي خطوة زيادة. إلغاء المشاركة مش خطأ ومش بيجرّب تاني.
 * ولو توليد الـPDF نفسه فشل، البديل HTML بتسمية صادقة في الرسالة، وبنفس
 * سقوط الكاش لو كتابة المستندات اترفضت (E974).
 */
// M-082: قفل ضد الدوسة المزدوجة — تصدير واحد في المرة
let exportInFlight = false;
export function isReportExportInFlight(): boolean { return exportInFlight; }

async function exportReportMobile(
  opts: PrintReportOptions,
  fileName?: string
): Promise<{ success: boolean; canceled?: boolean; message?: string; format?: 'pdf' | 'html' }> {
  if (exportInFlight) return { success: false, canceled: true, message: 'جاري التصدير' };
  exportInFlight = true;
  try {
    return await exportReportMobileInner(opts, fileName);
  } finally {
    exportInFlight = false;
  }
}

async function exportReportMobileInner(
  opts: PrintReportOptions,
  fileName?: string
): Promise<{ success: boolean; canceled?: boolean; message?: string; format?: 'pdf' | 'html' }> {
  const filename = reportPdfFilename(opts, fileName);
  let pdfFailure: string | undefined;
  try {
    const { base64 } = await buildArabicPdfBase64(opts);
    const res = await writeAndShareExportFile({
      filename,
      data: base64,
      preferDocuments: true,
      title: opts.title,
      text: 'تقرير PDF من Agri Plus',
      dialogTitle: 'مشاركة التقرير PDF'
    });
    if (res.success) return { success: true, format: 'pdf' };
    if (res.canceled) return { success: false, canceled: true, format: 'pdf' };
    pdfFailure = res.message;
  } catch (e: any) {
    pdfFailure = e?.message || 'خطأ غير معروف أثناء إنشاء ملف PDF';
  }

  // بديل أخير بتسمية صادقة: HTML مش PDF، والرسالة بتقول كده صراحة.
  // نفس مسار الكتابة المركزي: Documents/AgriPlus/ الأول، وكاش shared/
  // المعلَن لو الكتابة اترفضت — مش Documents بس زي قبل E974.
  const htmlName = filename.replace(/\.pdf$/i, '.html');
  const htmlRes = await writeAndShareExportFile({
    filename: htmlName,
    data: buildReportHtml(opts, false),
    encoding: Encoding.UTF8,
    preferDocuments: true,
    title: opts.title,
    text: 'تقرير HTML من Agri Plus — افتحه في المتصفح للطباعة أو الحفظ كـ PDF',
    dialogTitle: 'مشاركة التقرير HTML'
  });
  if (htmlRes.success) {
    appAlert('تعذّر إنشاء ملف PDF على الجهاز، فتمت مشاركة التقرير كملف HTML بدلًا منه — افتحه في المتصفح للطباعة أو الحفظ كـ PDF.');
    return { success: true, format: 'html' };
  }
  if (htmlRes.canceled) return { success: false, canceled: true, format: 'html' };
  return {
    success: false,
    message: htmlRes.message || pdfFailure || 'خطأ غير معروف أثناء تصدير التقرير'
  };
}


function escapeHtml(s: string) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** توافق مع الاستدعاءات القديمة */
export async function createArabicPdf(_orientation: 'portrait' | 'landscape' = 'portrait') {
  const doc = new jsPDF({ orientation: _orientation, unit: 'mm', format: 'a4' });
  return { doc, hasFont: false };
}

export function addPdfHeader(doc: jsPDF, title: string, companyName?: string, y = 14) {
  doc.setFontSize(14);
  doc.text(String(companyName || ''), doc.internal.pageSize.getWidth() / 2, y, { align: 'center' });
  doc.setFontSize(12);
  doc.text(String(title), doc.internal.pageSize.getWidth() / 2, y + 8, { align: 'center' });
  return y + 16;
}

export function addPdfTable(
  doc: jsPDF,
  head: string[][],
  body: (string | number)[][],
  startY: number,
  _ltrColumns?: number[]
) {
  autoTable(doc, {
    head,
    body: body.map(r => r.map(c => String(c ?? ''))),
    startY,
    styles: { fontSize: 9, halign: 'right', cellPadding: 2 },
    headStyles: { fillColor: [5, 150, 105], textColor: 255, halign: 'right' },
    margin: { left: 10, right: 10 }
  });
}

export async function exportPdf(opts: {
  title: string;
  companyName?: string;
  subtitle?: string;
  companyPhone?: string;
  companyLogo?: string;
  head: string[];
  body: (string | number)[][];
  filename?: string;
  orientation?: 'portrait' | 'landscape';
  ltrColumns?: number[];
}) {
  // استخدم الطباعة HTML لضمان وضوح العربية
  printRtlReport({
    title: opts.title,
    companyName: opts.companyName,
    companyPhone: opts.companyPhone || opts.subtitle,
    companyLogo: opts.companyLogo,
    subtitle: opts.subtitle,
    headers: opts.head,
    rows: opts.body,
    footerNote: opts.filename || undefined
  });
}


/**
 * تصدير جدول عربي إلى PDF حقيقي (E31).
 * على الحاسوب: ننادي مسار الـPDF في البرنامج نفسه (export-html-to-pdf) اللي
 * بيفتح «اختر مكان الحفظ» ويرجّع المسار — مش نافذة طباعة، واسم الملف مش
 * بيتحول لنص في تذييل الورقة.
 * على الهاتف (U-083): PDF حقيقي بـjsPDF والخط العربي المضمَّن، بيتكتب
 * Filesystem ويتشارك — زرار «تصدير PDF» بقى صادق على المنصتين.
 */
export async function exportArabicTablePdf(opts: {
  title: string;
  headers: string[];
  rows: (string | number)[][];
  fileName?: string;
  companyName?: string;
  companyPhone?: string;
  companyLogo?: string;
  subtitle?: string;
  orientation?: 'portrait' | 'landscape';
  ltrColumns?: number[];
  /** R21: ملاحظة أسفل الورقة — لازم تتحذف معاها لو الجدول رقمه ناقص */
  footerNote?: string;
}): Promise<{ success: boolean; path?: string; canceled?: boolean; message?: string }> {
  const reportOpts: PrintReportOptions = {
    title: opts.title,
    companyName: opts.companyName,
    companyPhone: opts.companyPhone,
    companyLogo: opts.companyLogo,
    subtitle: opts.subtitle,
    headers: opts.headers,
    rows: opts.rows,
    footerNote: opts.footerNote,
    orientation: opts.orientation
  };

  const api = typeof window !== 'undefined' ? (window as any).electronAPI : null;
  if (api?.exportHtmlToPdf) {
    const fileName = reportPdfFilename(reportOpts, opts.fileName);
    const html = buildReportHtml(reportOpts, false);
    try {
      const res = await api.exportHtmlToPdf(html, fileName, opts.orientation || 'portrait');
      if (res?.success) {
        appAlert('تم حفظ ملف PDF في:\n' + res.path);
        return { success: true, path: res.path };
      }
      if (res?.canceled) return { success: false, canceled: true };
      appAlert('تعذّر حفظ ملف PDF: ' + (res?.message || 'خطأ غير معروف'));
      return { success: false, message: res?.message };
    } catch (e: any) {
      appAlert('تعذّر حفظ ملف PDF: ' + (e?.message || 'خطأ غير معروف'));
      return { success: false, message: e?.message };
    }
  }

  if (isCapacitorNative()) {
    const res = await exportReportMobile(reportOpts, opts.fileName);
    if (!res.success && !res.canceled) {
      appAlert('تعذّر تصدير التقرير: ' + (res.message || 'خطأ غير معروف'));
    }
    return res;
  }

  printRtlReport(reportOpts);
  return { success: true };
}
