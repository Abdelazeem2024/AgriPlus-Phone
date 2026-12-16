/**
 * E341 (r40 / E-15): وحدة الصوت موصولة بالجسر — مش كود ميت.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const preload = readFileSync(new URL('../../electron/preload.cjs', import.meta.url), 'utf8');
const main = readFileSync(new URL('../../electron/main.cjs', import.meta.url), 'utf8');
const voice = readFileSync(new URL('../../electron/aiVoice.cjs', import.meta.url), 'utf8');

assert.ok(/voiceStatus:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('voice-status'\)/.test(preload), 'preload فيه مفتاح voiceStatus');
assert.ok(/voiceTranscribe:/.test(preload), 'preload فيه مفتاح voiceTranscribe');
assert.ok(/ipcMain\.handle\('voice-status'/.test(main), 'main فيه handler لـvoice-status');
assert.ok(/ipcMain\.handle\('voice-transcribe'/.test(main), 'main فيه handler لـvoice-transcribe');
assert.ok(/require\('\.\/aiVoice\.cjs'\)/.test(main), 'والـhandlers بينادوا الوحدة المشحونة');
assert.ok(/module\.exports/.test(voice), 'الوحدة نفسها موجودة');
console.log('PASS E341: وحدة الصوت موصولة — مفتاحين في preload وhandlerين في main');
