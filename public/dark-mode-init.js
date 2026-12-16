/**
 * AGP-096: الوضع الليلي بيتظبّط من ملف خارجي، مش سكربت مضمَّن في index.html.
 * السبب: سياسة المحتوى عندنا `script-src 'self'` بلا nonce/hash، فأي سكربت
 * مضمَّن بيتمنع (المتصفح بيحظره، والصفحة بتفضل بيضاء لحد ما React يرسم) —
 * يعني الوضع الليلي ما كانش بيتظبّط أصلاً قبل الرسم.
 *
 * الملف ده بيُحمَّل متزامن في <head> قبل أي رسم، فبيمنع «ومضة» الشاشة البيضاء
 * عند بدء التشغيل. نفس منطق AppContext بالظبط: الافتراضي داكن عند أول تشغيل.
 */
(function () {
  try {
    var isDark = localStorage.getItem('agri-dark-default-v175')
      ? localStorage.getItem('darkMode') !== 'false'
      : true;
    if (isDark) document.documentElement.classList.add('dark');
  } catch (e) {
    /* التخزين مقفول (وضع خاص) — نسيب الافتراضي من الـCSS */
  }
})();
