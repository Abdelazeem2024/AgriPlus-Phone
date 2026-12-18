import React from 'react';
import { useEffect, useState } from 'react';

type Props = {
  value: number;
  onChange: (n: number) => void;
  /** بيتنادى لما النص المكتوب مش رقم مفهوم — عشان النموذج يرفض الحفظ بدل ما يحفظ صفر */
  onInvalid?: (text: string | null) => void;
  placeholder?: string;
  required?: boolean;
  min?: number;
  step?: number;
  className?: string;
  disabled?: boolean;
  /** E999/M-002: قيمة مقنّعة على الشاشة (تكلفة مقفولة بكلمة سر الأرباح) —
   *  الإدخال شغال زي ما هو، الرقم المحفوظ/المكتوب ما بيبانش */
  masked?: boolean;
};

/**
 * الأرقام العربية (٠-٩) والفارسية (۰-۹) والفواصل العربية (٫ عشري، ٬ آلاف)
 * ⇒ لاتيني. المستخدم مصري وبيكتب عربي، والحقل كان بيقبل اللاتيني بس:
 * كتابة «١٠٠» كانت بتتجاهل الضغطة، الخانة تفضل فاضية، والقيمة تتسجّل صفر
 * من غير أي رسالة — على الفلوس. (المراجعة المستقلة، ١٣ ديسمبر)
 */
export function normalizeDigits(raw: unknown): string {
  let t = String(raw == null ? '' : raw)
    .replace(/[\u0660-\u0669]/g, c => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, c => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\u066B/g, '.')
    .replace(/\u066C/g, '') // ٬ فاصل آلاف صريح
    .replace(/[\u200e\u200f\u061c\u00a0\s]/g, '')
    .trim();
  // B4/U-065: الفاصلة عشرية في مصر («2,5»=2.5 لا 25)، و«1,234» ملتبسة
  // تبقى بفاصلتها ليكتشفها الحقل ويسأل بدل قراءة 1234 صامتًا.
  if (/^-?\d{1,3},\d{3}$/.test(t) || /^-?\d{1,3}\.\d{3}$/.test(t)) return t;
  if (/^\d{1,3}(,\d{3}){2,}(\.\d+)?$/.test(t)) return t.replace(/,/g, '');
  if (t.includes(',') && !t.includes('.')) t = t.replace(/,/g, '.');
  else if (t.includes(',') && t.includes('.')) t = t.replace(/,/g, '');
  return t;
}

export function isAmbiguousNumberText(raw: unknown): boolean {
  const t = normalizeDigits(raw);
  return /^-?\d{1,3}[,.]\d{3}$/.test(t);
}

/** النص (بعد التحويل) رقم جزئي مقبول؟ */
const PARTIAL_NUMBER = /^-?\d*\.?\d*$/;

/**
 * حقل رقمي يحفظ النص أثناء الكتابة ثم يحوّل لرقم — يمنع تجمد الإدخال في Electron
 */
/**
 * نص آخر خانة فلوس غير مفهومة في الصفحة (أو null).
 * النماذج بتستخدمه عشان ترفض الحفظ — الخانة بتعرض رسالة، لكن من غير الفحص ده
 * الحفظ كان بيكمّل بالقيمة القديمة بصمت.
 */
export function invalidMoneyText(): string | null {
  const el = typeof document === 'undefined' ? null : document.querySelector('[data-num-invalid="1"]');
  if (!el) return null;
  const raw = String(el.textContent || '');
  const m = raw.match(/«([^»]*)»/);
  return m ? m[1] : (raw.trim() || 'نص غير رقمي');
}

