import { useEffect, useMemo, useState } from 'react';
import { Gift, Copy, Check, MessageCircle, Users, UserPlus, Trophy, Sparkles } from 'lucide-react';
import { useApp } from '../store/AppContext';

const CONTACT_PHONE = '01037235921';

/**
 * يولّد كوداً فريداً وثابتاً لهذا الجهاز/الترخيص بصيغة AGP-XXXX-YY، مبنياً على
 * بصمة الجهاز نفسها — بدون أي خادم، ونفس الكود يظهر دائماً لنفس التثبيت.
 */
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // بدون I/O/0/1 لتفادي الالتباس

/** تجزئة ٦٤-بت من بصمة الجهاز (A-22: ٣٢-بت واحد كان بيكرر) */
export function inviteHash(seed: string): number {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < seed.length; i++) {
    const c = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
    h2 = (h2 ^ (h2 >>> 13)) >>> 0;
  }
  const mixed = (h1 ^ Math.imul(h2, 0xc2b2ae35)) >>> 0;
  return mixed * 0x100000000 + (h2 >>> 0);
}

function base32(n: number, len: number): string {
  let out = '';
  let v = n;
  for (let i = 0; i < len; i++) {
    out = B32[Math.floor(v % 32)] + out;
    v = Math.floor(v / 32);
  }
  return out;
}

/**
 * D-20 (r49): الكود كان مشتق من هاش ومقصوص على `h % 32^8`، والنتيجة المقاسة
 * على ٢٠٠٬٠٠٠ بصمة: **١٩ تصادم** و**كل الأكواد بتنتهي بـ`AA`** — لأن `inviteHash`
 * بيرجّع رقم أكبر من ٥٣ بت و`Number` بيفقد البتات الصغيرة، فآخر خانتين ثابتين.
 * الفضاء الحقيقي كان ~٢^٣٢، مش «١٫١ تريليون».
 *
 * القاعدة الجديدة (نفس وصفة الكمبيوتر PC-106): أبجدية ٣٢ حرف (بلا I/O/0/1) ·
 * **١٠ خانات عشوائية** من `crypto` · الكود بيتولّد **مرة واحدة ويتخزّن**، فمش
 * مشتق من البصمة ولا بيتغيّر بين تشغيلين · الفضاء 32^10 ≈ ١٫١٣×١٠^١٥.
 */
const INVITE_BODY_LEN = 10;

function randomInviteBody(): string {
  const bytes = new Uint8Array(INVITE_BODY_LEN);
  const c: any = (globalThis as any).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else throw new Error('crypto unavailable');
  // 256 % 32 === 0 ⇒ توزيع متساوي بلا انحياز
  return Array.from(bytes).map(b => B32[b % 32]).join('');
}

export function generateInviteCode(_seed?: string): string {
  const body = randomInviteBody();
  return `AGP-${body.slice(0, 5)}-${body.slice(5)}`;
}

const INVITE_CODE_KEY = 'agp-invite-code';
// بيقبل صيغة r49 (٥+٥ من أبجدية ٣٢) والصيغة القديمة (٤+٤) — أكواد الأجهزة
// اللي اتولدت قبل التحديث ما تتكسرش وما تتولّدش من جديد
const INVITE_CODE_RE = /^AGP-[A-Z0-9]{4,5}-[A-Z0-9]{4,5}$/;

/** الكود الثابت للجهاز: بيتولّد مرة ويتخزّن — نفس الكود في كل تشغيل */
export function getOrCreateInviteCode(seed: string, taken: string[] = [], storedInData?: string): string {
  // AGP-235 (r53): الكود كان في `localStorage` بس ⇒ `localStorage.clear()`
  // بيغيّره، والوعد في الشاشة «فريد لحساب عميلك» بيبقى كلام. الترتيب بقى:
  // بيانات البرنامج (بتتحفظ في قاعدة الجهاز والنسخ) ⇒ اللوكال ⇒ توليد جديد.
  const fromData = String(storedInData || '').trim();
  if (fromData && INVITE_CODE_RE.test(fromData)) {
    try { localStorage.setItem(INVITE_CODE_KEY, fromData); } catch { /* تخزين مقفول */ }
    return fromData;
  }
  try {
    const saved = localStorage.getItem(INVITE_CODE_KEY);
    if (saved && INVITE_CODE_RE.test(saved)) return saved;
  } catch { /* تخزين مقفول */ }
  const code = generateUniqueInviteCode(seed, taken);
  try { localStorage.setItem(INVITE_CODE_KEY, code); } catch { /* تخزين مقفول */ }
  return code;
}

/** توليد بفحص تصادم حقيقي على الأكواد المعروفة — مش ادعاء تفرد */
export function generateUniqueInviteCode(seed: string, taken: string[] = []): string {
  const set = new Set((taken || []).map(t => String(t).trim().toUpperCase()));
  for (let salt = 0; salt < 1000; salt++) {
    const code = generateInviteCode(salt === 0 ? seed : `${seed}#${salt}`);
    if (!set.has(code.toUpperCase())) return code;
  }
  return generateInviteCode(`${seed}#${Date.now()}`);
}

const TIERS = [
  { count: '1', title: 'دعوة صديق واحد بنجاح', reward: '3 شهور تفعيل مجانًا', icon: UserPlus, tone: 'from-emerald-500 to-teal-600' },
  { count: '2', title: 'دعوة صديقين بنجاح', reward: '6 شهور تفعيل مجانًا', icon: Users, tone: 'from-teal-500 to-emerald-700' },
  { count: '3', title: 'دعوة 3 أصدقاء بنجاح', reward: 'سنة كاملة تفعيل مجانًا!', icon: Trophy, tone: 'from-amber-500 to-yellow-600' }
];

