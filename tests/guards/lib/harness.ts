/**
 * أداة اختبار صغيرة: تشغّل مكوّن AppProvider الحقيقي داخل DOM وهمي (jsdom)
 * وتلتقط دوال المتجر الحقيقية، حتى يختبر الحارس نفس الكود الذي يعمل في البرنامج
 * لا نسخة منه.
 */
import { JSDOM } from 'jsdom';

export function setupDom(opts: { electron?: any; storage?: Record<string, string> } = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
  const g: any = globalThis;
  g.window = dom.window;
  g.document = dom.window.document;
  try { Object.defineProperty(g, 'navigator', { value: dom.window.navigator, configurable: true }); } catch {}
  g.HTMLElement = dom.window.HTMLElement;
  g.Node = dom.window.Node;
  g.Event = dom.window.Event;
  g.MouseEvent = dom.window.MouseEvent;
  g.localStorage = dom.window.localStorage;
  g.atob = (s: string) => Buffer.from(s, 'base64').toString('binary');
  g.btoa = (s: string) => Buffer.from(s, 'binary').toString('base64');
  g.IS_REACT_ACT_ENVIRONMENT = true;
  (dom.window as any).alert = () => {};
  (dom.window as any).confirm = () => true;
  if (opts.electron) (dom.window as any).electronAPI = opts.electron;
  if (opts.storage) for (const [k, v] of Object.entries(opts.storage)) dom.window.localStorage.setItem(k, v);
  return dom;
}

export const STORAGE_KEY = 'agri-plus-data';

export function savedData(): any {
  const raw = (globalThis as any).localStorage.getItem(STORAGE_KEY);
  return raw ? JSON.parse(raw) : null;
}

export async function renderApp(Component?: any) {
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react');
  const mod: any = await import('../../../src/store/AppContext');
  const captured: any = {};
  function Probe() {
    captured.ctx = mod.useApp();
    return null;
  }
  const container = (globalThis as any).document.createElement('div');
  (globalThis as any).document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(React.createElement(mod.AppProvider, null,
      React.createElement(Probe, null),
      Component ? React.createElement(Component, null) : null));
  });
  // اسمح لتحميل البيانات غير المتزامن بالانتهاء
  await act(async () => { await new Promise(r => setTimeout(r, 20)); });
  return {
    act,
    ctx: () => captured.ctx,
    unmount: async () => { await act(async () => { root.unmount(); }); }
  };
}

export function makeData(overrides: any = {}) {
  return {
    customers: [], representatives: [], products: [], invoices: [], collections: [],
    returns: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [],
    payments: [], stockMovements: [],
    settings: { name: 'شركة المبادر', phone: '', address: '', currency: 'ج.م', profitPassword: '' },
    license: { activated: false, type: 'trial', machineId: '' },
    auditLogs: [], trialStart: new Date().toISOString(),
    ...overrides
  };
}

/** N41-04: test-only native simulation by patching Capacitor module, no production hook. */
export async function forceNativeForTest(native = true) {
  const core: any = await import('@capacitor/core');
  core.Capacitor.isNativePlatform = () => native;
}
