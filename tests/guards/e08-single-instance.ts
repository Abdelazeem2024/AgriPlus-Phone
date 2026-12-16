/**
 * E08: نسخة واحدة من البرنامج — قفل النسخة الواحدة والتركيز على النافذة الموجودة.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const main = fs.readFileSync(path.join(here, '../../electron/main.cjs'), 'utf8');
assert.ok(main.includes('requestSingleInstanceLock'), 'لازم قفل نسخة واحدة');
assert.ok(/if\s*\(!gotSingleInstanceLock\)[\s\S]{0,120}app\.quit\(\)[\s\S]{0,120}process\.exit\(0\)/.test(main), 'النسخة التانية لازم تقفل وتخرج قبل لمس القاعدة');
assert.ok(main.includes("'second-instance'"), 'لازم معالج للنافذة التانية');
assert.ok(/second-instance[\s\S]{0,300}focus\(\)/.test(main), 'لازم تركيز النافذة الموجودة');
console.log('PASS E08: قفل نسخة واحدة وتركيز النافذة الموجودة');
