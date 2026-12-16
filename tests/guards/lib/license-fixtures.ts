/**
 * أداة مشتركة لحراس الترخيص: كود `AGRI2` **موقّع فعلاً** بمفتاح Ed25519 عشوائي،
 * مع المفتاح العام بتاعه. الحراس بتمرّره كـoverride (مسموح في NODE_ENV=test بس)،
 * فالقبول/الرفض سببه منطق الهوية مش التوقيع.
 *
 * مهم: الحراس لازم تحطّ `process.env.NODE_ENV = 'test'` **قبل** استيراد
 * الموديولات اللي بتقرا البوابة دي وقت التحميل.
 */
import crypto from 'node:crypto';
import * as ed from '@noble/ed25519';

export interface MintedCode { code: string; pubkeyHex: string; productId: string; machineId: string }

function b64url(buf: Uint8Array): string {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function mintLicenseCode(machineId: string, opts: { type?: string; productId?: string } = {}): Promise<MintedCode> {
  const productId = opts.productId || 'PROD-002';
  const priv = crypto.randomBytes(32);
  const pub = await ed.getPublicKeyAsync(priv);
  const payload = [productId, machineId, opts.type || 'PERM', '', '20261201', '0', '20261201'].join('|');
  const sig = await ed.signAsync(new TextEncoder().encode(payload), priv);
  return {
    code: `AGRI2.${b64url(new TextEncoder().encode(payload))}.${b64url(sig)}`,
    pubkeyHex: Buffer.from(pub).toString('hex'),
    productId,
    machineId
  };
}
