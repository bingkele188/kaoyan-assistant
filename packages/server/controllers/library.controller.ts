import { Router } from 'express';
import type { Database } from 'bun:sqlite';
import { z } from 'zod';
import { subjectIds, resourceTypes, learningStages, englishScopes, validModule, validYear } from '../../shared/library';
import { createLibraryService } from '../services/library.service';
import { AppError } from '../errors/app-error';

export function libraryRouter(db: Database) {
    const router = Router();
    const service = createLibraryService(db);
    const querySchema = z.object({
        subject: z.enum(subjectIds).default('math'),
        q: z.string().trim().max(160).default(''),
        module: z.string().max(100).default(''),
        type: z.enum(['', ...resourceTypes]).default(''),
        stage: z.enum(['', ...learningStages]).default(''),
        favorites: z.enum(['0', '1']).default('0'),
        englishScope: z.enum(['', ...englishScopes]).optional(),
        examYear: z.string().refine(validYear).optional(),
    }).strict().superRefine((query, ctx) => {
        if (!validModule(query.subject, query.module)) ctx.addIssue({ code: 'custom', path: ['module'], message: '模块与学科不匹配' });
        if (query.subject !== 'english' && query.englishScope !== undefined) ctx.addIssue({ code: 'custom', path: ['englishScope'], message: '仅英语支持适用范围' });
        if (query.subject !== 'politics' && query.examYear !== undefined) ctx.addIssue({ code: 'custom', path: ['examYear'], message: '仅政治支持考试年份' });
    });
    const parseId = (input: unknown) => {
        const parsed = z.string().regex(/^[a-z0-9][a-z0-9-]{2,79}$/).safeParse(input);
        if (!parsed.success) throw new AppError(400, 'INVALID_INPUT', '资源 ID 无效。');
        return parsed.data;
    };
    router.get('/', (req, res) => {
        const parsed = querySchema.safeParse(req.query);
        if (!parsed.success) throw new AppError(400, 'INVALID_INPUT', '搜索或筛选参数无效。');
        res.json(service.list(res.locals.user.id, { ...parsed.data, favorites: parsed.data.favorites === '1' }));
    });
    router.put('/favorites/:id', (req, res) => { service.favorite(res.locals.user.id, parseId(req.params.id)); res.json({ favorite: true }); });
    router.delete('/favorites/:id', (req, res) => { service.unfavorite(res.locals.user.id, parseId(req.params.id)); res.status(204).end(); });
    return router;
}
