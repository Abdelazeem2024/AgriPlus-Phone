/**
 * E969 (طلب المالك ١٦ ديسمبر — «صوت مع إشعار التحديث»): قناة الإشعارات لازم
 * تكون قناة **جديدة** فيها صوت، لأن أندرويد ما بيسمحش بتغيير سلوك قناة بعد
 * إنشائها (توثيق أندرويد الرسمي، «Create and manage notification channels»:
 * «After you create a notification channel, you can't change the notification
 * behaviors. The user has complete control at that point. However, you can
 * still change a channel's name and description.»).
 *
 * المقاس على 0070 (قبل الإصلاح): القناة `agri_updates` بتتنشأ بأهمية DEFAULT
 * بلا صوت، والجافا مش بتنادي setSound خالص ⇒ الإشعار بيطلع ساكت.
 *
 * اللي الحارس بيتأكد منه:
 *  ١) القناة اللي الكود بيتكلم عليها = `agri_updates_v2` (جديدة، مش القديمة).
 *  ٢) بتتنشأ بأهمية بتسمح بالصوت (DEFAULT أو HIGH — «makes noise» في التوثيق).
 *  ٣) الصوت = صوت النظام الافتراضي (`Settings.System.DEFAULT_NOTIFICATION_URI`)،
 *     ومفيش ملف صوت مرفق في الحزمة (R.raw / mp3 / ogg).
 *  ٤) مفيش `setSound` على **الإشعار** نفسه — يعني قرار المستخدم في إعدادات
 *     النظام بيتحترم ومش بيتكسر.
 *  ٥) القناة القديمة مااتحذفتش (`deleteNotificationChannel` مش موجودة).
 *  ٦) الإشعار بيتبني على نفس قناة الصوت.
 */
import assert from 'node:assert';
import fs from 'node:fs';

const here = new URL('.', import.meta.url);
const java = fs.readFileSync(new URL('../../android/app/src/main/java/com/agriplus/app/UpdateInstallerPlugin.java', here), 'utf8');

// ١) القناة الجديدة
const idDecl = java.match(/CHANNEL_ID\s*=\s*"([^"]+)"/);
assert.ok(idDecl, 'فيه ثابت CHANNEL_ID في الجافا');
assert.strictEqual(idDecl![1], 'agri_updates_v2',
  `قناة الإشعارات لازم تكون جديدة اسمها agri_updates_v2 — الكود بيقول ${idDecl![1]}`);

// ٢) بتتنشأ بأهمية بتسمح بالصوت
const created = java.match(/new NotificationChannel\(\s*CHANNEL_ID\s*,\s*"([^"]*)"\s*,\s*NotificationManager\.IMPORTANCE_([A-Z_]+)/);
assert.ok(created, 'القناة بتتنشأ بـ NotificationChannel باسم ظاهر وأهمية');
assert.ok(/^[^A-Za-z]*$|[\u0600-\u06FF]/.test(created![1]) && created![1].trim().length > 0,
  'اسم القناة الظاهر للمستخدم مش فاضي');
assert.ok(['DEFAULT', 'HIGH', 'MAX'].includes(created![2]),
  `الأهمية لازم تسمح بالصوت (IMPORTANCE_DEFAULT/HIGH) — الكود بيقول IMPORTANCE_${created![2]}`);

// ٣) الصوت من النظام، ومفيش ملف صوت في الحزمة
assert.ok(/channel\.setSound\(\s*Settings\.System\.DEFAULT_NOTIFICATION_URI/.test(java),
  'صوت القناة = صوت إشعارات النظام الافتراضي (Settings.System.DEFAULT_NOTIFICATION_URI)');
assert.ok(!/R\.raw\.|\.mp3|\.ogg|getSoundUri\(/.test(java), 'مفيش ملف صوت مرفق بالحزمة');

// ٤) مفيش تجاوز لقرار المستخدم: ممنوع setSound على الإشعار نفسه
const withoutChannel = java.replace(/channel\.setSound\(/g, '');
assert.ok(!/\.setSound\(/.test(withoutChannel),
  'مفيش setSound على الإشعار نفسه — ده بيكسر قرار المستخدم في إعدادات النظام');

// ٥) القناة القديمة مااتحذفتش
assert.ok(!/deleteNotificationChannel/.test(java), 'مفيش حذف للقناة القديمة agri_updates');

// ٦) الإشعار بيتبني على نفس القناة اللي فيها الصوت
assert.ok(/new NotificationCompat\.Builder\(\s*getContext\(\)\s*,\s*CHANNEL_ID\s*\)/.test(java),
  'الإشعار بيتبني على CHANNEL_ID نفسها (فالصوت بيمشي عليه)');

console.log('PASS E969: إشعار التحديث على قناة جديدة agri_updates_v2 بأهمية '
  + created![2] + ' وصوت النظام الافتراضي، بلا ملف صوت في الحزمة، وبلا setSound على الإشعار، والقناة القديمة مااتحذفتش');
