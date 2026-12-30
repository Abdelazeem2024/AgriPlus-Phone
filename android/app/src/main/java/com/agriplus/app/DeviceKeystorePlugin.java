package com.agriplus.app;

import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.security.keystore.StrongBoxUnavailableException;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.security.MessageDigest;
import java.security.SecureRandom;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * AGP-249: مفتاح توقيع علامة التبنّي جوه Android Keystore.
 *
 * الفكرة: المفتاح الخاص بيتولد جوه عتاد الجهاز (StrongBox لو موجود، وإلا TEE)،
 * **مش بيتصدّر** بأي طريقة، وبيتوقّع/يتحقق من داخل النظام بس. فنسخ مجلد
 * Documents (الهوية + السجل + العلامة) على تليفون تاني ما بينفعش: العلامة
 * موقّعة بمفتاح مش موجود على الجهاز التاني، والتحقق بيفشل.
 *
 * ده **مجاني** بالكامل: جزء من نظام أندرويد، بلا سيرفر وبلا شهادة مدفوعة.
 * الحد الصادق: بيرفع الصعوبة (المهاجم لازم يشغّل كود جوه التطبيق على الجهاز
 * نفسه)، مش إغلاق تام — الإغلاق التام محتاج سيرفر.
 */
@CapacitorPlugin(name = "AgriKeystore")
public class DeviceKeystorePlugin extends Plugin {

    private static final String ALIAS = "agri_identity_v1";
    private static final String DATA_ALIAS = "agri_data_v1";
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";

