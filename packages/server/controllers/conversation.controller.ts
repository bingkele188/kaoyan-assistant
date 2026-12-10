import { Router } from 'express';
import type { Database } from 'bun:sqlite';
import { z } from 'zod';
import { AppError } from '../errors/app-error';
import { createConversationService } from '../services/conversation.service';
import { getLlmProvider } from '../providers/llm.provider';
import type { LlmProvider } from '../providers/llm.types';
import { readEnv } from '../config/env';

export function conversationRouter(db: Database, provider: (user: string) => LlmProvider = getLlmProvider) {
    const router = Router();
    const service = createConversationService(db, provider, readEnv().LLM_TIMEOUT_MS);
    function parse<T>(schema: z.ZodType<T>, data: unknown): T {
        const result = schema.safeParse(data);
        if (!result.success) throw new AppError(400, 'VALIDATION_ERROR', result.error.issues[0]?.message || '参数无效。');
        return result.data;
    }
    const id = (value: unknown) => parse(z.uuid('会话标识无效。'), value);
    const input = z.object({ prompt: z.string().trim().min(1, '请输入问题。').max(readEnv().MAX_INPUT_CHARS), requestId: z.uuid('请求标识无效。'), subject: z.enum(['综合备考', '考研数学', '考研英语', '考研政治', '专业课']).optional(), mode: z.enum(['知识点讲解', '分步解题', '启发式提示', '英语作文批改', '复习建议']).optional(), professionalSubject: z.string().trim().max(80).optional(), recognitionId: z.uuid().optional(), photoConfirmed: z.literal(true).optional() }).refine((value) => !value.recognitionId || value.photoConfirmed, '请先校对并确认题目和图形条件。');
    router.get('/', (req, res) => {
        const offset = parse(z.coerce.number().int().min(0).max(1000000).default(0), req.query.offset);
        res.json(service.list(res.locals.user.id, offset));
    });
    router.post('/', (_req, res) => res.status(201).json({ conversation: service.create(res.locals.user.id) }));
    router.patch('/:id', (req, res) => {
        const { title } = parse(z.object({ title: z.string().trim().min(1).max(60) }), req.body);
        res.json({ conversation: service.rename(res.locals.user.id, id(req.params.id), title) });
    });
    router.delete('/:id', (req, res) => { service.remove(res.locals.user.id, id(req.params.id)); res.status(204).end(); });
    router.get('/:id/messages', (req, res) => {
        const before = parse(z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(), req.query.before);
        res.json(service.history(res.locals.user.id, id(req.params.id), before));
    });
    router.post('/:id/messages', async (req, res) => {
        const body = parse(input, req.body);
        res.json(await service.send(res.locals.user.id, id(req.params.id), body.prompt, body.requestId, { recognitionId: body.recognitionId }));
    });
    router.post('/:id/stream', async (req, res) => {
        const body = parse(input, req.body);
        const conversationId = id(req.params.id);
        service.history(res.locals.user.id, conversationId); // ownership before opening SSE
        const abort = new AbortController();
        const close = () => abort.abort();
        res.on('close', close);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders();
        const write = (value: unknown) => { if (!res.destroyed) res.write(`data: ${JSON.stringify(value)}\n\n`); };
        const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': heartbeat\n\n'); }, 15000);
        try {
            await service.send(res.locals.user.id, conversationId, body.prompt, body.requestId, {
                subject: body.subject === '专业课' ? `专业课：${body.professionalSubject || '未指定，请先澄清科目'}` : body.subject,
                mode: body.mode, recognitionId: body.recognitionId, signal: abort.signal, onDelta: (text) => write({ type: 'delta', text }),
            });
            write({ type: 'done' });
        } catch (error) {
            write({ type: 'error', message: error instanceof AppError ? error.message : '回答生成失败或已停止，请重试。' });
        } finally {
            clearInterval(heartbeat); res.off('close', close); res.end();
        }
    });
    return router;
}
