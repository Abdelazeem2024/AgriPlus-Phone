/**
 * E351 (r42 / B-16): الموقوف مايظهرش في أي قائمة اختيار.
 * العيب على r41: `StockReceipts.tsx` بيفلتر بالبحث بس (بلا `active`)، وقوائم
 * المندوبين كمان ⇒ الصنف الموقوف بيتشترى، والمندوب الموقوف بيتعمله استلام ودفع.
 * الحارس بيقيس الدالة المشتركة **وبيعدّ كل الشاشات** اللي بتختار منها.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { activeProducts, activeRepresentatives, isActiveRow } from '../../src/lib/activeLists';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (p: string) => fs.readFileSync(path.join(here, '../..', p), 'utf8');

{
  const data: any = {
    products: [{ id: 'p1', name: 'شغّال' }, { id: 'p2', name: 'موقوف', active: false }, { id: 'p3', name: 'قديم بلا حقل' }],
    representatives: [{ id: 'r1', name: 'مندوب' }, { id: 'r2', name: 'موقوف', active: false }]
  };
  assert.deepStrictEqual(activeProducts(data).map((p: any) => p.id), ['p1', 'p3'], 'الأصناف: الموقوف اتشال والبلا حقل فضل');
  assert.deepStrictEqual(activeRepresentatives(data).map((r: any) => r.id), ['r1'], 'والمناديب نفس القاعدة');
  assert.strictEqual(isActiveRow({ active: false }), false, 'active:false = موقوف');
  assert.strictEqual(isActiveRow({}), true, 'الحقل الغايب = شغّال (بيانات قديمة)');
}

const PICKERS = [
  { file: 'src/pages/StockReceipts.tsx', what: 'فاتورة شراء' },
  { file: 'src/pages/EditInvoice.tsx', what: 'فاتورة بيع' },
  { file: 'src/pages/CustomerReturns.tsx', what: 'مرتجع عميل' },
  { file: 'src/pages/RepresentativeReturns.tsx', what: 'مرتجع مندوب' },
  { file: 'src/pages/RepPayments.tsx', what: 'دفعات مناديب' }
];
for (const p of PICKERS) {
  const src = read(p.file);
  assert.ok(/activeProducts\(data\)|activeRepresentatives\(data\)/.test(src),
    `${p.what} (${p.file}) بيقرا من الدالة المشتركة`);
  assert.ok(!/data\.products\.filter\(/.test(src) && !/data\.products\.map\(/.test(src),
    `${p.what}: مفيش تصفية أصناف محلية بلا شرط active`);
  assert.ok(!/data\.representatives\.map\(/.test(src),
    `${p.what}: مفيش قائمة مناديب محلية بلا شرط active`);
}
console.log(`PASS E351: الموقوف مش في أي قائمة اختيار — ${PICKERS.length} شاشة كلها على activeProducts/activeRepresentatives`);
