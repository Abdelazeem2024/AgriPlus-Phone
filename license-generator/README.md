
## مفاتيح الهاتف (PROD-006)

زوج مفاتيح الهاتف موجود في `keys/PROD-006/`:

- `private-key.pem` — **لا يُرفع على git ولا يُشارك في أي محادثة**. بيتسلّم للي بيشغّل
  الأداة على جهازه. أي حد معاه الملف ده يقدر يولّد أكواد تفعيل.
- `public-key.txt` — المفتاح العام، وهو المضمَّن في `src/lib/mobileLicense.ts`
  (قايمة `ACCEPTED_PRODUCTS`). الحارس `tests/guards/e75-phone-key-pairs.ts` بيتأكد
  إن الاتنين زوج واحد، ولو اتباعدوا بيفشل.

توليد كود هاتف:

```
node generate.cjs <machineId> YEAR 1 --key-dir keys/PROD-006 --product PROD-006
```

⚠️ أي كود هاتف اتولّد بالمفتاح القديم توقف، وأي عميل هاتف محتاج كود جديد من الأداة دي.

**مجلد `keys/` للبائع وحده.** `package.json` بيشحن قائمة ملفات بيضاء
(`public`, `electron`, `dist`, `package.json`) فمجلد `license-generator` كله —
ومعه المفاتيح وسجل الإصدارات — مابيدخلش تطبيق العميل. الحارس
`tests/guards/e76-keys-not-packaged.ts` بيثبت ده. المفتاح العام موجود في
`keys/PROD-006/public-key.txt` جانب الخاص عشان المالك يشوف أي مفتاح البرنامج بيثق فيه
من غير ما يشغّل حاجة.
