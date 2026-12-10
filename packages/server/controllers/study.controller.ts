import { Router } from 'express';
import type { Database } from 'bun:sqlite';
import { z } from 'zod';
import { createStudyService, dateSchema } from '../services/study.service';
import { readEnv } from '../config/env';
import { getLlmProvider } from '../providers/llm.provider';
import { AppError } from '../errors/app-error';
import type { LlmProvider } from '../providers/llm.types';

export function studyRouter(db: Database, provider: (user: string) => LlmProvider = getLlmProvider) {
    const router = Router();
    const service = createStudyService(db, provider, readEnv().LLM_PROVIDER === 'mock');
    function parse<T>(schema: z.ZodType<T>, input: unknown) {
        const result = schema.safeParse(input);
        if (!result.success) throw new AppError(400, 'INVALID_INPUT', '请求参数无效。');
        return result.data;
    }
    const id = (value: unknown) => parse(z.uuid(), value);
    router.get('/profile', (_req, res) => res.json({ profile: service.profile(res.locals.user.id) }));
    router.put('/profile', (req, res) => res.json({ profile: service.saveProfile(res.locals.user.id, req.body) }));
    router.post('/plans/generate', async (req, res) => {
        const body = parse(z.object({ startDate: dateSchema, requirements: z.string().trim().max(1000).default('') }), req.body);
        res.json(await service.generate(res.locals.user.id, body.startDate, body.requirements));
    });
    router.get('/plans', (req, res) => res.json(service.list(res.locals.user.id, parse(z.coerce.number().int().min(0).max(1000000).default(0), req.query.offset))));
    router.post('/plans', (req, res) => {
        const body = parse(z.object({ requestId: z.uuid(), plan: z.unknown() }), req.body);
        res.status(201).json({ plan: service.save(res.locals.user.id, body.plan, body.requestId) });
    });
    router.get('/plans/:id', (req, res) => res.json({ plan: service.get(res.locals.user.id, id(req.params.id)) }));
    router.put('/plans/:id', (req, res) => res.json({ plan: service.update(res.locals.user.id, id(req.params.id), req.body) }));
    router.delete('/plans/:id', (req, res) => { service.remove(res.locals.user.id, id(req.params.id)); res.status(204).end(); });
    return router;
}
