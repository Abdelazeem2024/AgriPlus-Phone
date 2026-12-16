/**
 * E285 (R38): مفيش زرار ميّت في هيكل التطبيق.
 *
 * العيب المقاس (مراجعة الكود): جرس الإشعارات في `src/components/TopBar.tsx`
 * كان `<button>` بلا `onClick` وبلا أي شاشة إشعارات في نسخة الهاتف — زرار
 * ظاهر للموظف ومش بيعمل حاجة، وده أسوأ من إنه مايكونش موجود.
 *
 * الحارس بيلف على كل `<button>` في شاشات الهيكل (TopBar · Sidebar) ويتأكد إن
 * كل واحد ليه فعل (onClick أو type="submit")، وإن مفيش زرار بيشتغل بالشكل بس.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const files = ['src/components/TopBar.tsx', 'src/components/Sidebar.tsx'];

const dead: string[] = [];
let total = 0;
for (const rel of files) {
  const src = fs.readFileSync(path.join(root, rel), 'utf8');
  const parts = src.split('<button');
  parts.slice(1).forEach((chunk, i) => {
    total += 1;
    const openTag = chunk.slice(0, chunk.indexOf('>') + 1);
    const hasAction = /\bonClick=/.test(openTag) || /type="submit"/.test(openTag);
    if (!hasAction) dead.push(`${rel} — زرار #${i + 1}: ${openTag.replace(/\s+/g, ' ').slice(0, 120)}`);
  });
}

assert.ok(total > 0, 'الحارس لقى أزرار في الهيكل (مش ملف فاضي)');
assert.strictEqual(dead.length, 0, `كل زرار في الهيكل ليه فعل — الزراير الميتة:\n${dead.join('\n')}`);

// ومساحة العمل في الهاتف مفيهاش شاشة إشعارات — فزرار الجرس مالوش وجهة أصلاً
assert.ok(!/Bell/.test(fs.readFileSync(path.join(root, 'src/components/TopBar.tsx'), 'utf8')),
  'زرار الجرس (Bell) اتشال من TopBar لحد ما تبقى فيه شاشة إشعارات في الهاتف');

console.log(`PASS E285: ${total} زرار في هيكل التطبيق كلهم بيفعلوا حاجة، ومفيش جرس ميّت`);
