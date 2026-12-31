/**
 * بضاعة أول المدة — شاشة المستند
 * ==============================
 * مستند منفصل عن فواتير الشراء: بيدخل الكمية كطبقة تكلفة، وما بيعملش مديونية
 * على مورد. الشاشة نفسها بتشتغل على الحاسوب وعلى الموبايل بنفس الكود —
 * مفيش فرع منصة في الملف ده، والمنطق كله في lib/openingStock والمتجر.
 */
import React from 'react';
import { useMemo, useState, useRef } from 'react';
import {
  PackagePlus, Plus, Trash2, CheckCircle2, XCircle, Upload, Download, Printer,
  AlertTriangle, Info, Layers, ClipboardList, ChevronDown, ChevronUp, FileText
} from 'lucide-react';
import { useApp } from '../store/AppContext';
import type { OpeningStockDoc, OpeningStockLine, Product } from '../types';
import { formatCurrency, formatDate, localDateString } from '../lib/utils';
import activeProducts from '../lib/productList';
import { appAlert, appConfirm } from '../lib/dialogs';
import { printRtlReport } from '../lib/pdf';
import { useProfitGateLocked, profitGateLocked, PROFIT_MASKED_VALUE, PROFIT_LOCKED_LABEL } from '../lib/profitGate';
import { saveFileOnDevice } from '../lib/saveFile';
import {
  emptyOpeningLine, parseOpeningCost, toAsciiDigits, parseDecimalInput, isAmbiguousDecimalInput, isValidDateString,
  openingTotals, openingContext, openingSummary, openingEffectiveTotals, groupOpeningLines, openingDocCsv,
  openingCsvTemplate, parseOpeningCsv, csvRowsToOpeningLines, openingImportStep, mergeOpeningImport, UNKNOWN_COST_LABEL
} from '../lib/openingStock';

const STATUS_LABEL: Record<string, string> = {
  draft: 'مسودة',
  approved: 'معتمد',
  cancelled: 'ملغي'
};
const STATUS_CLASS: Record<string, string> = {
  draft: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  approved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  cancelled: 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
};
const MODE_LABEL: Record<string, string> = {
  manual: 'يدوي',
  import: 'استيراد',
  aggregated: 'مجمّع'
};

async function downloadText(filename: string, text: string) {
  // U-037: كان Blob + a.download بلا مسار هاتف (صامت في WebView) — نفس مسار
  // الحفظ الموحّد: Filesystem + Share على الهاتف، وتنزيل عادي على الكمبيوتر.
  // الـBOM بيتحفظ زي ما هو عشان Excel يقرأ العربية صح.
  const res = await saveFileOnDevice(filename, '\uFEFF' + text, { mime: 'text/csv;charset=utf-8' });
  if (!res.success && !res.canceled) {
    appAlert('تعذّر تصدير الملف: ' + (res.message || 'خطأ غير معروف'));
  }
}

/** خلية التكلفة: تقرا عربي وهندي، وبتسأل عند الالتباس بدل ما تخمّن */
function CostCell({ line, onChange, locked = false }: { line: OpeningStockLine; onChange: (patch: Partial<OpeningStockLine>) => void; locked?: boolean }) {
  // U-04: تكلفة محفوظة وبوابة الأرباح مقفولة = مقنّعة ومعطّلة، مش معروضة.
  // سطر جديد فاضي يقدر يتكتب (نقط) من غير ما يكشف تكلفة قديمة.
  const existingLocked = locked && line.unitCost != null && line.costKnown !== false;
  const [text, setText] = useState<string>(line.costKnown === false ? '' : (line.unitCost == null ? '' : String(line.unitCost)));
  const [problem, setProblem] = useState<string>('');
  const [candidates, setCandidates] = useState<number[]>([]);

  const commit = (raw: string) => {
    setText(raw);
    setProblem('');
    setCandidates([]);
    if (raw.trim() === '') {
      // فاضي مش «غير معروف» بصامت — بنسيب الحقل مفتوح والتوسيم قرار المستخدم
      onChange({ unitCost: null, costKnown: true });
      return;
    }
    const parsed = parseOpeningCost(raw);
    if (parsed.kind === 'known') onChange({ unitCost: parsed.value, costKnown: true, costZeroKnown: parsed.value === 0 ? line.costZeroKnown : false });
    else if (parsed.kind === 'unknown') onChange({ unitCost: null, costKnown: false });
    else if (parsed.kind === 'ambiguous') setCandidates(parsed.candidates);
    else setProblem(parsed.message);
  };

  return (
    <div className="min-w-[9rem]">
      <div className="flex items-center gap-1">
        <input
          type={locked ? 'password' : 'text'}
          value={existingLocked ? PROFIT_MASKED_VALUE : (line.costKnown === false ? '' : text)}
          onChange={e => commit(e.target.value)}
          disabled={line.costKnown === false || existingLocked}
          inputMode="decimal"
          placeholder={line.costKnown === false ? UNKNOWN_COST_LABEL : (existingLocked ? PROFIT_MASKED_VALUE : 'التكلفة')}
          className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none disabled:opacity-60"
        />
        <label className="flex items-center gap-1 text-[11px] whitespace-nowrap text-slate-500">
          <input
            type="checkbox"
            disabled={existingLocked}
            checked={line.costKnown === false}
            onChange={e => {
              setProblem(''); setCandidates([]);
              if (e.target.checked) onChange({ unitCost: null, costKnown: false });
              else { setText(''); onChange({ unitCost: null, costKnown: true }); }
            }}
          />
          غير معروفة
        </label>
        {line.costKnown !== false && Number(line.unitCost) === 0 && (
          <label className="flex items-center gap-1 text-[11px] whitespace-nowrap text-slate-500">
            <input type="checkbox" checked={line.costZeroKnown === true}
              onChange={e => onChange({ unitCost: 0, costKnown: true, costZeroKnown: e.target.checked })} />
            هدية صفر مؤكدة
          </label>
        )}
      </div>
      {candidates.length > 0 && (
        <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
          الرقم ملتبس — أيّهما؟
          {candidates.map(c => (
            <button key={c} type="button"
              onClick={() => { onChange({ unitCost: c, costKnown: true }); setText(String(c)); setCandidates([]); }}
              className="mr-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/40 font-medium">
              {c}
            </button>
          ))}
        </div>
      )}
      {problem && <p className="mt-1 text-[11px] text-danger">{problem}</p>}
    </div>
  );
}