    private KeyStore keyStore() throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        return ks;
    }

    private boolean exists() {
        try {
            return keyStore().containsAlias(ALIAS);
        } catch (Exception e) {
            return false;
        }
    }

    /** مستوى الحماية الفعلي: strongbox / tee / none */
    private String securityLevel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return "none";
        try {
            KeyStore ks = keyStore();
            if (!ks.containsAlias(ALIAS)) return "none";
            java.security.cert.Certificate cert = ks.getCertificate(ALIAS);
            if (cert == null) return "none";
            PublicKey pub = cert.getPublicKey();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && pub instanceof java.security.interfaces.ECPublicKey) {
                // StrongBox مش قابل للاستعلام مباشرة من الـKeyStore؛ بنعتمد على علم محفوظ وقت التوليد
                return getContext().getSharedPreferences("agri_keystore", 0).getString("level", "tee");
            }
            return "tee";
        } catch (Exception e) {
            return "none";
        }
    }

    private KeyPair generate(boolean tryStrongBox) throws Exception {
        KeyPairGenerator kpg = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, ANDROID_KEYSTORE);
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY)
                .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .setUserAuthenticationRequired(false);   // مفيش بصمة/نمط مطلوب
        if (tryStrongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            b.setIsStrongBoxBacked(true);
        }
        kpg.initialize(b.build());
        return kpg.generateKeyPair();
    }

    /** بينشئ المفتاح لو مش موجود. بيرجّع مستوى الحماية. */
    private String ensureKey() throws Exception {
        if (exists()) return securityLevel();
        String level = "tee";
        try {
            generate(true);
            level = "strongbox";
        } catch (StrongBoxUnavailableException e) {
            generate(false);
            level = "tee";
        } catch (Exception e) {
            // بعض الأجهزة بترمي ProviderException بدل StrongBoxUnavailableException
            try {
                generate(false);
                level = "tee";
            } catch (Exception e2) {
                return "none";
            }
        }
        getContext().getSharedPreferences("agri_keystore", 0).edit().putString("level", level).apply();
        return level;
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            String level = ensureKey();
            ret.put("available", !"none".equals(level));
            ret.put("level", level);
        } catch (Exception e) {
            ret.put("available", false);
            ret.put("level", "none");
            ret.put("message", String.valueOf(e.getMessage()));
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void sign(PluginCall call) {
        String payload = call.getString("payload");
        if (payload == null) { call.reject("payload مطلوب"); return; }
        // التوقيع لأختام حالة الجهاز بس — مش خدمة توقيع عامة للواجهة (PH-22)
        if (!payload.startsWith("agri-seal:v1:") || payload.length() > 8192) {
            call.reject("payload مش ختم حالة جهاز صالح"); return;
        }
        try {
            if ("none".equals(ensureKey())) { call.reject("Keystore مش متاح على الجهاز ده"); return; }
            KeyStore ks = keyStore();
            PrivateKey priv = (PrivateKey) ks.getKey(ALIAS, null);
            Signature s = Signature.getInstance("SHA256withECDSA");
            s.initSign(priv);
            s.update(payload.getBytes(StandardCharsets.UTF_8));
            byte[] sig = s.sign();
            JSObject ret = new JSObject();
            ret.put("signature", android.util.Base64.encodeToString(sig, android.util.Base64.NO_WRAP));
            ret.put("level", securityLevel());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void verify(PluginCall call) {
        String payload = call.getString("payload");
        String signature = call.getString("signature");
        JSObject ret = new JSObject();
        if (payload == null || signature == null) {
            ret.put("valid", false);
            call.resolve(ret);
            return;
        }
        try {
            KeyStore ks = keyStore();
            if (!ks.containsAlias(ALIAS)) { ret.put("valid", false); call.resolve(ret); return; }
            PublicKey pub = ks.getCertificate(ALIAS).getPublicKey();
            Signature s = Signature.getInstance("SHA256withECDSA");
            s.initVerify(pub);
            s.update(payload.getBytes(StandardCharsets.UTF_8));
            ret.put("valid", s.verify(android.util.Base64.decode(signature, android.util.Base64.NO_WRAP)));
        } catch (Exception e) {
            ret.put("valid", false);
        }
        call.resolve(ret);
    }

    /* ── U-016: مفتاح بيانات AES-GCM جوه Keystore (مش بيتصدّر) ──────────────
     * النص المشفّر = Base64(IV[12] || ciphertext+tag). فكّه على جهاز تاني أو
     * بتطبيق موقّع بشهادة تانية بيفشل: المفتاح مربوط بـUID التطبيق على الجهاز.
     * بلا مصادقة مستخدم (setUserAuthenticationRequired(false)) عشان صاحب
     * المحل ما يتعقّدش؛ الحماية ضد قراءة الملفات من برّه، مش ضد فتح التطبيق. */
    private SecretKey ensureDataKey() throws Exception {
        KeyStore ks = keyStore();
        if (ks.containsAlias(DATA_ALIAS)) {
            return (SecretKey) ks.getKey(DATA_ALIAS, null);
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(DATA_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setUserAuthenticationRequired(false)
                .setRandomizedEncryptionRequired(true);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) b.setIsStrongBoxBacked(true);
            kg.init(b.build());
            return kg.generateKey();
        } catch (Exception e) {
            // StrongBox مش متاح/بيرمي: TEE/برمجي من Keystore برضه مش بيتصدّر
            KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(DATA_ALIAS,
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .setUserAuthenticationRequired(false)
                    .setRandomizedEncryptionRequired(true)
                    .build();
            kg.init(spec);
            return kg.generateKey();
        }
    }

    @PluginMethod
    public void encrypt(PluginCall call) {
        String plaintext = call.getString("plaintext");
        if (plaintext == null) { call.reject("plaintext مطلوب"); return; }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, ensureDataKey());
            byte[] iv = cipher.getIV();
            byte[] ct = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            byte[] out = new byte[iv.length + ct.length];
            System.arraycopy(iv, 0, out, 0, iv.length);
            System.arraycopy(ct, 0, out, iv.length, ct.length);
            JSObject ret = new JSObject();
            ret.put("ciphertext", android.util.Base64.encodeToString(out, android.util.Base64.NO_WRAP));
            ret.put("level", securityLevel());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    /* E975 (عيب ٢): الفك ما بيولّدش مفتاحاً جديداً أبداً. غياب الـalias
     * معناه المفتاح ضاع — توليد بديل قبل فشل GCM كان بيخفي الفقد وبيخلي
     * كتابة لاحقة تدهس blob لا يُفك أصلاً بمفتاح جديد بصمت. التوليد
     * لتشفير جديد بس (encrypt/ensureDataKey). */
    private SecretKey existingDataKey() throws Exception {
        KeyStore ks = keyStore();
        if (!ks.containsAlias(DATA_ALIAS)) return null;
        return (SecretKey) ks.getKey(DATA_ALIAS, null);
    }

    @PluginMethod
    public void decrypt(PluginCall call) {
        String ciphertext = call.getString("ciphertext");
        if (ciphertext == null) { call.reject("ciphertext مطلوب"); return; }
        try {
            SecretKey key = existingDataKey();
            if (key == null) {
                call.reject("مفتاح بيانات Keystore مش موجود على الجهاز ده — النص المشفّر مش هيتفك ومش هيتولّد مفتاح بديل");
                return;
            }
            byte[] raw = android.util.Base64.decode(ciphertext, android.util.Base64.NO_WRAP);
            if (raw.length <= 12) { call.reject("نص مشفّر قصير"); return; }
            byte[] iv = new byte[12];
            System.arraycopy(raw, 0, iv, 0, 12);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
            byte[] pt = cipher.doFinal(raw, 12, raw.length - 12);
            JSObject ret = new JSObject();
            ret.put("plaintext", new String(pt, StandardCharsets.UTF_8));
            call.resolve(ret);
        } catch (Exception e) {
            // مفتاح مش موجود/نص معدَّل/جهاز تاني: رفض صريح، مش نص فاضي صامت
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    /* ── U-014: المفتاح العام لمفتاح التوقيع ────────────────────────────────
     * SPKI (X.509 SubjectPublicKeyInfo) base64. العام بطبيعته آمن للنشر:
     * بيتحط في رمز نقل الترخيص عشان جهاز جديد يتحقق من توقيع الجهاز الأصلي
     * بلا خادم. المفتاح الخاص ما بيطلعش من Keystore بأي طريقة. */
    @PluginMethod
    public void publicKey(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            if ("none".equals(ensureKey())) { ret.put("publicKey", ""); call.resolve(ret); return; }
            KeyStore ks = keyStore();
            PublicKey pub = ks.getCertificate(ALIAS).getPublicKey();
            ret.put("publicKey", android.util.Base64.encodeToString(pub.getEncoded(), android.util.Base64.NO_WRAP));
        } catch (Exception e) {
            ret.put("publicKey", "");
        }
        call.resolve(ret);
    }

    /* ── U-015: بصمة شهادة توقيع التطبيق ────────────────────────────────────
     * بتتربط في حمولات التبنّي/الهوية الموقّعة، فملفات منسوخة لتطبيق موقّع
     * بشهادة تانية (نسخة معدَّلة) ما تتقبلش حتى لو Keystore اتولّد من جديد. */
    @PluginMethod
    public void appSignature(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            android.content.pm.PackageInfo info;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                info = getContext().getPackageManager().getPackageInfo(
                        getContext().getPackageName(),
                        android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES);
                android.content.pm.Signature[] sigs =
                        info.signingInfo.getApkContentsSigners();
                ret.put("fingerprint", fingerprintOf(sigs[0].toByteArray()));
            } else {
                info = getContext().getPackageManager().getPackageInfo(
                        getContext().getPackageName(),
                        android.content.pm.PackageManager.GET_SIGNATURES);
                ret.put("fingerprint", fingerprintOf(info.signatures[0].toByteArray()));
            }
        } catch (Exception e) {
            ret.put("fingerprint", "");
        }
        call.resolve(ret);
    }

    private String fingerprintOf(byte[] cert) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(cert);
        StringBuilder sb = new StringBuilder();
        for (byte b : digest) sb.append(String.format("%02x", b));
        return sb.toString();
    }
}
