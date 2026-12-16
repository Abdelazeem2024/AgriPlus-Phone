/**
 * E10: مستمع تغيّر حالة الصفحة يُزال عند الخروج، فلا يتكرر الحفظ.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const saves: any[] = [];
setupDom({
  storage: { 'agri-plus-data': JSON.stringify(makeData()) },
  electron: {
    dbLoad: async () => ({ success: false }),
    dbSave: async (d: any) => { saves.push(d); return { success: true }; }
  }
});
const app = await renderApp();
await app.unmount();
const afterUnmount = saves.length;

Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
window.dispatchEvent(new Event('pagehide'));
document.dispatchEvent(new Event('visibilitychange'));
await new Promise(r => setTimeout(r, 100));
assert.strictEqual(saves.length, afterUnmount, 'ما ينفعش يحصل حفظ بعد الخروج من الشاشة');
console.log('PASS E10: مستمع حالة الصفحة اتشال عند الخروج');
