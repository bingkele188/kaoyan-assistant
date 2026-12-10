import { Router } from 'express';
import { z } from 'zod';
import type { Database } from 'bun:sqlite';
import { createMistakeService, mistakeIdsSchema } from '../services/mistake.service';
import { AppError } from '../errors/app-error';

export function mistakeRouter(db: Database) {
    const router = Router();
    const service = createMistakeService(db);
    function parse<T>(schema: z.ZodType<T>, input: unknown) { const result = schema.safeParse(input); if (!result.success) throw new AppError(400, 'INVALID_INPUT', '参数格式无效。'); return result.data; }
    const id = (input: unknown) => parse(z.uuid(), input);
    router.get('/', (req, res) => {
        const q = parse(z.object({ subject: z.string().max(80).default(''), status: z.enum(['', '未掌握', '复习中', '已掌握']).default(''), offset: z.coerce.number().int().min(0).max(1000000).default(0), q: z.string().trim().max(160).default('') }), req.query);
        res.json(service.list(res.locals.user.id, q.subject, q.status, q.offset, q.q));
    });
    router.post('/from-chat', (req, res) => {
        const data = parse(z.object({ conversationId: z.uuid(), requestId: z.uuid(), subject: z.string().trim().min(1).max(80) }), req.body);
        res.status(201).json({ mistake: service.collect(res.locals.user.id, data.conversationId, data.requestId, data.subject) });
    });
    router.post('/bulk-delete', (req, res) => {
        const data = parse(z.object({ ids: mistakeIdsSchema }).strict(), req.body);
        res.json(service.removeMany(res.locals.user.id, data.ids));
    });
    router.post('/', (req, res) => { const data = parse(z.object({ requestId: z.uuid(), mistake: z.unknown() }), req.body); res.status(201).json({ mistake: service.create(res.locals.user.id, data.mistake, data.requestId) }); });
    router.get('/:id', (req, res) => res.json({ mistake: service.get(res.locals.user.id, id(req.params.id)) }));
    router.put('/:id', (req, res) => res.json({ mistake: service.update(res.locals.user.id, id(req.params.id), req.body) }));
    router.post('/:id/review', (req, res) => res.json({ mistake: service.review(res.locals.user.id, id(req.params.id)) }));
    router.delete('/:id', (req, res) => { service.remove(res.locals.user.id, id(req.params.id)); res.status(204).end(); });
    return router;
}
