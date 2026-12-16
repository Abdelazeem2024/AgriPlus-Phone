# حرّاس المجموعة الحرجة

كل ملف هنا حارس لبند واحد من بنود ملف الأخطاء. كل حارس يشغّل كود البرنامج
الحقيقي (المتجر، التخزين، قاعدة البيانات، محرك التكلفة) لا نسخة منه.

## التشغيل

```bash
npm install
npx tsx tests/guards/run-all.mjs
```

كل حارس يعمل في عملية مستقلة. النجاح يعني `PASS`، والفشل يطبع رسالة
الشرط الذي لم يتحقق.

- `lib/harness.ts`: تشغيل `AppProvider` الحقيقي داخل DOM وهمي.
- `lib/dbload.ts` و`lib/sqlite-shim.cjs`: تشغيل `electron/db.cjs` الحقيقي
  على SQLite المدمجة في Node، بلا حاجة لمكتبات أصلية.


## تشغيل حارس واحد باليد
الحراس اللي بترسم شاشات React (e19b، e19c، e29d) محتاجة إعداد JSX بتاع التطبيق.
`run-all.mjs` بيمرّره تلقائياً، ولو بتشغّل حارس لوحده:

```
TSX_TSCONFIG_PATH=tsconfig.app.json tsx tests/guards/e19b-rows-reconcile.ts
```

من غير المتغير ده هتلاقي «React is not defined» لأن tsx بيقرأ tsconfig الجذر
اللي مالوش إعداد jsx.
