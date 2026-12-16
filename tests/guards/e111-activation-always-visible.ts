/**
 * E111: خانة كود التفعيل لازم تكون ظاهرة دايماً.
 *
 * اللي كان بيحصل: الخانة والزرار كانوا جوه `!licenseValid`. و`isLicenseValid()`
 * بترجّع true أثناء التجربة، فمحل دفع في أول يوم مالوش أي مكان يدخل فيه
 * الكود لمدة عشرة أيام — والخانة كانت بتختفي كمان بعد التفعيل، فمايقدرش
 * يعيد إدخال كود ولا ينقل الترخيص.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';
import Settings from '../../src/pages/Settings';

const D = () => (globalThis as any).document;
const byPh = (p: string) => D().querySelector(`input[placeholder="${p}"]`);

const electron = {
  getMachineId: async () => 'A'.repeat(32),
  dbLoad: async () => ({ success: true }),
  dbSave: async () => ({ success: true }),
  getVersion: async () => '1.7.6'
};

// ── 1) أثناء التجربة (licenseValid = true) — دي الحالة اللي كانت بتخفي الخانة ──
setupDom({ electron, storage: { [STORAGE_KEY]: JSON.stringify(makeData()) } });
let app = await renderApp(Settings);
assert.ok(byPh('أدخل كود التفعيل'),
  'خانة كود التفعيل ظاهرة أثناء التجربة (كانت مخفية لأن licenseValid=true)');
assert.ok(D().querySelector('[data-testid="license-clear"]'),
  'وزرار إلغاء التفعيل موجود جنبها');
const trialText = D().body.textContent || '';
assert.ok(trialText.includes('نسخة تجريبية'), 'وبادج التجربة وعدّاد الأيام زي ما هو');
await app.unmount();

// ── 2) بعد انتهاء التجربة (licenseValid = false) — لازم تفضل ظاهرة ──
const expired = makeData({ trialStart: new Date(Date.now() - 40 * 86400000).toISOString() });
setupDom({ electron, storage: { [STORAGE_KEY]: JSON.stringify(expired) } });
app = await renderApp(Settings);
assert.ok(byPh('أدخل كود التفعيل'), 'خانة الكود ظاهرة برضه بعد انتهاء التجربة');
assert.ok(D().querySelector('[data-testid="license-clear"]'), 'وزرار إلغاء التفعيل موجود');
await app.unmount();

console.log('PASS E111: خانة كود التفعيل وزر إلغاء التفعيل ظاهرين في التجربة وبعد انتهائها');
