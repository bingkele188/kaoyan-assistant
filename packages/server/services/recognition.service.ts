import type { Database } from 'bun:sqlite';
import { AppError } from '../errors/app-error';
import { createImageService } from './image.service';
import { createUsageService } from './usage.service';
import { recognitionResultSchema, type RecognitionProvider } from '../providers/recognition.provider';

export function createRecognitionService(db: Database, images: ReturnType<typeof createImageService>, usage: ReturnType<typeof createUsageService>, provider: RecognitionProvider, timeoutMs = 60000) {
    type Row = { id: string; image_id: string; subject: string; status: string; result: string | null; model: string; mock: number };
    const decode = (row: Row) => ({ id: row.id, imageId: row.image_id, subject: row.subject, model: row.model, mock: !!row.mock, result: recognitionResultSchema.parse(JSON.parse(row.result!)) });
    return {
        get(user: string, id: string) {
            const row = db.query<Row, [string, string]>('SELECT * FROM photo_recognitions WHERE id = ? AND user_id = ?').get(id, user);
            if (!row || row.status !== 'completed') throw new AppError(404, 'RECOGNITION_NOT_FOUND', '识别记录不存在或无权访问。');
            return decode(row);
        },
        async recognize(user: string, imageId: string, subject: string, requestId: string, signal?: AbortSignal) {
            const row = db.transaction(() => {
                db.query("UPDATE photo_recognitions SET status = 'failed' WHERE status = 'pending' AND expires_at <= ?").run(Date.now());
                const existing = db.query<Row, [string, string]>('SELECT * FROM photo_recognitions WHERE user_id = ? AND request_id = ?').get(user, requestId);
                if (existing) {
                    if (existing.image_id !== imageId || existing.subject !== subject) throw new AppError(409, 'REQUEST_CONFLICT', '重复识别请求内容不同。');
                    if (existing.status === 'completed') return existing;
                    throw new AppError(409, 'RECOGNITION_BUSY', '该识别请求正在处理或已失败，请刷新后重试。');
                }
                if (db.query("SELECT id FROM photo_recognitions WHERE user_id = ? AND status = 'pending'").get(user)) throw new AppError(429, 'RECOGNITION_BUSY', '正在识别题目，请稍候。');
                const image = db.query('SELECT id FROM question_images WHERE id = ? AND user_id = ? AND expires_at > ?').get(imageId, user, Date.now());
                if (!image) throw new AppError(404, 'IMAGE_NOT_FOUND', '图片不存在、已过期或无权访问。');
                const id = crypto.randomUUID();
                db.query("INSERT INTO photo_recognitions VALUES (?,?,?,?,?,'pending',NULL,?,?,?)").run(id, user, requestId, imageId, subject, provider.model, Number(provider.mock), Date.now() + timeoutMs + 10000);
                return { id };
            })();
            if ('status' in row && row.status === 'completed') return decode(row as Row);
            try {
                const image = await images.read(user, imageId);
                const response = await usage.recognize(user, async () => {
                    const response = await provider.recognize(image, subject, signal);
                    recognitionResultSchema.parse(response.result);
                    signal?.throwIfAborted();
                    return response;
                }, provider.mock, signal);
                const updated = db.query("UPDATE photo_recognitions SET result = ?, status = 'completed' WHERE id = ? AND status = 'pending'").run(JSON.stringify(response.result), row.id);
                if (!updated.changes) throw new AppError(409, 'RECOGNITION_EXPIRED', '识别请求已过期，请重试。');
                return this.get(user, row.id);
            } catch (error) { db.query("UPDATE photo_recognitions SET status = 'failed' WHERE id = ? AND status = 'pending'").run(row.id); throw error; }
        },
    };
}
