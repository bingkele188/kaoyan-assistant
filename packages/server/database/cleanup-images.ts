import '../config/env';
import { openDatabase } from './database';
import { createImageService } from '../services/image.service';
const db = openDatabase();
try { await createImageService(db).cleanup(); console.log('已清理过期图片和超过一小时的孤立图片。'); }
finally { db.close(); }
