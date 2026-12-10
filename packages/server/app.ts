import express from 'express';
import type { ErrorRequestHandler } from 'express';
import type { Database } from 'bun:sqlite';
import { createAuthService } from './services/auth.service';
import { requireAuth, sameOrigin, sessionCookie, sessionToken } from './middleware/auth';
import { conversationRouter } from './controllers/conversation.controller';
import { AppError } from './errors/app-error';
import { studyRouter } from './controllers/study.controller';
import { mistakeRouter } from './controllers/mistake.controller';
import { dashboardRouter } from './controllers/dashboard.controller';
import { createUsageService } from './services/usage.service';
import { getLlmProvider } from './providers/llm.provider';
import { readEnv } from './config/env';
import { existsSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { imageRouter } from './controllers/image.controller';
import { libraryRouter } from './controllers/library.controller';

export function createApp(db: Database, options: { production?: boolean; origin?: string; staticRoot?: string } = {}) {
    if (options.production) {
        let valid = false;
        try { const url = new URL(options.origin || ''); valid = url.protocol === 'https:' && !url.username && !url.password && url.origin === options.origin; } catch { /* invalid origin */ }
        if (!valid) throw new Error('生产环境必须配置完整 HTTPS APP_ORIGIN，不含路径或末尾斜杠。');
    }
    const app = express();
    const auth = createAuthService(db);
    const env = readEnv();
    const usage = createUsageService(db, { limit: env.DAILY_REQUEST_LIMIT, concurrent: env.MAX_CONCURRENT_REQUESTS, timeoutMs: env.LLM_TIMEOUT_MS, mock: env.LLM_PROVIDER === 'mock' });
    const provider = (user: string) => {
        if (env.LLM_PROVIDER !== 'mock' && !env.LLM_API_KEY) throw new AppError(503, 'LLM_NOT_CONFIGURED', '尚未配置模型密钥，请联系管理员。');
        return usage.wrap(user, getLlmProvider());
    };
    app.disable('x-powered-by');
    if (options.production && env.TRUST_PROXY_HOPS) app.set('trust proxy', env.TRUST_PROXY_HOPS);
    app.use((_req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin'); res.setHeader('X-Frame-Options', 'DENY'); next(); });
    app.use(sameOrigin(options.origin));
    app.use('/api/images', requireAuth(auth), express.json({ limit: '12mb' }), imageRouter(db, usage));
    app.use(express.json({ limit: '128kb' }));
    for (const mode of ['register', 'login'] as const) {
        app.post(`/api/auth/${mode}`, async (req, res) => {
            const result = await auth.authenticate(req.body, mode, req.ip || 'unknown');
            auth.logout(sessionToken(req));
            res.setHeader('Set-Cookie', sessionCookie(result.token, !!options.production));
            res.setHeader('Cache-Control', 'no-store');
            res.status(mode === 'register' ? 201 : 200).json({ user: result.user });
        });
    }
    app.get('/api/auth/me', requireAuth(auth), (_req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.json({ user: res.locals.user });
    });
    app.post('/api/auth/logout', (req, res) => {
        auth.logout(sessionToken(req));
        res.setHeader('Set-Cookie', sessionCookie('', !!options.production));
        res.status(204).end();
    });
    app.get('/api/usage', requireAuth(auth), (_req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json(usage.summary(res.locals.user.id)); });
    app.use('/api/conversations', requireAuth(auth), (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); }, conversationRouter(db, provider));
    app.post('/api/chat', requireAuth(auth), (_req, res) => res.status(410).json({ error: { code: 'ENDPOINT_MOVED', message: '请刷新网页，使用新版会话接口。' } }));
    app.get('/api/health', (_req, res) => { db.query('SELECT 1').get(); res.json({ status: 'ok' }); });
    app.use('/api/dashboard', requireAuth(auth), (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); }, dashboardRouter(db));
    app.use('/api/mistakes', requireAuth(auth), (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); }, mistakeRouter(db));
    app.use('/api/library', requireAuth(auth), (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); }, libraryRouter(db));
    app.use('/api', requireAuth(auth), (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); }, studyRouter(db, provider));
    app.use('/api', (_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: '接口不存在。' } }));
    if (options.production) {
        const root = resolve(options.staticRoot || fileURLToPath(new URL('../client/dist', import.meta.url)));
        const index = resolve(root, 'index.html');
        if (!existsSync(index)) throw new Error('未找到前端构建产物，请先执行 bun run build。');
        app.use((req, res, next) => { if (req.path.split('/').some((part) => part.startsWith('.'))) { res.status(404).send('Not found'); return; } next(); });
        app.use(express.static(root, { index: false, dotfiles: 'deny', setHeaders(res, path) { res.setHeader('Cache-Control', path.includes(`${resolve(root, 'assets')}`) ? 'public, max-age=31536000, immutable' : 'no-cache'); } }));
        app.get(/.*/, (req, res) => {
            if (!req.accepts('html') || extname(req.path) || req.path.split('/').some((part) => part.startsWith('.'))) return res.status(404).send('Not found');
            res.setHeader('Cache-Control', 'no-cache'); res.sendFile(index);
        });
    }
    const errors: ErrorRequestHandler = (error, _req, res, _next) => {
        if (error instanceof AppError) return res.status(error.status).json({ error: { code: error.code, message: error.message } });
        if (error?.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'INVALID_JSON', message: '请求 JSON 格式不正确。' } });
        if (error?.type === 'entity.too.large') return res.status(413).json({ error: { code: 'BODY_TOO_LARGE', message: '请求内容过长。' } });
        res.status(500).json({ error: { code: 'INTERNAL', message: '服务暂时不可用，请稍后重试。' } });
    };
    app.use(errors);
    return app;
}
