/**
 * E347 (r41 / E-15): `aiVoiceAvailable` متعرض على الجسر فعلاً.
 * العيب على r40: `AIAssistant.tsx` بيسأل `api?.aiVoiceAvailable` قبل ما يوري
 * زرار الصوت، والجسر (`electron/preload.cjs`) مكانش بيعرّضه أصلاً — فالسؤال
 * بيفضل undefined والزرار مايظهرش أبداً، والميزة موجودة ومش موصولة.
 * الحارس ده بيتأكد إن الطرفين موجودين وبيقروا نفس القناة، وإن حالة الصوت
 * الحقيقية من `electron/aiVoice.cjs` بترجّع شكل معروف.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (p: string) => fs.readFileSync(path.join(here, '../..', p), 'utf8');

const preload = read('electron/preload.cjs');
assert.ok(/aiVoiceAvailable\s*:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('voice-available'\)/.test(preload),
  'الجسر بيعرّض aiVoiceAvailable على قناة voice-available');

const main = read('electron/main.cjs');
assert.ok(/ipcMain\.handle\('voice-available'/.test(main), 'والعملية الرئيسية بتستجيب لقناة voice-available');

const page = read('src/pages/AIAssistant.tsx');
assert.ok(/api\?\.aiVoiceAvailable/.test(page), 'والواجهة بتسأل على نفس الاسم (مش اسم تاني)');

// الحالة الحقيقية: getStatus موجود وبيرجّع كائن — القناة بتقرا منه
// (بنعمل stub لـ`app` زي أي حارس بيلمس electron/*.cjs، وإلا getPath بيرمي)
const os = await import('node:os');
const tmp = (await import('node:fs')).mkdtempSync(path.join(os.tmpdir(), 'agri-voice-'));
const electronPath = require.resolve('electron');
(require as any).cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: { app: { getPath: () => tmp } } };
const voice = require('../../electron/aiVoice.cjs');
assert.strictEqual(typeof voice.getStatus, 'function', 'aiVoice.cjs فيه getStatus');
const st = voice.getStatus();
assert.ok(st && typeof st === 'object', `getStatus بيرجّع كائن — طلع ${typeof st}`);
console.log('PASS E347: aiVoiceAvailable موصول من الواجهة للجسر للعملية الرئيسية، وحالة الصوت بتتقرا');
