/**
 * E293 (R38 / C-13): الكمية في استيراد أول المدة — «2,5» مش ٢٥.
 *
 * العيب المقاس (المراجع): ملف CSV فيه كمية «2,5» اتقرأت **٢٥** — القارئ كان
 * بيشيل الفاصلة على إنها فاصل آلاف (`Number(text.replace(/,/g,''))`)، يعني
 * الكمية اتضربت في ١٠ بصمت، والمخزون اللي دخل الدفاتر عشرة أضعاف الحقيقة.
 *
 * القاعدة بقيت زي عمود التكلفة بالحرف (`parseOpeningCost`):
 *  · «2,5»  ⇒ ٢٫٥ (فاصلة عشرية — النمط الشائع في مصر)
 *  · «10»   ⇒ ١٠
 *  · «1,234» ⇒ **ملتبس** (١٢٣٤ أم ١٫٢٣٤؟) ⇒ السطر يترفض برسالة تسمّي الاحتمالين
 *  · «abc»  ⇒ مرفوض
 */
import assert from 'node:assert';
import { parseOpeningCsv, csvRowsToOpeningLines } from '../../src/lib/openingStock';

const products: any[] = [
  { id: 'p1', name: 'مانكوزيب', unit: 'عبوة', purchasePrice: 60, salePrice: 100, tradeName: '', activeIngredient: '', concentration: '', company: '', minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: '', updatedAt: '' }
];
// ملف بفاصلة منقوطة — ده اللي Excel بيطلعه في مصر، و«2,5» بتبقى خلية واحدة
const csv = (qty: string) => `الصنف;الكمية;التكلفة\nمانكوزيب;${qty};60\n`;
const build = (qty: string) => {
  const parsed = parseOpeningCsv(csv(qty));
  assert.strictEqual(parsed.problems.length, 0, `الملف اتقرا — ${parsed.problems.join(' | ')}`);
  return csvRowsToOpeningLines(parsed.rows, products, { idFactory: () => 'l1' });
};

// ١) «2,5» = ٢٫٥ مش ٢٥
{
  const b = build('2,5');
  assert.strictEqual(b.problems.length, 0, `مفيش مشاكل — ${b.problems.join(' | ')}`);
  assert.strictEqual(b.lines.length, 1, 'سطر واحد');
  assert.strictEqual(b.lines[0].quantity, 2.5, `الكمية ٢٫٥ (مش ٢٥) — طلعت ${b.lines[0].quantity}`);
}

// ٢) «10» زي ما هي
{
  const b = build('10');
  assert.strictEqual(b.lines[0].quantity, 10, `١٠ — طلعت ${b.lines[0].quantity}`);
}

// ٣) «1,234» ملتبسة ⇒ مرفوضة برسالة تسمّي الاحتمالين (مش تخمين)
{
  const b = build('1,234');
  // B4/U-026: الالتباس بقى اختيارًا صريحًا (زي التكلفة) لا رفضًا ولا تخمينًا.
  assert.strictEqual(b.lines.length, 0, 'السطر الملتبس مااتحوّلش لسطر قبل الاختيار');
  assert.strictEqual(b.ambiguities.length, 1, 'واختيار واحد معروض');
  assert.strictEqual(b.ambiguities[0].field, 'quantity', 'للكمية');
  assert.deepStrictEqual(b.ambiguities[0].candidates, [1234, 1.234], 'وبالاحتمالين');
  const parsed = parseOpeningCsv(csv('1,234'));
  const chosen = csvRowsToOpeningLines(parsed.rows, products, { idFactory: () => 'l1', choices: { '2|quantity|1,234': 1.234 } });
  assert.strictEqual(chosen.lines[0].quantity, 1.234, 'والاختيار بيتنفذ');
}

// ٤) نص مش رقم ⇒ مرفوض
{
  const b = build('abc');
  assert.strictEqual(b.lines.length, 0, 'النص مش رقم مااتقبلش');
  assert.ok(/مش رقم/.test(b.problems.join(' | ')), `ورسالة واضحة — ${b.problems.join(' | ')}`);
}

// ٥) «٠» لسه مرفوضة (الكمية أكبر من صفر)
{
  const b = build('0');
  assert.strictEqual(b.lines.length, 0, 'صفر مرفوض');
  assert.ok(/أكبر من صفر/.test(b.problems.join(' | ')), `برسالتها — ${b.problems.join(' | ')}`);
}
// ٦) ملف بفواصل عادية و«2,5» بلا تنصيص ⇒ الأعمدة بتتبدّل ⇒ مرفوض برسالة
{
  const parsed = parseOpeningCsv(`الصنف,الكمية,التكلفة\nمانكوزيب,2,5,60\n`);
  const b = csvRowsToOpeningLines(parsed.rows, products, { idFactory: () => 'l1' });
  const msg = [...parsed.problems, ...b.problems].join(' | ');
  assert.ok(/خانة والعنوان/.test(msg), `بيقول إن الخانات أكتر من العنوان — ${msg}`);
}
console.log('PASS E293: كمية CSV بتتقرا زي التكلفة — «2,5»=٢٫٥، والملتبس اختيار صريح بدل ما يتخمّن');
