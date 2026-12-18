/**
 * M-078: ورقة Excel منسقة — أرقام بتنسيق رقمي (قابلة للجمع، مش نص
 * عملة)، عروض أعمدة على قد المحتوى، واتجاه RTL فأول عمود يظهر يمين.
 */
export interface ExcelSheetOptions {
  /** أعمدة فلوس: خانتين عشريتين وفواصل آلاف */
  moneyCols?: number[];
  /** أعمدة كميات: بلا كسور زائدة */
  qtyCols?: number[];
}

export function buildExcelWorkbook(XLSX: any, rows: (string | number)[][], sheetName: string, opts: ExcelSheetOptions = {}): any {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const money = new Set(opts.moneyCols || []);
  const qty = new Set(opts.qtyCols || []);
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (!cell || cell.t !== 'n') continue;
      if (money.has(c)) cell.z = '#,##0.00';
      else if (qty.has(c)) cell.z = '#,##0.####';
      else cell.z = '#,##0.##';
    }
  }
  const widths: number[] = [];
  for (const row of rows) {
    row.forEach((v, c) => {
      const len = String(v ?? '').length;
      widths[c] = Math.min(42, Math.max(widths[c] || 10, Math.min(len + 2, 42)));
    });
  }
  ws['!cols'] = widths.map(w => ({ wch: Math.max(10, w) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  wb.Workbook = { ...(wb.Workbook || {}), Views: [{ RTL: true }] };
  return wb;
}
