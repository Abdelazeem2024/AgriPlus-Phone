/**
 * E364 (r46 / E-13): سياسة محتوى (CSP) على الهاتف.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, '../../index.html'), 'utf8');

const m = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
assert.ok(m, 'index.html فيه CSP');
const policy = m![1];
assert.ok(/default-src 'self'/.test(policy), 'default-src محصور في نفس الأصل');
assert.ok(/script-src 'self'/.test(policy), 'والسكربتات من نفس الأصل بس');
assert.ok(!/unsafe-eval/.test(policy), 'ومفيش eval');
assert.ok(/object-src 'none'/.test(policy), 'وobject-src ممنوع');
assert.ok(/frame-ancestors 'none'/.test(policy), 'ومفيش تأطير من برّه');

console.log('PASS E364: سياسة محتوى مقفولة — نفس الأصل، بلا eval، بلا تأطير');
