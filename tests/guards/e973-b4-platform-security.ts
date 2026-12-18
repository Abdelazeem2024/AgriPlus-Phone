import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, forceNativeForTest } from './lib/harness';
const read=(p:string)=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
assert.ok(!read('src/db/capacitorDb.ts').includes('__AGRI_TEST_FORCE_NATIVE__'),'N41-04 hook removed');
assert.ok(!read('electron/preload.cjs').includes('ActivationRecord'),'U-048 IPC surface removed');
assert.ok(!read('src/App.tsx').includes('licenseGenerate'),'U-048 fake generate removed');
const manifest=read('android/app/src/main/AndroidManifest.xml');
assert.ok(!manifest.includes('requestLegacyExternalStorage'),'U-047 no legacy storage');
// U-047: الكاميرا/قراءة التخزين موجودة كإزالة صريحة بس (tools:node=remove)
// عشان ما تتدمجش من بلجنات في الـAPK — مش كإذن فعلي
for (const perm of ['CAMERA','READ_MEDIA_IMAGES','MANAGE_EXTERNAL_STORAGE']) {
  const line = manifest.split('\n').find(l => l.includes('android.permission.' + perm)) || '';
  assert.ok(line.includes('tools:node="remove"'), 'U-047 ' + perm + ' removed from merged manifest: ' + line);
}
// B1/M-033: قراءة التخزين معلنة لأندرويد ١٠ وأقدم بس (مراسي Documents)
{
  const line = manifest.split('\n').find(l => l.includes('android.permission.READ_EXTERNAL_STORAGE')) || '';
  assert.ok(line.includes('maxSdkVersion="29"') && !line.includes('tools:node="remove"'), 'B1/M-033 READ maxSdk29: ' + line);
}
const upd=read('src/lib/appUpdate.ts');
assert.ok(upd.includes("state: 'manifest-404'") && upd.includes('قناة التحديث غير منشورة بعد (404)'),'404 explicit');
assert.ok(upd.includes('agri-update-schedule-v1') && upd.includes('failureCount'),'backoff persisted');
assert.ok(!upd.includes('releases/latest') && !upd.includes('api.github.com'),'no latest/api');
assert.ok(read('.github/workflows/build-android.yml').includes('vars.AGRI_UPDATE_PUBKEY_HEX'),'public key is repo variable not secret');
setupDom({}); await forceNativeForTest(true);
const bio:any=await import('../../src/lib/biometricLock');
let calls=0; bio.biometricIo.verify=async()=>{calls++; await new Promise(r=>setTimeout(r,20));};
const out=await Promise.all([bio.verifyBiometric(),bio.verifyBiometric(),bio.verifyBiometric()]);
assert.strictEqual(calls,1,'U-078 single flight'); assert.deepStrictEqual(out,['ok','ok','ok']);
console.log('PASS e973 batch4 platform/security');
