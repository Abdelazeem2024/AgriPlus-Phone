/**
 * حوارات آمنة — في Electron تستخدم dialog النظامي عبر sendSync
 * ثم تعيد التركيز للنافذة (حل جذري لتجمد الإدخال).
 * M-088: على الهاتف/المتصفح التنبيه حوار داخلي عربي (مش window.alert
 * بتاع المتصفح). التأكيد لسه متزامن (مئات النداءات في المتجر بتقرا
 * نتيجته فورًا) فبيفضل حوار النظام لحد تحويل غير متزامن شامل مختبر.
 */

function restoreFocus() {
  setTimeout(() => {
    try {
      window.focus();
      document.body.style.pointerEvents = "auto";
      document.documentElement.style.pointerEvents = "auto";
      (window as any).electronAPI?.focusWindow?.();
    } catch { /* ignore */ }
  }, 30);
}

const alertQueue: string[] = [];
let alertOpen = false;

function showNextAlert() {
  if (alertOpen || typeof document === 'undefined' || !document.body) return;
  const message = alertQueue.shift();
  if (message == null) return;
  alertOpen = true;
  const overlay = document.createElement('div');
  overlay.setAttribute('data-testid', 'app-alert-dialog');
  overlay.setAttribute('role', 'alertdialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(2,6,23,.55);direction:rtl';
  const box = document.createElement('div');
  const dark = document.documentElement.classList.contains('dark');
  box.style.cssText = (dark ? 'background:#1e293b;color:#f1f5f9;' : 'background:#fff;color:#0f172a;') + 'border-radius:16px;padding:20px;max-width:420px;width:100%;box-shadow:0 20px 50px rgba(0,0,0,.35);font-family:Tahoma,Arial,sans-serif';
  const text = document.createElement('p');
  text.textContent = message;
  text.style.cssText = 'color:inherit;margin:0 0 16px;font-size:15px;line-height:1.7;white-space:pre-wrap;word-break:break-word';
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.textContent = 'حسنًا';
  ok.setAttribute('data-testid', 'app-alert-ok');
  ok.style.cssText = 'min-width:96px;min-height:44px;padding:10px 20px;border:0;border-radius:12px;background:#047857;color:#fff;font-size:15px;font-weight:700;cursor:pointer';
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
    alertOpen = false;
    restoreFocus();
    showNextAlert();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  ok.addEventListener('click', close);
  document.addEventListener('keydown', onKey, true);
  box.appendChild(text);
  box.appendChild(ok);
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  try { ok.focus(); } catch { /* ignore */ }
}

export function appAlert(message: string): void {
  const api = typeof window !== 'undefined' ? (window as any).electronAPI : null;
  if (api?.showMessageSync) {
    try { api.showMessageSync(String(message)); } finally { restoreFocus(); }
    return;
  }
  // بديل alert غير أصلي (حراس الاختبارات بيلتقطوا الرسائل بيه) يُستدعى
  // كما هو؛ على الجهاز الحقيقي alert أصلي فالحوار الداخلي هو اللي يظهر.
  if (typeof window !== 'undefined' && typeof window.alert === 'function'
      && !/\[native code\]/.test(String(window.alert))) {
    window.alert(String(message));
    return;
  }
  if (typeof document !== 'undefined' && document.body) {
    alertQueue.push(String(message));
    showNextAlert();
    return;
  }
  // بلا DOM (اختبارات/خادم): مفيش حوار يتعرض
  try { console.warn(String(message)); } catch { /* ignore */ }
}

export function appConfirm(message: string): boolean {
  try {
    const api = (window as any).electronAPI;
    if (api?.showConfirmSync) {
      return !!api.showConfirmSync(String(message));
    }
    return window.confirm(String(message));
  } finally {
    restoreFocus();
  }
}

export function closeDialog() {}
export function subscribeDialog(_fn: any) { return () => {}; }

/**
 * Band B: طلب كلمة سر البرنامج لفك/تشفير نسخة — حقل كلمة سر داخلي،
 * والقيمة ما بتتخزنش ولا بتتلوّج. null = إلغاء.
 */
export function appPromptPassword(message: string): Promise<string | null> {
  if (typeof document === 'undefined' || !document.body) {
    try {
      const v = (globalThis as any).prompt?.(message);
      return Promise.resolve(v == null ? null : String(v));
    } catch { return Promise.resolve(null); }
  }
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.setAttribute('data-testid', 'app-password-dialog');
    overlay.setAttribute('role', 'dialog');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(2,6,23,.55);direction:rtl';
    const box = document.createElement('div');
    const dark = document.documentElement.classList.contains('dark');
    box.style.cssText = (dark ? 'background:#1e293b;color:#f1f5f9;' : 'background:#fff;color:#0f172a;')
      + 'border-radius:16px;padding:20px;max-width:420px;width:100%;box-shadow:0 20px 50px rgba(0,0,0,.35);font-family:Tahoma,Arial,sans-serif';
    const text = document.createElement('p');
    text.textContent = message;
    text.style.cssText = 'margin:0 0 12px;font-size:15px;line-height:1.7;white-space:pre-wrap';
    const input = document.createElement('input');
    input.type = 'password';
    input.autocomplete = 'current-password';
    input.setAttribute('data-testid', 'app-password-input');
    input.style.cssText = 'width:100%;box-sizing:border-box;padding:12px;border-radius:10px;border:1px solid #94a3b8;font-size:16px;margin-bottom:14px;background:inherit;color:inherit';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;justify-content:flex-start';
    const ok = document.createElement('button');
    ok.type = 'button'; ok.textContent = 'موافق';
    ok.setAttribute('data-testid', 'app-password-ok');
    ok.style.cssText = 'min-width:96px;min-height:44px;padding:10px 20px;border:0;border-radius:12px;background:#047857;color:#fff;font-size:15px;font-weight:700;cursor:pointer';
    const cancel = document.createElement('button');
    cancel.type = 'button'; cancel.textContent = 'إلغاء';
    cancel.style.cssText = 'min-width:96px;min-height:44px;padding:10px 20px;border:0;border-radius:12px;background:#e2e8f0;color:#0f172a;font-size:15px;font-weight:700;cursor:pointer';
    const close = (value: string | null) => {
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      restoreFocus();
      resolve(value);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter') { e.preventDefault(); close(input.value); }
      if (e.key === 'Escape') { e.preventDefault(); close(null); }
    };
    ok.addEventListener('click', () => close(input.value));
    cancel.addEventListener('click', () => close(null));
    document.addEventListener('keydown', onKey, true);
    row.appendChild(ok); row.appendChild(cancel);
    box.appendChild(text); box.appendChild(input); box.appendChild(row);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    try { input.focus(); } catch { /* ignore */ }
  });
}
