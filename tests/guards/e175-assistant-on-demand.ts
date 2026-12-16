/**
 * E175: المساعد بيتحمّل **عند الطلب** — مش جزء من باندل فتح التطبيق.
 *
 * ليه الحارس ده اتكتب تاني (المراجع المستقل كسره):
 * النسخة الأولى كانت بتدور بـregex على سطر واحد بعينه:
 *   - كانت بتقبل أي سطر مطابق لـ`lazy(() => import('./pages/AIAssistant'))`
 *     وتحتها `import AIAssistant from ...` بالاسم ده بالظبط. فلو حد كتب
 *     `import AIAssistantEager from './pages/AIAssistant'` (اسم مستعار) وساب
 *     سطر الـlazy، الحارس كان **أخضر** والاستيراد الثابت كان في باندل الفتح.
 *   - فحص الملفات التانية كان: «فيه استيراد من assistantContext **و** مفيش
 *     `await import(` في الملف». فسطر lazy واحد في نفس الملف كان بيكفّي
 *     عشان يغطّي استيراد ثابت حقيقي.
 *
 * الإصلاح: مفيش regex على نص السطر. الحارس بيفكّ كل ملفات `src` بالـAST
 * (TypeScript parser) ويجمع **كل** الحواف: import، export...from، import=،
 * require() — استيراد ثابت، مهما كان الاسم المحلي؛ و import() — ديناميكي.
 * وبعدين:
 *   ١) مفيش استيراد ثابت (runtime) لصفحة المساعد ولا لطبقة السياق في أي ملف،
 *      إلا الصفحة نفسها ← طبقة السياق (وهي نفسها بتتحمّل عند الطلب).
 *   ٢) من نقطة فتح التطبيق (`src/main.tsx`) مفيش مسار استيراد ثابت بيوصل
 *      للمساعد — ده اللي بيثبت إنه مش في باندل الفتح.
 *   ٣) سطر lazy لازم يكون **حقيقي**: الـimport الديناميكي جواه لازم يوصل
 *      لملف الصفحة، والمتغير اللي lazy بيرجّعه لازم يكون مستخدم في
 *      `<Route element={<.../>}>` جوه `<Suspense>`.
 *   ٤) الاستيراد الديناميكي بيشتغل فعلاً وبيرجّع إجابة صح.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const PAGE = 'src/pages/AIAssistant.tsx';
const CONTEXT = 'src/lib/assistantContext.ts';
const ASSISTANT = new Set([PAGE, CONTEXT]);

// ── كل ملفات المصدر ──
const walk = (dir: string, out: string[] = []): string[] => {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = dir + '/' + e.name;
    if (e.isDirectory()) { if (!/^(node_modules|dist|coverage|\.vite)$/.test(e.name)) walk(rel, out); }
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(rel);
  }
  return out;
};
const files = walk('src').sort();
assert.ok(files.includes(PAGE) && files.includes(CONTEXT), 'ملفات المساعد لازم تكون في src');

const exists = (rel: string) => {
  const abs = path.join(root, rel);
  return fs.existsSync(abs) && fs.statSync(abs).isFile();
};

/** بيحوّل مسار الاستيراد لمسار ملف جوه الشجرة (بيدعم المسار النسبي و@/ من tsconfig) */
function resolveSpec(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = 'src/' + spec.slice(2);
  else if (spec.startsWith('.')) base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  else return null; // حزمة خارجية
  const cands = [base, base + '.ts', base + '.tsx', base + '.js', base + '/index.ts', base + '/index.tsx'];
  return cands.find(exists) ?? null;
}

type Edge = { from: string; spec: string; to: string | null; kind: 'static' | 'dynamic'; line: number; typeOnly: boolean };
const edges: Edge[] = [];

