import { openDatabase } from './database';

const db = openDatabase();
console.log('数据库初始化和迁移完成。');
db.close();
