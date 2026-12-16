/** يشغّل الترقيات على قاعدة موجودة في عملية منفصلة (نفس ملف المستخدم) */
import { loadDb } from './dbload';
const { db } = loadDb({ userData: process.env.AGRI_USERDATA });
db.initDatabase();
db.closeDb();
