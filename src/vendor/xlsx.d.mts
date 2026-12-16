/** أنواع مختصرة لنسخة SheetJS المضمَّنة (E40) — الاستخدام عندنا: aoa_to_sheet/book_new/book_append_sheet/writeFile */
export const utils: {
  aoa_to_sheet: (rows: (string | number)[][]) => any;
  book_new: () => any;
  book_append_sheet: (wb: any, ws: any, name: string) => void;
};
export function writeFile(wb: any, filename: string): void;
declare const XLSX: { utils: typeof utils; writeFile: typeof writeFile };
export default XLSX;
