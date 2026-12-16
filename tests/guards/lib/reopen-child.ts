/** يفتح قاعدة موجودة في عملية منفصلة ويطبع اللي اتقرأ منها */
import { loadDb } from './dbload';
const { db } = loadDb({ userData: process.env.AGRI_USERDATA });
db.initDatabase();
const data = db.loadAllData();
db.closeDb();
process.stdout.write('###DATA###' + JSON.stringify(data));
