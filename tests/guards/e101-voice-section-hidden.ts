/**
 * E101: قسم الصوت مايظهرش في بناء مفيهوش الميزة.
 *
 * اللي كان بيحصل: قسم الإدخال الصوتي في الإعدادات كان بيتخفي بس لو
 * window.electronAPI مش موجود. البناء اللي بيتسلّم كـ«بلوكات تتلزق يدوياً»
 * فيه electronAPI بس مفيهوش معالجات الصوت — فالقسم كان بيظهر بزرار
 * «تحميل تلقائي الآن» اللي بيرجع فوراً من غير أي حاجة، وصاحب المحل يدوس
 * عشر مرات ويفتكر البرنامج باظ أو النت بايظ.
 *
 * الحارس ده بيرسم القسم في الحالتين: electronAPI بلا دوال صوت (لازم مايبانش)
 * و electronAPI بدوال صوت (لازم يبان)، ويتحقق من النص الظاهر.
 */
import assert from 'node:assert';
import { setupDom, renderApp } from './lib/harness';
import AIVoiceSettings from '../../src/components/AIVoiceSettings';

const TITLE = 'الإدخال الصوتي للمساعد الذكي';
const STEP = 'خطوة واحدة أخيرة متبقية';

// ── 1) بناء مفيهوش ميزة الصوت: القسم مش موجود خالص ──
setupDom({ electron: { dbLoad: async () => ({ success: true }), dbSave: async () => ({ success: true }), getVersion: async () => '1.7.6' } });
let app = await renderApp(AIVoiceSettings);
let doc = (globalThis as any).document;
let text = (doc.body.textContent || '');
assert.ok(!text.includes(TITLE), 'القسم مايظهرش في بناء مفيهوش aiVoiceStatus — اللي ظهر: ' + text.slice(0, 120));
assert.ok(!text.includes(STEP), 'ولا زرار «تحميل النموذج» بيبان');
assert.strictEqual(text.trim(), '', 'القسم بيرجّع null فعلاً (مفيش أي نص في الشاشة)');
await app.unmount();

// ── 2) بناء فيه الميزة: القسم بيظهر بحالته الحقيقية ──
let statusCalls = 0;
setupDom({
  electron: {
    dbLoad: async () => ({ success: true }),
    dbSave: async () => ({ success: true }),
    getVersion: async () => '1.7.6',
    aiVoiceStatus: async () => { statusCalls++; return { modelReady: false, binaryReady: true, voiceDir: '/tmp/voice', modelSizeApprox: 75 * 1024 * 1024 }; },
    aiVoiceDownloadModel: async () => ({ success: true })
  }
});
app = await renderApp(AIVoiceSettings);
doc = (globalThis as any).document;
await app.act(async () => { await new Promise(r => setTimeout(r, 30)); });
text = (doc.body.textContent || '');
assert.ok(text.includes(TITLE), 'القسم بيظهر لما الميزة موجودة: ' + text.slice(0, 120));
assert.ok(text.includes(STEP), 'وبيقول إن الخطوة الأخيرة هي تحميل النموذج');
assert.ok(statusCalls >= 1, 'وقرأ حالة الصوت فعلاً من الجسر (' + statusCalls + ')');
await app.unmount();

console.log('PASS E101: قسم الصوت بيختفي في بناء مفيهوش الميزة، وبيظهر لما تكون موجودة');