const parse = (rel: string) => ts.createSourceFile(
  rel, read(rel), ts.ScriptTarget.Latest, true, rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
);
const lineOf = (sf: ts.SourceFile, node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

for (const rel of files) {
  const sf = parse(rel);
  const push = (node: ts.Node, spec: string, kind: 'static' | 'dynamic', typeOnly = false) =>
    edges.push({ from: rel, spec, to: resolveSpec(rel, spec), kind, line: lineOf(sf, node), typeOnly });

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      // import type {X} from '...' — بيتشال وقت الكومبايل، مش حافة runtime
      const typeOnly = !!node.importClause?.isTypeOnly;
      push(node, node.moduleSpecifier.text, 'static', typeOnly);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      push(node, node.moduleSpecifier.text, 'static', !!node.isTypeOnly);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)
      && ts.isStringLiteral(node.moduleReference.expression)) {
      push(node, node.moduleReference.expression.text, 'static');
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteral(arg)) push(node, arg.text, 'dynamic');
        else push(node, '<نص غير ثابت>', 'dynamic');
      } else if (ts.isIdentifier(node.expression) && node.expression.text === 'require'
        && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) {
        push(node, node.arguments[0].text, 'static');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

const where = (e: Edge) => `${e.from}:${e.line} («${e.spec}»${e.to ? ' → ' + e.to : ''})`;

// ═══ ١) مفيش استيراد ثابت للمساعد تحت أي اسم محلي ═══
const staticToAssistant = edges.filter(e => e.kind === 'static' && !e.typeOnly && e.to && ASSISTANT.has(e.to));
const illegal = staticToAssistant.filter(e => !(e.from === PAGE && e.to === CONTEXT));
assert.deepStrictEqual(illegal.map(where), [],
  'استيراد ثابت للمساعد من ملف مش مسموح: ' + illegal.map(where).join('، ')
  + ' — الاستيراد الثابت بيدخّل المساعد في باندل فتح التطبيق مهما كان الاسم المحلي');

// الصفحة نفسها مالهاش استيراد ثابت من أي مكان
assert.ok(!staticToAssistant.some(e => e.to === PAGE && !e.typeOnly),
  'صفحة المساعد مستوردة استيراداً ثابتاً — لازم lazy بس');

// ═══ ٢) من نقطة الفتح مفيش مسار ثابت بيوصل للمساعد ═══
const staticAdj = new Map<string, string[]>();
for (const e of edges) {
  if (e.kind !== 'static' || e.typeOnly || !e.to) continue;
  if (!staticAdj.has(e.from)) staticAdj.set(e.from, []);
  staticAdj.get(e.from)!.push(e.to);
}
const seen = new Set<string>(['src/main.tsx']);
const queue = ['src/main.tsx'];
while (queue.length) for (const to of staticAdj.get(queue.shift()!) ?? []) if (!seen.has(to)) { seen.add(to); queue.push(to); }
const reachable = [...seen].filter(f => ASSISTANT.has(f));
assert.deepStrictEqual(reachable, [],
  `المساعد في باندل الفتح: فيه مسار استيراد ثابت من src/main.tsx بيوصل لـ${reachable.join('، ')}`);

// ═══ ٣) كل lazy حقيقي: بيوصل لملف موجود، ومستخدم في Route جوه Suspense ═══
const appRel = 'src/App.tsx';
const appSf = parse(appRel);
const lazyVars: { name: string; target: string | null; line: number }[] = [];
const findLazy = (node: ts.Node) => {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer
    && ts.isCallExpression(node.initializer) && ts.isIdentifier(node.initializer.expression)
    && node.initializer.expression.text === 'lazy') {
    const fn = node.initializer.arguments[0];
    let target: string | null = null;
    let sawDynamic = false;
    const scan = (n: ts.Node) => {
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
        sawDynamic = true;
        const a = n.arguments[0];
        if (a && ts.isStringLiteral(a)) target = resolveSpec(appRel, a.text);
      }
      ts.forEachChild(n, scan);
    };
    if (fn) scan(fn);
    assert.ok(sawDynamic, `${appRel}:${lineOf(appSf, node)} — lazy بدون import() ديناميكي جواه`);
    lazyVars.push({ name: node.name.text, target, line: lineOf(appSf, node) });
  }
  ts.forEachChild(node, findLazy);
};
findLazy(appSf);
assert.ok(lazyVars.length > 0, `${appRel} لازم يكون فيه lazy(() => import(...))`);

