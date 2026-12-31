/**
 * أداة مشتركة لحراس قناة التحديث (AGP-092/093/094/095).
 *
 * بتصنع بيان تحديث **موقّع فعلاً** بمفتاح Ed25519 عشوائي (عشان البوابة الحقيقية
 * تعدّي، مش نتخطاها)، وبتوفّر بدائل محقونة على نقاط الـio المعلَنة في
 * appUpdate.ts: fetch، كتابة ملف التحديث، وبلجن التثبيت. كل البدائل حقن على
 * نقطة معلَنة — مفيش أي تعديل على سلوك المنتج في الحارس.
 */
import crypto from 'node:crypto';
import * as ed from '@noble/ed25519';

export const MANIFEST_URL = 'https://abdelazeem2024.github.io/Agri-plus-updates-/android/latest.json';
export const MANIFEST_ORIGIN = 'https://abdelazeem2024.github.io';

export interface UpdateFixture {
  manifest: any;
  pubkeyHex: string;
  apk: Uint8Array;
}

export async function makeSignedUpdate(opts: { version?: string; versionCode?: number } = {}): Promise<UpdateFixture> {
  const { canonicalPayload } = await import('../../../src/lib/appUpdate');
  const priv = crypto.randomBytes(32);
  const pub = await ed.getPublicKeyAsync(priv);
  const pubkeyHex = Buffer.from(pub).toString('hex');
  const apk = new Uint8Array(crypto.randomBytes(4096));
  const sha256 = crypto.createHash('sha256').update(Buffer.from(apk)).digest('hex');
  const version = opts.version || '1.7.50';
  const unsigned = {
    product: 'agri-plus',
    platform: 'android',
    version,
    versionCode: opts.versionCode || 1070500,
    // نسبي دائماً: المستهلكون (e905/e907) بيفحصوا بوقت حقيقي بلا now محقون،
    // فالثابت كان ينفجر يوم انتهائه (2027-06-01) ويقلب البناء أحمر بلا عيب.
    publishedAt: new Date(Date.now() - 16 * 86400000).toISOString(),
    expiresAt: new Date(Date.now() + 180 * 86400000).toISOString(),
    url: `${MANIFEST_ORIGIN}/Agri-plus-updates-/android/agri-plus-${version}.apk`,
    size: apk.length,
    sha256
  };
  const sig = await ed.signAsync(new TextEncoder().encode(canonicalPayload(unsigned as any)), priv);
  return { manifest: { ...unsigned, signature: Buffer.from(sig).toString('base64') }, pubkeyHex, apk };
}

export interface FetchStub {
  urls: string[];
  apkFetches: () => number;
  restore: () => void;
}

export function stubUpdateFetch(fx: UpdateFixture): FetchStub {
  const realFetch = globalThis.fetch;
  const urls: string[] = [];
  let apkFetches = 0;
  globalThis.fetch = (async (url: any) => {
    const u = String(url);
    urls.push(u);
    if (u.includes('update-pubkey')) {
      return { ok: true, status: 200, text: async () => fx.pubkeyHex } as any;
    }
    if (u.endsWith('latest.json')) {
      return { ok: true, status: 200, json: async () => fx.manifest, url: MANIFEST_URL } as any;
    }
    if (u.endsWith('.apk')) {
      apkFetches++;
      return {
        ok: true,
        status: 200,
        url: u,
        arrayBuffer: async () => fx.apk.buffer.slice(fx.apk.byteOffset, fx.apk.byteOffset + fx.apk.byteLength)
      } as any;
    }
    return { ok: false, status: 404 } as any;
  }) as any;
  return {
    urls,
    apkFetches: () => apkFetches,
    restore: () => { globalThis.fetch = realFetch; }
  };
}

/** بديل كتابة ملف التحديث (بيئة الاختبار مالهاش مساحة تطبيق) */
export function stubUpdateStorage(au: any): void {
  // U-011: التنزيل المتدفق بيستخدم appendFile/readFile/deleteFile — البديل
  // لازم يغطي كل واجهة التخزين وإلا وقع على Filesystem الويب (IndexedDB)
  const files = new Map<string, string>();
  au.updateStorageIo.writeFile = async (path: string, data: string) => { files.set(path, data); return {}; };
  au.updateStorageIo.appendFile = async (path: string, data: string) => {
    files.set(path, (files.get(path) || '') + data); return {};
  };
  au.updateStorageIo.readFile = async (path: string) => {
    if (!files.has(path)) throw new Error('not found');
    return { data: files.get(path) };
  };
  au.updateStorageIo.deleteFile = async (path: string) => { files.delete(path); };
  au.updateStorageIo.getUri = async () => ({ uri: 'file:///data/agri-update.apk' });
}

/** بديل بلجن التثبيت — بيسجّل الترتيب عشان الحارس يقيس «قبل/بعد» */
export function stubInstaller(au: any, opts: { allowed?: boolean; started?: boolean } = {}) {
  const order: string[] = [];
  au.updateInstallerIo.canInstall = async () => {
    order.push('canInstall');
    return { allowed: opts.allowed !== false };
  };
  au.updateInstallerIo.install = async () => {
    order.push('install');
    return { started: opts.started !== false };
  };
  au.updateInstallerIo.notify = async () => { order.push('notify'); };
  au.updateInstallerIo.openInstallSettings = async () => { order.push('openInstallSettings'); };
  return { order };
}
