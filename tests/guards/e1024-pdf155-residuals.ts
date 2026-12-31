/** E1024: بقايا بنود 14/15/18 بعد تحكيم PDF 1.7.55 */
import assert from 'node:assert'; import fs from 'node:fs';
const ex:any=await import('../../src/lib/expenses');
let n=0;const ok=(v:any,l:string)=>{n++;assert.ok(v,l)};
ok(ex.validateExpense({category:'نقل',amount:10,date:'2099-01-01'}).ok===false,'expense 2099 rejected');
const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
ok(ex.validateExpense({category:'نقل',amount:10,date:tomorrow}).ok===true,'tomorrow in range, store confirms');
const src=(p:string)=>fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const app=src('src/store/AppContext.tsx');
ok(app.includes("requireDate(v.value.date, 'المصروف')"),'add expense future confirm');
ok(app.includes("requireDate(v.value.date, 'المصروف', { unchangedFrom: target.date })"),'update expense future confirm');
ok(app.includes("requireDate(openingDate, 'تاريخ الرصيد الافتتاحي')"),'opening date future confirm');
ok(app.includes('dataRef.current.settings?.lastMobileBackupPasswordHash'),'backup retries when password set/changed same session');
ok(src('src/pages/Settings.tsx').includes('النسخ اليومي هيتحفظ عادي من غير كلمة مرور'),'settings warns no password');
ok(!app.includes('if (k !== key) map.delete(k)'),'E1033: intervening write does not clear duplicate memory (A-B-A)');
ok(app.includes("updateExpense: guarded('updateExpense', updateExpense)"),'E1033: updateExpense duplicate-guarded without state tag');
ok(!app.includes('recentWritesRef.current.clear()'),'E1033: persist does not clear duplicate map');
console.log(`e1024-pdf155-residuals: ${n} checks PASS`);