export default function OpeningStock() {
  const {
    data, createOpeningDoc, updateOpeningDoc, deleteOpeningDoc, approveOpeningDoc, previewOpeningDoc,
    cancelOpeningDoc, addOpeningExtraLot, addOpeningStocktake
  } = useApp();

  const docs = useMemo(
    () => [...(data.openingStockDocs || [])].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || '')),
    [data.openingStockDocs]
  );
  const ctx = useMemo(
    () => openingContext({ invoices: data.invoices, stockMovements: data.stockMovements, stockReceipts: data.stockReceipts }),
    [data.invoices, data.stockMovements, data.stockReceipts]
  );

  // AGP-113 (P-062 / C-13): خانات الكمية في المسودة والدفعة كانت رقمية القيمة،
  // فكتابة «2» ثم «,» ثم «5» كانت بترجع ٢٥ مش ٢٫٥: `parseDecimalInput('2,')`
  // بترجّع ٢ فالفاصلة تختفي من العرض، وبعدها «5» تلزق في الـ٢. الحل: نحتفظ
  // بالنص الخام اللي المستخدم بيكتبه ونعرضه، والتحويل للرقم بيحصل في نفس اللحظة
  // للموديل. النص الخام بيتشال عند الخروج من الخانة فيظهر الرقم النهائي.
  const [qtyText, setQtyText] = useState<Record<string, string>>({});
  const qtyValue = (line: any) => (qtyText[line.id] !== undefined ? qtyText[line.id] : (line.quantity == null ? '' : String(line.quantity)));
  const qtyChange = (id: string, raw: string) => {
    const clean = toAsciiDigits(raw);
    setQtyText(m => ({ ...m, [id]: clean }));
    return parseDecimalInput(clean);
  };
  const qtyBlur = (id: string) => {
    const raw = qtyText[id];
    if (raw != null && isAmbiguousDecimalInput(raw)) {
      appAlert(`الكمية «${raw}» ملتبسة: ممكن ${raw.replace(/[,.]/g, '')} وممكن ${raw.replace(',', '.')} — اكتبها بوضوح قبل الحفظ.`);
      return; // النص يفضل والكمية NaN فالحفظ يقف
    }
    setQtyText(m => { const next = { ...m }; delete next[id]; return next; });
  };
  const [openId, setOpenId] = useState<string | null>(null);
  const [draftLines, setDraftLines] = useState<OpeningStockLine[]>([]);
  const [draftDate, setDraftDate] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [grouped, setGrouped] = useState(false);
  // استخدم شاشة التجميع على المستند ده → المستند بيتسجّل «مجمّع»
  const [groupedUsed, setGroupedUsed] = useState(false);
  const [hideMoney, setHideMoney] = useState(false);
  // U-04: بوابة الأرباح على كل أسطح أول المدة — شاشة وطباعة وCSV.
  // الفحص الطازج وقت الطباعة/التصدير في printDoc/exportCsv تحت.
  const profitLocked = useProfitGateLocked(data.settings);
  const moneyHidden = hideMoney || profitLocked;
  const maskMoney = (v: string) => (profitLocked ? PROFIT_MASKED_VALUE : v);
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importReport, setImportReport] = useState<{ problems: string[]; ambiguities: { rowNumber: number; raw: string; candidates: number[]; key: string; field: string }[] } | null>(null);
  const [importChoices, setImportChoices] = useState<Record<string, number>>({});
  const [stocktakeCosts, setStocktakeCosts] = useState<Record<string, string>>({});
  const [pendingRows, setPendingRows] = useState<ReturnType<typeof parseOpeningCsv>['rows']>([]);
  const [showStocktake, setShowStocktake] = useState(false);
  const [stocktakeRows, setStocktakeRows] = useState<Record<string, string>>({});
  const [showExtra, setShowExtra] = useState(false);
  const [extraLines, setExtraLines] = useState<OpeningStockLine[]>([]);
  // M-082: قفل تصدير CSV ضد الدوسة المزدوجة لحد ما الحفظ/المشاركة يخلصوا
  const [exportingCsv, setExportingCsv] = useState(false);
  const exportingCsvRef = useRef(false);
  const exportCsv = (filename: string, text: string) => {
    if (exportingCsvRef.current) return;
    exportingCsvRef.current = true;
    setExportingCsv(true);
    downloadText(filename, text).finally(() => {
      exportingCsvRef.current = false;
      setExportingCsv(false);
    });
  };

  const openDoc = docs.find(d => d.id === openId) || null;

  // التجديد بيحصل لما المستخدم يعمل فعل جديد بنفسه (يختار مستند، يعدّل سطر،
  // يفتح شاشة جرد/دفعة). أما بعد عمليات الحفظ نفسها فالتوكن بيفضل زي ما هو،
  // عشان الدوسة المزدوجة على نفس الزرار تفضل بنفس التوكن والمتجر يرجّع نفس المستند.
  const selectDoc = (doc: OpeningStockDoc, opts?: { keepToken?: boolean }) => {
    if (!opts?.keepToken) renewPressToken();
    setOpenId(doc.id);
    setDraftLines(doc.lines.map(l => ({ ...l })));
    setDraftDate(doc.date);
    setDraftNotes(doc.notes || '');
    setShowImport(false);
    setImportReport(null);
    setShowExtra(false);
    setShowStocktake(false);
    setGrouped(false);
    setGroupedUsed(doc.entryMode === 'aggregated');
  };

  // توكن لكل ضغطة: دوسة مزدوجة على «إنشاء مستند» أو «دفعة إضافية» أو «تسوية»
  // بتبعت نفس التوكن، فالمتجر بيرجّع/يرفض التانية. وبعد نجاح العملية بنجدّد
  // التوكن، فضغطة تانية بعدها بتعدّي عادي (مستندين متطابقين في وقتين مسموحين).
  const pressTokenRef = useRef<string>(crypto.randomUUID());
  const renewPressToken = () => { pressTokenRef.current = crypto.randomUUID(); };

  const startNew = () => {
    const doc = createOpeningDoc({
      date: localDateString(), createdBy: data.settings.name || '',
      requestId: pressTokenRef.current
    });
    // مفيش تجديد هنا: كان التجديد الفوري هو اللي بيخلي الدوسة التانية تاخد
    // توكن جديد وتعمل مستند تاني (OPN-…-0001 و OPN-…-0002). التوكن بيتجدد لما
    // المستخدم يعمل فعل جديد بنفسه، مش بعد الحفظ.
    selectDoc(doc, { keepToken: true });
  };

  const patchLine = (id: string, patch: Partial<OpeningStockLine>) => {
    renewPressToken();
    setDraftLines(lines => lines.map(l => (l.id === id ? { ...l, ...patch } : l)));
  };

  const addBlankLine = () => {
    renewPressToken();
    setDraftLines(lines => [...lines, emptyOpeningLine(crypto.randomUUID())]);
  };

  const saveDraft = (): boolean => {
    if (!openDoc) return false;
    if (!isValidDateString(draftDate)) {
      appAlert(`التاريخ غير صالح: «${draftDate}». اكتب تاريخ بداية النشاط.`);
      return false;
    }
    const res = updateOpeningDoc(openDoc.id, {
      lines: draftLines,
      date: draftDate,
      notes: draftNotes,
      // لو المستخدم بنى المستند من شاشة التجميع، ده بيبان في المستند نفسه
      entryMode: draftLines.some(l => l.sourceGroup === 'استيراد')
        ? 'import'
        : groupedUsed ? 'aggregated' : 'manual'
    });
    if (!res.ok) { appAlert(res.error || 'تعذّر الحفظ'); return false; }
    return true;
  };

  const doApprove = () => {
    if (!openDoc) return;
    if (!saveDraft()) return;
    // AGP-114 / C-16: التحذيرات بتتعرض **قبل** الاعتماد، مش بعده. نفس دالة
    // الفحص اللي الاعتماد بيستخدمها، فمفيش تحذير بيظهر بعد الدوسة وبيغيب قبلها.
    const pv = previewOpeningDoc(openDoc.id);
    if (!pv.ok) {
      appAlert('المستند ما اتعتمدش:\n\n• ' + pv.errors.join('\n• '));
      return;
    }
    if (pv.warnings.length && !appConfirm(
      `⚠️ قبل ما تعتمد «بضاعة أول المدة» — خد بالك:\n\n• ${pv.warnings.join('\n• ')}\n\nتكمل بالاعتماد؟`
    )) return;
    const res = approveOpeningDoc(openDoc.id, { warningsSeen: pv.warnings.length > 0 });
    if (!res.ok) {
      appAlert('المستند ما اتعتمدش:\n\n• ' + res.errors.join('\n• '));
      return;
    }
    if (res.warnings.length) {
      appAlert('تم الاعتماد، وخد بالك:\n\n• ' + res.warnings.join('\n• '));
    }
    const fresh = (data.openingStockDocs || []).find(d => d.id === openDoc.id);
    if (fresh) selectDoc(fresh);
  };

  const onImportFile = (file: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      setImportText(text);
      setImportChoices({});
      runImportPreview(text, {});
    };
    reader.readAsText(file, 'utf-8');
  };

  // C-05 (المراجع): المعاينة وحل الالتباس بيمرّوا من `openingImportStep` و
  // `mergeOpeningImport` — الإضافة بتحصل مرة واحدة لما الملف يبقى جاهز بس.
  const applyImportStep = (text: string, choices: Record<string, number>) => {
    const parsed = parseOpeningCsv(text);
    const step = openingImportStep(text, data.products, choices, () => crypto.randomUUID());
    setPendingRows(parsed.rows);
    setImportReport({ problems: step.problems, ambiguities: step.ambiguities });
    if (step.ready) {
      const merged = mergeOpeningImport(draftLines, step);
      if (merged.duplicate) {
        appAlert('نفس الملف ده اتستورد قبل كده وسطوره لسه في المسودة — ما ضفناش نسخة تانية. لو عايز إعادة مقصودة احذف سطوره الأول.');
        return;
      }
      setDraftLines(merged.lines);
      setShowImport(false);
      setImportChoices({});
      appAlert(`تمت إضافة ${merged.added} سطر من الملف. راجعها قبل الاعتماد.`);
    }
  };

  const runImportPreview = (text: string, choices: Record<string, number>) => {
    applyImportStep(text, choices);
  };

  // B4/U-026: الاختيارات تتراكم — اختيار جديد لا يمسح اختيار التباس سابق
  const resolveAmbiguity = (key: string, value: number) => {
    const next = { ...importChoices, [key]: value };
    setImportChoices(next);
    applyImportStep(importText, next);
  };

  const doStocktake = () => {
    if (!openDoc) return;
    const rows = Object.entries(stocktakeRows)
      .filter(([, v]) => String(v).trim() !== '')
      .map(([productId, v]) => {
        const costRaw = (stocktakeCosts[productId] || '').trim();
        const parsedCost = costRaw ? parseOpeningCost(costRaw) : null;
        return { productId, newQty: parseDecimalInput(v),
          unitCost: parsedCost?.kind === 'known' ? parsedCost.value : null,
          _costRaw: costRaw, _costKind: parsedCost?.kind };
      });
    const badRow = rows.find(r => !Number.isFinite(r.newQty) || (r._costRaw && r._costKind !== 'known'));
    if (badRow) { appAlert('فيه كمية أو تكلفة جرد ملتبسة/غير صالحة — اكتبها بوضوح (التكلفة اختيارية: فاضية = غير معروفة).'); return; }
    if (!rows.length) { appAlert('اختار صنفاً واحداً على الأقل واكتب الرصيد الفعلي'); return; }
    // E1029 (بند 17): الصفر المكتوب زي الفراغ — تأكيد مسمى بالصنف
    // قبل الحفظ، وبيتخزن مجهولًا لا هدية مؤكدة.
    const unknownIncrease = rows.filter(r => {
      const p: any = data.products.find(x => x.id === r.productId);
      return p && r.newQty > (Number(p.currentStock) || 0) && (r.unitCost == null || r.unitCost === 0);
    });
    if (unknownIncrease.length && !appConfirm(
      `زيادة جرد بلا تكلفة مؤكدة (فاضية أو صفر مكتوب) في: ${unknownIncrease.map(r => data.products.find(x => x.id === r.productId)?.name || r.productId).join('، ')} هتتسجل طبقة «غير معروفة» (الصفر المكتوب مش هدية مؤكدة) والربح هيبقى غير معروف بقدرها لحد ما تصححها. اكتب التكلفة أو كمّل بالتأكيد.`)) return;
    const res = addOpeningStocktake(openDoc.id, rows.map(({ productId, newQty, unitCost }) => ({ productId, newQty, unitCost })), { notes: 'تسوية جرد من الشاشة', requestId: pressTokenRef.current, confirmUnknownIncrease: unknownIncrease.length > 0 });
    if (!res.ok) { appAlert(res.errors.join('\n')); return; }
    setShowStocktake(false);
    setStocktakeRows({}); setStocktakeCosts({});
    const fresh = (data.openingStockDocs || []).find(d => d.id === openDoc.id);
    if (fresh) selectDoc(fresh, { keepToken: true });
  };

  const doExtraLot = () => {
    if (!openDoc) return;
    const res = addOpeningExtraLot(openDoc.id, extraLines, { notes: 'دفعة إضافية من الشاشة', requestId: pressTokenRef.current });
    if (!res.ok) { appAlert(res.errors.join('\n')); return; }
    setShowExtra(false);
    setExtraLines([]);
    const fresh = (data.openingStockDocs || []).find(d => d.id === openDoc.id);
    if (fresh) selectDoc(fresh, { keepToken: true });
  };

  const printDoc = (doc: OpeningStockDoc) => {
    const hideMoneyNow = hideMoney || profitGateLocked(data.settings);
    const headers = hideMoneyNow
      ? ['الصنف', 'الوحدة', 'الكمية', 'المورد', 'المندوب', 'التشغيلة', 'الانتهاء', 'ملاحظات']
      : ['الصنف', 'الوحدة', 'الكمية', 'التكلفة', 'القيمة', 'المورد', 'المندوب', 'التشغيلة', 'الانتهاء', 'ملاحظات'];
    const lineRows = doc.lines.map(l => {
      const unknown = l.costKnown === false || l.unitCost == null;
      const base = [l.productName, l.unit, l.quantity];
      const tail = [l.supplierCompany, l.representativeName, l.batchNumber, l.expiryDate, l.notes];
      return hideMoneyNow
        ? [...base, ...tail]
        : [...base, unknown ? UNKNOWN_COST_LABEL : String(l.unitCost), unknown ? '—' : (Number(l.unitCost) || 0) * (Number(l.quantity) || 0), ...tail];
    });
    // AGP-082 (P-030): سطور الطباعة كانت من السطور بس، فالـPDF بعد تسوية جرد كان
    // بيطبع أرقام المستند الأصلي بينما عنوانه (openingSummary) يقول الصافي.
    // بقى بيطبع سطور الدفعات الإضافية وفروق الجرد كمان.
    const adjustmentRows: any[] = [];
    for (const adj of (doc.adjustments || [])) {
      for (const line of adj.lines || []) {
        const unknown = line.costKnown === false || line.unitCost == null;
        const base = [line.productName, line.unit, line.quantity];
        const tail = [line.supplierCompany, line.representativeName, line.batchNumber, line.expiryDate, `دفعة إضافية ${adj.date}`];
        adjustmentRows.push(hideMoneyNow ? [...base, ...tail]
          : [...base, unknown ? UNKNOWN_COST_LABEL : String(line.unitCost), unknown ? '—' : (Number(line.unitCost) || 0) * (Number(line.quantity) || 0), ...tail]);
      }
      for (const row of adj.stocktake || []) {
        if (!(Number(row.diff) || 0)) continue;
        const unknownCost = (row as any).costUnknown === true || row.unitCost == null;
        const base = [row.productName, '—', row.diff];
        const tail = ['', '', '', '', `تسوية جرد ${adj.date} (${row.oldQty}⇒${row.newQty})`];
        adjustmentRows.push(hideMoneyNow ? [...base, ...tail]
          : [...base, unknownCost ? UNKNOWN_COST_LABEL : String(row.unitCost), unknownCost ? '—' : (Number(row.unitCost) || 0) * Number(row.diff), ...tail]);
      }
    }
    const rows = [...lineRows, ...adjustmentRows];
    printRtlReport({
      title: `بضاعة أول المدة ${doc.number}`,
      companyName: data.settings.name,
      companyPhone: data.settings.phone,
      companyLogo: data.settings.logo,
      subtitle: `تاريخ بداية النشاط: ${doc.date} · الحالة: ${STATUS_LABEL[doc.status] || doc.status} · ${openingSummary(doc, { hideMoney: hideMoneyNow })}`,
      headers,
      rows,
      footerNote: 'مستند بضاعة أول المدة — السطر المسجَّل تحت مندوب دين على المحل للمندوب/الشركة حتى يُسدَّد.'
    });
  };

  const draftTotals = openingTotals(draftLines);
  const groups = groupOpeningLines(draftLines);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <ClipboardList className="w-6 h-6 text-secondary" /> بضاعة أول المدة
          </h2>
        </div>
        <button onClick={startNew} className="flex items-center gap-2 bg-secondary text-white px-4 py-2.5 rounded-xl font-medium hover:bg-emerald-600">
          <Plus className="w-4 h-4" /> مستند جديد
        </button>
      </div>

      {/* كشف السياق */}
      <div className={`rounded-2xl p-4 border flex items-start gap-3 ${
        ctx.warnBeforeApprove
          ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800'
          : 'bg-sky-50 dark:bg-sky-900/20 border-sky-200 dark:border-sky-800'
      }`}>
        {ctx.warnBeforeApprove ? <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" /> : <Info className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />}
        <div className="text-sm">
          <p className="font-bold">{ctx.title}</p>
          <p className="text-slate-600 dark:text-slate-300">{ctx.message}</p>
        </div>
      </div>

      {/* قائمة المستندات */}
      <div className="bg-surface rounded-2xl shadow-soft border border-slate-100 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800">
              <tr>
                <th className="text-right p-4">الرقم</th>
                <th className="text-right p-4">التاريخ</th>
                <th className="text-right p-4">الحالة</th>
                <th className="text-right p-4">الإدخال</th>
                <th className="text-right p-4">السطور</th>
                <th className="text-right p-4">القيمة المعروفة</th>
                <th className="text-right p-4">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {docs.length === 0 ? (
                <tr><td colSpan={7} className="p-8 text-center text-slate-400">لا توجد مستندات بعد</td></tr>
              ) : docs.map(doc => {
                // AGP-082 (P-030): القائمة كانت بتجمع السطور بس، فمستند اتجرد
                // ٧⇒١٠ كان الملخص يقول ١٠ والقايمة ٧. بقى نفس الملخص المشتق.
                const t = openingEffectiveTotals(doc);
                return (
                  <tr key={doc.id} className="border-t border-slate-100 dark:border-slate-700">
                    <td className="p-4 font-medium">
                      {doc.number}
                      {doc.futureDate && (
                        <span data-testid="future-doc-badge" className="block mt-1 text-[11px] font-bold text-amber-700 dark:text-amber-400">
                          تاريخ مستقبلي — مش محسوب في تقييم النهارده
                        </span>
                      )}
                    </td>
                    <td className="p-4">{doc.date ? formatDate(doc.date) : '—'}</td>
                    <td className="p-4"><span className={`px-2 py-1 rounded-lg text-xs font-medium ${STATUS_CLASS[doc.status]}`}>{STATUS_LABEL[doc.status]}</span></td>
                    <td className="p-4 text-xs">{MODE_LABEL[doc.entryMode] || doc.entryMode}</td>
                    <td className="p-4">{doc.lines.length}</td>
                    <td className="p-4">
                      {maskMoney(formatCurrency(t.knownValue, data.settings.currency))}
                      {t.unknownLines > 0 && <span className="block text-[11px] text-amber-600">{t.unknownLines} سطر {UNKNOWN_COST_LABEL}</span>}
                      {t.adjustments > 0 && (
                        <span data-testid="doc-adjustments" className="block text-[11px] text-slate-500">
                          {t.adjustments} تسوية · الصافي {t.quantity} وحدة
                        </span>
                      )}
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-1">
                        <button onClick={() => selectDoc(doc)} className="px-2 py-1 rounded-lg text-xs bg-slate-100 dark:bg-slate-700">فتح</button>
                        <button onClick={() => printDoc(doc)} className="p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700" title="طباعة"><Printer className="w-4 h-4" /></button>
                        <button onClick={() => exportCsv(`${doc.number}.csv`, openingDocCsv(doc, { hideMoney: hideMoney || profitGateLocked(data.settings) }))} disabled={exportingCsv}
                          className="p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50" title="تصدير CSV"><Download className="w-4 h-4" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
        <input type="checkbox" checked={moneyHidden} disabled={profitLocked} onChange={e => setHideMoney(e.target.checked)} />
        إخفاء الأرقام المالية في الطباعة والتصدير
        {profitLocked && <span data-testid="opening-profit-locked">({PROFIT_LOCKED_LABEL})</span>}
      </label>

      {/* محرّر المستند */}
      {openDoc && (
        <div className="bg-surface rounded-2xl shadow-soft border border-slate-100 dark:border-slate-700 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold flex items-center gap-2">
                <FileText className="w-5 h-5 text-secondary" /> {openDoc.number}
                <span className={`px-2 py-0.5 rounded-lg text-xs font-medium ${STATUS_CLASS[openDoc.status]}`}>{STATUS_LABEL[openDoc.status]}</span>
                {openDoc.futureDate && (
                  <span data-testid="future-doc-badge" className="px-2 py-0.5 rounded-lg text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                    تاريخ مستقبلي — مش محسوب في تقييم النهارده
                  </span>
                )}
              </h3>
              <p className="text-xs text-slate-500">
                أُنشئ بواسطة {openDoc.createdBy || '—'} · {openingSummary(openDoc.status === 'draft' ? { ...openDoc, lines: draftLines } : openDoc, { hideMoney: profitLocked })}
              </p>
            </div>
            <button onClick={() => setOpenId(null)} className="text-sm text-slate-500">إغلاق</button>
          </div>

          {openDoc.status === 'draft' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">تاريخ بداية النشاط</label>
                  <input type="date" value={draftDate} onChange={e => setDraftDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-500 mb-1">ملاحظات</label>
                  <input value={draftNotes} onChange={e => setDraftNotes(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none" />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button onClick={addBlankLine} className="flex items-center gap-1 text-sm px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700">
                  <Plus className="w-4 h-4" /> سطر
                </button>
                <button onClick={() => setShowImport(v => !v)} className="flex items-center gap-1 text-sm px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700">
                  <Upload className="w-4 h-4" /> استيراد من ملف
                </button>
                <button onClick={() => { setGrouped(g => { if (!g) setGroupedUsed(true); return !g; }); }} className="flex items-center gap-1 text-sm px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700">
                  <Layers className="w-4 h-4" /> {grouped ? 'إخفاء التجميع' : 'تجميع حسب المورد والمندوب'}
                </button>
                <button onClick={() => exportCsv('قالب-بضاعة-أول-المدة.csv', openingCsvTemplate())} disabled={exportingCsv}
                  className="flex items-center gap-1 text-sm px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 disabled:opacity-50">
                  <Download className="w-4 h-4" /> تحميل القالب
                </button>
              </div>

              {showImport && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-600 p-3 space-y-2">
                  <input type="file" accept=".csv,.tsv,.txt" onChange={e => { const f = e.target.files?.[0]; if (f) onImportFile(f); }}
                    className="text-sm" />
                  <textarea value={importText} onChange={e => setImportText(e.target.value)} rows={4}
                    placeholder="أو الصق محتوى الملف هنا (CSV/TSV)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-xs outline-none" />
                  <button onClick={() => { setImportChoices({}); runImportPreview(importText, {}); }} className="text-sm px-3 py-1.5 rounded-xl bg-secondary text-white">معاينة</button>
                  {importReport && (
                    <div className="text-xs space-y-1">
                      {importReport.problems.map((p, i) => <p key={i} className="text-danger">• {p}</p>)}
                      {importReport.ambiguities.map(a => (
                        <div key={a.key} className="text-amber-700 dark:text-amber-300">
                          السطر {a.rowNumber} ({a.field === 'quantity' ? 'الكمية' : 'التكلفة'}): «{a.raw}» — أيّهما؟
                          {a.candidates.map(c => (
                            <button key={c} onClick={() => resolveAmbiguity(a.key, c)}
                              className="mr-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/40">{c}</button>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {grouped && groups.length > 0 && (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3 text-sm">
                  <p className="font-medium mb-2">المجمّع حسب (شركة + مندوب)</p>
                  <ul className="space-y-1">
                    {groups.map(g => (
                      <li key={g.key} className="flex justify-between gap-3">
                        <span>{g.company || 'بدون شركة'} — {g.representativeName || 'بدون مندوب'} <span className="text-xs text-slate-400">({g.lines} سطر)</span></span>
                        <span className="text-xs">{g.quantity} وحدة · {maskMoney(formatCurrency(g.knownValue, data.settings.currency))}
                          {g.unknownLines > 0 && <span className="text-amber-600"> · {g.unknownLines} {UNKNOWN_COST_LABEL}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800">
                    <tr>
                      <th className="text-right p-2">الصنف</th>
                      <th className="text-right p-2">الوحدة</th>
                      <th className="text-right p-2">الكمية</th>
                      <th className="text-right p-2">تكلفة الوحدة</th>
                      <th className="text-right p-2">المورد</th>
                      <th className="text-right p-2">المندوب</th>
                      <th className="text-right p-2">التشغيلة</th>
                      <th className="text-right p-2">الانتهاء</th>
                      <th className="text-right p-2">ملاحظات</th>
                      <th className="p-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {draftLines.length === 0 ? (
                      <tr><td colSpan={10} className="p-6 text-center text-slate-400">أضف صنفاً واحداً على الأقل قبل اعتماد بضاعة أول المدة</td></tr>
                    ) : draftLines.map(line => (
                      <tr key={line.id} className="border-t border-slate-100 dark:border-slate-700">
                        <td className="p-2 min-w-[10rem]">
                          <input list="opening-products" value={line.productName}
                            onChange={e => {
                              const name = e.target.value;
                              const product = data.products.find((p: Product) => p.name === name);
                              patchLine(line.id, {
                                productName: name,
                                productId: product ? product.id : '',
                                unit: product ? product.unit : line.unit
                              });
                            }}
                            placeholder="اسم الصنف" className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none" />
                          {!line.productId && line.productName && <p className="text-[11px] text-danger mt-0.5">صنف مش مسجّل</p>}
                        </td>
                        <td className="p-2"><input value={line.unit} onChange={e => patchLine(line.id, { unit: e.target.value })}
                          className="w-20 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none" /></td>
                        <td className="p-2"><input inputMode="decimal" value={qtyValue(line)}
                          onChange={e => patchLine(line.id, { quantity: qtyChange(line.id, e.target.value) })}
                          onBlur={() => qtyBlur(line.id)}
                          className="w-20 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none" /></td>
                        <td className="p-2"><CostCell line={line} locked={profitLocked} onChange={patch => patchLine(line.id, patch)} /></td>
                        <td className="p-2"><input value={line.supplierCompany} onChange={e => patchLine(line.id, { supplierCompany: e.target.value })}
                          className="w-28 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none" /></td>
                        <td className="p-2"><input list="opening-reps" value={line.representativeName}
                          onChange={e => {
                            const name = e.target.value;
                            const rep = data.representatives.find(r => r.name === name);
                            patchLine(line.id, { representativeName: name, representativeId: rep ? rep.id : '' });
                          }}
                          className="w-28 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none" /></td>
                        <td className="p-2"><input value={line.batchNumber} onChange={e => patchLine(line.id, { batchNumber: e.target.value })}
                          className="w-24 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none" /></td>
                        <td className="p-2"><input type="date" value={line.expiryDate} onChange={e => patchLine(line.id, { expiryDate: e.target.value })}
                          className="w-36 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none" /></td>
                        <td className="p-2"><input value={line.notes} onChange={e => patchLine(line.id, { notes: e.target.value })}
                          className="w-32 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none" /></td>
                        <td className="p-2">
                          <button onClick={() => setDraftLines(lines => lines.filter(l => l.id !== line.id))} className="text-danger"><Trash2 className="w-4 h-4" /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="font-bold border-t">
                      <td className="p-2" colSpan={2}>الإجمالي</td>
                      <td className="p-2">{draftTotals.quantity}</td>
                      <td className="p-2 text-secondary">{maskMoney(formatCurrency(draftTotals.knownValue, data.settings.currency))}</td>
                      <td className="p-2 text-xs text-amber-600" colSpan={6}>
                        {draftTotals.unknownLines > 0
                          ? `${draftTotals.unknownLines} سطر ${UNKNOWN_COST_LABEL} (${draftTotals.unknownQty} وحدة) — الكمية بتتحسب والقيمة بتتستبعد`
                          : ''}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <datalist id="opening-products">
                {/* AGP-086 (r53): القوايم كانت بتقترح أصناف موقوفة — الاقتراح من النشط بس */}
                {activeProducts(data.products).map((p: any) => <option key={p.id} value={p.name} />)}
              </datalist>
              <datalist id="opening-reps">
                {(data.representatives || []).filter((r: any) => r.active !== false).map((r: any) => <option key={r.id} value={r.name} />)}
              </datalist>

              <div className="flex flex-wrap gap-2 pt-1">
                <button onClick={saveDraft} className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-sm">حفظ المسودة</button>
                <button onClick={doApprove} className="flex items-center gap-1 px-4 py-2 rounded-xl bg-secondary text-white text-sm font-medium">
                  <CheckCircle2 className="w-4 h-4" /> اعتماد المستند
                </button>
                <button onClick={() => {
                  if (!appConfirm('إلغاء المستند؟ هيفضل محفوظ برقمه وسطوره للأثر، وما هيدخلش أي حساب.')) return;
                  const res = cancelOpeningDoc(openDoc.id);
                  if (!res.ok) { appAlert(res.error || 'تعذّر الإلغاء'); return; }
                  const fresh = (data.openingStockDocs || []).find(d => d.id === openDoc.id);
                  if (fresh) selectDoc(fresh);
                }} className="flex items-center gap-1 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-sm">
                  <XCircle className="w-4 h-4" /> إلغاء المستند
                </button>
                <button onClick={() => {
                  if (!appConfirm('حذف المسودة نهائياً؟')) return;
                  const res = deleteOpeningDoc(openDoc.id);
                  if (!res.ok) { appAlert(res.error || 'تعذّر الحذف'); return; }
                  setOpenId(null);
                }} className="px-4 py-2 rounded-xl text-danger text-sm">حذف</button>
              </div>
            </>
          )}

          {openDoc.status !== 'draft' && (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800">
                    <tr>
                      <th className="text-right p-2">الصنف</th>
                      <th className="text-right p-2">الكمية</th>
                      <th className="text-right p-2">التكلفة</th>
                      <th className="text-right p-2">القيمة</th>
                      <th className="text-right p-2">المورد / المندوب</th>
                      <th className="text-right p-2">التشغيلة / الانتهاء</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openDoc.lines.map(line => {
                      const unknown = line.costKnown === false || line.unitCost == null;
                      return (
                        <tr key={line.id} className="border-t border-slate-100 dark:border-slate-700">
                          <td className="p-2">{line.productName}</td>
                          <td className="p-2">{line.quantity} {line.unit}</td>
                          <td className="p-2">{unknown ? <span className="text-amber-600 font-medium">{UNKNOWN_COST_LABEL}</span> : maskMoney(formatCurrency(Number(line.unitCost), data.settings.currency))}</td>
                          <td className="p-2">{unknown ? '—' : maskMoney(formatCurrency((Number(line.unitCost) || 0) * (Number(line.quantity) || 0), data.settings.currency))}</td>
                          <td className="p-2 text-xs">{[line.supplierCompany, line.representativeName].filter(Boolean).join(' / ') || '—'}</td>
                          <td className="p-2 text-xs">{[line.batchNumber, line.expiryDate].filter(Boolean).join(' / ') || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {openDoc.status === 'approved' && (
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => { renewPressToken(); setShowExtra(v => !v); setExtraLines([emptyOpeningLine(crypto.randomUUID())]); }}
                    className="flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-sm">
                    <Plus className="w-4 h-4" /> دفعة إضافية
                  </button>
                  <button onClick={() => { renewPressToken(); setShowStocktake(v => !v); }} className="flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-sm">
                    <PackagePlus className="w-4 h-4" /> تسوية جرد
                  </button>
                  <button onClick={() => printDoc(openDoc)} className="flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-sm">
                    <Printer className="w-4 h-4" /> طباعة
                  </button>
                  <button onClick={() => exportCsv(`${openDoc.number}.csv`, openingDocCsv(openDoc, { hideMoney: hideMoney || profitGateLocked(data.settings) }))} disabled={exportingCsv}
                    className="flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-sm disabled:opacity-50">
                    <Download className="w-4 h-4" /> تصدير CSV
                  </button>
                </div>
              )}

              {showExtra && openDoc.status === 'approved' && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-600 p-3 space-y-2">
                  <p className="text-sm font-medium">دفعة إضافية — طبقة جديدة، والمستند الأصلي مايتغيّرش</p>
                  {extraLines.map(line => (
                    <div key={line.id} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <input list="opening-products" value={line.productName}
                        onChange={e => {
                          const name = e.target.value;
                          const product = data.products.find(p => p.name === name);
                          setExtraLines(ls => ls.map(l => l.id === line.id
                            ? { ...l, productName: name, productId: product ? product.id : '', unit: product ? product.unit : l.unit }
                            : l));
                        }}
                        placeholder="الصنف" className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-sm" />
                      <input inputMode="decimal" value={qtyValue(line)} placeholder="الكمية"
                        onChange={e => setExtraLines(ls => ls.map(l => l.id === line.id ? { ...l, quantity: qtyChange(line.id, e.target.value) } : l))}
                        onBlur={() => qtyBlur(line.id)}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-sm" />
                      <CostCell line={line} locked={profitLocked} onChange={patch => setExtraLines(ls => ls.map(l => l.id === line.id ? { ...l, ...patch } : l))} />
                      <button onClick={() => setExtraLines(ls => ls.filter(l => l.id !== line.id))} className="text-danger text-sm">حذف</button>
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <button onClick={() => setExtraLines(ls => [...ls, emptyOpeningLine(crypto.randomUUID())])} className="text-sm px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-700">سطر</button>
                    <button onClick={doExtraLot} className="text-sm px-3 py-1.5 rounded-xl bg-secondary text-white">إضافة الدفعة</button>
                  </div>
                </div>
              )}

              {showStocktake && openDoc.status === 'approved' && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-600 p-3 space-y-2">
                  <p className="text-sm font-medium">تسوية جرد — الرصيد القديم والجديد بيتحفظوا، والفرق بيتسجّل بحركته</p>
                  <div className="space-y-2">
                    {openDoc.lines.map(line => {
                      const product = data.products.find(p => p.id === line.productId);
                      return (
                        <div key={line.id} className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                          <span className="text-sm">{line.productName} <span className="text-xs text-slate-400">(الحالي {product ? product.currentStock : '—'})</span></span>
                          <input inputMode="decimal" placeholder="الرصيد الفعلي"
                            value={stocktakeRows[line.productId] || ''}
                            onChange={e => setStocktakeRows(r => ({ ...r, [line.productId]: e.target.value }))}
                            className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-sm" />
                          {(() => {
                            // M-021: بلا زيادة مفيش تكلفة زيادة — الحقل معطّل
                            // وتصحيح المجهول من الإعدادات بمصدر موثّق
                            const entered = parseDecimalInput(stocktakeRows[line.productId] || '');
                            const unchanged = Number.isFinite(entered) && product
                              && Math.abs(entered - (Number(product.currentStock) || 0)) < 0.00001;
                            return (
                              <input type={profitLocked ? 'password' : 'text'} inputMode="decimal" disabled={!!unchanged}
                                placeholder={unchanged ? 'الكمية ما اتغيرتش — تصحيح التكلفة من الإعدادات' : 'تكلفة الزيادة (اختياري — فاضي = غير معروفة)'}
                                value={unchanged ? '' : (stocktakeCosts[line.productId] || '')}
                                onChange={e => setStocktakeCosts(r => ({ ...r, [line.productId]: e.target.value }))}
                                className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-transparent text-sm disabled:opacity-50" />
                            );
                          })()}
                        </div>
                      );
                    })}
                  </div>
                  <button onClick={doStocktake} className="text-sm px-3 py-1.5 rounded-xl bg-secondary text-white">تسجيل التسوية</button>
                </div>
              )}

              {openDoc.adjustments.length > 0 && (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3">
                  <p className="font-medium text-sm mb-2">التسويات ({openDoc.adjustments.length})</p>
                  <ul className="space-y-2 text-xs">
                    {openDoc.adjustments.map(a => (
                      <li key={a.id} className="border-b border-slate-200 dark:border-slate-700 pb-2 last:border-0">
                        <div className="flex flex-wrap justify-between gap-2">
                          <span className="font-medium">
                            {a.kind === 'extra_lot' ? 'دفعة إضافية' : 'تسوية جرد'} · {formatDate(a.date)}
                          </span>
                          <span className="text-slate-500">
                            القيمة المعروفة: {maskMoney(formatCurrency(a.beforeValue, data.settings.currency))} ← {maskMoney(formatCurrency(a.afterValue, data.settings.currency))}
                          </span>
                        </div>
                        {a.kind === 'extra_lot' && (
                          <p className="text-slate-500">{a.lines.map(l => `${l.productName} (${l.quantity}${l.costKnown === false ? ` · ${UNKNOWN_COST_LABEL}` : `×${profitLocked ? PROFIT_MASKED_VALUE : l.unitCost}`})`).join('، ')}</p>
                        )}
                        {a.kind === 'stocktake' && (
                          <p className="text-slate-500">{a.stocktake.map(r => `${r.productName}: ${r.oldQty} ← ${r.newQty} (${r.diff > 0 ? '+' : ''}${r.diff})`).join('، ')}</p>
                        )}
                        {a.notes && <p className="text-slate-400">{a.notes}</p>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