const usedInRoute = (sf: ts.SourceFile, name: string, insideSuspense: boolean): boolean => {
  const tag = (n: ts.JsxElement | ts.JsxSelfClosingElement) =>
    ts.isJsxElement(n) ? n.openingElement.tagName : n.tagName;
  const inSuspense = (n: ts.Node) => {
    if (!insideSuspense) return true;
    if (ts.isJsxElement(n) && tag(n).getText(sf) === 'Suspense') return true;
    return false;
  };
  const hit = (n: ts.Node): boolean => {
    if (ts.isJsxAttribute(n) && n.name.getText(sf) === 'element' && n.initializer && ts.isJsxExpression(n.initializer)
      && n.initializer.expression) {
      const scan = (x: ts.Node): boolean => {
        if (ts.isJsxElement(x) || ts.isJsxSelfClosingElement(x)) {
          if (tag(x).getText(sf) === name) return true;
        }
        return ts.forEachChild(x, scan) ?? false;
      };
      if (scan(n.initializer.expression)) {
        // هل الـRoute ده جوه <Suspense>؟
        let p: ts.Node | undefined = n;
        while (p) { if (inSuspense(p)) return true; p = p.parent; }
      }
    }
    return ts.forEachChild(n, hit) ?? false;
  };
  return hit(sf);
};

for (const v of lazyVars) {
  assert.ok(v.target && exists(v.target),
    `${appRel}:${v.line} — lazy('${v.name}') بيعمل import لمسار مش موجود: ${v.target ?? 'مفيش import() نص ثابت'}`);
  assert.ok(usedInRoute(appSf, v.name, true),
    `${appRel}:${v.line} — المتغير '${v.name}' مش مستخدم في <Route element={<${v.name} />}> جوه <Suspense>: lazy معلّق ومش مسار حقيقي`);
}

// ═══ ٤) الاستيراد الديناميكي بيشتغل فعلاً ═══
const mod: any = await import('../../src/lib/assistantContext');
assert.strictEqual(typeof mod.assistantTurn, 'function', 'الاستيراد الديناميكي رجّع assistantTurn');
assert.strictEqual(mod.MAX_HISTORY, 30, 'النافذة ٣٠ رسالة');

const item = { productId: 'p1', productName: 'ملاثيون ٥٧', quantity: 1, unitPrice: 400, total: 400, costAtSale: 100 };
const data: any = {
  customers: [{ id: 'c1', name: 'أحمد علي', phone: '0100', openingBalance: 0 }],
  representatives: [],
  products: [{ id: 'p1', name: 'ملاثيون ٥٧', purchasePrice: 100, salePrice: 400, currentStock: 100, minStock: 0 }],
  invoices: [{ id: 'i1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد علي', items: [item],
    subtotal: 400, discount: 0, total: 400, notes: '', date: '2026-12-05',
    createdAt: '2026-12-05T00:00:00.000Z', updatedAt: '2026-12-05T00:00:00.000Z' }],
  returns: [], collections: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [], payments: [],
  stockMovements: [], auditLogs: [], settings: {}, license: {}, trialStart: ''
};
const turn = mod.assistantTurn('كام صافي الربح الشهر ده؟', mod.emptyAssistantContext(), data);
assert.ok(turn.reply.understood, 'المساعد جاوب بعد التحميل عند الطلب: ' + JSON.stringify(turn.reply));

const lazyName = lazyVars.map(v => v.name).join('، ');
console.log(`PASS E175: المساعد lazy فعلاً — ${files.length} ملف مصدر اتفكّوا بالـAST، `
  + `0 استيراد ثابت (${staticToAssistant.length} حافة ثابتة مسموحة: الصفحة ← طبقة السياق)، `
  + `مفيش مسار ثابت من src/main.tsx للمساعد، و'${lazyName}' مستخدم في Route جوه Suspense، والاستيراد الديناميكي بيرجّع إجابة صح`);