export default function NumberInput({ value, onChange, onInvalid, placeholder, required, min, step, className, disabled, masked }: Props) {
  const [text, setText] = useState(value === 0 ? '' : String(value));
  const [invalid, setInvalid] = useState<string | null>(null);

  useEffect(() => {
    // مزامنة خارجية فقط إذا لم يكن المستخدم يكتب رقمًا جزئيًا
    const ascii = normalizeDigits(text);
    const parsed = ascii === '' || ascii === '-' || ascii === '.' ? NaN : Number(ascii);
    if (!Number.isNaN(parsed) && parsed === value) return;
    if (document.activeElement?.getAttribute('data-num-input') === '1') return;
    setText(value === 0 ? '' : String(value));
    setInvalid(null);
  }, [value]);

  return (
    <>
      <input
        data-num-input="1"
        data-masked={masked ? '1' : undefined}
        type={masked ? 'password' : 'text'}
        autoComplete={masked ? 'off' : undefined}
        inputMode="decimal"
        value={text}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        aria-invalid={invalid ? 'true' : undefined}
        className={className || 'px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm outline-none focus:ring-2 focus:ring-secondary text-slate-900 dark:text-slate-100'}
        onChange={e => {
          const raw = e.target.value;
          const ascii = normalizeDigits(raw);
          setText(raw);
          if (isAmbiguousNumberText(raw)) {
            setInvalid(raw.trim());
            onInvalid?.(raw.trim());
            return;
          }
          if (ascii !== '' && !PARTIAL_NUMBER.test(ascii)) {
            // مش رقم: القيمة القديمة بتفضل زي ما هي، ورسالة بتسمّي النص
            setInvalid(raw.trim());
            onInvalid?.(raw.trim());
            return;
          }
          setInvalid(null);
          onInvalid?.(null);
          if (ascii === '' || ascii === '-' || ascii === '.') {
            onChange(0);
            return;
          }
          const n = Number(ascii);
          if (!Number.isNaN(n)) {
            if (min != null && n < min && ascii !== '') {
              // لا نمنع الكتابة، نمرر القيمة
            }
            onChange(n);
          }
        }}
        onBlur={() => {
          if (isAmbiguousNumberText(text)) { setInvalid(text.trim()); return; }
          const ascii = normalizeDigits(text);
          if (ascii === '' || ascii === '-' || ascii === '.' || !PARTIAL_NUMBER.test(ascii)) {
            if (invalid) return; // الرسالة ظاهرة والنص زي ما هو — مش بنمسحه
            setText(value === 0 ? '' : String(value));
          } else {
            const n = Number(ascii);
            if (!Number.isNaN(n)) {
              // F-9 (R35): صفر أو سالب في خانة حدها الأدنى موجب كان بيتحوّل بصمت
              // لـ0.0001 (أو لـ1 قبل كده) — الموظف بيكتب ٠ ويلاقي رقم تاني.
              // بقى رفض برسالة، والنص اللي كتبه بيفضل مكانه.
              if (min != null && min > 0 && n <= 0) {
                setInvalid(ascii);
                setText(String(value === 0 ? ascii : value));
                return;
              }
              const final = min != null ? Math.max(min, n) : n;
              setText(String(final));
              onChange(final);
            }
          }
        }}
      />
      {invalid ? (
        <span role="alert" data-num-invalid="1" className="block text-xs text-red-600 dark:text-red-400 mt-1">
          {isAmbiguousNumberText(invalid)
            // M-023: رسالة قصيرة بمثالين صريحين — الرفض نفسه حماية مقصودة
            // (الفاصلة عشرية في مصر) ومش هيتغيّر لقراءة آلاف.
            ? `«${invalid}» ملتبس — اكتب ${String(invalid).replace(/[,.]/g, '')} أو ${String(invalid).replace(',', '.')} قبل الحفظ.`
            : /^-?\d*\.?\d*$/.test(String(invalid)) && Number(invalid) <= 0
              ? `الكمية لازم تكون أكبر من صفر — «${invalid}» مش مقبول.`
              : `«${invalid}» مش رقم — اكتب المبلغ بالأرقام (عربي أو إنجليزي) أو سيب الخانة فاضية.`}
        </span>
      ) : null}
    </>
  );
}
