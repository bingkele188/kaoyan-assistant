import { Router } from 'express';
import type { Database } from 'bun:sqlite';
import { z } from 'zod';
import { createImageService } from '../services/image.service';
import { AppError } from '../errors/app-error';
import { createRecognitionService } from '../services/recognition.service';
import { createRecognitionProvider, recognitionConfig } from '../providers/recognition.provider';
import { createUsageService } from '../services/usage.service';
import { readEnv } from '../config/env';
export function imageRouter(db: Database, usage: ReturnType<typeof createUsageService>) {
    const router = Router();
    const images = createImageService(db);
    const config = recognitionConfig();
    const recognition = createRecognitionService(db, images, usage, createRecognitionProvider(config), config.timeoutMs);
    router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
    router.post('/', async (req, res) => {
        const result = z.object({ mime: z.enum(['image/jpeg', 'image/png', 'image/webp']), base64: z.string().min(1).max(11184812) }).safeParse(req.body);
        if (!result.success) throw new AppError(400, 'INVALID_IMAGE', '图片格式或大小不符合要求。');
        res.status(201).json({ image: await images.upload(res.locals.user.id, result.data.base64, result.data.mime) });
    });
    router.get('/recognition-config', (_req, res) => res.json({ enabled: config.enabled, mock: config.mock, model: config.model, provider: config.enabled && !config.mock ? new URL(config.baseUrl).hostname : null, maxQuestionChars: Math.min(readEnv().MAX_INPUT_CHARS, 4000) }));
    router.get('/recognitions/:id', (req, res) => res.json({ recognition: recognition.get(res.locals.user.id, req.params.id) }));
    router.post('/:id/recognize', async (req, res) => {
        if (!config.enabled) throw new AppError(503, 'RECOGNITION_NOT_CONFIGURED', '尚未配置图片识别服务，请联系管理员；文字答疑仍可用。');
        const body = z.object({ requestId: z.uuid(), subject: z.enum(['综合备考', '考研数学', '考研英语', '考研政治', '专业课']) }).strict().safeParse(req.body);
        if (!body.success || !z.uuid().safeParse(req.params.id).success) throw new AppError(400, 'INVALID_INPUT', '识别请求参数无效。');
        const abort = new AbortController(); const close = () => abort.abort(); res.on('close', close);
        try { res.json({ recognition: await recognition.recognize(res.locals.user.id, req.params.id, body.data.subject, body.data.requestId, abort.signal) }); }
        finally { res.off('close', close); }
    });
    router.get('/:id', async (req, res) => { const bytes = await images.read(res.locals.user.id, req.params.id); res.type('image/webp').send(bytes); });
    router.delete('/:id', async (req, res) => { await images.remove(res.locals.user.id, req.params.id); res.status(204).end(); });
    return router;
}