export default function Rewards() {
  const { licenseValid, data, updateSettings } = useApp();
  const [machineId, setMachineId] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const api = (window as any).electronAPI;
    if (api?.getMachineId) api.getMachineId().then(setMachineId);
  }, []);

  const inviteCode = useMemo(() => {
    const seed = machineId || data.license?.machineId || 'stored';
    const code = getOrCreateInviteCode(seed, [], (data.settings as any)?.inviteCode);
    // أول مرة: نثبّته في بيانات البرنامج كمان (مش لوكال ستوريج بس)
    if (code && (data.settings as any)?.inviteCode !== code) {
      try { updateSettings({ inviteCode: code } as any); } catch { /* مش هنكسر الشاشة */ }
    }
    return code;
  }, [machineId, data.license?.machineId, (data.settings as any)?.inviteCode]);

  const handleCopy = async () => {
    if (!inviteCode) return;
    try {
      await navigator.clipboard.writeText(inviteCode);
    } catch {
      const el = document.createElement('textarea');
      el.value = inviteCode;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      document.body.removeChild(el);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-10">
      {/* الرأس */}
      <div className="text-center space-y-2 pt-2">
        <h1 className="flex items-center justify-center gap-3 text-4xl font-extrabold text-slate-800 dark:text-white">
          <span>مكافآتي</span>
          <span className="inline-flex w-11 h-11 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-yellow-500 shadow-lg shadow-amber-500/30">
            <Gift className="w-6 h-6 text-white" />
          </span>
        </h1>
        <p className="text-slate-500 dark:text-slate-400 text-sm font-medium">
          ادعُ أصدقاءك، واربح اشتراكًا مجانيًا!
        </p>
      </div>

      {/* بطاقات المكافآت الثلاث */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {TIERS.map((t) => (
          <div
            key={t.count}
            className="relative overflow-hidden rounded-3xl bg-white dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700 shadow-lg dark:shadow-black/30 p-6 flex flex-col items-center text-center gap-4 transition-transform hover:-translate-y-1"
          >
            <div className={`absolute inset-x-0 top-0 h-1.5 bg-gradient-to-l ${t.tone}`} />
            <div className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${t.tone} flex items-center justify-center shadow-md`}>
              <t.icon className="w-7 h-7 text-white" />
            </div>
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-500 dark:text-slate-300">{t.title}</p>
              <div className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-l ${t.tone} shadow-md`}>
                <span className="text-base">🎁</span>
                <p className="text-base font-extrabold text-white whitespace-nowrap">{t.reward}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* كود الدعوة */}
      <div className="rounded-3xl bg-gradient-to-br from-slate-900 to-emerald-950 dark:from-black dark:to-emerald-950 p-8 shadow-2xl shadow-emerald-950/30 relative overflow-hidden">
        <Sparkles className="absolute -left-4 -top-4 w-28 h-28 text-emerald-400/10" />
        <div className="relative space-y-4 text-center">
          <p className="text-sm font-bold text-emerald-300/80 tracking-wide">كود الدعوة الخاص بك</p>

          {!licenseValid ? (
            <div className="py-6">
              <p className="text-white/70 text-sm">
                يظهر كود الدعوة الخاص بك تلقائياً بعد تفعيل البرنامج.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-center gap-3 flex-wrap">
                <div className="px-6 py-3 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-sm">
                  <span className="text-2xl md:text-3xl font-mono font-extrabold tracking-widest text-amber-300">
                    {inviteCode || '—'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!inviteCode}
                  className={`flex items-center gap-2 px-5 py-3 rounded-2xl font-bold text-sm transition-all ${
                    copied
                      ? 'bg-emerald-500 text-white'
                      : 'bg-amber-400 hover:bg-amber-300 text-slate-900'
                  }`}
                >
                  {copied ? <Check className="w-5 h-5" /> : <Copy className="w-5 h-5" />}
                  {copied ? 'تم النسخ' : 'نسخ'}
                </button>
              </div>

              <p className="text-white/50 text-xs max-w-md mx-auto leading-relaxed pt-1">
                يتم إنشاء كود الدعوة تلقائياً بعد تفعيل البرنامج، وهو كود خاص بمحلك؛ عند أي تشابه نادر يُحسم عند التواصل معنا — ولا تُحتسب الدعوات غير الحقيقية أو المكررة.
              </p>
            </>
          )}
        </div>
      </div>

      {/* شرح النظام */}
      <p className="text-center text-sm text-slate-500 dark:text-slate-400 font-medium">
        كل دعوة ناجحة تقربك من مكافأة أكبر. شارك كودك الآن وابدأ في جمع التفعيل المجاني.
      </p>

      {/* التواصل */}
      <div className="rounded-2xl bg-amber-50 border-2 border-amber-300 p-5 text-center space-y-2 shadow-md">
        <p className="text-sm font-bold text-slate-900">
          عند دعوة صديق، اطلب منه ذكر هذا الكود عند التواصل معنا — وسنضيف مكافأتك تلقائياً عند تفعيله.
        </p>
        <div className="flex items-center justify-center gap-2 pt-1">
          <span className="font-mono font-bold text-lg text-slate-900" dir="ltr">{CONTACT_PHONE}</span>
          <span className="flex items-center gap-1 text-emerald-700 text-sm font-semibold">
            <MessageCircle className="w-4 h-4" /> واتساب
          </span>
        </div>
      </div>

      {/* ملاحظة أسفل الصفحة */}
      <p className="text-center text-[11px] text-slate-400 dark:text-slate-500 max-w-lg mx-auto leading-relaxed">
        تُحتسب الدعوة بعد تسجيل العميل الجديد وتفعيل البرنامج، ولا تُحتسب الدعوات الوهمية أو المكررة.
      </p>
    </div>
  );
}
