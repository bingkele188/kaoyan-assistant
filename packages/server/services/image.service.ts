import type { Database } from 'bun:sqlite';
import sharp from 'sharp';
import { mkdir, readFile, writeFile, unlink, readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from '../errors/app-error';

const MAX_BYTES = 8 * 1024 * 1024;
// A file is retained as long as a conversation or independent mistake snapshot uses it.
const referenced = `(EXISTS (SELECT 1 FROM photo_turn_sources s WHERE s.image_id = question_images.id) OR EXISTS (SELECT 1 FROM mistake_photo_sources s WHERE s.image_id = question_images.id))`;
type ImageRow = { id: string; user_id: string; width: number; height: number; bytes: number; expires_at: number };
export function createImageService(db: Database, directory = process.env.IMAGE_STORAGE_PATH || fileURLToPath(new URL('../data/images', import.meta.url)), now = Date.now) {
    const root = resolve(directory);
    const path = (id: string) => {
        if (!/^[a-f0-9-]{36}$/.test(id)) throw new AppError(404, 'IMAGE_NOT_FOUND', '图片不存在或无权访问。');
        return resolve(root, `${id}.webp`);
    };
    const locks = new Set<string>();
    let swept = -Infinity;
    async function cleanup() {
        if (now() - swept < 60000) return;
        swept = now();
        await mkdir(root, { recursive: true });
        const expired = db.query<ImageRow, [number, number]>(`SELECT * FROM question_images WHERE expires_at <= ? AND NOT ${referenced} AND NOT EXISTS (SELECT 1 FROM photo_recognitions r WHERE r.image_id = question_images.id AND r.status = 'pending' AND r.expires_at > ?)`).all(now(), now());
        for (const row of expired) { await unlink(path(row.id)).catch((error) => { if (error.code !== 'ENOENT') throw error; }); db.query('DELETE FROM question_images WHERE id = ?').run(row.id); }
        for (const name of await readdir(root)) {
            if (!/^[a-f0-9-]{36}\.webp$/.test(name)) continue;
            const id = name.slice(0, -5);
            if (!db.query('SELECT id FROM question_images WHERE id = ?').get(id) && now() - (await stat(path(id))).mtimeMs > 3600000) await unlink(path(id));
        }
    }
    function own(user: string, id: string) {
        path(id);
        const row = db.query<ImageRow, [string, string, number]>(`SELECT * FROM question_images WHERE id = ? AND user_id = ? AND (expires_at > ? OR ${referenced})`).get(id, user, now());
        if (!row) throw new AppError(404, 'IMAGE_NOT_FOUND', '图片不存在、已过期或无权访问。');
        return row;
    }
    return {
        async upload(user: string, base64: string, mime: string) {
            if (locks.has(user)) throw new AppError(429, 'IMAGE_BUSY', '图片正在上传，请稍候。');
            if (locks.size >= 2) throw new AppError(503, 'IMAGE_BUSY', '图片处理繁忙，请稍后再试。');
            locks.add(user);
            try {
                await mkdir(root, { recursive: true });
                await cleanup();
                if (db.query<{ count: number }, [string]>(`SELECT COUNT(*) AS count FROM question_images WHERE user_id = ? AND NOT ${referenced}`).get(user)!.count >= 10) throw new AppError(429, 'IMAGE_LIMIT', '临时图片已达上限，请先移除旧图。');
                if (base64.length > Math.ceil(MAX_BYTES / 3) * 4 || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) throw new AppError(400, 'INVALID_IMAGE', '图片数据无效或超过 8MB。');
                const source = Buffer.from(base64, 'base64');
                if (!source.length || source.length > MAX_BYTES) throw new AppError(413, 'IMAGE_TOO_LARGE', '图片大小须在 1 字节至 8MB 之间。');
                let result;
                try {
                    const input = sharp(source, { limitInputPixels: 12000000, failOn: 'warning' });
                    const meta = await input.metadata();
                    const expected = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }[mime];
                    if (!expected || meta.format !== expected || (meta.pages || 1) !== 1 || !meta.width || !meta.height || meta.width > 10000 || meta.height > 10000) throw new Error();
                    result = await input.rotate().webp({ quality: 95 }).toBuffer({ resolveWithObject: true });
                    if (result.data.length > MAX_BYTES) throw new Error();
                } catch { throw new AppError(400, 'INVALID_IMAGE', '请上传完整的 JPEG、PNG 或 WebP 静态图片，总像素不超过 1200 万，单边不超过 10000 像素。'); }
                const id = crypto.randomUUID();
                await writeFile(path(id), result.data, { flag: 'wx' });
                try { db.query('INSERT INTO question_images VALUES (?, ?, ?, ?, ?, ?)').run(id, user, result.info.width, result.info.height, result.data.length, now() + 86400000); }
                catch (error) { await unlink(path(id)); throw error; }
                return { id, width: result.info.width, height: result.info.height, bytes: result.data.length, url: `/api/images/${id}` };
            } finally { locks.delete(user); }
        },
        async read(user: string, id: string) { own(user, id); try { return await readFile(path(id)); } catch { throw new AppError(404, 'IMAGE_NOT_FOUND', '图片已失效，请重新上传。'); } },
        async remove(user: string, id: string) {
            own(user, id);
            if (db.query(`SELECT id FROM question_images WHERE id = ? AND ${referenced}`).get(id)) return;
            if (db.query("SELECT id FROM photo_recognitions WHERE image_id = ? AND status = 'pending' AND expires_at > ?").get(id, now())) throw new AppError(409, 'IMAGE_BUSY', '图片正在识别，请结束后再移除。');
            // Delete metadata before awaiting I/O, so no new recognition can attach to this file.
            db.query('DELETE FROM question_images WHERE id = ? AND user_id = ?').run(id, user);
            await unlink(path(id)).catch((error) => { if (error.code !== 'ENOENT') throw error; });
        },
        cleanup,
    };
}
